/**
 * Times the build in Node. Run `npm run build` first.
 * Each round has its own process, so that every first render is a cold one.
 */
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import './documents.ts'

const DOCUMENTS = ['one-page', 'long-text', 'many-runs']
const ROUNDS = 5
const WARM_RENDERS = 30

type Measure = { startUp: number; first: number; warm: number; cpu: number; pages: number; size: number }

const [document] = process.argv.slice(2)
if (document) await measure(document)
else report()

async function measure(name: string): Promise<void> {
  const font = (style: string) =>
    readFile(new URL(`../test/fonts/LiberationSerif-${style}.ttf`, import.meta.url))
  const fonts = await Promise.all([font('Regular'), font('Bold')])
  const docx = await readFile(new URL(`../out/${name}.docx`, import.meta.url))
  const start = performance.now()
  const { createRenderer } = await import(new URL('../dist/node.js', import.meta.url).href)
  const renderer = await createRenderer({ fonts })
  const ready = performance.now()
  const { pdf } = await renderer.render(docx)
  const first = performance.now() - ready
  const times: number[] = []
  const cpu = process.cpuUsage()
  for (let index = 0; index < WARM_RENDERS; index++) {
    const before = performance.now()
    await renderer.render(docx)
    times.push(performance.now() - before)
  }
  const { user, system } = process.cpuUsage(cpu)
  const pages = Buffer.from(pdf).toString('latin1').match(/\/Type ?\/Page\b/g)?.length ?? 0
  const result: Measure = {
    startUp: ready - start,
    first,
    warm: median(times),
    cpu: (user + system) / 1000 / WARM_RENDERS,
    pages,
    size: pdf.length / 1024,
  }
  console.log(JSON.stringify(result))
}

function report(): void {
  const rows = DOCUMENTS.map((name) => {
    const measures = Array.from({ length: ROUNDS }, (): Measure => {
      const { stdout, stderr, status } = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], {
        encoding: 'utf8',
      })
      if (status !== 0) throw new Error(stderr)
      return JSON.parse(stdout)
    })
    const of = (key: keyof Measure) => Number(median(measures.map((measure) => measure[key])).toFixed(1))
    return [
      name,
      {
        pages: of('pages'),
        'start-up ms': of('startUp'),
        'first render ms': of('first'),
        'warm render ms': of('warm'),
        'CPU per render ms': of('cpu'),
        'PDF KiB': of('size'),
      },
    ] as const
  })
  console.table(Object.fromEntries(rows))
}

function median(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
}
