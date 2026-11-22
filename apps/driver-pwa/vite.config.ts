import { createHash } from 'node:crypto'
import { defineConfig } from 'vite'

export default defineConfig({
  envDir: '../..',
  plugins: [{
    name: 'driver-offline-assets',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(path => /\.(js|css)$/.test(path)).sort().map(path => '/' + path)
      const version = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 16)
      this.emitFile({
        type: 'asset',
        fileName: 'precache.js',
        source: 'self.SHRAMIK_PRECACHE = ' + JSON.stringify({assets,version}) + '\n',
      })
    },
  }],
})
