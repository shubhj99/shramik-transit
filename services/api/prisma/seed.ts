import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { ShiftType, shiftHour, vehicleSpecs } from '@shramik/shared-types'
import { localDate, localMidnight } from '../src/operations'
import '../src/config'

const db = new PrismaClient()
const clusterId = 'chakan'
const hubs = [
  ['Bhosari Chowk', 'भोसरी चौक', 18.6265, 73.8506], ['Moshi Phata', 'मोशी फाटा', 18.6765, 73.8482],
  ['Talegaon Station Road', 'तळेगाव स्टेशन रोड', 18.7343, 73.6862], ['Alandi Phata', 'आळंदी फाटा', 18.7397, 73.8620],
  ['Chimbli Gaon', 'चिंबळी गाव', 18.6972, 73.8661], ['Chakan Market', 'चाकण बाजार', 18.7588, 73.8631],
  ['Mahalunge Ingale', 'म्हाळुंगे इंगळे', 18.7614, 73.8028], ['Nanekarwadi', 'नाणेकरवाडी', 18.7400, 73.8809],
] as const
const factories = [
  ['bharat', 'Bharat Auto Components Ltd', 100, 0, 18.7740, 73.8180],
  ['sahyadri', 'Sahyadri Precision Tools', 80, 0, 18.7758, 73.8062],
  ['deccan', 'Deccan EV Assembly', 75, 1000, 18.7800, 73.8178],
] as const
const vendors = ['Sahyadri Shuttle Services', 'Trident Industrial Mobility', 'Pune Electric Fleet']
const names = ['Asha', 'Meera', 'Kavita', 'Priya', 'Sunita', 'Rani', 'Anita', 'Lata']
const surnames = ['Jadhav', 'Pawar', 'Shinde', 'Patil', 'Gaikwad', 'Jagtap', 'More', 'Bhosale']
const fixturePhone = (number: number) => '+000000' + String(number).padStart(6, '0')

async function seed() {
  await db.industrialCluster.upsert({where: {id: clusterId}, update: {}, create: {id: clusterId, name: 'Chakan MIDC Phase II, Pune'}})
  await db.$executeRaw`UPDATE "IndustrialCluster" SET boundary = ST_GeomFromText('POLYGON((73.77 18.73,73.90 18.73,73.90 18.81,73.77 18.81,73.77 18.73))',4326) WHERE id = ${clusterId}`
  for (const [i, [name, local, lat, lng]] of hubs.entries()) {
    const id = 'hub-' + (i + 1)
    await db.virtualStop.upsert({where: {id}, update: {}, create: {id, clusterId, name, vernacularNames: {en: name, hi: local, mr: local, ta: name}}})
    await db.$executeRaw`UPDATE "VirtualStop" SET location = ST_SetSRID(ST_MakePoint(${lng}, ${lat}),4326)::geography WHERE id = ${id}`
  }
  for (const [id, name, employerSubsidyPercent, minimumCopayPaise, lat, lng] of factories) {
    await db.factory.upsert({where: {id}, update: {}, create: {id, clusterId, name, employerSubsidyPercent, minimumCopayPaise, maxSubsidyCapInr: 100}})
    const gate = id + '-gate'
    await db.factoryGate.upsert({where: {id: gate}, update: {}, create: {id: gate, factoryId: id, name: 'Main Gate'}})
    await db.$executeRaw`UPDATE "FactoryGate" SET location = ST_SetSRID(ST_MakePoint(${lng}, ${lat}),4326)::geography WHERE id = ${gate}`
    for (const shift of ShiftType.options) {
      const shiftId = id + '-' + shift
      await db.shift.upsert({where: {id: shiftId}, update: {}, create: {id: shiftId, factoryId: id, type: shift, localMinute: shiftHour[shift] * 60}})
    }
  }
  for (let i = 0; i < 150; i++) {
    const id = 'worker-' + String(i + 1).padStart(3, '0')
    const factoryId = factories[i % 3][0]
    const shift = i < 35 ? 'NIGHT_2200' : i % 2 ? 'MORNING_0600' : 'AFTERNOON_1400'
    const hub = i % hubs.length
    await db.worker.upsert({where: {id}, update: {}, create: {
      id, factoryId, employeeCode: 'EMP' + String(i + 1).padStart(4, '0'), name: (i < 35 ? names[i % 8] : ['Rahul', 'Ganesh', 'Ravi', 'Sanjay'][i % 4]) + ' ' + surnames[Math.floor(i / 3) % 8],
      gender: i < 35 ? 'FEMALE' : 'MALE', assignedShiftId: factoryId + '-' + shift, pickupStopId: 'hub-' + (hub + 1),
      phone: fixturePhone(i + 1), contractorName: i % 2 === 0 ? 'Om Sai Manpower' : 'Shivneri Industrial Services',
      preferredLanguage: ['en', 'mr', 'hi', 'ta'][i % 4], qrBadgeToken: randomUUID(), walletBalanceInr: 0,
    }})
    const lat = hubs[hub][2] + (i % 5 - 2) * 0.0002
    const lng = hubs[hub][3] + (i % 7 - 3) * 0.0002
    await db.$executeRaw`UPDATE "Worker" SET "homeLocation" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}),4326)::geography WHERE id = ${id}`
  }
  for (const [i, name] of vendors.entries()) {
    const id = 'vendor-' + (i + 1)
    await db.fleetVendor.upsert({where: {id}, update: {}, create: {id, clusterId, name, ratePaisePerKm: [2400, 3200, 2800][i]}})
  }
  for (let i = 0; i < 12; i++) {
    const number = String(i + 1).padStart(2, '0')
    const type = (['TEMPO_TRAVELLER', 'EV_VAN', 'E_RICKSHAW', 'TEMPO_TRAVELLER'] as const)[i % 4]
    const vendorId = 'vendor-' + (i % 3 + 1)
    const id = 'vehicle-' + number
    await db.vehicle.upsert({where: {id}, update: {}, create: {id, vendorId, registration: 'MH14 DEMO ' + number, type, seatCapacity: vehicleSpecs[type].seats, isEv: type !== 'TEMPO_TRAVELLER'}})
    await db.driver.upsert({where: {id: 'driver-' + number}, update: {}, create: {
      id: 'driver-' + number, vehicleId: id, vendorId, name: ['Vishal', 'Sandeep', 'Nitin', 'Amol'][i % 4] + ' ' + surnames[i % 8],
      phone: fixturePhone(1000 + i), licenseNumber: 'SYNTHETIC-MH-' + number, licenseExpiry: new Date(Date.now() + 5 * 365 * 86400000), kycVerified: true, bgCheckVerified: true,
    }})
  }

  for (const offset of [-1, 0]) {
    const date = localDate(new Date(Date.now() + offset * 86400000))
    for (const isReturn of [false, true]) {
      const id = 'seed-' + date + (isReturn ? '-return' : '-out')
      const selected = await db.worker.findMany({where: {id: {in: Array.from({length: 12}, (_, i) => 'worker-' + String(i + 1).padStart(3, '0'))}}, orderBy: {id: 'asc'}})
      const pickup = hubs[0]
      const drop = factories[0]
      const points = [{id: 'hub-1', lat: pickup[2], lng: pickup[3]}, {id: 'bharat-gate', lat: drop[4], lng: drop[5]}]
      if (isReturn) points.reverse()
      await db.routeCorridor.upsert({where: {id}, update: {}, create: {id, clusterId, waypoints: points}})
      const wkt = 'SRID=4326;LINESTRING(' + points.map(point => point.lng + ' ' + point.lat).join(',') + ')'
      await db.$executeRaw`UPDATE "RouteCorridor" SET "plannedPath" = ST_GeogFromText(${wkt}) WHERE id = ${id}`
      const departure = isReturn ? new Date(localMidnight(date) + 29.5 * 3600000) : offset === 0 ? new Date(Date.now() + 30 * 60000) : new Date(localMidnight(date) + 21 * 3600000)
      const arrival = new Date(+departure + 45 * 60000)
      const completed = offset < 0 && !isReturn
      await db.trip.upsert({where: {id}, update: {}, create: {
        id, clusterId, corridorId: id, vehicleId: 'vehicle-01', shiftType: 'NIGHT_2200', serviceDate: date,
        scheduledDeparture: departure, scheduledArrival: arrival, isReturn, status: completed ? 'COMPLETED' : 'SCHEDULED',
        requiresSecurityEscort: true, actualDistanceMeters: completed ? 18000 : 0, completedAt: completed ? arrival : null,
        escortVerifiedAt: completed ? departure : null,
        bookings: {create: selected.map(worker => ({workerId: worker.id, pickupStopId: worker.pickupStopId, dropGateId: worker.factoryId + '-gate',
          status: completed ? 'DROPPED' : 'SCHEDULED', boardedAt: completed ? departure : null, safeDropAt: completed ? arrival : null,
          boardingMethod: completed ? 'QR_SCAN' : null,
        }))},
      }})
    }
  }
  console.log('Seeded Chakan demo: 3 factories, 8 hubs, 150 synthetic workers, 3 vendors and 12 vehicles.')
}
try { await seed() } finally { await db.$disconnect() }
