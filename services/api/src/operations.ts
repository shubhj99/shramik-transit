import { Prisma, type PrismaClient, type Trip } from '@prisma/client'
import { clusterWorkersIntoVirtualStops, enforceNightShiftSafety, generateShiftTrips } from '@shramik/routing-engine'
import { type ShiftType, type boardingEvent } from '@shramik/shared-types'
import type { z } from 'zod'
import { constantEquals, createBadge, HttpProblem, parseBadge, slotMillis, tripScope, type Claims } from './auth'

type DB = Prisma.TransactionClient
type Scan = z.infer<typeof boardingEvent>
const pathOf = (points: Array<{lat: number; lng: number}>) => 'LINESTRING(' + points.map(point => point.lng + ' ' + point.lat).join(',') + ')'
export const localDate = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(date)
export const localMidnight = (date: string) => new Date(date + 'T00:00:00+05:30').getTime()

export async function lock(db: DB, key: string) {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
}

export async function scopedTrip(db: DB, claims: Claims, id: string) {
  const trip = await db.trip.findFirst({where: {id, ...tripScope(claims)}})
  if (!trip) throw new HttpProblem(404, 'Trip not found')
  return trip
}

export async function optimize(db: PrismaClient, claims: Claims, request: {clusterId: string; shiftType: ShiftType; serviceDate: string}) {
  if (claims.role !== 'SUPER_ADMIN' && claims.clusterId !== request.clusterId) throw new HttpProblem(404, 'Cluster not found')
  const factoryId = claims.role === 'FACTORY_HR_ADMIN' ? claims.factoryId : undefined
  const {clusterId, shiftType, serviceDate} = request
  return db.$transaction(async tx => {
    await lock(tx, 'optimize:' + clusterId)
    if (!await tx.industrialCluster.findUnique({where: {id: clusterId}})) throw new HttpProblem(404, 'Cluster not found')
    const {text, values} = clusterWorkersIntoVirtualStops({clusterId, shiftType, factoryId})
    // The statement comes from the routing package and all tenant inputs are bound parameters.
    const assignments = await tx.$queryRawUnsafe<Array<{workerId: string; stopId: string}>>(text, ...values)
    const roster = await tx.worker.findMany({where: {
      id: {in: assignments.map(item => item.workerId)}, factory: {clusterId}, factoryId,
      bookings: {none: {trip: {clusterId, serviceDate, isReturn: false, status: {not: 'CANCELLED'}}, status: {not: 'CANCELLED'}}},
    }, select: {id: true, gender: true, factoryId: true, shift: {select: {localMinute: true}}}})
    const stops = await tx.$queryRaw<Array<{id: string; lat: number; lng: number}>>`
      SELECT id, ST_Y(location::geometry) lat, ST_X(location::geometry) lng
      FROM "VirtualStop" WHERE "clusterId" = ${clusterId} AND location IS NOT NULL`
    const gates = await tx.$queryRaw<Array<{id: string; factoryId: string; lat: number; lng: number}>>`
      SELECT DISTINCT ON (g."factoryId") g.id, g."factoryId", ST_Y(g.location::geometry) lat, ST_X(g.location::geometry) lng
      FROM "FactoryGate" g JOIN "Factory" f ON f.id = g."factoryId"
      WHERE f."clusterId" = ${clusterId} AND (${factoryId ?? null}::text IS NULL OR f.id = ${factoryId ?? null}) AND g.location IS NOT NULL
      ORDER BY g."factoryId", g.id`
    const stopsById = new Map(stops.map(stop => [stop.id, stop]))
    const gateByFactory = new Map(gates.map(gate => [gate.factoryId, gate]))
    const stopByWorker = new Map(assignments.map(item => [item.workerId, item.stopId]))
    const start = localMidnight(serviceDate)
    const workers = roster.flatMap(worker => {
      const pickup = stopsById.get(stopByWorker.get(worker.id) ?? '')
      const gate = gateByFactory.get(worker.factoryId)
      return pickup && gate ? [{...worker, pickup, gate, clusterId, shiftStart: new Date(start + worker.shift.localMinute * 60000).toISOString()}] : []
    })
    const vehicles = await tx.vehicle.findMany({where: {vendor: {clusterId}, driver: {is: {kycVerified: true, bgCheckVerified: true, licenseExpiry: {gt: new Date(start + 86400000)}}}}, select: {
      id: true, seatCapacity: true, trips: {where: {scheduledArrival: {gte: new Date(start - 86400000)}, scheduledDeparture: {lt: new Date(start + 172800000)}, status: {not: 'CANCELLED'}}, select: {scheduledDeparture: true, scheduledArrival: true}},
    }})
    const first = Math.min(...workers.map(worker => Date.parse(worker.shiftStart)))
    const last = Math.max(...workers.map(worker => Date.parse(worker.shiftStart)))
    const options = vehicles.flatMap(vehicle => {
      const before = vehicle.trips.filter(trip => +trip.scheduledArrival < first).map(trip => +trip.scheduledArrival)
      const after = vehicle.trips.filter(trip => +trip.scheduledDeparture >= first).map(trip => +trip.scheduledDeparture)
      if (vehicle.trips.some(trip => +trip.scheduledDeparture < last && +trip.scheduledArrival >= first)) return []
      return [{id: vehicle.id, clusterId, seatCapacity: vehicle.seatCapacity,
        availableFrom: before.length ? new Date(Math.max(...before)).toISOString() : undefined,
        availableUntil: after.length ? new Date(Math.min(...after)).toISOString() : undefined}]
    })
    const result = generateShiftTrips({workers, vehicles: options})
    const workerMap = new Map(workers.map(worker => [worker.id, worker]))
    const trips = []
    for (const route of result.trips) {
      const corridor = await tx.routeCorridor.create({data: {clusterId, waypoints: route.waypoints}})
      await tx.$executeRaw`UPDATE "RouteCorridor" SET "plannedPath" = ST_GeogFromText(${'SRID=4326;' + pathOf(route.waypoints)}) WHERE id = ${corridor.id} AND "clusterId" = ${clusterId}`
      const trip = await tx.trip.create({data: {
        clusterId, shiftType, serviceDate, corridorId: corridor.id, vehicleId: route.vehicleId,
        scheduledDeparture: route.departure, scheduledArrival: route.arrival, requiresSecurityEscort: route.requiresSecurityEscort,
        bookings: {create: route.workerIds.map(workerId => ({workerId, pickupStopId: workerMap.get(workerId)!.pickup.id, dropGateId: workerMap.get(workerId)!.gate.id}))},
      }})
      trips.push({...route, id: trip.id})
    }
    const missingLocations = roster.filter(worker => !workerMap.has(worker.id)).map(worker => worker.id)
    return {trips, unassignedWorkerIds: [...result.unassignedWorkerIds, ...missingLocations]}
  }, {timeout: 30000})
}

export async function board(db: PrismaClient, claims: Claims, tripId: string, scan: Scan, secret: string, offline: boolean) {
  return db.$transaction(async tx => {
    await lock(tx, 'trip:' + tripId)
    const trip = await scopedTrip(tx, claims, tripId)
    const badge = 'token' in scan ? parseBadge(scan.token) : undefined
    const workerId = 'token' in scan ? badge!.workerId : scan.workerId
    const booking = await tx.bookingAndBoardingLog.findFirst({where: {tripId, workerId, worker: {factory: {clusterId: trip.clusterId}}}, include: {worker: true}})
    if (!booking) throw new HttpProblem(404, 'Passenger not on trip')
    const existingScan = await tx.boardingScan.findUnique({where: {id: scan.scanId}, select: {bookingId: true}})
    if (existingScan) {
      if (existingScan.bookingId !== booking.id) throw new HttpProblem(409, 'Scan identifier already used')
      return {id: booking.id, status: booking.status, duplicate: true}
    }
    const scanned = Date.parse(scan.scannedAt)
    const now = Date.now()
    if (scanned > now + 30000 || scanned < now - (offline ? 86400000 : 120000) ||
      scanned < +trip.scheduledDeparture - 2 * 3600000 || scanned > +trip.scheduledArrival + 2 * 3600000) throw new HttpProblem(422, 'Scan outside the boarding window')
    if (badge && 'token' in scan) {
      const ref = offline ? scanned : now
      if (badge.tripId !== tripId || Math.abs(badge.slot - Math.floor(ref / slotMillis)) > 1 ||
        !constantEquals(scan.token, createBadge(secret, booking.worker, tripId, badge.slot))) throw new HttpProblem(422, 'Boarding pass expired or invalid')
    }
    if (booking.status === 'BOARDED' || booking.status === 'DROPPED') return {id: booking.id, status: booking.status, duplicate: true}
    if (booking.status !== 'SCHEDULED' || !['SCHEDULED', 'IN_PROGRESS'].includes(trip.status)) throw new HttpProblem(409, 'Boarding closed')
    if (trip.requiresSecurityEscort && !trip.escortVerifiedAt) throw new HttpProblem(409, 'Escort check-in required before boarding')
    await tx.boardingScan.create({data: {id: scan.scanId, bookingId: booking.id, scannedAt: new Date(scanned)}})
    await tx.bookingAndBoardingLog.update({where: {id: booking.id}, data: {status: 'BOARDED', boardedAt: new Date(scanned), boardingMethod: badge ? 'QR_SCAN' : 'DRIVER_TAP'}})
    await tx.trip.update({where: {id: tripId}, data: {status: 'IN_PROGRESS'}})
    return {id: booking.id, status: 'BOARDED', duplicate: false}
  })
}

export async function complete(tx: DB, trip: Trip) {
  if (trip.status === 'COMPLETED') return trip
  if (trip.status !== 'IN_PROGRESS') throw new HttpProblem(409, 'Start boarding before completing this trip')
  const bookings = await tx.bookingAndBoardingLog.findMany({where: {tripId: trip.id, status: {in: ['BOARDED', 'DROPPED']}}, select: {workerId: true, safeDropAt: true, worker: {select: {gender: true}}}})
  const safety = enforceNightShiftSafety({
    departure: trip.scheduledDeparture.toISOString(), escortVerifiedAt: trip.escortVerifiedAt?.toISOString(),
    passengers: bookings.map(booking => ({id: booking.workerId, gender: booking.worker.gender, safeDropAt: booking.safeDropAt?.toISOString()})),
  })
  const forcedSafeDropMissing = trip.requiresSecurityEscort && bookings.some(booking => booking.worker.gender === 'FEMALE' && !booking.safeDropAt)
  if (!safety.canComplete || (trip.requiresSecurityEscort && !trip.escortVerifiedAt) || forcedSafeDropMissing) throw new HttpProblem(409, 'Escort and safe-drop verification are required')
  await tx.bookingAndBoardingLog.updateMany({where: {tripId: trip.id, status: 'SCHEDULED'}, data: {status: 'NO_SHOW'}})
  await tx.bookingAndBoardingLog.updateMany({where: {tripId: trip.id, status: 'BOARDED'}, data: {status: 'DROPPED'}})
  const closedTrip = await tx.trip.update({where: {id: trip.id}, data: {status: 'COMPLETED', completedAt: new Date()}})
  await settleTrip(tx, trip.id)
  return closedTrip
}

export type AttendanceRecord = {employeeCode: string; punchedAt: string; present: boolean}
export function matchesAttendanceWindow(punchedAt: string, gateArrival: Date) {
  const offset = Date.parse(punchedAt) - +gateArrival
  return offset >= -2 * 3600000 && offset <= 4 * 3600000
}

export function subsidySplit(farePaise: number, policy: {employerSubsidyPercent: number; capPaise: number; minimumCopayPaise: number}) {
  const subsidy = Math.max(0, Math.min(Math.floor(farePaise * policy.employerSubsidyPercent / 100), policy.capPaise, farePaise - policy.minimumCopayPaise))
  return {employerSubsidyPaise: subsidy, workerCopayPaise: farePaise - subsidy}
}

async function settleTrip(tx: DB, tripId: string, factoryId?: string) {
  const trip = await tx.trip.findFirst({where: {id: tripId, status: 'COMPLETED', actualDistanceMeters: {gt: 0}}, include: {
    vehicle: {include: {vendor: true}},
    bookings: {
      where: {status: 'DROPPED', boardedAt: {not: null}},
      include: {worker: {include: {factory: true}}, ledger: {select: {id: true}}},
      orderBy: {id: 'asc'},
    },
  }})
  if (!trip || !trip.bookings.length) return 0
  const tripFare = Math.round(trip.actualDistanceMeters * trip.vehicle.vendor.ratePaisePerKm / 1000)
  let payouts = 0
  for (const [index, booking] of trip.bookings.entries()) {
    const factory = booking.worker.factory
    if (!booking.attendanceVerified || booking.ledger.length || factory.clusterId !== trip.clusterId || (factoryId && factoryId !== factory.id)) continue
    const fare = Math.floor(tripFare / trip.bookings.length) + Number(index < tripFare % trip.bookings.length)
    const split = subsidySplit(fare, {employerSubsidyPercent: factory.employerSubsidyPercent, capPaise: Math.round(Number(factory.maxSubsidyCapInr) * 100), minimumCopayPaise: factory.minimumCopayPaise})
    await tx.ledgerEntry.createMany({data: [
      {bookingId: booking.id, account: 'EMPLOYER_SUBSIDY', amountPaise: split.employerSubsidyPaise},
      {bookingId: booking.id, account: 'WORKER_COPAY', amountPaise: split.workerCopayPaise},
      {bookingId: booking.id, account: 'VENDOR_PAYABLE', amountPaise: -fare},
    ]})
    await tx.bookingAndBoardingLog.update({where: {id: booking.id}, data: split})
    payouts++
  }
  return payouts
}

export async function reconcileAttendance(db: PrismaClient, factoryId: string, records: AttendanceRecord[]) {
  return db.$transaction(async tx => {
    await lock(tx, 'attendance:' + factoryId)
    const factory = await tx.factory.findUnique({where: {id: factoryId}})
    if (!factory) throw new HttpProblem(404, 'Factory not found')
    const days = [...new Set(records.flatMap(item => {
      const punch = Date.parse(item.punchedAt)
      return [-86400000, 0, 86400000].map(offset => localDate(new Date(punch + offset)))
    }))]
    const codes = [...new Set(records.map(item => item.employeeCode))]
    const evidenceByWorker = new Map<string, AttendanceRecord[]>()
    for (const item of records) {
      const group = evidenceByWorker.get(item.employeeCode) ?? []
      group.push(item)
      evidenceByWorker.set(item.employeeCode, group)
    }
    const bookings = await tx.bookingAndBoardingLog.findMany({where: {worker: {factoryId, employeeCode: {in: codes}}, trip: {clusterId: factory.clusterId, serviceDate: {in: days}}}, include: {
      worker: {select: {employeeCode: true}},
      trip: {select: {clusterId: true, serviceDate: true, shiftType: true, scheduledArrival: true, isReturn: true, status: true}},
    }})
    const outboundByShift = new Map<string, Date>()
    const shiftKey = (booking: typeof bookings[number]) => JSON.stringify([booking.workerId,booking.trip.serviceDate,booking.trip.shiftType])
    for (const booking of bookings) {
      if (booking.trip.isReturn || booking.trip.status === 'CANCELLED' || booking.status === 'CANCELLED') continue
      const key = shiftKey(booking)
      const earliest = outboundByShift.get(key)
      if (!earliest || +booking.trip.scheduledArrival < +earliest) outboundByShift.set(key, booking.trip.scheduledArrival)
    }
    let released = 0
    let verified = 0
    let conflicting = 0
    const trips = [...new Set(bookings.map(booking => booking.tripId))].sort()
    for (const tripId of trips) await lock(tx, 'trip:' + tripId)
    for (const booking of bookings) {
      const base = booking.trip.isReturn ? outboundByShift.get(shiftKey(booking)) : booking.trip.scheduledArrival
      if (!base) continue
      const evidence = (evidenceByWorker.get(booking.worker.employeeCode) ?? []).filter(item => matchesAttendanceWindow(item.punchedAt, base))
      if (!evidence.length) continue
      if (evidence.some(item => item.present !== evidence[0].present)) {
        conflicting++
        continue
      }
      const present = evidence[0].present
      const trip = await tx.trip.findFirstOrThrow({where: {id: booking.tripId, clusterId: factory.clusterId}, select: {isReturn: true, status: true}})
      const current = await tx.bookingAndBoardingLog.findFirstOrThrow({where: {id: booking.id, worker: {factoryId}}})
      if (!present) {
        if (current.attendanceVerified) continue
        if (trip.isReturn && trip.status === 'SCHEDULED' && current.status === 'SCHEDULED') {
          await tx.bookingAndBoardingLog.update({where: {id: current.id}, data: {status: 'CANCELLED'}})
          released++
        }
        continue
      }
      if (!current.attendanceVerified) {
        await tx.bookingAndBoardingLog.update({where: {id: current.id}, data: {attendanceVerified: true}})
        verified++
      }
    }
    let payouts = 0
    for (const tripId of trips) payouts += await settleTrip(tx, tripId, factoryId)
    return {released, verified, payouts, conflicting}
  }, {timeout: 30000})
}
