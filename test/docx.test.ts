import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docx } from './docx.ts'
import { readEmbeddedFonts } from '../src/embedded.ts'
import { codec } from '../src/node-codec.ts'
import { Package } from '../src/package.ts'

test('opens a zip file that ends with a comment', async () => {
  const file = docx('<w:p/>')
  const commented = new Uint8Array([...file, ...new TextEncoder().encode('made by hand')])
  commented[file.length - 2] = 12

  assert.match(await new Package(commented, codec).read('word/document.xml'), /<w:p\/>/)
})

test('unscrambles an embedded font with its key, from the last byte', async () => {
  const file = docx('', {
    'word/fontTable.xml': `<w:fonts><w:font w:name="House"><w:embedBold r:id="rId1"
      w:fontKey="{00010203-0405-0607-0809-0A0B0C0D0E0F}"/></w:font></w:fonts>`,
    'word/_rels/fontTable.xml.rels': '<Relationships><Relationship Id="rId1" Target="fonts/font1.odttf"/></Relationships>',
    'word/fonts/font1.odttf': '\0'.repeat(33),
  })

  const [font] = await readEmbeddedFonts(file, codec)

  const key = [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
  assert.deepEqual(font && { ...font, file: [...font.file] }, {
    family: 'House',
    bold: true,
    italic: false,
    file: [...key, ...key, 0],
  })
})
