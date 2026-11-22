import { describe, expect, it } from 'vitest'
import { claimsSchema, constantEquals, createBadge, parseBadge, tripScope } from '../src/auth'
import { matchesAttendanceWindow, subsidySplit } from '../src/operations'

describe('authentication and accounts', () => {
  it('binds rotating credentials to both worker and trip', () => {
    const worker={id:'worker-1',qrBadgeToken:'worker-secret'}
    const original=createBadge('test-secret',worker,'trip-1',42)
    expect(parseBadge(original)).toMatchObject({workerId:worker.id,tripId:'trip-1',slot:42})
    expect(constantEquals(original,createBadge('test-secret',worker,'trip-1',42))).toBe(true)
    expect(constantEquals(original,createBadge('test-secret',worker,'trip-2',42))).toBe(false)
    expect(constantEquals(original,createBadge('test-secret',worker,'trip-1',43))).toBe(false)
  })
  it('requires tenant scope and attaches ownership to trip queries', () => {
    expect(claimsSchema.safeParse({sub:'worker-1',role:'WORKER',clusterId:'chakan'}).success).toBe(false)
    expect(tripScope(claimsSchema.parse({sub:'driver-1',role:'DRIVER',clusterId:'chakan'}))).toEqual({clusterId:'chakan',vehicle:{driver:{is:{id:'driver-1'}}}})
  })
  it('uses integer paise and treats co-pay as a floor within total fare', () => {
    expect(subsidySplit(2151,{employerSubsidyPercent:75,capPaise:5000,minimumCopayPaise:1000})).toEqual({employerSubsidyPaise:1151,workerCopayPaise:1000})
    expect(subsidySplit(250,{employerSubsidyPercent:100,capPaise:5000,minimumCopayPaise:1000})).toEqual({employerSubsidyPaise:0,workerCopayPaise:250})
  })
  it('accepts an overnight punch near the inbound shift and rejects an earlier shift punch', () => {
    const arrival = new Date('2026-11-22T22:00:00+05:30')
    expect(matchesAttendanceWindow('2026-11-23T00:25:00+05:30', arrival)).toBe(true)
    expect(matchesAttendanceWindow('2026-11-22T14:15:00+05:30', arrival)).toBe(false)
  })
})
