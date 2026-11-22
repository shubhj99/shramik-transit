import { describe, expect, it } from 'vitest'
import { distanceKm, enforceNightShiftSafety, generateShiftTrips, type RoutingWorker } from '../src/index'

const workers = Array.from({length: 12}, (_, index): RoutingWorker => ({
  id: 'w' + index, clusterId: 'chakan', factoryId: 'f' + index % 2, gender: index === 0 ? 'FEMALE' : 'MALE',
  shiftStart: '2026-11-22T22:00:00+05:30', pickup: {id: 's' + index % 2, lat: 18.725 + (index % 2)*.003, lng: 73.84},
  gate: {id: 'g' + index % 2, lat: 18.77, lng: 73.82 + (index % 2)*.003},
}))
const vehicle = {id:'tempo', clusterId:'chakan', seatCapacity:13}

describe('shift pooling', () => {
  it('pools two factories above 80% occupancy without overbooking and returns an input-order independent result', () => {
    const result = generateShiftTrips({workers, vehicles: [vehicle]})
    expect(result.trips).toHaveLength(1)
    expect(result.trips[0]).toMatchObject({occupancy:12/13,requiresSecurityEscort:true})
    expect(result.trips[0].waypoints.map(waypoint=>waypoint.id)).toEqual([expect.stringMatching(/^s/),expect.stringMatching(/^s/),expect.stringMatching(/^g/),expect.stringMatching(/^g/)])
    expect(generateShiftTrips({workers:[...workers].reverse(),vehicles:[vehicle]})).toEqual(result)
    const capped=generateShiftTrips({workers,vehicles:[{...vehicle,seatCapacity:3}]})
    expect(capped.trips[0].workerIds).toHaveLength(3)
    expect(capped.unassignedWorkerIds).toHaveLength(9)
  })
  it('keeps far-out hubs, incompatible shifts, and other tenants off the trip', () => {
    const anchor=workers[0]
    const distant={...workers[1],pickup:{id:'far',lat:19.5,lng:73.84}}
    const differentShift={...workers[2],shiftStart:'2026-11-22T23:00:00+05:30'}
    const differentCluster={...workers[3],clusterId:'other'}
    const result=generateShiftTrips({workers:[anchor,distant,differentShift,differentCluster],vehicles:[vehicle],maxDetourMinutes:15})
    expect(result.trips[0].workerIds).toHaveLength(1)
    expect(result.unassignedWorkerIds).toContain(differentCluster.id)
    expect(distanceKm(anchor.pickup,distant.pickup)).toBeGreaterThan(50)
    expect(generateShiftTrips({workers:[anchor],vehicles:[{...vehicle,availableFrom:'2026-11-22T22:00:00+05:30'}]}).trips).toHaveLength(0)
  })
  it('checks Kolkata boundary times and every protected passenger', () => {
    const departure='2026-11-22T14:30:00Z'
    const escortVerifiedAt='2026-11-22T14:20:00Z'
    const passengers = [{id:'a',gender:'FEMALE',safeDropAt:'2026-11-22T15:00:00Z'},{id:'b',gender:'FEMALE'}] as const
    expect(enforceNightShiftSafety({departure,escortVerifiedAt,passengers:[...passengers]})).toMatchObject({canComplete:false,missingSafeDropIds:['b']})
    expect(enforceNightShiftSafety({departure,passengers:[passengers[0]]}).canComplete).toBe(false)
    expect(enforceNightShiftSafety({departure,escortVerifiedAt,passengers:[passengers[0]]}).canComplete).toBe(true)
    expect(enforceNightShiftSafety({departure:'2026-11-23T00:30:00Z',passengers:[...passengers]}).canComplete).toBe(true)
  })
})
