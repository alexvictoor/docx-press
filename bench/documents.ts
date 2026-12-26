/** Writes the documents of the benchmark to `out`. */
import { mkdir, writeFile } from 'node:fs/promises'
import { docx } from '../test/docx.ts'

const SENTENCE = 'The parties agree that this clause survives the end of the contract. '
const run = (text: string, properties = '') =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const paragraph = (runs: string) => `<w:p>${runs}</w:p>`
const clause = paragraph(run(SENTENCE.repeat(6)) + run(SENTENCE, '<w:b/>'))

/** The same numbers at each run. */
function* numbers(): Generator<number, never> {
  for (let seed = 7; ; ) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    yield seed >>> 12
  }
}

/** Short runs of invented words, in changing styles. */
function manyRuns(): string {
  const random = numbers()
  const next = (limit: number) => random.next().value % limit
  const word = () => Array.from({ length: 2 + next(9) }, () => String.fromCharCode(97 + next(26))).join('')
  const words = () => `${Array.from({ length: 1 + next(6) }, word).join(' ')} `
  const properties = () => `${next(3) === 0 ? '<w:b/>' : ''}<w:sz w:val="${18 + next(4) * 2}"/><w:lang w:val="en-GB"/>`
  return Array.from({ length: 1200 }, () =>
    paragraph(Array.from({ length: 1 + next(24) }, () => run(words(), properties())).join('')),
  ).join('')
}

const DOCUMENTS = { 'one-page': clause.repeat(8), 'long-text': clause.repeat(1100), 'many-runs': manyRuns() }

const folder = new URL('../out/', import.meta.url)
await mkdir(folder, { recursive: true })
for (const [name, body] of Object.entries(DOCUMENTS)) await writeFile(new URL(`${name}.docx`, folder), docx(body))
