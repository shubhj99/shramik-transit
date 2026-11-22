import { Queue, QueueEvents, Worker, type ConnectionOptions } from 'bullmq'
import type { PrismaClient } from '@prisma/client'
import { HttpProblem } from './auth'
import { reconcileAttendance, type AttendanceRecord } from './operations'

type JobData = {factoryId: string; records: AttendanceRecord[]}
type Result = Awaited<ReturnType<typeof reconcileAttendance>>

export function attendanceQueue(db: PrismaClient, url: string, onError: (error: Error) => void) {
  const address = new URL(url)
  if (!['redis:', 'rediss:'].includes(address.protocol)) throw new Error('REDIS_URL must use redis or rediss')
  const connection: ConnectionOptions = {
    host: address.hostname, port: Number(address.port || 6379),
    connectTimeout: 5000,
    username: address.username ? decodeURIComponent(address.username) : undefined,
    password: address.password ? decodeURIComponent(address.password) : undefined,
    db: Number(address.pathname.slice(1) || 0),
    ...(address.protocol === 'rediss:' ? {tls:{}} : {}),
  }
  const name = 'shramik-attendance'
  const queue = new Queue<JobData, Result, 'reconcile'>(name, {connection: {...connection, commandTimeout: 5000, maxRetriesPerRequest: 1, enableOfflineQueue: false}})
  const events = new QueueEvents(name, {connection})
  const worker = new Worker<JobData, Result, 'reconcile'>(name, job => reconcileAttendance(db, job.data.factoryId, job.data.records), {connection, concurrency: 2})
  queue.on('error', onError)
  events.on('error', onError)
  worker.on('error', onError)
  return {
    async reconcile(factoryId: string, records: AttendanceRecord[]) {
      const data = {factoryId, records}
      let timeout: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([queue.waitUntilReady(), new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => reject(new Error('Redis connection timeout')), 5000)
        })])
        const job = await queue.add('reconcile', data, {
          attempts: 3, backoff: {type:'exponential',delay:1000,jitter:.3},
          removeOnComplete: {age:300,count:500}, removeOnFail: {age:86400,count:1000},
        })
        return await job.waitUntilFinished(events, 15000)
      } catch { throw new HttpProblem(503, 'Attendance processing unavailable or pending. Retry the same records.') }
      finally { clearTimeout(timeout) }
    },
    async close() { await worker.close(); await events.close(); await queue.close() },
  }
}
