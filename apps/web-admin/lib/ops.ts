import type { TelemetryEvent } from '@shramik/shared-types'
export type Point = {id: string; name?: string; lat: number; lng: number}
export type Trip = {
  id: string; shiftType: string; status: string; scheduledDeparture: string; requiresSecurityEscort: boolean; escortVerifiedAt: string | null;
  lastLat: number | null; lastLng: number | null; kgCo2Tailpipe: number; actualDistanceMeters: number;
  vehicle: {registration: string; seatCapacity: number; isEv: boolean}; corridor: {waypoints: Point[]} | null;
  incidents?: Array<{id: string; type: string}>; _count: {bookings: number};
}
export type Overview = {cluster: {name: string; factories: Array<{id: string; name: string}>}; trips: Trip[]; stops: Point[]; gates: Point[];
  ledger: Array<{account: string; _sum: {amountPaise: number | null}}>; counts: Array<{attendanceVerified: boolean; _count: number}>; nextCursor: string | null}
export type Live = Record<string, TelemetryEvent>
export const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'
export async function request<T>(path: string, token: string, options?: RequestInit): Promise<T> {
  const response = await fetch(api + path, {...options, headers: {...options?.headers, ...(options?.body ? {'Content-Type': 'application/json'} : {}), ...(token ? {Authorization: 'Bearer ' + token} : {})}})
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.message ?? 'Request failed (' + response.status + ')')
  return json as T
}
export function today() {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format()
}
