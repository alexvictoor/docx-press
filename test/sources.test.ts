import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { type Server, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  type FontRequest,
  type FontSource,
  createRenderer,
  embeddedFonts,
  fontsFrom,
  googleFonts,
  installedFonts,
} from '../src/node.ts'
import { docx, paragraphIn } from './docx.ts'

const folder = new URL('fonts/', import.meta.url)
const serif = await readFile(new URL('LiberationSerif-Regular.ttf', folder))
const sans = await readFile(new URL('LiberationSans-Regular.ttf', folder))
const sansBold = await readFile(new URL('LiberationSans-Bold.ttf', folder))

const latin = await readFile(new URL('LiberationSans-latin.woff2', folder))
const cyrillic = await readFile(new URL('LiberationSans-cyrillic.woff2', folder))

const portOf = (server: Server) => (server.address() as AddressInfo).port

/** Answers like Google Fonts, with one file per script, and records what it was asked. */
async function fakeGoogle(answers: Record<string, number | string | Uint8Array>) {
  const asked: string[] = []
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '', 'http://localhost')
    const name = searchParams.get('family') ?? pathname
    asked.push(name)
    const answer = answers[name] ?? 400
    if (typeof answer === 'number') response.writeHead(answer).end()
    else response.end(answer)
  }).listen(0, '127.0.0.1')
  after(() => server.close())
  await once(server, 'listening')
  return { asked, url: `http://127.0.0.1:${portOf(server)}/css2` }
}

/** What a browser adds to the global object. */
const browser = globalThis as { queryLocalFonts?: () => Promise<unknown> }

const CSS = `
/* cyrillic */
@font-face { font-family: 'X'; src: url(/cyrillic.woff2) format('woff2'); unicode-range: U+0301, U+04??; }
/* latin */
@font-face { font-family: 'X'; src: url(/latin.woff2) format('woff2'); unicode-range: U+0000-00FF, U+20AC; }`

/** The font names a PDF embeds, without their subset prefix. */
const fontsOf = (pdf: Uint8Array) => {
  const names = Buffer.from(pdf).toString('latin1').matchAll(/\/BaseFont ?\/[A-Z]{6}\+([\w-]+)/g)
  return [...new Set([...names].map(([, name]) => name))].sort()
}

test('asks the sources in order, the exact family before any substitute', async () => {
  const asked: unknown[] = []
  const source =
    (name: string, fonts: Record<string, Uint8Array>): FontSource =>
    ({ family, bold, italic }) => {
      asked.push([name, family, bold, italic])
      return fonts[family] ?? null
    }
  const renderer = await createRenderer({ fonts: [source('A', {}), source('B', { 'Liberation Sans': sans })] })

  const { pdf, warnings } = await renderer.render(docx(paragraphIn('Arial')))

  assert.deepEqual(asked, [
    ['A', 'Arial', false, false],
    ['B', 'Arial', false, false],
    ['A', 'Liberation Sans', false, false],
    ['B', 'Liberation Sans', false, false],
  ])
  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
  assert.deepEqual(warnings, ['font replaced: Arial by Liberation Sans'])
})

test('uses the font a source gives for a family, whatever its own name', async () => {
  const renderer = await createRenderer({ fonts: [serif, async ({ family }) => (family === 'House' ? sans : null)] })

  const { pdf, warnings } = await renderer.render(docx(paragraphIn('House')))

  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
  assert.deepEqual(warnings, [])
})

test('uses the given files without asking for them', async () => {
  const asked: FontRequest[] = []
  const renderer = await createRenderer({ fonts: [serif, sans, (request) => (asked.push(request), null)] })

  const { pdf } = await renderer.render(docx(paragraphIn('Liberation Sans')))

  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
  assert.deepEqual(asked, [])
})

test('asks for a face once for several documents, even at the same time', async () => {
  let calls = 0
  const renderer = await createRenderer({ fonts: [async () => (calls++, sans)] })
  const document = docx(paragraphIn('House'))

  await Promise.all([renderer.render(document), renderer.render(document)])
  await renderer.render(document)

  assert.equal(calls, 1)
})

test('treats a failing source and an unreadable file as a miss, and asks again next time', async () => {
  let calls = 0
  const refused = () => {
    calls++
    throw new Error('refused')
  }
  const html = () => new TextEncoder().encode('<!doctype html>')
  const renderer = await createRenderer({ fonts: [refused, html, () => sans] })
  const document = docx(paragraphIn('House'))

  const { pdf, warnings } = await renderer.render(document)
  await renderer.render(document)

  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
  assert.deepEqual(warnings, [
    'font source failed for House: refused',
    'font source failed for House: the font could not be read',
  ])
  assert.equal(calls, 2)
})

test('names the missing fonts when no source has any', async () => {
  const renderer = await createRenderer({ fonts: [() => null] })

  await assert.rejects(renderer.render(docx(paragraphIn('House'))), /^Error: no font found for House$/)
})

test('asks for 64 faces at most', async () => {
  const families = new Set<string>()
  const renderer = await createRenderer({ fonts: [serif, ({ family }) => (families.add(family), null)] })
  const body = Array.from({ length: 100 }, (_, index) => paragraphIn(`Family ${index}`)).join('')

  await renderer.render(docx(body))

  assert.equal(families.size, 64)
})

test('refuses an empty list and a value that is not a source', async () => {
  await assert.rejects(createRenderer({ fonts: [] }), /at least one font is needed/)
  // @ts-expect-error: what a JavaScript caller may pass
  await assert.rejects(createRenderer({ fonts: ['Arial.ttf'] }), TypeError)
})

test('keeps a font embedded in one document away from another', async () => {
  const table = '<w:fonts><w:font w:name="House"><w:embedRegular r:id="rId1"/></w:font></w:fonts>'
  const withFont = docx(paragraphIn('House'), {
    'word/fontTable.xml': table,
    'word/_rels/fontTable.xml.rels': '<Relationships><Relationship Id="rId1" Target="fonts/font1.odttf"/></Relationships>',
    'word/fonts/font1.odttf': sans,
  })
  const renderer = await createRenderer({ fonts: [serif, embeddedFonts()] })

  const first = await renderer.render(withFont)
  const second = await renderer.render(docx(paragraphIn('House')))

  assert.deepEqual([fontsOf(first.pdf), first.warnings], [['LiberationSans'], []])
  assert.deepEqual(fontsOf(second.pdf), ['LiberationSerif'])
})

test('reads fonts from a folder', async () => {
  const bold = paragraphIn('Liberation Sans').replace('</w:rPr>', '<w:b/></w:rPr>')
  for (const base of [folder, fileURLToPath(folder)]) {
    const renderer = await createRenderer({ fonts: [fontsFrom(base)] })

    const { pdf, warnings } = await renderer.render(docx(paragraphIn('Arial') + bold))

    assert.deepEqual(fontsOf(pdf), ['LiberationSans', 'LiberationSans-Bold'])
    assert.deepEqual(warnings, ['font replaced: Arial by Liberation Sans'])
  }
})

test('never reads outside the folder, whatever the family name contains', async () => {
  const secret = '../fonts/LiberationSans'
  const outside = await createRenderer({ fonts: [serif, fontsFrom(new URL('../src/', folder), { fileName: ({ family }) => `../fonts/${family}.ttf` })] })
  const inside = await createRenderer({ fonts: [serif, fontsFrom(folder)] })

  const results = [
    await outside.render(docx(paragraphIn('LiberationSans-Regular'))),
    await inside.render(docx(paragraphIn(secret))),
  ]

  assert.deepEqual(results.map(({ pdf }) => fontsOf(pdf)), [['LiberationSerif'], ['LiberationSerif']])
})

test('fetches fonts from a server', async () => {
  const urls: string[] = []
  const server = createServer(({ url = '' }, response) => {
    urls.push(url)
    if (url === '/fonts/LiberationSans-Regular.ttf') response.end(sans)
    else response.writeHead(url.includes('Broken') ? 500 : 404).end()
  }).listen(0, '127.0.0.1')
  after(() => server.close())
  await once(server, 'listening')
  const renderer = await createRenderer({ fonts: [fontsFrom(`http://127.0.0.1:${portOf(server)}/fonts`)] })

  const { pdf, warnings } = await renderer.render(docx(paragraphIn('Arial') + paragraphIn('Broken')))

  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
  assert.deepEqual(urls.sort(), ['/fonts/Arial-Regular.ttf', '/fonts/Broken-Regular.ttf', '/fonts/LiberationSans-Regular.ttf'])
  assert.ok(warnings.includes('font source failed for Broken: HTTP 500'))
})

test('reads the installed fonts, lists them once, and asks again after a refusal', async () => {
  let calls = 0
  const face = (family: string, style: string, bytes: Uint8Array<ArrayBuffer>) => ({
    family,
    style,
    blob: async () => new Blob([bytes]),
  })
  browser.queryLocalFonts = async () => {
    calls++
    if (calls === 1) throw new Error('denied')
    return [face('House', 'Bold', sansBold), face('House', 'Regular', sans), face('House', 'Light', serif)]
  }
  after(() => delete browser.queryLocalFonts)
  const renderer = await createRenderer({ fonts: [serif, installedFonts()] })
  const document = docx(paragraphIn('house') + paragraphIn('House').replace('</w:rPr>', '<w:b/></w:rPr>'))

  const denied = await renderer.render(document)
  const { pdf } = await renderer.render(document)

  assert.ok(denied.warnings.includes('font source failed for house: denied'))
  assert.deepEqual(fontsOf(pdf), ['LiberationSans', 'LiberationSans-Bold'])
  assert.equal(calls, 2)
})

test('finds no installed font where the browser does not list them', async () => {
  const renderer = await createRenderer({ fonts: [installedFonts(), sans] })

  const { warnings } = await renderer.render(docx(paragraphIn('Liberation Sans')))

  assert.deepEqual(warnings, [])
})

test('takes an empty list of installed fonts for a refusal, as Chrome answers one, and reports it once', async () => {
  const answers = [[], [{ family: 'House', style: 'Regular', blob: async () => new Blob([sans]) }]]
  let granted = false
  browser.queryLocalFonts = async () => answers[Number(granted)]
  after(() => delete browser.queryLocalFonts)
  const renderer = await createRenderer({ fonts: [serif, installedFonts()] })
  const document = docx(paragraphIn('House') + paragraphIn('Arial'))

  const refused = await renderer.render(document)
  granted = true
  const { pdf } = await renderer.render(document)

  assert.deepEqual(refused.warnings.filter((warning) => warning.startsWith('font source')), [
    'font source failed for House: the browser gave no access to the installed fonts',
  ])
  assert.ok(fontsOf(pdf).includes('LiberationSans'))
})

test('loads only the Google files of the scripts in use, and each one once', async () => {
  const google = await fakeGoogle({ 'House:ital,wght@0,400': CSS, '/latin.woff2': latin, '/cyrillic.woff2': cyrillic })
  const renderer = await createRenderer({ fonts: [googleFonts({ url: google.url })] })

  const first = await renderer.render(docx(paragraphIn('House', 'yes')))
  const askedFirst = google.asked.splice(0)
  const second = await renderer.render(docx(paragraphIn('House', 'Да, yes')))
  const askedSecond = google.asked.splice(0)
  await renderer.render(docx(paragraphIn('House', 'Да, yes')))

  assert.deepEqual(askedFirst, ['House:ital,wght@0,400', '/latin.woff2'])
  assert.deepEqual(askedSecond, ['/cyrillic.woff2'])
  assert.deepEqual(google.asked, [])
  assert.deepEqual([first.warnings, second.warnings], [[], []])
})

test('takes the free font of the same widths that Google has, in the style of the text', async () => {
  const css = '@font-face { src: url(/bold.ttf) format("truetype"); }'
  const google = await fakeGoogle({ 'Carlito:ital,wght@1,700': css, '/bold.ttf': sansBold })
  const renderer = await createRenderer({ fonts: [googleFonts({ url: google.url })] })
  const body = paragraphIn('Calibri', 'Жx').replace('</w:rPr>', '<w:b/><w:i/></w:rPr>')

  const { pdf } = await renderer.render(docx(body))

  assert.deepEqual(google.asked, ['Calibri:ital,wght@1,700', 'Carlito:ital,wght@1,700', '/bold.ttf'])
  assert.deepEqual(fontsOf(pdf), ['LiberationSans-Bold'])
})

test('never sends the text to Google, nor a family name that changes the query', async () => {
  const google = await fakeGoogle({})
  const renderer = await createRenderer({ fonts: [serif, googleFonts({ url: google.url })] })

  await renderer.render(docx(paragraphIn('A:wght@1..9|B&amp;text=x', 'secret')))

  assert.deepEqual(google.asked, ['Awght19Btextx:ital,wght@0,400'])
})

test('uses the next source when Google fails, and tries again next time', async () => {
  const answers: Record<string, number | string | Uint8Array> = { 'House:ital,wght@0,400': CSS, '/latin.woff2': 404 }
  const google = await fakeGoogle(answers)
  const renderer = await createRenderer({ fonts: [googleFonts({ url: google.url }), () => serif] })
  const document = docx(paragraphIn('House'))

  const failed = await renderer.render(document)
  answers['/latin.woff2'] = latin
  const { pdf, warnings } = await renderer.render(document)

  assert.deepEqual(fontsOf(failed.pdf), ['LiberationSerif'])
  assert.deepEqual(failed.warnings, ['font source failed for House: a font file is missing'])
  assert.deepEqual([fontsOf(pdf), warnings], [['LiberationSans'], []])
})

test('asks again for a file that could not be read', async () => {
  const files = [new TextEncoder().encode('<!doctype html>'), sans]
  const renderer = await createRenderer({ fonts: [serif, () => files.shift() ?? null] })
  const document = docx(paragraphIn('House'))

  await renderer.render(document)
  const { pdf } = await renderer.render(document)

  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
})

test('leaves out the fonts that Google serves under a licence of their owner', async () => {
  const licensed = '@font-face { src: url(/l/font?kit=abc&skey=1&v=v15) format("truetype"); }'
  const free = '@font-face { src: url(/s/carlito.ttf) format("truetype"); }'
  const google = await fakeGoogle({
    'Calibri:ital,wght@0,400': licensed,
    '/l/font': serif,
    'Carlito:ital,wght@0,400': free,
    '/s/carlito.ttf': sans,
  })
  const renderer = await createRenderer({ fonts: [googleFonts({ url: google.url })] })

  const { pdf, warnings } = await renderer.render(docx(paragraphIn('Calibri')))

  assert.deepEqual(fontsOf(pdf), ['LiberationSans'])
  assert.deepEqual(warnings, ['font replaced: Calibri by Liberation Sans'])
})

test('tells an unknown family from a network failure when the browser hides the answer', async () => {
  const realFetch = globalThis.fetch
  after(() => {
    globalThis.fetch = realFetch
  })
  let online = true
  globalThis.fetch = async (_url, { mode } = {}) => {
    if (online && mode === 'no-cors') return Response.error()
    throw new TypeError('Failed to fetch')
  }
  const document = docx(paragraphIn('House'))
  const render = async () => (await createRenderer({ fonts: [serif, googleFonts()] })).render(document)

  const unknown = await render()
  online = false
  const offline = await render()

  const replaced = 'font replaced: House by Liberation Serif'
  assert.deepEqual(unknown.warnings, [replaced])
  assert.deepEqual(offline.warnings, [replaced, 'font source failed for House: Failed to fetch'])
})

test('loads a Google font for an empty paragraph, which it gives its height', async () => {
  const google = await fakeGoogle({ 'Times New Roman:ital,wght@0,400': CSS, '/latin.woff2': latin })
  const renderer = await createRenderer({ fonts: [googleFonts({ url: google.url })] })

  await renderer.render(docx('<w:p/>'))

  assert.deepEqual(google.asked, ['Times New Roman:ital,wght@0,400', '/latin.woff2'])
})

test('does not report a family that Google does not know as a failure', async () => {
  const google = await fakeGoogle({})
  const renderer = await createRenderer({ fonts: [serif, googleFonts({ url: google.url })] })

  const { warnings } = await renderer.render(docx(paragraphIn('House')))

  assert.deepEqual(warnings, ['font replaced: House by Liberation Serif'])
})
