/** Writes `dist`: one entry for Node and one for the browser. The WOFF2 decompressor is a file of its own, which a
 * browser loads only when it meets such a font. */
import { rm } from 'node:fs/promises'
import { build } from 'esbuild'

const options = { bundle: true, format: 'esm', minify: true, outdir: 'dist', absWorkingDir: import.meta.dirname } as const

await rm(new URL('dist', import.meta.url), { recursive: true, force: true })
await Promise.all([
  build({ ...options, entryPoints: ['src/node.ts', 'src/cli.ts'], platform: 'node' }),
  build({ ...options, entryPoints: ['src/browser.ts'], platform: 'browser', splitting: true, chunkNames: '[name]-[hash]' }),
])
