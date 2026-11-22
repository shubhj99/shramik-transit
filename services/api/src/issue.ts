import Fastify from 'fastify'
import jwt from '@fastify/jwt'
import { claimsSchema } from './auth'
import { readConfig } from './config'

const app = Fastify()
await app.register(jwt, {secret: readConfig().JWT_SECRET})
const claims = claimsSchema.parse(JSON.parse(process.argv[2] ?? '{}'))
console.log(app.jwt.sign(claims, {expiresIn: '30m'}))
await app.close()
