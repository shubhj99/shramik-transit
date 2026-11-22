import { PrismaClient } from '@prisma/client'
import { buildApp } from './app'
import { readConfig } from './config'

const config = readConfig()
const db = new PrismaClient()
const app = await buildApp(db, config)
app.addHook('onClose', () => db.$disconnect())
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close() })
await app.listen({host: '127.0.0.1', port: config.PORT})
