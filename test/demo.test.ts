import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pdfNameOf } from '../demo/pdf-name.ts'
import { sample } from '../demo/sample.ts'
import { createRenderer, fontsFrom } from '../src/node.ts'

test('names the PDF of the demo after the document', () => {
  assert.equal(pdfNameOf('Offer v1.2.DOCX'), 'Offer v1.2.pdf')
  assert.equal(pdfNameOf('notes'), 'notes.pdf')
})

test('renders the sample of the demo without a warning, with the fonts of the site', async () => {
  const renderer = await createRenderer({ fonts: [fontsFrom(new URL('fonts/', import.meta.url))] })

  const { warnings } = await renderer.render(sample())

  assert.deepEqual(warnings, [])
})
