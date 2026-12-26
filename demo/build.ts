/** Writes `site`, the demo that GitHub Pages serves. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { sample } from './sample.ts'

/** The npm package of PDF.js has no viewer page, only the release on GitHub does. */
const PDFJS = {
  version: '6.5.438',
  sha256: 'fcbe9ba21d9911843e3502adc178a7f549a524a4055f887bedc942e5490c6ba1',
}

const root = new URL('../', import.meta.url)
const site = new URL('site/', root)
const path = (url: URL) => fileURLToPath(url)
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

async function pdfjsArchive(): Promise<URL> {
  const name = `pdfjs-${PDFJS.version}-dist.zip`
  const file = new URL(`out/${name}`, root)
  const kept = await readFile(file).catch(() => null)
  if (kept && sha256(kept) === PDFJS.sha256) return file
  const response = await fetch(`https://github.com/mozilla/pdf.js/releases/download/v${PDFJS.version}/${name}`)
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  const data = new Uint8Array(await response.arrayBuffer())
  if (sha256(data) !== PDFJS.sha256) throw new Error(`${name} does not have the expected checksum`)
  await mkdir(new URL('out/', root), { recursive: true })
  await writeFile(file, data)
  return file
}

const archive = await pdfjsArchive()
await rm(site, { recursive: true, force: true })
await mkdir(new URL('fonts/', site), { recursive: true })
execFileSync('unzip', ['-q', path(archive), '-d', path(new URL('pdfjs/', site)), '-x', '*.map', '*.pdf'])

await build({
  entryPoints: [path(new URL('demo/demo.ts', root))],
  outdir: path(site),
  bundle: true,
  format: 'esm',
  minify: true,
  splitting: true,
  platform: 'browser',
})
for (const file of ['index.html', 'notices.txt']) await cp(new URL(`demo/${file}`, root), new URL(file, site))
await cp(new URL('test/fonts/', root), new URL('fonts/', site), {
  recursive: true,
  filter: (source) => !source.endsWith('.woff2'),
})
await writeFile(new URL('sample.docx', site), sample())
