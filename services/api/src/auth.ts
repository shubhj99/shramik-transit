import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { idSchema, Role, qrPayloadSchema } from '@shramik/shared-types'
import type { Prisma } from '@prisma/client'

export const claimsSchema = z.object({sub: idSchema, role: Role, clusterId: idSchema.optional(), factoryId: idSchema.optional()}).superRefine((claims, context) => {
  if (claims.role !== 'SUPER_ADMIN' && !claims.clusterId) context.addIssue({code: 'custom', message: 'Cluster scope required'})
  if (['WORKER', 'FACTORY_HR_ADMIN'].includes(claims.role) && !claims.factoryId) context.addIssue({code: 'custom', message: 'Factory scope required'})
})
export type Claims = z.infer<typeof claimsSchema>

export function tripScope(claims: Claims): Prisma.TripWhereInput {
  switch (claims.role) {
    case 'SUPER_ADMIN': return {}
    case 'FACTORY_HR_ADMIN': return {clusterId: claims.clusterId, bookings: {some: {worker: {factoryId: claims.factoryId}}}}
    case 'FLEET_VENDOR': return {clusterId: claims.clusterId, vehicle: {vendorId: claims.sub}}
    case 'DRIVER': return {clusterId: claims.clusterId, vehicle: {driver: {is: {id: claims.sub}}}}
    case 'WORKER': return {clusterId: claims.clusterId, bookings: {some: {workerId: claims.sub, worker: {factoryId: claims.factoryId}}}}
    default: return {clusterId: claims.clusterId}
  }
}

export const slotMillis = 30_000
const hmac = (secret: string, message: string) => createHmac('sha256', secret).update(message).digest()
export function constantEquals(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}
export function createBadge(secret: string, worker: {id: string; qrBadgeToken: string}, tripId: string, slot: number) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(slot))
  const digest = createHmac('sha256', hmac(secret, worker.qrBadgeToken)).update(counter).digest()
  const code = ((digest.readUInt32BE(digest.at(-1)! & 15) & 0x7fffffff) % 1000000).toString().padStart(6, '0')
  const signature = hmac(secret, JSON.stringify([worker.id, tripId, slot, code])).toString('hex')
  return Buffer.from(JSON.stringify({workerId: worker.id, tripId, slot, code, signature})).toString('base64url')
}
export function parseBadge(token: string) {
  try { return qrPayloadSchema.parse(JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))) }
  catch { throw new HttpProblem(422, 'Invalid boarding pass') }
}
export class HttpProblem extends Error {
  constructor(public statusCode: number, message: string) { super(message) }
}
