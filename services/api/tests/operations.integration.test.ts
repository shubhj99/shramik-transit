import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clusterWorkersIntoVirtualStops } from '@shramik/routing-engine'
import { buildApp } from '../src/app'
import { createBadge, slotMillis } from '../src/auth'
import { localDate } from '../src/operations'

const dbUrl = process.env.TEST_DATABASE_URL
describe.skipIf(!dbUrl)('seeded PostGIS / Fastify integration', () => {
  const db = new PrismaClient({datasourceUrl:dbUrl})
  const secret = 'test-environment-only-totp-secret-1111'
  const alpha = randomUUID()
  const beta = randomUUID()
  let app: Awaited<ReturnType<typeof buildApp>>
  const now = new Date()
  const date = localDate(now)
  const driver = () => 'Bearer ' + app.jwt.sign({sub:'driver-01',clusterId:'chakan',role:'DRIVER'},{expiresIn:'5m'})
  const operator = () => 'Bearer ' + app.jwt.sign({sub:'operator',clusterId:'chakan',role:'INDUSTRIAL_PARK_OPERATOR'},{expiresIn:'5m'})
  const hr = () => 'Bearer ' + app.jwt.sign({sub:'hr',clusterId:'chakan',factoryId:'bharat',role:'FACTORY_HR_ADMIN'},{expiresIn:'5m'})
  const post = (url:string,authorization:string,payload:object={}) => app.inject({method:'POST',url,headers:{authorization},payload})
  const base = '/api/v1/trips/' + alpha
  beforeAll(async () => {
    app = await buildApp(db,{
      DATABASE_URL:dbUrl!, JWT_SECRET:'test-environment-only-jwt-secret-11111', TOTP_SECRET:secret,
      CORS_ORIGINS:'http://localhost:3000',DEMO_ENABLED:'false',PORT:4000,
      REDIS_URL:process.env.REDIS_URL,
    })
    const corridor = await db.routeCorridor.create({data:{clusterId:'chakan',waypoints:[]}})
    const time = new Date(+now - 5000)
    const arrival = new Date(+now + 20*60000)
    for (const id of [alpha,beta]) {
      await db.trip.create({data:{
        id,clusterId:'chakan',corridorId:corridor.id,vehicleId:'vehicle-01',shiftType:'NIGHT_2200',serviceDate:date,
        scheduledDeparture:time,scheduledArrival:arrival,isReturn:id===beta,requiresSecurityEscort:id===alpha,
        bookings:{create:['worker-001','worker-004'].map(workerId=>({workerId,pickupStopId:'hub-1',dropGateId:'bharat-gate'}))},
      }})
    }
  })
  afterAll(async () => {
    if(app) await app.close()
    await db.$disconnect()
  })
  it('clusters the scoped Chakan shifts and creates capacity-bounded pooled routes',async()=>{
    const query=clusterWorkersIntoVirtualStops({clusterId:'chakan',shiftType:'NIGHT_2200'})
    const found=await db.$queryRawUnsafe<Array<{workerId:string;stopId:string}>>(query.text,...query.values)
    expect(found).toHaveLength(35)
    expect(found.every(row=>row.stopId.startsWith('hub-'))).toBe(true)
    const date=localDate(new Date(Date.now()+7*86400000))
    const run=await post('/api/v1/clusters/chakan/optimize-trips',operator(),{shiftType:'NIGHT_2200',serviceDate:date})
    expect(run.statusCode).toBe(200)
    const result=run.json<{trips:Array<{workerIds:string[];occupancy:number}>}>()
    expect(result.trips.length).toBeGreaterThan(0)
    expect(result.trips.every(trip=>trip.occupancy<=1)).toBe(true)
    expect(result.trips.some(trip=>trip.occupancy>.8)).toBe(true)
    const ids=result.trips.flatMap(trip=>trip.workerIds)
    expect(new Set(ids).size).toBe(ids.length)
    const roster=await db.worker.findMany({where:{id:{in:result.trips[0].workerIds}},select:{factoryId:true}})
    expect(new Set(roster.map(worker=>worker.factoryId)).size).toBeGreaterThan(1)
  })
  it('enforces escort and safe drop, dedupes offline scans, releases absent return seats and posts balanced verified payouts',async()=>{
    const worker=await db.worker.findUniqueOrThrow({where:{id:'worker-001'}})
    const scannedAt=new Date().toISOString()
    const event={scanId:randomUUID(),scannedAt,token:createBadge(secret,worker,alpha,Math.floor(Date.parse(scannedAt)/slotMillis))}
    const unescorted=await post(base+'/sync-offline-boardings',driver(),{events:[event]})
    expect(unescorted.json().results[0].statusCode).toBe(409)
    expect((await post(base+'/escort',driver())).statusCode).toBe(403)
    expect((await post(base+'/escort',operator())).statusCode).toBe(200)
    const pair=await post(base+'/sync-offline-boardings',driver(),{events:[event,event]})
    expect(pair.json().results.map((item:{duplicate:boolean})=>item.duplicate)).toEqual([false,true])
    expect(await db.boardingScan.count({where:{id:event.scanId}})).toBe(1)
    expect((await post(base+'/complete',driver())).statusCode).toBe(409)
    expect((await post(base+'/safe-drop',driver(),{workerId:worker.id})).statusCode).toBe(200)
    await db.trip.update({where:{id:alpha},data:{actualDistanceMeters:10000}})
    const records=[{employeeCode:'EMP0001',punchedAt:now.toISOString(),present:true},{employeeCode:'EMP0004',punchedAt:now.toISOString(),present:false}]
    const integration='/api/v1/integrations/biometric-attendance'
    expect((await post(integration,hr(),{factoryId:'sahyadri',records})).statusCode).toBe(404)
    const first=await post(integration,hr(),{factoryId:'bharat',records})
    expect(first.statusCode).toBe(200)
    expect(first.json().released).toBeGreaterThanOrEqual(1)
    expect(first.json().payouts).toBe(0)
    expect((await post(base+'/complete',driver())).statusCode).toBe(200)
    expect((await post(integration,hr(),{factoryId:'bharat',records})).json().payouts).toBe(0)
    const entries=await db.ledgerEntry.findMany({where:{booking:{tripId:alpha,workerId:worker.id}}})
    expect(entries).toHaveLength(3)
    expect(entries.reduce((sum,entry)=>sum+entry.amountPaise,0)).toBe(0)
    const absent=await db.bookingAndBoardingLog.findUniqueOrThrow({where:{tripId_workerId:{tripId:beta,workerId:'worker-004'}}})
    expect(absent).toMatchObject({status:'CANCELLED',attendanceVerified:false})
  })
})
