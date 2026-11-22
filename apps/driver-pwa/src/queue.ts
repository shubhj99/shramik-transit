import { openDB, type DBSchema } from 'idb'
export type Scan = {scanId: string; scannedAt: string} & ({token: string} | {workerId: string})
export type Queued = Scan & {tripId: string; owner: string; error?: string}
interface DriverDb extends DBSchema {
  scans: {key: string; value: Queued; indexes: {owner: string}}
}
const database = () => openDB<DriverDb>('shramik-driver', 1, {upgrade(db) {
  db.createObjectStore('scans',{keyPath:'scanId'}).createIndex('owner','owner')
}})
export async function enqueue(event: Queued) {
  const db = await database()
  try {await db.put('scans', event)} finally {db.close()}
}
export async function queued(owner: string) {
  const db = await database()
  try {return await db.getAllFromIndex('scans','owner',owner)} finally {db.close()}
}
export async function remove(scanIds: string[]) {
  const db = await database()
  try {
    const transaction = db.transaction('scans','readwrite')
    await Promise.all([...scanIds.map(scanId => transaction.store.delete(scanId)),transaction.done])
  } finally {db.close()}
}
export function subject(token: string) {
  try {
    const payload = token.split('.')[1].replaceAll('-','+').replaceAll('_','/')
    const claims = JSON.parse(atob(payload)) as {sub?: string; role?: string; clusterId?: string}
    return claims.role === 'DRIVER' && claims.sub && claims.clusterId ? claims.clusterId + ':' + claims.sub : ''
  } catch {return ''}
}
