/**
 * docx-press <in.docx> <out.pdf> <font file or folder>...
 * Fonts embedded in the docx come first, then the arguments in order.
 */
import { readFile, stat, writeFile } from 'node:fs/promises'
import { createRenderer, embeddedFonts, fontsFrom } from './node.ts'

const [input, output, ...paths] = process.argv.slice(2)
if (!input || !output) {
  console.error('usage: docx-press <in.docx> <out.pdf> <font file or folder>...')
  process.exit(2)
}
const source = async (path: string) => ((await stat(path)).isDirectory() ? fontsFrom(path) : readFile(path))
const renderer = await createRenderer({ fonts: [embeddedFonts(), ...(await Promise.all(paths.map(source)))] })
const { pdf, warnings } = await renderer.render(await readFile(input))
await writeFile(output, pdf)
for (const warning of warnings) console.warn(warning)
