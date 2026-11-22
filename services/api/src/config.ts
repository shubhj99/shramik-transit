import { config } from 'dotenv'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) })

const values = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(32),
  TOTP_SECRET: z.string().min(32),
  DEMO_ENABLED: z.enum(['true', 'false']).default('false'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:5173,http://localhost:5174'),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().regex(/^\d+$/).optional(),
  WHATSAPP_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).optional(),
  PORT: z.coerce.number().int().positive().default(4000),
})
export type Config = z.infer<typeof values>
export const readConfig = () => values.parse(process.env)
