import type { Coordinate, Gender, ShiftType } from '@shramik/shared-types'

export type Waypoint = Coordinate & { id: string }
export type RoutingWorker = { id: string; clusterId: string; factoryId: string; shiftStart: string; pickup: Waypoint; gate: Waypoint; gender: Gender }
export type RoutingVehicle = { id: string; clusterId: string; seatCapacity: number; availableFrom?: string; availableUntil?: string }

export function distanceKm(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180
  const lat = Math.sin((b.lat - a.lat) * rad / 2) ** 2
  const lng = Math.sin((b.lng - a.lng) * rad / 2) ** 2
  const chord = lat + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * lng
  return 12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, chord))))
}

export function enforceNightShiftSafety(input: {
  departure: string
  passengers: Array<{ id: string; gender: Gender; safeDropAt?: string | null }>
  escortVerifiedAt?: string | null
}) {
  const instant = Date.parse(input.departure)
  if (!Number.isFinite(instant)) throw new RangeError('Invalid departure time')
  const hour = Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23'}).format(instant))
  const protectedPassengers = hour >= 20 || hour < 6 ? input.passengers.filter(passenger => passenger.gender === 'FEMALE') : []
  const missingSafeDropIds = protectedPassengers.filter(passenger => !passenger.safeDropAt || !Number.isFinite(Date.parse(passenger.safeDropAt))).map(passenger => passenger.id)
  return {
    requiresSecurityEscort: protectedPassengers.length > 0,
    canComplete: protectedPassengers.length === 0 || (Boolean(input.escortVerifiedAt && Number.isFinite(Date.parse(input.escortVerifiedAt))) && missingSafeDropIds.length === 0),
    missingSafeDropIds,
  }
}

export function clusterWorkersIntoVirtualStops({clusterId, shiftType, factoryId}: {clusterId: string; shiftType: ShiftType; factoryId?: string}) {
  return {
    text: `
      WITH homes AS (
        SELECT w.id, w."pickupStopId", w."homeLocation",
          ST_ClusterDBSCAN(w."homeLocation"::geometry, eps => 0.0045, minpoints => 4)
            OVER (PARTITION BY f."clusterId", s.type ORDER BY w.id) AS bucket
        FROM "Worker" w
        JOIN "Factory" f ON f.id = w."factoryId"
        JOIN "Shift" s ON s.id = w."assignedShiftId" AND s."factoryId" = f.id
        WHERE f."clusterId" = $1 AND s.type::text = $2
          AND ($3::text IS NULL OR f.id = $3)
      ), centroids AS (
        SELECT bucket, ST_Centroid(ST_Collect("homeLocation"::geometry))::geography AS point
        FROM homes WHERE bucket IS NOT NULL GROUP BY bucket
      ), hubs AS (
        SELECT c.bucket, h.id
        FROM centroids c
        CROSS JOIN LATERAL (
          SELECT v.id FROM "VirtualStop" v WHERE v."clusterId" = $1
          ORDER BY ST_Distance(v.location, c.point), v.id LIMIT 1
        ) h
      )
      SELECT homes.id AS "workerId", COALESCE(hubs.id, homes."pickupStopId") AS "stopId"
      FROM homes LEFT JOIN hubs USING (bucket) ORDER BY homes.id
    `,
    values: [clusterId, shiftType, factoryId ?? null] as const,
  }
}

function nearestOrder(points: Waypoint[], start: Waypoint) {
  const remaining = [...points]
  const ordered: Waypoint[] = []
  let last = start
  while (remaining.length) {
    remaining.sort((a, b) => distanceKm(last, a) - distanceKm(last, b) || a.id.localeCompare(b.id))
    last = remaining.shift()!
    ordered.push(last)
  }
  return ordered
}

function assess(workers: RoutingWorker[], speedKph: number, maxDetourMinutes: number) {
  const stops = [...new Map(workers.map(worker => [worker.pickup.id, worker.pickup])).values()]
  const gates = [...new Map(workers.map(worker => [worker.gate.id, worker.gate])).values()]
  const deadline = Math.min(...workers.map(worker => Date.parse(worker.shiftStart)))
  const candidates = stops.map(start => {
    const pickups = nearestOrder(stops.filter(stop => stop.id !== start.id), start)
    const waypoints = [start, ...pickups, ...nearestOrder(gates, pickups.at(-1) ?? start)]
    const elapsed = [0]
    for (let i = 1; i < waypoints.length; i++) elapsed.push(elapsed[i - 1] + distanceKm(waypoints[i - 1], waypoints[i]))
    const km = elapsed.at(-1)!
    const departure = deadline - Math.ceil(km * 3600000 / speedKph)
    const feasible = workers.every(worker => {
      const pickup = waypoints.findIndex(point => point.id === worker.pickup.id)
      const drop = waypoints.findIndex((point, i) => i >= stops.length && point.id === worker.gate.id)
      const detour = elapsed[drop] - elapsed[pickup] - distanceKm(worker.pickup, worker.gate)
      return detour * 60 / speedKph <= maxDetourMinutes
    })
    return {waypoints, km, departure, deadline, feasible}
  })
  return candidates.filter(candidate => candidate.feasible).sort((a, b) => a.km - b.km)[0]
}

export function generateShiftTrips(input: {workers: RoutingWorker[]; vehicles: RoutingVehicle[]; maxDetourMinutes?: number; speedKph?: number}) {
  const {speedKph = 25, maxDetourMinutes = 15} = input
  if (!Number.isFinite(speedKph) || speedKph <= 0 || !Number.isFinite(maxDetourMinutes) || maxDetourMinutes < 0) throw new RangeError('Invalid routing assumptions')
  const remaining = new Map([...input.workers].sort((a, b) => Date.parse(a.shiftStart) - Date.parse(b.shiftStart) || a.id.localeCompare(b.id)).map(worker => {
    if (!Number.isFinite(Date.parse(worker.shiftStart))) throw new RangeError('Invalid shift time')
    return [worker.id, worker]
  }))
  const trips = []
  const visitedVehicles = new Set<string>()
  const vehicles = [...input.vehicles].sort((a, b) => b.seatCapacity - a.seatCapacity || a.id.localeCompare(b.id))
  for (const vehicle of vehicles) {
    if (visitedVehicles.has(vehicle.id) || !Number.isInteger(vehicle.seatCapacity) || vehicle.seatCapacity < 1) continue
    visitedVehicles.add(vehicle.id)
    const local = [...remaining.values()].filter(worker => worker.clusterId === vehicle.clusterId)
    let best: { riders: RoutingWorker[]; route: NonNullable<ReturnType<typeof assess>> } | undefined
    for (const anchor of local) {
      const riders = [anchor]
      const available = (route?: ReturnType<typeof assess>): route is NonNullable<ReturnType<typeof assess>> =>
        Boolean(route && route.departure >= (vehicle.availableFrom ? Date.parse(vehicle.availableFrom) : -Infinity) && route.deadline <= (vehicle.availableUntil ? Date.parse(vehicle.availableUntil) : Infinity))
      let route = assess(riders, speedKph, maxDetourMinutes)
      if (!available(route)) continue
      const window = local.filter(worker => worker.id !== anchor.id && Date.parse(worker.shiftStart) >= Date.parse(anchor.shiftStart) && Date.parse(worker.shiftStart) - Date.parse(anchor.shiftStart) <= 30 * 60000)
      window.sort((a, b) => distanceKm(anchor.pickup, a.pickup) - distanceKm(anchor.pickup, b.pickup) || a.id.localeCompare(b.id))
      for (const worker of window) {
        if (riders.length >= vehicle.seatCapacity) break
        const next = assess([...riders, worker], speedKph, maxDetourMinutes)
        if (!available(next)) continue
        riders.push(worker)
        route = next
      }
      if (!best || riders.length > best.riders.length || (riders.length === best.riders.length && route.km < best.route.km)) best = {riders, route}
      if (riders.length === vehicle.seatCapacity) break
    }
    if (!best) continue
    const departure = new Date(best.route.departure).toISOString()
    for (const worker of best.riders) remaining.delete(worker.id)
    trips.push({
      vehicleId: vehicle.id, clusterId: vehicle.clusterId, workerIds: best.riders.map(worker => worker.id),
      waypoints: best.route.waypoints, occupancy: best.riders.length / vehicle.seatCapacity,
      estimatedDistanceKm: best.route.km, departure, arrival: new Date(best.route.deadline).toISOString(),
      requiresSecurityEscort: enforceNightShiftSafety({departure, passengers: best.riders}).requiresSecurityEscort,
    })
  }
  return {trips, unassignedWorkerIds: [...remaining.keys()]}
}
