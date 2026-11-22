import Fastify, {type FastifyRequest, type FastifyReply} from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import websocket from '@fastify/websocket'
import { Prisma, type PrismaClient } from '@prisma/client'
import { parse } from 'csv-parse/sync'
import { createHmac, randomUUID } from 'node:crypto'
import { z, ZodError } from 'zod'
import { boardingEvent, idSchema, instantSchema, Role, ShiftType, telemetryPingSchema, vehicleSpecs, type TelemetryEvent } from '@shramik/shared-types'
import { distanceKm } from '@shramik/routing-engine'
import type { WebSocket } from 'ws'
import { claimsSchema, constantEquals, createBadge, HttpProblem, slotMillis, tripScope, type Claims } from './auth'
import { board, complete, lock, optimize, reconcileAttendance, scopedTrip, localDate, type AttendanceRecord } from './operations'
import type { Config } from './config'
import { attendanceQueue } from './attendance-queue'

const manage = ['SUPER_ADMIN', 'INDUSTRIAL_PARK_OPERATOR', 'FACTORY_HR_ADMIN'] as const
const dispatch = ['DRIVER', 'FLEET_VENDOR', 'INDUSTRIAL_PARK_OPERATOR', 'SUPER_ADMIN'] as const
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(value)
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}, 'Invalid service date')
const attendanceRecord = z.object({employeeCode: z.string().trim().min(1).max(40), punchedAt: instantSchema, present: z.boolean()})
const attendanceInput = z.object({
  factoryId: idSchema, records: z.array(attendanceRecord).min(1).max(1000).optional(), csv: z.string().min(1).max(200000).optional(),
}).refine(value => Boolean(value.records) !== Boolean(value.csv), 'Supply either records or CSV')
const message = z.enum(['1', '2', '3'])
const cursor = z.object({cursor: idSchema.optional(), date: dateSchema.default(localDate())})
const tripParam = (request: FastifyRequest) => z.object({tripId: idSchema}).parse(request.params).tripId
const clusterParam = (request: FastifyRequest) => z.object({clusterId: idSchema}).parse(request.params).clusterId

function readAttendance(input: z.infer<typeof attendanceInput>) {
  let records: AttendanceRecord[]
  try {
    records = input.records ?? z.array(attendanceRecord).min(1).max(1000).parse(
      (parse(input.csv ?? '', {columns: true, bom: true, skip_empty_lines: true, trim: true, max_record_size: 512}) as Record<string, string>[])
        .map(row => ({employeeCode: row.employeeCode, punchedAt: row.punchedAt, present: row.present === 'true' ? true : row.present === 'false' ? false : undefined})),
    )
  } catch { throw new HttpProblem(422, 'Invalid CSV. Expected employeeCode,punchedAt,present with explicit timezone and true/false') }
  const flags = new Map<string, boolean>()
  for (const row of records) {
    const key = JSON.stringify([row.employeeCode, Date.parse(row.punchedAt)])
    if (flags.has(key) && flags.get(key) !== row.present) throw new HttpProblem(422, 'Conflicting attendance for the same worker and instant')
    flags.set(key, row.present)
  }
  return records
}

async function nextBooking(db: Prisma.TransactionClient, claims: Claims) {
  return db.bookingAndBoardingLog.findFirst({
    where: {workerId: claims.sub, worker: {factoryId: claims.factoryId, factory: {clusterId: claims.clusterId}}, status: {in: ['SCHEDULED', 'BOARDED']},
      trip: {clusterId: claims.clusterId, status: {in: ['SCHEDULED', 'IN_PROGRESS']}, scheduledArrival: {gt: new Date(Date.now() - 7200000)}}},
    orderBy: [{trip: {scheduledDeparture: 'asc'}}, {id: 'asc'}],
    include: {pickupStop: true, trip: {include: {vehicle: {include: {driver: {select: {name: true, photoUrl: true}}}}}}},
  })
}

type LanguageKey = 'en' | 'hi' | 'mr' | 'ta'
const replies = {
  en: ['No upcoming ride.', 'Ride confirmed.', 'Ride cancelled.', 'Cancellation is closed.', 'Vehicle'],
  hi: ['कोई आगामी यात्रा नहीं।', 'यात्रा की पुष्टि हुई।', 'यात्रा रद्द हुई।', 'रद्द करने का समय समाप्त।', 'वाहन'],
  mr: ['आगामी प्रवास नाही.', 'प्रवास निश्चित झाला.', 'प्रवास रद्द झाला.', 'रद्द करण्याची वेळ संपली.', 'वाहन'],
  ta: ['வரவிருக்கும் பயணம் இல்லை.', 'பயணம் உறுதிசெய்யப்பட்டது.', 'பயணம் ரத்து செய்யப்பட்டது.', 'ரத்து செய்யும் நேரம் முடிந்தது.', 'வாகனம்'],
}

async function whatsappReply(tx: Prisma.TransactionClient, claims: Claims, selection: z.infer<typeof message>, language: LanguageKey) {
  const words = replies[language] ?? replies.en
  const booking = await nextBooking(tx, claims)
  if (!booking) return words[0]
  await lock(tx, 'trip:' + booking.tripId)
  const fresh = await tx.bookingAndBoardingLog.findFirst({where: {id: booking.id, workerId: claims.sub, worker: {factoryId: claims.factoryId}, trip: {clusterId: claims.clusterId}}, include: {trip: true}})
  if (!fresh || !['IN_PROGRESS', 'SCHEDULED'].includes(fresh.trip.status)) return words[0]
  if (selection === '3') {
    const eta = Math.max(0, Math.ceil((+fresh.trip.scheduledArrival - Date.now()) / 60000))
    const location = fresh.trip.lastLat === null ? '' : ' · ' + fresh.trip.lastLat.toFixed(4) + ', ' + fresh.trip.lastLng!.toFixed(4)
    return words[4] + ' ' + booking.trip.vehicle.registration + ' · ETA ' + eta + ' min' + location
  }
  if (fresh.status !== 'SCHEDULED' || +fresh.trip.scheduledDeparture <= Date.now()) return words[3]
  if (selection === '1') {
    await tx.bookingAndBoardingLog.update({where: {id: booking.id}, data: {confirmedAt: new Date()}})
    return words[1]
  }
  await tx.bookingAndBoardingLog.update({where: {id: booking.id}, data: {status: 'CANCELLED'}})
  return words[2]
}

export async function buildApp(db: PrismaClient, config: Config) {
  const server = Fastify({logger: {
    level: 'info',
    serializers: {req: (request: FastifyRequest) => ({method: request.method, path: request.url.split('?')[0]})},
  }, bodyLimit: 260000})
  const queue = config.REDIS_URL ? attendanceQueue(db, config.REDIS_URL, error => server.log.warn({errorName: error.name}, 'Attendance queue unavailable')) : undefined
  if (queue) server.addHook('onClose', () => queue.close())
  const origins = new Set(config.CORS_ORIGINS.split(',').map(origin => origin.trim()))
  await server.register(cors, {origin: (origin, cb) => cb(null, !origin || origins.has(origin)), methods: ['GET', 'POST']})
  await server.register(jwt, {secret: config.JWT_SECRET})
  await server.register(websocket, {options: {maxPayload: 4096, handleProtocols: protocols => protocols.has('shramik.v1') ? 'shramik.v1' : false}})
  server.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) return reply.code(422).send({message: 'Invalid request', issues: error.issues.map(issue => ({path: issue.path, message: issue.message}))})
    if (error instanceof HttpProblem) return reply.code(error.statusCode).send({message: error.message})
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return reply.code(409).send({message: 'Conflicting update'})
    const status = typeof (error as {statusCode?: number}).statusCode === 'number' ? (error as {statusCode: number}).statusCode : 500
    if (status < 500) return reply.code(status).send({message: status === 401 ? 'Authentication required' : 'Request rejected'})
    request.log.error({errorName: (error as Error).name, requestId: request.id}, 'Request failed')
    return reply.code(500).send({message: 'Internal error', requestId: request.id})
  })
  async function access(request: FastifyRequest, roles?: readonly Role[]) {
    const claims = claimsSchema.safeParse(await request.jwtVerify())
    if (!claims.success) throw new HttpProblem(401, 'Invalid session')
    if (roles && !roles.includes(claims.data.role)) throw new HttpProblem(403, 'Role is not authorized')
    return claims.data
  }
  server.get('/health', async () => ({ok: true}))
  server.get('/ready', async () => { await db.$queryRaw`SELECT 1`; return {ok: true} })

  if (config.DEMO_ENABLED === 'true') server.post('/api/v1/demo/session', async request => {
    const {role, subjectId} = z.object({role: z.enum(['INDUSTRIAL_PARK_OPERATOR', 'DRIVER', 'WORKER']), subjectId: idSchema.optional()}).parse(request.body)
    const clusterId = 'chakan'
    const [realWorker, realDriver] = await Promise.all([
      db.worker.findFirst({where: {factory: {clusterId}, NOT: {phone: {startsWith:'+000000'}}}, select: {id: true}}),
      db.driver.findFirst({where: {vendor: {clusterId}, NOT: {licenseNumber: {startsWith:'SYNTHETIC-MH-'}}}, select: {id: true}}),
    ])
    if (realWorker || realDriver) throw new HttpProblem(403, 'Demo sessions require synthetic Chakan data')
    const worker = role === 'WORKER' ? await db.worker.findFirst({where: {id: subjectId ?? 'worker-001', phone: {startsWith:'+000000'}, factory: {clusterId}}, select: {id: true, factoryId: true}}) : null
    const driver = role === 'DRIVER' ? await db.driver.findFirst({where: {id: subjectId ?? 'driver-01', licenseNumber: {startsWith:'SYNTHETIC-MH-'}, vendor: {clusterId}}, select: {id: true}}) : null
    const sub = role === 'INDUSTRIAL_PARK_OPERATOR' ? 'demo-operator' : worker?.id ?? driver?.id
    if (!sub) throw new HttpProblem(404, 'Demo identity not found')
    return {token: server.jwt.sign({sub, role, clusterId, factoryId: worker?.factoryId}, {expiresIn: '30m'}), clusterId}
  })

  server.get('/api/v1/clusters/:clusterId/overview', async request => {
    const claims = await access(request, [...manage, 'FLEET_VENDOR', 'DRIVER'])
    const clusterId = clusterParam(request)
    if (claims.role !== 'SUPER_ADMIN' && claims.clusterId !== clusterId) throw new HttpProblem(404, 'Cluster not found')
    const {cursor: after, date} = cursor.parse(request.query)
    const factoryId = claims.role === 'FACTORY_HR_ADMIN' ? claims.factoryId : undefined
    const scope = {trip: {clusterId, serviceDate: date, ...tripScope(claims)}, worker: {factoryId}}
    const [cluster, trips, stops, gates, ledger, counts] = await Promise.all([
      db.industrialCluster.findUnique({where: {id: clusterId}, select: {id: true, name: true, factories: {where: {id: factoryId}, select: {id: true, name: true}}}}),
      db.trip.findMany({take: 51, where: {clusterId, serviceDate: date, ...tripScope(claims), id: after ? {gt: after} : undefined}, orderBy: {id: 'asc'}, include: {
        vehicle: {select: {registration: true, seatCapacity: true, isEv: true, type: true}}, corridor: {select: {waypoints: true}},
        incidents: claims.role === 'FACTORY_HR_ADMIN' ? false : {where: {resolvedAt: null}, take: 10, orderBy: {createdAt: 'desc'}},
        _count: {select: {bookings: {where: {worker: {factoryId}, status: {notIn: ['CANCELLED', 'NO_SHOW']}}}}},
      }}),
      db.$queryRaw<Array<{id: string; name: string; lat: number; lng: number}>>`SELECT s.id, s.name, ST_Y(s.location::geometry) lat, ST_X(s.location::geometry) lng
        FROM "VirtualStop" s WHERE s."clusterId" = ${clusterId} AND s.location IS NOT NULL ORDER BY s.id LIMIT 500`,
      db.$queryRaw<Array<{id: string; name: string; lat: number; lng: number}>>`SELECT g.id, g.name, ST_Y(g.location::geometry) lat, ST_X(g.location::geometry) lng
        FROM "FactoryGate" g JOIN "Factory" f ON f.id = g."factoryId" WHERE f."clusterId" = ${clusterId} AND
        (${factoryId ?? null}::text IS NULL OR f.id = ${factoryId ?? null}) AND g.location IS NOT NULL ORDER BY g.id LIMIT 500`,
      ['DRIVER', 'FLEET_VENDOR'].includes(claims.role) ? [] : db.ledgerEntry.groupBy({by: ['account'], where: {booking: scope}, _sum: {amountPaise: true}}),
      db.bookingAndBoardingLog.groupBy({by: ['attendanceVerified'], where: {...scope, boardedAt: {not: null}}, _count: true}),
    ])
    if (!cluster) throw new HttpProblem(404, 'Cluster not found')
    const visibleTrips = trips.slice(0, 50).map(({corridor, lastLat, lastLng, ...trip}) => ({
      ...trip, lastLat: factoryId ? null : lastLat, lastLng: factoryId ? null : lastLng, corridor: factoryId ? null : corridor,
      kgCo2Tailpipe: trip.actualDistanceMeters / 1000 * vehicleSpecs[trip.vehicle.type].kgCo2PerKm,
    }))
    return {cluster, trips: visibleTrips, stops, gates, ledger, counts, nextCursor: trips.length > 50 ? trips[49].id : null}
  })

  server.post('/api/v1/clusters/:clusterId/optimize-trips', async request => {
    const claims = await access(request, manage)
    const body = z.object({shiftType: ShiftType, serviceDate: dateSchema}).parse(request.body)
    return optimize(db, claims, {...body, clusterId: clusterParam(request)})
  })

  server.get('/api/v1/trips/:tripId', async request => {
    const claims = await access(request, dispatch)
    const trip = await scopedTrip(db, claims, tripParam(request))
    const [corridor, passengers] = await Promise.all([
      db.routeCorridor.findFirst({where: {id: trip.corridorId, clusterId: trip.clusterId}, select: {waypoints: true}}),
      db.bookingAndBoardingLog.findMany({where: {tripId: trip.id, worker: {factory: {clusterId: trip.clusterId}}}, include: {
        worker: {select: {name: true, gender: true}}, pickupStop: {select: {name: true}},
      }, orderBy: {id: 'asc'}}),
    ])
    return {trip, corridor, passengers}
  })

  server.post('/api/v1/trips/:tripId/board', async request => {
    const claims = await access(request, ['DRIVER'])
    return board(db, claims, tripParam(request), boardingEvent.parse(request.body), config.TOTP_SECRET, false)
  })
  server.post('/api/v1/trips/:tripId/sync-offline-boardings', async request => {
    const claims = await access(request, ['DRIVER'])
    const id = tripParam(request)
    await scopedTrip(db, claims, id)
    const {events} = z.object({events: z.array(boardingEvent).min(1).max(100)}).parse(request.body)
    const results = []
    for (const event of events) {
      try { results.push({scanId: event.scanId, ...(await board(db, claims, id, event, config.TOTP_SECRET, true))}) }
      catch (error) {
        if (!(error instanceof HttpProblem)) throw error
        results.push({scanId: event.scanId, error: error.message, statusCode: error.statusCode})
      }
    }
    return {results}
  })

  for (const action of ['escort', 'safe-drop', 'complete', 'sos'] as const) {
    server.post('/api/v1/trips/:tripId/' + action, async request => {
      const roles = action === 'escort' ? ['INDUSTRIAL_PARK_OPERATOR', 'SUPER_ADMIN'] as const : ['DRIVER'] as const
      const claims = await access(request, roles)
      const id = tripParam(request)
      return db.$transaction(async tx => {
        await lock(tx, 'trip:' + id)
        const trip = await scopedTrip(tx, claims, id)
        if (action === 'complete') return complete(tx, trip)
        if (action === 'sos') {
          if (trip.status !== 'IN_PROGRESS') throw new HttpProblem(409, 'Trip is not active')
          const prior = await tx.safetyIncident.findFirst({where: {tripId: id, type: 'SOS', resolvedAt: null}})
          return prior ?? tx.safetyIncident.create({data: {tripId: id, type: 'SOS', lat: trip.lastLat, lng: trip.lastLng}})
        }
        if (!['IN_PROGRESS', 'SCHEDULED'].includes(trip.status)) throw new HttpProblem(409, 'Trip is closed')
        if (action === 'escort') return tx.trip.update({where: {id}, data: {escortVerifiedAt: trip.escortVerifiedAt ?? new Date()}})
        const {workerId} = z.object({workerId: idSchema}).parse(request.body)
        const booking = await tx.bookingAndBoardingLog.findFirst({where: {tripId: id, workerId, worker: {factory: {clusterId: trip.clusterId}}, status: {in: ['BOARDED', 'DROPPED']}}})
        if (!booking) throw new HttpProblem(404, 'Boarded passenger not found')
        return tx.bookingAndBoardingLog.update({where: {id: booking.id}, data: {safeDropAt: booking.safeDropAt ?? new Date(), status: 'DROPPED'}})
      })
    })
  }

  server.get('/api/v1/driver/trips', async request => {
    const claims = await access(request, ['DRIVER'])
    const query = z.object({date: dateSchema.optional()}).parse(request.query)
    return db.trip.findMany({
      where: {...tripScope(claims), ...(query.date ? {serviceDate: query.date} : {status: {in: ['SCHEDULED', 'IN_PROGRESS']}, scheduledArrival: {gt: new Date(Date.now() - 7200000)}})},
      take: 100, orderBy: {scheduledDeparture: 'asc'},
    })
  })

  server.get('/api/v1/worker/pass', async request => {
    const claims = await access(request, ['WORKER'])
    const worker = await db.worker.findFirst({where: {id: claims.sub, factoryId: claims.factoryId, factory: {clusterId: claims.clusterId}}})
    if (!worker) throw new HttpProblem(404, 'Worker not found')
    const booking = await nextBooking(db, claims)
    if (!booking) return {pass: null, language: worker.preferredLanguage}
    const slot = Math.floor(Date.now() / slotMillis)
    return {language: worker.preferredLanguage, pass: {
      token: createBadge(config.TOTP_SECRET, worker, booking.tripId, slot), expiresAt: new Date((slot + 1) * slotMillis).toISOString(),
      tripId: booking.tripId, pickup: booking.pickupStop.name, pickupNames: booking.pickupStop.vernacularNames,
      driver: booking.trip.vehicle.driver, registration: booking.trip.vehicle.registration, departure: booking.trip.scheduledDeparture,
      pickupEta: booking.trip.scheduledDeparture, confirmed: Boolean(booking.confirmedAt), status: booking.status,
    }}
  })

  server.post('/api/v1/integrations/biometric-attendance', async request => {
    const claims = await access(request, manage)
    const input = attendanceInput.parse(request.body)
    const factory = await db.factory.findFirst({where: {id: input.factoryId,
      clusterId: claims.role === 'SUPER_ADMIN' ? undefined : claims.clusterId,
      AND: [{id: claims.role === 'FACTORY_HR_ADMIN' ? claims.factoryId : undefined}],
    }, select: {id: true}})
    if (!factory) throw new HttpProblem(404, 'Factory not found')
    const records = readAttendance(input)
    return queue ? queue.reconcile(factory.id, records) : reconcileAttendance(db, factory.id, records)
  })

  server.post('/api/v1/worker/whatsapp', async request => {
    const claims = await access(request, ['WORKER'])
    const body = z.object({message, language: z.enum(['en', 'hi', 'mr', 'ta']).default('en')}).parse(request.body)
    return {reply: await db.$transaction(tx => whatsappReply(tx, claims, body.message, body.language))}
  })

  await server.register(async app => {
    app.removeContentTypeParser('application/json')
    app.addContentTypeParser('application/json', {parseAs: 'buffer'}, (_request, body, done) => done(null, body))
    const cloudPayload = z.object({entry: z.array(z.object({changes: z.array(z.object({value: z.object({
      metadata: z.object({phone_number_id: z.string()}).optional(),
      messages: z.array(z.object({id: z.string().max(256), from: z.string().regex(/^\d{10,15}$/), text: z.object({body: z.string().max(1000)}).optional()})).max(100).optional(),
    })})).max(30)})).max(30)})
    app.get('/api/v1/webhooks/whatsapp', async (request, reply) => {
      const query = z.record(z.string()).parse(request.query)
      const challenge = query['hub.challenge']
      if (query['hub.mode'] !== 'subscribe' || !config.WHATSAPP_VERIFY_TOKEN || !challenge || !constantEquals(query['hub.verify_token'] ?? '', config.WHATSAPP_VERIFY_TOKEN)) throw new HttpProblem(403, 'Invalid challenge')
      return reply.type('text/plain').send(challenge)
    })
    app.post('/api/v1/webhooks/whatsapp', async (request, reply) => {
      if (!config.WHATSAPP_APP_SECRET || !config.WHATSAPP_PHONE_NUMBER_ID || !config.WHATSAPP_ACCESS_TOKEN || !config.WHATSAPP_GRAPH_VERSION) throw new HttpProblem(503, 'WhatsApp integration disabled')
      const body = request.body
      const signature = request.headers['x-hub-signature-256']
      if (!Buffer.isBuffer(body) || typeof signature !== 'string' ||
        !constantEquals(signature, 'sha256=' + createHmac('sha256', config.WHATSAPP_APP_SECRET).update(body).digest('hex'))) throw new HttpProblem(401, 'Invalid signature')
      let decoded: unknown
      try { decoded = JSON.parse(body.toString('utf8')) } catch { throw new HttpProblem(422, 'Invalid JSON') }
      const payload = cloudPayload.parse(decoded)
      const messages = payload.entry.flatMap(entry => entry.changes.flatMap(change => change.value.metadata?.phone_number_id === config.WHATSAPP_PHONE_NUMBER_ID ? change.value.messages ?? [] : []))
      if (messages.length > 25) throw new HttpProblem(422, 'Too many messages')
      for (const incoming of messages) {
        const selection = message.safeParse(incoming.text?.body.trim())
        if (!selection.success) continue
        const worker = await db.worker.findUnique({where: {phone: '+' + incoming.from}, select: {id: true, factoryId: true, preferredLanguage: true, factory: {select: {clusterId: true}}}})
        if (!worker) continue
        const outgoing = await db.$transaction(async tx => {
          await lock(tx, 'whatsapp:' + incoming.id)
          const prior = await tx.webhookReceipt.findUnique({where: {id: incoming.id}})
          if (prior) return prior.reply
          const response = await whatsappReply(tx, {role: 'WORKER', sub: worker.id, factoryId: worker.factoryId, clusterId: worker.factory.clusterId}, selection.data, worker.preferredLanguage as LanguageKey)
          await tx.webhookReceipt.create({data: {id: incoming.id, reply: response}})
          return response
        })
        const sent = await fetch('https://graph.facebook.com/' + config.WHATSAPP_GRAPH_VERSION + '/' + config.WHATSAPP_PHONE_NUMBER_ID + '/messages', {
          method: 'POST', headers: {Authorization: 'Bearer ' + config.WHATSAPP_ACCESS_TOKEN, 'Content-Type': 'application/json'}, redirect: 'error',
          body: JSON.stringify({messaging_product: 'whatsapp', to: incoming.from, type: 'text', text: {body: outgoing}}), signal: AbortSignal.timeout(4000),
        })
        if (!sent.ok) throw new HttpProblem(502, 'WhatsApp delivery failed')
      }
      return reply.code(200).send({ok: true})
    })
  })

  const rooms = new Map<string, Set<WebSocket>>()
  const handshakes = new WeakMap<FastifyRequest, {claims: Claims; tripId: string; expiry: number}>()
  server.get('/ws/telemetry/:tripId', {websocket: true, preValidation: async request => {
    const origin = request.headers.origin
    if (origin && !origins.has(origin)) throw new HttpProblem(403, 'Origin is not authorized')
    const protocols = request.headers['sec-websocket-protocol']?.split(',').map(protocol => protocol.trim()) ?? []
    const credential = protocols.find(protocol => protocol.startsWith('bearer.'))?.slice(7)
    if (!credential || !protocols.includes('shramik.v1')) throw new HttpProblem(401, 'Authentication required')
    let claims: Claims
    let expiry: number
    try {
      const payload = server.jwt.verify<{exp: number}>(credential)
      claims = claimsSchema.parse(payload)
      expiry = z.number().int().positive().parse(payload.exp) * 1000
    } catch { throw new HttpProblem(401, 'Invalid session') }
    if (['WORKER', 'FACTORY_HR_ADMIN'].includes(claims.role)) throw new HttpProblem(403, 'Telemetry unavailable for role')
    const tripId = tripParam(request)
    await scopedTrip(db, claims, tripId)
    handshakes.set(request, {claims, tripId, expiry})
  }}, (socket, request) => {
    const {claims, tripId, expiry} = handshakes.get(request)!
    const room = rooms.get(tripId) ?? new Set<WebSocket>()
    room.add(socket)
    rooms.set(tripId, room)
    const timer = setTimeout(() => socket.close(1008, 'Session expired'), Math.max(0, Math.min(2147483647, expiry - Date.now())))
    socket.on('close', () => {
      clearTimeout(timer)
      room.delete(socket)
      if (!room.size) rooms.delete(tripId)
    })
    socket.on('error', error => request.log.info({errorName: error.name}, 'Socket closed'))
    let pending = false
    let lastReceive = 0
    socket.on('message', async data => {
      if (claims.role !== 'DRIVER') return socket.close(1008, 'Read-only telemetry')
      if (pending || Date.now() - lastReceive < 750) return
      pending = true
      lastReceive = Date.now()
      try {
        const ping = telemetryPingSchema.parse(JSON.parse(data.toString()))
        const at = new Date(ping.at)
        if (Math.abs(+at - Date.now()) > 120000) throw new HttpProblem(422, 'Telemetry timestamp out of range')
        const event = await db.$transaction(async tx => {
          await lock(tx, 'trip:' + tripId)
          const trip = await scopedTrip(tx, claims, tripId)
          if (trip.status !== 'IN_PROGRESS') throw new HttpProblem(409, 'Trip is not active')
          if (trip.lastPingAt && +at <= +trip.lastPingAt) throw new HttpProblem(409, 'Out-of-order telemetry')
          const meters = trip.lastLat === null ? 0 : Math.round(distanceKm({lat: trip.lastLat, lng: trip.lastLng!}, ping) * 1000)
          if (trip.lastPingAt && meters > (120 / 3.6) * ((+at - +trip.lastPingAt) / 1000) + ping.accuracyMeters) throw new HttpProblem(422, 'Implausible GPS jump')
          const [line] = await tx.$queryRaw<Array<{inside: boolean | null}>>`SELECT ST_DWithin("plannedPath", ST_SetSRID(ST_MakePoint(${ping.lng}, ${ping.lat}), 4326)::geography, 500) AS inside
            FROM "RouteCorridor" WHERE id = ${trip.corridorId} AND "clusterId" = ${trip.clusterId}`
          const deviation = line?.inside === false
          const incident = await tx.safetyIncident.findFirst({where: {tripId, type: 'ROUTE_DEVIATION', resolvedAt: null}})
          if (deviation && !incident) await tx.safetyIncident.create({data: {tripId, type: 'ROUTE_DEVIATION', lat: ping.lat, lng: ping.lng}})
          if (!deviation && incident) await tx.safetyIncident.update({where: {id: incident.id}, data: {resolvedAt: at}})
          const distanceMeters = trip.actualDistanceMeters + (meters >= ping.accuracyMeters ? meters : 0)
          await tx.trip.update({where: {id: tripId}, data: {lastLat: ping.lat, lastLng: ping.lng, lastPingAt: at, actualDistanceMeters: distanceMeters}})
          return {...ping, tripId, distanceKm: distanceMeters / 1000, etaMinutes: Math.max(0, Math.ceil((+trip.scheduledArrival - Date.now()) / 60000)), deviation} satisfies TelemetryEvent
        })
        for (const recipient of room) if (recipient.readyState === 1 && recipient.bufferedAmount < 65536) recipient.send(JSON.stringify(event))
      } catch (error) {
        if (!(error instanceof HttpProblem || error instanceof ZodError || error instanceof SyntaxError)) request.log.error({requestId: request.id}, 'Telemetry ingest failed')
        if (socket.readyState === 1) socket.send(JSON.stringify({error: error instanceof HttpProblem ? error.message : 'Telemetry rejected', id: randomUUID()}))
      } finally { pending = false }
    })
  })

  return server
}
