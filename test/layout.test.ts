import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { openDocument } from '../src/document.ts'
import { readFont } from '../src/font.ts'
import { FontSet, describeRequest } from '../src/fonts.ts'
import { type Box, type Page, layOut } from '../src/layout.ts'
import { codec } from '../src/node-codec.ts'
import { CASES, type Case } from './cases.ts'
import { docx } from './docx.ts'

for (const one of CASES) {
  test(`lays out ${one.name}`, async () => {
    if (one.fails) {
      await assert.rejects(layOutCase(one), ({ message }: Error) => message.startsWith(one.fails ?? ''))
      return
    }
    const { pages, warnings, needs } = await layOutCase(one)

    assert.deepEqual(one.firstRunsOnly ? pages.map((page) => page.slice(0, 2)) : pages, one.pages)
    assert.deepEqual(warnings, one.warnings ?? [])
    if (one.needs) assert.deepEqual(needs, one.needs)
  })
}

export async function layOutCase({ body = '', parts, fonts: files = ['LiberationSerif-Regular.ttf'] }: Case) {
  const fonts = new FontSet()
  for (const entry of files) {
    const [file, family] = entry.split('=').reverse()
    fonts.add(await readFont(await readFile(new URL(`fonts/${file}`, import.meta.url)), codec), family)
  }
  const document = await openDocument(docx(body, parts), codec)
  const { pages, warnings } = layOut(document, fonts)
  const needs = document.requiredFonts().map((need) => `${describeRequest(need)}: ${need.characters}`)
  return { pages: pages.map(describePage), warnings, needs }
}

/** The size of the page, then one line per run: where it starts, its size, its colour unless it is black, its font and
 * its text. Then the coloured rectangles, the images and the links, from their top left corner. */
const describePage = ({ width, height, runs, fills, images, links }: Page): string[] => [
  `${decimal(width)} x ${decimal(height)}`,
  ...runs.map(
    (run) => `${decimal(run.x)},${decimal(run.baseline)} ${run.style.size}pt ${run.style.colour === '000000' ? '' : `${run.style.colour} `}${run.face.font.name} | ${run.text()}`,
  ),
  ...fills.map((fill) => `fill ${box(fill)} ${fill.colour}`),
  ...images.map((image) => `image ${box(image)} ${image.part}`),
  ...links.map((link) => `link ${box(link)} ${link.address}`),
]

const box = ({ x, y, width, height }: Box) => `${decimal(x)},${decimal(y)} ${decimal(width)} x ${decimal(height)}`

const decimal = (value: number) => Number(value.toFixed(2))
