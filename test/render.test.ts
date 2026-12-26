import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createRenderer } from '../src/node.ts'
import { docx } from './docx.ts'

const font = await readFile(new URL('fonts/LiberationSerif-Regular.ttf', import.meta.url))

test('renders a docx to a PDF in Node', async () => {
  const renderer = await createRenderer({ fonts: [font] })

  const { pdf, warnings } = await renderer.render(docx('<w:p><w:r><w:t>Hi</w:t><w:drawing/></w:r></w:p>'))

  assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), '%PDF-')
  assert.deepEqual(warnings, ['unsupported element: drawing'])
})

test('throws an Error with the reason on a file that is not a docx', async () => {
  const renderer = await createRenderer({ fonts: [font] })

  await assert.rejects(renderer.render(Buffer.from('plain text')), /not a docx file/)
})
