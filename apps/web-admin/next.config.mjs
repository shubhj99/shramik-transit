const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'
const ws = api.replace(/^http/, 'ws')
export default {
  transpilePackages: ['@shramik/shared-types'],
  poweredByHeader: false,
  async headers() {
    return [{source: '/:path*', headers: [
      {key: 'X-Content-Type-Options', value: 'nosniff'},
      {key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin'},
      {key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : "") + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self' " + api + " " + ws + "; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"},
    ]}]
  },
}
