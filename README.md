# docx-press

Renders docx to PDF in the browser and in Node. It is TypeScript only: no wasm, no Office, no server.

**[Try it in your browser](https://alexvictoor.github.io/docx-press/)**: choose a docx and see its PDF. The docx is rendered
on your computer. Only the names of the fonts it lacks go to Google Fonts.

**Status: early.** It renders:

- text with its styles, fonts, bold, italic, size, colour, highlight, shading,
  superscript, subscript and links to web pages,
- paragraphs with their alignment, indents, tabs, spacing, line spacing and borders,
- numbered and bulleted lists,
- tables with merged cells, borders, shading, table styles, header rows and rows cut across pages,
- headers and footers, with page numbers, on the first page and on even pages apart,
- PNG and JPEG images.

Not yet: justified and underlined text, footnotes, text wrapped around images, sections and
newspaper columns. A render returns a warning for each element or part it does not support.
[`docs/TEST_LIST.md`](docs/TEST_LIST.md) is the state of the coverage.

## Use

```js
import { createRenderer, embeddedFonts, fontsFrom, installedFonts } from 'docx-press'

const renderer = await createRenderer({
  fonts: [embeddedFonts(), installedFonts(), fontsFrom('/fonts/')],
})
const { pdf, warnings } = await renderer.render(docx)
```

Each render finds the fonts that the document needs, and loads only those. It asks the sources in order for the exact
family, then for a free one of the same widths (Carlito for Calibri), with a warning. Keep the renderer: it remembers
the fonts it loaded.

| Source | Gives |
| --- | --- |
| `embeddedFonts()` | the fonts stored in the docx, for that docx only |
| `installedFonts()` | the fonts of the computer, in Chrome and Edge, in a page and not in a worker. Render after a click the first time: the browser asks for permission |
| `fontsFrom(base, { fileName })` | the files of a folder (Node) or a URL, named like `LiberationSans-Bold.ttf` unless `fileName` says otherwise |
| `googleFonts({ url })` | the free fonts of Google Fonts, or of a server with the same API such as `https://fonts.bunny.net/css2`. That server sees the IP address and the font names, never the text |
| a `Uint8Array` | one font file. The first one also draws any family that nothing else has |
| `async ({ family, bold, italic }) => bytes` | your own source. Return `null` when it has none |

Check the licence of the fonts you serve. Arial, Times New Roman and Calibri are not free to redistribute. Liberation
and Carlito are, with the same widths.

From the command line, after a build: `node dist/cli.js in.docx out.pdf fonts/`.

## Speed

| Median, Apple silicon | Node | Chrome |
| --- | --- | --- |
| 1 page, first render with start-up | 10 ms | 5 ms |
| 1 page, warm | 0.7 ms | 1.0 ms |
| 99 pages of plain text, warm | 24 ms | 34 ms |
| 89 pages of short styled runs, warm | 51 ms | 72 ms |

A browser downloads 30 KB with gzip, and 59 KB more the first time it meets a WOFF2 font.

## Develop

Needs Node 26 or later, which runs TypeScript directly.

```sh
npm install --ignore-scripts
npm test                              # the TDD loop
npm run type-check
npm run build                         # writes dist
npm run bench                         # Node, after a build. For a browser, serve this folder and open /bench/
```

The demo page is in `demo/`: choose a docx and see its PDF in the viewer of PDF.js. `npm run build:demo` writes it to
`site`, and `python3 -m http.server -d site` serves it. A push to `main` publishes it on
[GitHub Pages](https://alexvictoor.github.io/docx-press/).

For a bare page without that download: build, serve this folder (`python3 -m http.server`) and open `/try.html`.

## Layout

- `src/package.ts` (zip) → `document.ts` (XML to model) → `layout.ts` (pages of positioned runs) → `pdf.ts`.
- `src/styles.ts`, `properties.ts`, `numbering.ts`, `tables.ts` and `table-styles.ts`: what the text looks like.
- `src/columns.ts` and `table-layout.ts`: how lines and rows stack down pages and cells.
- `src/images.ts`: PNG and JPEG files, in the form that a PDF holds.
- `src/font.ts`, `woff2.ts`, `cff.ts`, `subset.ts`: font files.
- `src/renderer.ts` and `sources.ts`: find the fonts of a document. `node.ts` and `browser.ts` are the two entries.
- `test/cases.ts`: documents, each with the layout it must give.

[`docs/DECISIONS.md`](docs/DECISIONS.md) says why.
