import { z } from 'zod'

export const Role = z.enum(['SUPER_ADMIN', 'INDUSTRIAL_PARK_OPERATOR', 'FACTORY_HR_ADMIN', 'FLEET_VENDOR', 'DRIVER', 'WORKER'])
export type Role = z.infer<typeof Role>
export const ShiftType = z.enum(['MORNING_0600', 'AFTERNOON_1400', 'NIGHT_2200'])
export type ShiftType = z.infer<typeof ShiftType>
export const shiftHour: Record<ShiftType, number> = { MORNING_0600: 6, AFTERNOON_1400: 14, NIGHT_2200: 22 }
export const VehicleType = z.enum(['E_RICKSHAW', 'TEMPO_TRAVELLER', 'MINI_BUS', 'EV_VAN'])
export const vehicleSpecs = {
  E_RICKSHAW: { seats: 3, kgCo2PerKm: 0 },
  TEMPO_TRAVELLER: { seats: 13, kgCo2PerKm: 0.29 },
  MINI_BUS: { seats: 22, kgCo2PerKm: 0.45 },
  EV_VAN: { seats: 7, kgCo2PerKm: 0 },
} satisfies Record<z.infer<typeof VehicleType>, { seats: number; kgCo2PerKm: number }>
export const BoardingStatus = z.enum(['SCHEDULED', 'BOARDED', 'NO_SHOW', 'DROPPED', 'CANCELLED'])
export const BoardingMethod = z.enum(['QR_SCAN', 'DRIVER_TAP', 'GEOFENCE'])
export const Language = z.enum(['en', 'hi', 'mr', 'ta'])
export const Gender = z.enum(['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED'])
export type Gender = z.infer<typeof Gender>
export const coordinateSchema = z.object({lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180)})
export type Coordinate = z.infer<typeof coordinateSchema>
export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
export const instantSchema = z.string().datetime({offset: true})
export const qrPayloadSchema = z.object({workerId: idSchema, tripId: idSchema, slot: z.number().int().nonnegative(), code: z.string().regex(/^\d{6}$/), signature: z.string().regex(/^[a-f0-9]{64}$/)})
export const boardingEvent = z.object({scanId: z.string().uuid(), scannedAt: instantSchema}).and(z.union([
  z.object({token: z.string().max(1024)}),
  z.object({workerId: idSchema}),
]))
export const telemetryPingSchema = coordinateSchema.extend({at: instantSchema, accuracyMeters: z.number().finite().min(0).max(100)})
export type TelemetryPing = z.infer<typeof telemetryPingSchema>
export type TelemetryEvent = TelemetryPing & {tripId: string; distanceKm: number; etaMinutes: number; deviation: boolean}
export const financialScenarioSchema = z.object({
  clusters: z.number().int().min(1).max(500),
  factoriesPerCluster: z.number().int().min(1).max(100),
  workersPerFactory: z.number().int().min(1).max(20000),
  saasFee: z.number().min(0).max(10000),
  takeRate: z.number().min(0).max(1),
  occupancy: z.number().min(0.1).max(1),
  evMix: z.number().min(0).max(1),
  wacc: z.number().min(0.06).max(0.6),
  exitMultiple: z.number().min(1).max(30),
})
export type FinancialScenario = z.infer<typeof financialScenarioSchema>
