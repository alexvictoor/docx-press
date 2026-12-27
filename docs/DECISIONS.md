# Decisions

## Own layout engine, in TypeScript
`rdocx` (MIT or Apache-2.0) and `office2pdf` (Apache-2.0, on Typst) already convert docx to PDF. This project owns
its layout, to control speed and fidelity to Word. They have not been benchmarked against it yet.

A first version was in Rust, compiled to wasm. It was dropped for this one, which gives the same line and page breaks.
On 99 pages it took 51 ms in Node against 20 ms here, and a browser had to download 837 KB. Most of the gap came from its
general PDF library, `krilla`, and not from the language: `src/pdf.ts` writes only what this engine draws.

## Dependencies
| Need | Package | Licence |
| --- | --- | --- |
| WOFF2, in a browser only | `brotli`, loaded when a page meets such a font | MIT, with a dictionary under Apache-2.0 |
| build | `esbuild` | MIT |
| demo page only | the PDF.js viewer, from its GitHub release, pinned by checksum | Apache-2.0 |
| type check | `typescript`, `@types/node` | Apache-2.0, MIT |

The platform gives the rest: `node:zlib` in Node, `CompressionStream` in browsers. Only friendly licences enter, and only
with the test that needs them. The package of `brotli` holds no licence file, so a published build has to add the
notices itself. The test fonts are Liberation 2.1.5, under the SIL Open Font License.

## Tests assert on the layout, not on PDF bytes
`layOut()` returns pages of positioned runs. Tests compare positions there. A few tests read the text of the PDF back.
There are no snapshots. The expected layouts of `test/cases.ts` were checked against the Rust version
before it was dropped.

## Unsupported content warns, never fails
The text around it still renders. The warnings are also the measure of coverage on real documents.

## Lines and rows are bands
The layout turns each line of text, and each row of a table, into a band: a strip that no page break cuts. A column
stacks bands. The pages are one column and each cell is another, so a table inside a cell needs no code of its own.

## Where the numbers come from
Word was not available to measure against. The rules come from ECMA-376 and from published accounts of what Word does.

- The space between two paragraphs is the larger of the two, as the example of `contextualSpacing` in ECMA-376 computes
  it. They add up when `doNotUseHTMLParagraphAutoSpacing` is set.
- Space above a paragraph is dropped at the top of a page, except after a page break that the text asks for.
- The edge of a table lines up with the margin from Word 2013 on, and its text before.
- **To check against Word:** the place of the baseline in a line of exact height (80 % from the top), the side on which
  other line spacings add their space, the height that a border takes in a row, and the size (65 %) and the place (up a
  third, down 14 %) of superscript and subscript.

## Headers are laid out twice
Their height decides where the text of a page starts, so they are measured first. They are drawn once the text is laid
out, because the number of pages is known only then. A page number inside the text itself is not computed: it shows the
result stored in the file, with a warning.

## Links lead to pages and messages only
A docx is not trusted. A link is clickable when it starts with `http`, `https`, `mailto` or `tel`. Any other one, such as
a file or a script, stays plain text with a warning.

## Close enough, on purpose
- The first and the last line of a paragraph never stand alone on a page, unless `widowControl` is off. The standard
  makes this the default. Table cells ignore it, as Word is reported to do. This was not checked in Word.
- A paragraph with `keepNext` stays whole, and only the first line or row that follows must be on its page.
- Characters of the Symbol and Wingdings fonts become the closest one that common fonts have. Those fonts are not free.
- Every border is drawn as a plain line, with a warning for the other styles.
- A floating image is drawn in its line, with a warning, so that it never hides text.
- Columns take the widths stored in the file. They are not computed from the text.

## Images
A JPEG and a PNG without transparency enter the PDF as they are. A PNG with transparency is decoded, because a PDF keeps
colours and transparency apart. Interlaced PNG, GIF, EMF, WMF and SVG leave an empty place, with a warning.

## Fonts are found per document, by sources
The document lists the faces it needs and `src/renderer.ts` asks the sources, which are asynchronous.

- A font is registered for the family it was asked for, whatever name the file gives itself.
- Substitutes live in `src/fonts.ts`, only families made to the same widths.
- An embedded font never enters the cache: it often holds only the characters of its own document.
- A failure is not cached, and Chrome answers a refused permission with an empty list, which counts as one.
- Family names come from the docx, so they are not trusted: 64 faces at most, and `fontsFrom` never leaves its folder.

## Google Fonts
`googleFonts()` runs only when the caller lists it, because Google sees the IP address and the names of the fonts.

- It sends no text. The `text` parameter of the API would give one small file, and would tell Google what is written.
- A browser gets one WOFF2 file per script, so a source may answer with parts. A part is loaded for the characters it
  covers, and the layout takes each character from the file that has it.
- Google also serves Calibri, Cambria, Georgia and others from `/l/`. The licence inside the Calibri file forbids
  copying or converting it, so that path is refused and the free substitute is used.
- WOFF2 adds 59 KB with gzip in a browser, loaded on demand.

## CFF fonts are embedded whole
A font with CFF outlines (`.otf`) keeps all its glyphs in the PDF. A TrueType one keeps only the glyphs in use.
