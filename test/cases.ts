import { png } from './images.ts'

/** Documents that exercise each behaviour of the engine. `body` is the inside of `w:body`. */
export interface Case {
  readonly name: string
  /** The start of the error, for a document that cannot be read. */
  readonly fails?: string
  /** Each page: its size, then its runs as `x,baseline size font | text`. Lengths are in points. */
  readonly pages?: readonly (readonly string[])[]
  /** Whether `pages` holds only the first run of each page. */
  readonly firstRunsOnly?: boolean
  readonly warnings?: readonly string[]
  /** The fonts to look for, with the characters each one draws. */
  readonly needs?: readonly string[]
  readonly body?: string
  readonly parts?: Record<string, string | Uint8Array>
  readonly fonts?: readonly string[]
}

const SERIF = 'LiberationSerif-Regular.ttf'
export const SERIF_FAMILY = [SERIF, 'LiberationSerif-Bold.ttf', 'LiberationSerif-Italic.ttf', 'LiberationSerif-BoldItalic.ttf']
const SANS = 'LiberationSans-Regular.ttf'

const run = (text: string, properties = '') => `<w:r><w:rPr>${properties}</w:rPr><w:t>${text}</w:t></w:r>`
const paragraph = (runs: string, properties = '') => `<w:p><w:pPr>${properties}</w:pPr>${runs}</w:p>`
const inFamily = (family: string, text: string) => paragraph(run(text, `<w:rFonts w:ascii="${family}"/>`))
const page = (width: number, height: number, margins: string) =>
  `<w:sectPr><w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar ${margins}/></w:sectPr>`
const NARROW = page(880, 4000, 'w:left="200" w:right="200"')
const styles = (content: string) => ({ 'word/styles.xml': `<w:styles>${content}</w:styles>` })
const theme = (major: string, minor: string) => ({
  'word/theme/theme1.xml': `<a:theme><a:themeElements><a:clrScheme><a:dk1/></a:clrScheme><a:fontScheme>
    <a:majorFont><a:latin typeface="${major}"/><a:ea typeface="x"/></a:majorFont>
    <a:minorFont><a:latin typeface="${minor}"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
})
const LOREM = 'The parties agree that this clause survives the end of the contract. '

const settings = (content: string) => ({ 'word/settings.xml': `<w:settings><w:compat>${content}</w:compat></w:settings>` })
const spaced = (text: string, attributes: string, more = '') => paragraph(run(text), `<w:spacing ${attributes}/>${more}`)
const one = (...lines: string[]) => [['612 x 792', ...lines]]
const serif = (at: string, text: string, format = '10pt') => `${at} ${format} Liberation Serif | ${text}`

/** Liberation Serif at 10 points: 8.911 above the baseline, and a line of 11.499. */
const FORMATTING: readonly Case[] = [
  {
    name: 'the colour of text, black when automatic',
    body: paragraph(run('a', '<w:color w:val="ff0000"/>') + run('b') + run('c', '<w:color w:val="auto"/>') + run('d', '<w:color w:val="odd"/>')),
    pages: one(serif('72,80.91', 'a', '10pt FF0000'), serif('76.44,80.91', 'bcd')),
  },
  {
    name: 'an automatic colour over the colour of a style',
    body: paragraph(run('a') + run('b', '<w:color w:val="auto"/>'), '<w:pStyle w:val="Red"/>'),
    parts: styles('<w:style w:type="paragraph" w:styleId="Red"><w:rPr><w:color w:val="FF0000"/></w:rPr></w:style>'),
    pages: one(serif('72,80.91', 'a', '10pt FF0000'), serif('76.44,80.91', 'b')),
  },
  {
    name: 'highlighted and shaded text',
    body: paragraph(run('a', '<w:highlight w:val="yellow"/><w:shd w:val="clear" w:fill="0000FF"/>') + run('b', '<w:shd w:val="clear" w:fill="00FF00"/>') + run('c', '<w:highlight w:val="none"/>')),
    pages: one(
      serif('72,80.91', 'a'), serif('76.44,80.91', 'b'), serif('81.44,80.91', 'c'),
      'fill 72,72 4.44 x 11.5 FFFF00', 'fill 76.44,72 5 x 11.5 00FF00',
    ),
  },
  {
    name: 'a shading pattern as a mix of its two colours',
    body: paragraph(run('a', '<w:shd w:val="pct25" w:color="000000" w:fill="FFFFFF"/>') + run('b', '<w:shd w:val="solid" w:color="FF0000" w:fill="FFFFFF"/>')),
    pages: one(serif('72,80.91', 'a'), serif('76.44,80.91', 'b'), 'fill 72,72 4.44 x 11.5 BFBFBF', 'fill 76.44,72 5 x 11.5 FF0000'),
  },
  {
    name: 'the shading of a paragraph between its indents',
    body: paragraph(run('a'), '<w:shd w:val="clear" w:fill="EEEEEE"/><w:ind w:left="200" w:right="400"/>'),
    pages: one(serif('82,80.91', 'a'), 'fill 82,72 438 x 11.5 EEEEEE'),
  },
  {
    // A viewer shows a pale line where two rectangles of one colour touch.
    name: 'the shading of a paragraph over several lines, as one rectangle',
    body: paragraph(run('aaaa bbbb'), '<w:shd w:val="clear" w:fill="EEEEEE"/>') + page(1000, 4000, 'w:left="200" w:right="200"'),
    pages: [['50 x 200', serif('10,80.91', 'aaaa '), serif('10,92.41', 'bbbb'), 'fill 10,72 30 x 23 EEEEEE']],
  },
  {
    name: 'the larger of the spaces between two paragraphs',
    body: spaced('A', 'w:before="400" w:after="200"') + spaced('B', 'w:before="300"') + spaced('C', 'w:before="100"'),
    pages: one(serif('72,100.91', 'A'), serif('72,127.41', 'B'), serif('72,143.91', 'C')),
  },
  {
    name: 'both spaces added up, for a document that asks for it',
    body: spaced('A', 'w:before="400" w:after="200"') + spaced('B', 'w:before="300"'),
    parts: settings('<w:doNotUseHTMLParagraphAutoSpacing/>'),
    pages: one(serif('72,100.91', 'A'), serif('72,137.41', 'B')),
  },
  {
    // The example of ECMA-376 for contextualSpacing: 10 after and 12 before leave 2.
    name: 'contextual spacing between paragraphs of one style',
    body: spaced('A', 'w:after="200"', '<w:contextualSpacing/>') + spaced('B', 'w:before="240"') + spaced('C', 'w:before="240"', '<w:pStyle w:val="Other"/><w:contextualSpacing/>'),
    parts: styles('<w:style w:type="paragraph" w:styleId="Other"/>'),
    pages: one(serif('72,80.91', 'A'), serif('72,94.41', 'B'), serif('72,117.91', 'C')),
  },
  {
    name: 'automatic spacing as in HTML, none above the first paragraph',
    body: spaced('A', 'w:before="2000" w:beforeAutospacing="1" w:afterAutospacing="1"') + paragraph(run('B')),
    pages: one(serif('72,80.91', 'A'), serif('72,106.41', 'B')),
  },
  {
    name: 'no space before at the top of a page, except after a page break',
    body: spaced('A', 'w:before="200"') + spaced('B', 'w:before="200"') + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + spaced('C', 'w:before="200"') +
      page(4000, 1600, 'w:left="200" w:right="200" w:top="400" w:bottom="400"'),
    pages: [
      ['200 x 80', serif('10,38.91', 'A')],
      ['200 x 80', serif('10,28.91', 'B')],
      ['200 x 80', serif('10,50.41', 'C')],
    ],
  },
  {
    name: 'line spacing, as a factor',
    body: spaced('A', 'w:line="360" w:lineRule="auto"') + spaced('B', 'w:line="120"') + paragraph(run('C')),
    pages: one(serif('72,80.91', 'A'), serif('72,92.41', 'B'), serif('72,103.91', 'C')),
  },
  {
    name: 'line spacing, exact and at least',
    body: spaced('A', 'w:line="400" w:lineRule="exact"') + spaced('B', 'w:line="400" w:lineRule="atLeast"') + spaced('C', 'w:line="100" w:lineRule="atLeast"'),
    pages: one(serif('72,88', 'A'), serif('72,109.41', 'B'), serif('72,120.91', 'C')),
  },
  {
    name: 'spacing from several levels, one attribute at a time',
    body: spaced('A', 'w:after="100"', '<w:pStyle w:val="S"/>') + paragraph(run('B'), '<w:pStyle w:val="S"/>'),
    parts: styles(`<w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="900" w:line="480"/></w:pPr></w:pPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:styleId="S"><w:basedOn w:val="T"/><w:pPr><w:spacing w:before="200"/></w:pPr></w:style>
      <w:style w:type="paragraph" w:styleId="T"><w:pPr><w:spacing w:before="900" w:line="360" w:lineRule="auto"/></w:pPr></w:style>`),
    pages: one(serif('72,90.91', 'A'), serif('72,118.16', 'B')),
  },
  {
    name: 'indents',
    body: paragraph(run('aaaa bbbb cccc'), '<w:ind w:left="200" w:right="50" w:hanging="100"/>') + paragraph(run('aaaa bbbb'), '<w:ind w:start="100" w:firstLine="300"/>') + paragraph(run('a'), '<w:ind w:right="200"/><w:jc w:val="right"/>') +
      page(1400, 4000, 'w:left="200" w:right="200" w:bottom="400"'),
    pages: [[
      '70 x 200',
      serif('15,80.91', 'aaaa bbbb '), serif('20,92.41', 'cccc'),
      serif('30,103.91', 'aaaa '), serif('15,115.41', 'bbbb'),
      serif('45.56,126.91', 'a'),
    ]],
  },
  {
    name: 'space between characters',
    body: paragraph(run('ab', '<w:spacing w:val="20"/>') + run('c')),
    pages: one(serif('72,80.91', 'ab'), serif('83.44,80.91', 'c')),
  },
  {
    name: 'tabs to the default stops, then to stops of the paragraph',
    body: `<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>
      <w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="400"/><w:tab w:val="right" w:pos="2000"/><w:tab w:val="center" w:pos="3000"/><w:tab w:val="decimal" w:pos="4000"/></w:tabs></w:pPr>
      <w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:tab/><w:t>cc</w:t><w:tab/><w:t>dd</w:t><w:tab/><w:t>9.50</w:t></w:r></w:p>`,
    pages: one(
      serif('72,80.91', 'a'), serif('108,80.91', 'b'),
      serif('72,92.41', 'a'), serif('92,92.41', 'b'), serif('163.12,92.41', 'cc'), serif('217,92.41', 'dd'), serif('267,92.41', '9.50'),
    ),
  },
  {
    name: 'a tab of a hanging indent, and one over the edge',
    body: `<w:p><w:pPr><w:ind w:left="400" w:hanging="400"/></w:pPr><w:r><w:t>1</w:t><w:tab/><w:t>aaaa</w:t><w:tab/><w:t>b</w:t></w:r></w:p>` + page(1400, 4000, 'w:left="200" w:right="200"'),
    pages: [['70 x 200', serif('10,80.91', '1'), serif('30,80.91', 'aaaa'), serif('46,92.41', 'b')]],
  },
  {
    name: 'tab stops removed by the paragraph',
    body: `<w:p><w:pPr><w:pStyle w:val="S"/><w:tabs><w:tab w:val="clear" w:pos="400"/></w:tabs></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>`,
    parts: styles('<w:style w:type="paragraph" w:styleId="S"><w:pPr><w:tabs><w:tab w:val="left" w:pos="400"/><w:tab w:val="left" w:pos="600"/></w:tabs></w:pPr></w:style>'),
    pages: one(serif('72,80.91', 'a'), serif('102,80.91', 'b')),
  },
]

/** A level that hangs its number 18 points before the text. */
const level = (index: number, format: string, text: string, more = '') =>
  `<w:lvl w:ilvl="${index}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/>${more}
  <w:pPr><w:ind w:left="${(index + 1) * 720}" w:hanging="360"/></w:pPr></w:lvl>`
const abstract = (id: number, content: string) => `<w:abstractNum w:abstractNumId="${id}">${content}</w:abstractNum>`
const list = (id: number, abstractId: number, content = '') =>
  `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/>${content}</w:num>`
const numbering = (content: string) => ({ 'word/numbering.xml': `<w:numbering>${content}</w:numbering>` })
const item = (id: number, index: number, text: string, more = '') =>
  paragraph(run(text), `<w:numPr><w:ilvl w:val="${index}"/><w:numId w:val="${id}"/></w:numPr>${more}`)

const LISTS: readonly Case[] = [
  {
    name: 'numbered lists on several levels, which start again under a new parent',
    body: item(1, 0, 'a') + item(1, 1, 'b') + item(1, 1, 'c') + item(1, 0, 'd') + item(1, 1, 'e'),
    parts: numbering(abstract(0, level(0, 'decimal', '%1.') + level(1, 'lowerLetter', '%1.%2)')) + list(1, 0)),
    pages: one(
      serif('90,80.91', '1.'), serif('108,80.91', 'a'),
      serif('126,92.41', '1.a)'), serif('144,92.41', 'b'),
      serif('126,103.91', '1.b)'), serif('144,103.91', 'c'),
      serif('90,115.41', '2.'), serif('108,115.41', 'd'),
      serif('126,126.91', '2.a)'), serif('144,126.91', 'e'),
    ),
  },
  {
    name: 'lists that share their numbers, and one that starts elsewhere',
    body: item(1, 0, 'a') + item(2, 0, 'b') + item(3, 0, 'c') + item(3, 0, 'd') + item(0, 0, 'e'),
    parts: numbering(abstract(0, level(0, 'decimal', '%1')) + list(1, 0) + list(2, 0) +
      list(3, 0, '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="7"/></w:lvlOverride>')),
    pages: one(
      serif('90,80.91', '1'), serif('108,80.91', 'a'), serif('90,92.41', '2'), serif('108,92.41', 'b'),
      serif('90,103.91', '7'), serif('108,103.91', 'c'), serif('90,115.41', '8'), serif('108,115.41', 'd'),
      serif('72,126.91', 'e'),
    ),
  },
  {
    name: 'the formats of numbers',
    body: [1, 2, 3, 4, 5].map((id) => item(id, 0, '')).join(''),
    parts: numbering(
      ['upperRoman', 'lowerRoman', 'upperLetter', 'decimalZero', 'chicago']
        .map((format, index) => abstract(index, level(0, format, '%1').replace('<w:start w:val="1"/>', '<w:start w:val="29"/>')) + list(index + 1, index))
        .join(''),
    ),
    pages: one(serif('90,80.91', 'XXIX'), serif('90,92.41', 'xxix'), serif('90,103.91', 'CC'), serif('90,115.41', '29'), serif('90,126.91', '29')),
    warnings: ['unsupported element: numFmt chicago'],
  },
  {
    name: 'bullets of the symbol fonts, as characters that every font has',
    body: [1, 2, 3].map((id) => item(id, 0, 'a')).join(''),
    parts: numbering(
      [['Symbol', '\uf0b7'], ['Wingdings', '\uf0a7'], ['Wingdings', '\uf0fc']]
        .map(([font = '', text = ''], index) =>
          abstract(index, level(0, 'bullet', text, `<w:rPr><w:rFonts w:ascii="${font}"/><w:color w:val="FF0000"/></w:rPr>`)) + list(index + 1, index))
        .join(''),
    ),
    pages: one(
      serif('90,80.91', '•', '10pt FF0000'), serif('108,80.91', 'a'),
      serif('90,92.41', '▪', '10pt FF0000'), serif('108,92.41', 'a'),
      serif('90,103.91', '√', '10pt FF0000'), serif('108,103.91', 'a'),
    ),
    needs: ['Times New Roman: a•√▪'],
  },
  {
    name: 'a number followed by a space or by nothing, and one aligned to the right',
    body: item(1, 0, 'a') + item(2, 0, 'b') + item(3, 0, 'c'),
    parts: numbering(
      abstract(0, level(0, 'decimal', '%1.', '<w:suff w:val="space"/>')) + list(1, 0) +
      abstract(1, level(0, 'decimal', '%1.', '<w:suff w:val="nothing"/>')) + list(2, 1) +
      abstract(2, level(0, 'decimal', '%1.', '<w:lvlJc w:val="right"/>')) + list(3, 2)),
    pages: one(serif('90,80.91', '1. '), serif('100,80.91', 'a'), serif('90,92.41', '1.'), serif('97.5,92.41', 'b'), serif('82.5,103.91', '1.'), serif('108,103.91', 'c')),
  },
  {
    name: 'the indents of a list item: its own, then of the list, then of its style',
    body: item(1, 0, 'a', '<w:ind w:left="200" w:hanging="200"/>') + item(1, 0, 'b', '<w:pStyle w:val="S"/>') + paragraph(run('c'), '<w:pStyle w:val="L"/>'),
    parts: {
      ...numbering(abstract(0, level(0, 'decimal', '%1')) + list(1, 0)),
      ...styles(`<w:style w:type="paragraph" w:styleId="S"><w:pPr><w:ind w:left="2000"/></w:pPr></w:style>
        <w:style w:type="paragraph" w:styleId="L"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:ind w:left="1000"/></w:pPr></w:style>`),
    },
    pages: one(
      serif('72,80.91', '1'), serif('82,80.91', 'a'), serif('90,92.41', '2'), serif('108,92.41', 'b'),
      serif('104,103.91', '3'), serif('122,103.91', 'c'),
    ),
  },
  {
    name: 'headings numbered by the level that names their style',
    body: paragraph(run('a'), '<w:pStyle w:val="H1"/>') + paragraph(run('b'), '<w:pStyle w:val="H2"/>'),
    parts: {
      ...numbering(abstract(0, level(0, 'upperRoman', '%1', '<w:pStyle w:val="H1"/>') + level(1, 'decimal', '%1.%2', '<w:isLgl/><w:pStyle w:val="H2"/>')) + list(1, 0)),
      ...styles(['H1', 'H2'].map((id) => `<w:style w:type="paragraph" w:styleId="${id}"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>`).join('')),
    },
    pages: one(serif('90,80.91', 'I'), serif('108,80.91', 'a'), serif('126,92.41', '1.1'), serif('144,92.41', 'b')),
  },
  {
    name: 'a list that does not exist',
    body: item(9, 0, 'a'),
    pages: one(serif('72,80.91', 'a')),
  },
]

/** 12,700 units make a point. */
const picture = (id: string, width: number, height: number, holder = 'inline', more = '') =>
  `<w:r><w:drawing><wp:${holder}><wp:extent cx="${width * 12700}" cy="${height * 12700}"/><wp:docPr id="1" name="x"/><a:graphic><a:graphicData>
  <pic:pic><pic:nvPicPr/><pic:blipFill><a:blip r:embed="${id}"/>${more}<a:stretch/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:${holder}></w:drawing></w:r>`
const media = (targets: Record<string, string>) => ({
  'word/_rels/document.xml.rels': `<Relationships>${Object.entries(targets)
    .map(([id, target]) => `<Relationship Id="${id}" Target="${target}"/>`)
    .join('')}</Relationships>`,
})
const RED_DOT = png({ width: 1, height: 1, colourType: 2, rows: [[255, 0, 0]] })

const IMAGES: readonly Case[] = [
  {
    // An image stands on the baseline, over the descent of the paragraph mark.
    name: 'an image in a line of text',
    body: paragraph(run('a') + picture('r1', 50, 40) + run('b')) + paragraph(run('c')),
    parts: { ...media({ r1: 'media/dot.png' }), 'word/media/dot.png': RED_DOT },
    pages: one(serif('72,112', 'a'), serif('126.44,112', 'b'), serif('72,123.5', 'c'), 'image 76.44,72 50 x 40 word/media/dot.png'),
  },
  {
    name: 'images that wrap like words, from targets of several forms',
    body: paragraph(picture('r1', 30, 20) + picture('r2', 30, 20), '<w:jc w:val="center"/>') + page(1400, 4000, 'w:left="200" w:right="200"'),
    parts: { ...media({ r1: '/word/media/dot.png', r2: '../other/dot.png' }), 'word/media/dot.png': RED_DOT, 'other/dot.png': RED_DOT },
    pages: [['70 x 200', 'image 20,72 30 x 20 word/media/dot.png', 'image 20,94.59 30 x 20 other/dot.png']],
  },
  {
    name: 'images that cannot be drawn, in an empty place of their size',
    body: paragraph(picture('r1', 50, 40) + run('a')) + paragraph(picture('nowhere', 50, 40) + run('b')),
    parts: { ...media({ r1: 'media/plan.emf' }), 'word/media/plan.emf': 'x' },
    pages: one(serif('122,112', 'a'), serif('122,154.59', 'b')),
    warnings: ['image not drawn: word/media/plan.emf', 'image not drawn: nowhere'],
  },
  {
    name: 'a floating and cropped image in the line, with warnings',
    body: paragraph(picture('r1', 50, 40, 'anchor', '<a:srcRect l="1000"/>') + run('a')),
    parts: { ...media({ r1: 'media/dot.png' }), 'word/media/dot.png': RED_DOT },
    pages: one(serif('122,112', 'a'), 'image 72,72 50 x 40 word/media/dot.png'),
    warnings: ['unsupported element: anchor', 'unsupported element: srcRect'],
  },
  {
    name: 'the first form of alternate content, without its fallback',
    body: `<w:p><w:r><mc:AlternateContent><mc:Choice>${picture('r1', 50, 40).replace(/^<w:r>|<\/w:r>$/g, '')}</mc:Choice>
      <mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r></w:p>`,
    parts: { ...media({ r1: 'media/dot.png' }), 'word/media/dot.png': RED_DOT },
    pages: one('image 72,72 50 x 40 word/media/dot.png'),
  },
]

/** Since Word 2013 the edge of a table lines up with the margin. */
const MODERN = settings('<w:compatSetting w:name="compatibilityMode" w:val="15"/>')
const cell = (text: string, more = '', width = 0) =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="${width ? 'dxa' : 'auto'}"/>${more}</w:tcPr>${text.startsWith('<') ? text : paragraph(run(text))}</w:tc>`
const row = (cells: string, more = '') => `<w:tr><w:trPr>${more}</w:trPr>${cells}</w:tr>`
const FLUSH = '<w:tblCellMar><w:left w:w="0"/><w:right w:w="0"/></w:tblCellMar>'
/** Without cell margins unless `more` leaves them. Columns are in twips. */
const table = (columns: number[], rows: string, more = FLUSH) =>
  `<w:tbl><w:tblPr>${more}</w:tblPr><w:tblGrid>${columns.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`
const border = (side: string, size: number, colour = '000000', style = 'single') =>
  `<w:${side} w:val="${style}" w:sz="${size}" w:color="${colour}"/>`
const ALL_SIDES = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
const lines = (...texts: string[]) => `<w:p><w:r>${texts.map((text) => `<w:t>${text}</w:t>`).join('<w:br/>')}</w:r></w:p>`
const SMALL_PAGE = page(4000, 1400, 'w:left="200" w:right="200" w:top="400" w:bottom="400"')

const TABLES: readonly Case[] = [
  {
    // Without a style, a cell has 115 twips on its left and on its right.
    name: 'the cells of a table side by side, and rows as tall as their tallest cell',
    body: table([2000, 1000], row(cell('A') + cell('aaaa bbbb cccc')) + row(cell('C') + cell('D')), '') + paragraph(run('after')),
    parts: MODERN,
    pages: one(
      serif('77.75,80.91', 'A'), serif('177.75,80.91', 'aaaa '), serif('177.75,92.41', 'bbbb '), serif('177.75,103.91', 'cccc'),
      serif('77.75,115.41', 'C'), serif('177.75,115.41', 'D'), serif('72,126.91', 'after'),
    ),
  },
  {
    name: 'a table of an older document, with its text on the margin',
    body: table([2000], row(cell('A')), ''),
    pages: one(serif('72,80.91', 'A')),
  },
  {
    // A border takes its height above the row and stands astride the edge of a column.
    name: 'the borders of a table',
    body: table([2000, 2000], row(cell('A') + cell('B')), FLUSH + `<w:tblBorders>${ALL_SIDES.map((side) => border(side, 8)).join('')}</w:tblBorders>`) + paragraph(run('after')),
    parts: MODERN,
    pages: one(
      serif('72,81.91', 'A'), serif('172,81.91', 'B'), serif('72,94.41', 'after'),
      'fill 71.5,72 201 x 1 000000', 'fill 71.5,72 1 x 12.5 000000', 'fill 171.5,72 1 x 12.5 000000', 'fill 271.5,72 1 x 12.5 000000',
      'fill 71.5,84.5 201 x 1 000000',
    ),
  },
  {
    name: 'the wider of two borders that meet, and a border that a cell removes',
    body: table([2000, 2000], row(
      cell('A', `<w:tcBorders>${border('right', 8, 'FF0000')}${border('top', 8, '00FF00', 'nil')}</w:tcBorders>`) +
      cell('B', `<w:tcBorders>${border('left', 16, '0000FF')}</w:tcBorders>`)), FLUSH + `<w:tblBorders>${border('top', 16)}</w:tblBorders>`),
    parts: MODERN,
    pages: one(serif('72,82.91', 'A'), serif('172,82.91', 'B'), 'fill 171,72 101 x 2 000000', 'fill 171,72 2 x 13.5 0000FF'),
  },
  {
    name: 'a border in a style that is drawn as a plain line',
    body: table([2000], row(cell('A', `<w:tcBorders>${border('top', 8, 'auto', 'dashed')}</w:tcBorders>`))),
    parts: MODERN,
    pages: one(serif('72,81.91', 'A'), 'fill 72,72 100 x 1 000000'),
    warnings: ['unsupported element: border dashed'],
  },
  {
    name: 'the shading and the margins of cells',
    body: table([2000, 2000], row(cell('A', '<w:shd w:val="clear" w:fill="00FFFF"/>') +
      cell('B', '<w:tcMar><w:top w:w="100"/><w:left w:w="200"/><w:bottom w:w="60"/></w:tcMar>'))) + paragraph(run('after')),
    parts: MODERN,
    pages: one(serif('72,80.91', 'A'), serif('182,85.91', 'B'), serif('72,100.41', 'after'), 'fill 72,72 100 x 19.5 00FFFF'),
  },
  {
    name: 'merged cells, across columns and down rows',
    body: table([2000, 2000, 2000],
      row(cell('A', '<w:gridSpan w:val="2"/>') + cell('B')) +
      row(cell(lines('C', 'c', 'c'), '<w:vMerge w:val="restart"/>') + cell('D') + cell('E')) +
      row(cell('', '<w:vMerge/>') + cell('F') + cell('G'))) + paragraph(run('after')),
    parts: MODERN,
    pages: one(
      serif('72,80.91', 'A'), serif('272,80.91', 'B'),
      serif('72,92.41', 'C'), serif('172,92.41', 'D'), serif('272,92.41', 'E'),
      serif('72,103.91', 'c'), serif('72,115.41', 'c'), serif('172,103.91', 'F'), serif('272,103.91', 'G'),
      serif('72,126.91', 'after'),
    ),
  },
  {
    name: 'the height of rows, and text in the middle or at the bottom',
    body: table([2000, 2000], row(cell('A', '<w:vAlign w:val="center"/>') + cell('B', '<w:vAlign w:val="bottom"/>'), '<w:trHeight w:val="800"/>') +
      row(cell(lines('C', 'D')), '<w:trHeight w:val="200" w:hRule="exact"/>')) + paragraph(run('after')),
    parts: MODERN,
    pages: one(serif('72,95.16', 'A'), serif('172,109.41', 'B'), serif('72,120.91', 'C'), serif('72,132.41', 'D'), serif('72,130.91', 'after')),
  },
  {
    name: 'where a table stands: indented, centred, on the right',
    body: table([2000], row(cell('A')), `${FLUSH}<w:tblInd w:w="400" w:type="dxa"/>`) + paragraph('') +
      table([2000], row(cell('B')), `${FLUSH}<w:jc w:val="center"/><w:tblInd w:w="400" w:type="dxa"/>`) + paragraph('') +
      table([2000], row(cell('C')), `${FLUSH}<w:jc w:val="right"/>`),
    parts: MODERN,
    pages: one(serif('92,80.91', 'A'), serif('256,103.91', 'B'), serif('440,126.91', 'C')),
  },
  {
    name: 'the widths of columns: from the cells, as shares, and stretched to the table',
    body: table([100, 100], row(cell('A', '', 2000) + cell('B', '', 2000))) + paragraph('') +
      table([], row('<w:tc><w:tcPr><w:tcW w:w="1250" w:type="pct"/></w:tcPr><w:p/></w:tc>' + cell('C')), `${FLUSH}<w:tblW w:w="5000" w:type="pct"/>`) + paragraph('') +
      table([1000, 1000], row(cell('D') + cell('E')), `${FLUSH}<w:tblW w:w="4000" w:type="dxa"/>`),
    parts: MODERN,
    pages: one(serif('72,80.91', 'A'), serif('172,80.91', 'B'), serif('189,103.91', 'C'), serif('72,126.91', 'D'), serif('172,126.91', 'E')),
  },
  {
    name: 'a table that gives no width, in columns of one width',
    body: table([], row(cell('A') + cell('B'))),
    parts: MODERN,
    pages: one(serif('72,80.91', 'A'), serif('306,80.91', 'B')),
    warnings: ['unsupported element: autofit'],
  },
  {
    name: 'a table wider than the page, narrowed to it unless its layout is fixed',
    body: table([10000, 10000], row(cell('A') + cell('B'))) + paragraph('') +
      table([10000, 10000], row(cell('C') + cell('D')), `${FLUSH}<w:tblLayout w:type="fixed"/>`),
    parts: MODERN,
    pages: one(serif('72,80.91', 'A'), serif('306,80.91', 'B'), serif('72,103.91', 'C'), serif('572,103.91', 'D')),
  },
  {
    name: 'a table inside a cell',
    body: table([4000], row(cell(table([1000, 1000], row(cell('A') + cell('B'))) + paragraph(run('C'))))),
    parts: MODERN,
    pages: one(serif('72,80.91', 'A'), serif('122,80.91', 'B'), serif('72,92.41', 'C')),
  },
  {
    name: 'the space around the paragraphs of a cell',
    body: table([2000], row(cell(spaced('A', 'w:before="100" w:after="100"') + spaced('B', 'w:before="200" w:after="60"')))) + paragraph(run('after')),
    parts: MODERN,
    pages: one(serif('72,85.91', 'A'), serif('72,107.41', 'B'), serif('72,121.91', 'after')),
  },
  {
    name: 'a row cut between its lines at the end of a page',
    body: table([2000, 1600], row(cell(lines('a', 'b', 'c')) + cell('d'))) + SMALL_PAGE,
    parts: MODERN,
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,40.41', 'b'), serif('110,28.91', 'd')], ['200 x 70', serif('10,28.91', 'c')]],
  },
  {
    name: 'a row that must stay whole, on the next page',
    body: paragraph(run('x')) + table([2000], row(cell(lines('a', 'b')), '<w:cantSplit/>')) + SMALL_PAGE,
    parts: MODERN,
    pages: [['200 x 70', serif('10,28.91', 'x')], ['200 x 70', serif('10,28.91', 'a'), serif('10,40.41', 'b')]],
  },
  {
    name: 'a header row repeated on each page, with the border under the last row',
    body: table([2000], row(cell('H'), '<w:tblHeader/>') + row(cell('a')) + row(cell('b')), `${FLUSH}<w:tblBorders>${border('insideH', 8)}</w:tblBorders>`) + SMALL_PAGE,
    parts: MODERN,
    pages: [
      ['200 x 70', serif('10,28.91', 'H'), serif('10,41.41', 'a'), 'fill 10,31.5 100 x 1 000000', 'fill 10,44 100 x 1 000000'],
      ['200 x 70', serif('10,28.91', 'H'), serif('10,41.41', 'b'), 'fill 10,31.5 100 x 1 000000'],
    ],
  },
  {
    name: 'a line taller than the page inside a row',
    body: table([2000], row(cell(paragraph(run('a', '<w:sz w:val="100"/>')) + paragraph(run('b'))))) + SMALL_PAGE,
    parts: MODERN,
    pages: [['200 x 70', serif('10,64.56', 'a', '50pt')], ['200 x 70', serif('10,28.91', 'b')]],
  },
  {
    name: 'a table style: its borders, its margins, its text and its first row',
    body: table([2000, 2000], row(cell('A') + cell('B')) + row(cell('C') + cell(paragraph(run('D', '<w:color w:val="0000FF"/>')))),
      '<w:tblStyle w:val="Grid"/><w:tblLook w:firstRow="1" w:noHBand="1"/>') + spaced('after', ''),
    parts: {
      ...MODERN,
      ...styles(`<w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="200"/></w:pPr></w:pPrDefault></w:docDefaults>
        <w:style w:type="table" w:styleId="Base"><w:tblPr><w:tblBorders>${border('insideH', 8)}</w:tblBorders><w:tblCellMar><w:left w:w="100"/></w:tblCellMar></w:tblPr></w:style>
        <w:style w:type="table" w:styleId="Grid"><w:basedOn w:val="Base"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="00FF00"/></w:rPr>
        <w:tblStylePr w:type="firstRow"><w:rPr><w:color w:val="FF0000"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="EEEEEE"/></w:tcPr></w:tblStylePr>
        <w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:fill="123456"/></w:tcPr></w:tblStylePr></w:style>`),
    },
    pages: one(
      serif('77,80.91', 'A', '10pt FF0000'), serif('177,80.91', 'B', '10pt FF0000'),
      serif('77,93.41', 'C', '10pt 00FF00'), serif('177,93.41', 'D', '10pt 0000FF'), serif('72,104.91', 'after'),
      'fill 72,72 200 x 11.5 EEEEEE', 'fill 72,83.5 200 x 1 000000',
    ),
  },
  {
    name: 'the bands, the last row and the columns of a table style',
    body: table([2000, 2000], ['A', 'B', 'C', 'D'].map((text) => row(cell(text) + cell('x'))).join(''), `${FLUSH}<w:tblStyle w:val="T"/><w:tblLook w:val="0560"/>`),
    parts: {
      ...MODERN,
      ...styles(`<w:style w:type="table" w:default="1" w:styleId="T">${[['firstRow', 'AA0000'], ['lastRow', 'BB0000'], ['firstCol', 'CC0000'], ['lastCol', 'DD0000'], ['band1Horz', 'EE0000'], ['band2Horz', 'FF0000']]
        .map(([type, colour]) => `<w:tblStylePr w:type="${type}"><w:tcPr><w:shd w:val="clear" w:fill="${colour}"/></w:tcPr></w:tblStylePr>`).join('')}</w:style>`),
    },
    pages: one(
      serif('72,80.91', 'A'), serif('172,80.91', 'x'), serif('72,92.41', 'B'), serif('172,92.41', 'x'),
      serif('72,103.91', 'C'), serif('172,103.91', 'x'), serif('72,115.41', 'D'), serif('172,115.41', 'x'),
      'fill 72,72 100 x 11.5 AA0000', 'fill 172,72 100 x 46 DD0000', 'fill 72,83.5 100 x 11.5 EE0000',
      'fill 72,95 100 x 11.5 FF0000', 'fill 72,106.5 100 x 11.5 BB0000',
    ),
  },
  {
    name: 'a list and an image inside a table',
    body: table([4000], row(cell(item(1, 0, 'a') + paragraph(picture('r1', 20, 30))))),
    parts: { ...MODERN, ...numbering(abstract(0, level(0, 'decimal', '%1.')) + list(1, 0)), ...media({ r1: 'media/dot.png' }), 'word/media/dot.png': RED_DOT },
    pages: one(serif('90,80.91', '1.'), serif('108,80.91', 'a'), 'image 72,83.5 20 x 30 word/media/dot.png'),
  },
  {
    name: 'rows that start after some columns, and damaged merges',
    body: table([1000, 1000, 1000], row(cell('A', '<w:vMerge/>') + cell('B', '<w:gridSpan w:val="0"/>')) + row(cell('C'), '<w:gridBefore w:val="2"/>') + '<w:tr/>'),
    parts: MODERN,
    pages: one(serif('72,80.91', 'A'), serif('122,80.91', 'B'), serif('172,92.41', 'C')),
  },
]

const LINKS = {
  'word/_rels/document.xml.rels': `<Relationships>
    <Relationship Id="r1" Target="https://example.com/a?b=1&amp;c=2" TargetMode="External"/>
    <Relationship Id="r2" Target="javascript:alert(1)" TargetMode="External"/></Relationships>`,
}
const borders = (content: string) => `<w:pBdr>${content}</w:pBdr>`
const edge = (side: string, size: number, space: number) => `<w:${side} w:val="single" w:sz="${size}" w:space="${space}" w:color="FF0000"/>`
const BOX = borders(['top', 'left', 'bottom', 'right'].map((side) => edge(side, 8, 4)).join(''))
const section = (more: string) => `<w:sectPr><w:pgSz w:w="4000" w:h="1400"/><w:pgMar w:left="200" w:right="200" w:top="400" w:bottom="400"/>${more}</w:sectPr>`

/** What a page has beside its text: links, lines and the rules on where it may end. */
const DETAILS: readonly Case[] = [
  {
    // Smaller characters that leave the height of the line as it is.
    name: 'text above and below the line',
    body: paragraph(run('a') + run('b', '<w:vertAlign w:val="superscript"/>') + run('c', '<w:vertAlign w:val="subscript"/>') + run('d', '<w:vertAlign w:val="baseline"/>')) + paragraph(run('e')),
    pages: one(serif('72,80.91', 'a'), serif('76.44,77.58', 'b', '6.5pt'), serif('79.69,82.31', 'c', '6.5pt'), serif('82.57,80.91', 'd'), serif('72,92.41', 'e')),
  },
  {
    name: 'a line under a paragraph, before the space that follows it',
    body: paragraph(run('A'), `${borders(edge('bottom', 6, 1))}<w:spacing w:after="100"/>`) + paragraph(run('B')),
    pages: one(serif('72,80.91', 'A'), serif('72,99.16', 'B'), 'fill 72,84.5 468 x 0.75 FF0000'),
  },
  {
    name: 'a line under the last line only of a paragraph',
    body: paragraph(run('aaaa') + '<w:r><w:br/></w:r>' + run('b'), borders(edge('bottom', 6, 1))),
    pages: one(serif('72,80.91', 'aaaa'), serif('72,92.41', 'b'), 'fill 72,96 468 x 0.75 FF0000'),
  },
  {
    // The lines at the sides stand outside the indents.
    name: 'one box around two paragraphs with the same borders',
    body: ['A', 'B'].map((text) => paragraph(run(text), `${BOX}<w:spacing w:after="100"/><w:ind w:left="200" w:right="200"/>`)).join('') + paragraph(run('C')),
    pages: one(
      serif('82,85.91', 'A'), serif('82,102.41', 'B'), serif('72,123.91', 'C'),
      'fill 77,72 458 x 1 FF0000', 'fill 77,72 1 x 38 FF0000', 'fill 534,72 1 x 38 FF0000', 'fill 77,109 458 x 1 FF0000',
    ),
  },
  {
    name: 'a line between paragraphs with the same borders',
    body: ['A', 'B'].map((text) => paragraph(run(text), borders(edge('between', 8, 2)))).join(''),
    pages: one(serif('72,80.91', 'A'), serif('72,95.41', 'B'), 'fill 72,85.5 468 x 1 FF0000'),
  },
  {
    name: 'a paragraph border in a style that is drawn as a plain line',
    body: paragraph(run('A'), borders('<w:bottom w:val="double" w:sz="8" w:color="auto"/><w:top w:val="nil"/>')),
    pages: one(serif('72,80.91', 'A'), 'fill 72,83.5 468 x 1 000000'),
    warnings: ['unsupported element: border double'],
  },
  {
    name: 'a heading on the page of the text it goes with',
    body: spaced('a', 'w:after="0"') + paragraph(run('b'), '<w:keepNext/>') + paragraph(run('c')) + SMALL_PAGE,
    pages: [['200 x 70', serif('10,28.91', 'a')], ['200 x 70', serif('10,28.91', 'b'), serif('10,40.41', 'c')]],
  },
  {
    name: 'a heading on the page of the table it goes with, without the space above it',
    body: paragraph(run('a')) + paragraph(run('b'), '<w:keepNext/><w:spacing w:before="40" w:after="60"/>') + table([2000], row(cell('c'), '<w:cantSplit/>')) + SMALL_PAGE,
    parts: MODERN,
    pages: [['200 x 70', serif('10,28.91', 'a')], ['200 x 70', serif('10,28.91', 'b'), serif('10,43.41', 'c')]],
  },
  {
    name: 'headings that fill more than a page, without keeping them together',
    body: ['a', 'b', 'c'].map((text) => paragraph(run(text), '<w:keepNext/>')).join('') + SMALL_PAGE,
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,40.41', 'b')], ['200 x 70', serif('10,28.91', 'c')]],
  },
  {
    name: 'a heading before a page break, and one that ends the text',
    body: paragraph(run('a'), '<w:keepNext/>') + paragraph('<w:r><w:br w:type="page"/></w:r>' + run('b'), '<w:keepNext/>') + SMALL_PAGE,
    pages: [['200 x 70', serif('10,28.91', 'a')], ['200 x 70', serif('10,28.91', 'b')]],
  },
  {
    name: 'a table that starts on the next page, without a line on the page before',
    body: paragraph(run('a')) + paragraph(run('b')) + table([2000], row(cell('c')), `${FLUSH}<w:tblBorders>${border('top', 8)}</w:tblBorders>`) + SMALL_PAGE,
    parts: MODERN,
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,40.41', 'b')], ['200 x 70', serif('10,29.91', 'c'), 'fill 10,20 100 x 1 000000']],
  },
  {
    name: 'a section in one column, without a grid',
    body: paragraph(run('a')) + section('<w:cols w:space="720"/><w:docGrid w:linePitch="360"/>'),
    pages: [['200 x 70', serif('10,28.91', 'a')]],
  },
  {
    name: 'a section in columns and on a grid, with warnings',
    body: paragraph(run('a')) + section('<w:cols w:num="2"/><w:docGrid w:type="lines" w:linePitch="360"/>'),
    pages: [['200 x 70', serif('10,28.91', 'a')]],
    warnings: ['unsupported element: cols', 'unsupported element: docGrid'],
  },
  {
    name: 'links on their text',
    body: `<w:p>${run('a ')}<w:hyperlink r:id="r1">${run('b')}${run('c', '<w:b/>')}</w:hyperlink>${run('d')}</w:p>`,
    parts: LINKS,
    fonts: SERIF_FAMILY,
    pages: one(
      serif('72,80.91', 'a '), serif('78.94,80.91', 'b'), '83.94,80.91 10pt Liberation Serif Bold | c', serif('88.38,80.91', 'd'),
      'link 78.94,72 9.44 x 11.07 https://example.com/a?b=1&c=2',
    ),
  },
  {
    name: 'a link that could run a program, as text',
    body: `<w:p><w:hyperlink r:id="r2">${run('a')}</w:hyperlink><w:hyperlink w:anchor="x">${run('b')}</w:hyperlink></w:p>`,
    parts: LINKS,
    pages: one(serif('72,80.91', 'ab')),
    warnings: ['unsupported element: hyperlink'],
  },
  {
    name: 'a row with its own margins, borders and shading',
    body: table([2000], row(cell('a')) + `<w:tr><w:tblPrEx><w:tblBorders>${border('top', 8)}</w:tblBorders><w:shd w:val="clear" w:fill="EEEEEE"/>
      <w:tblCellMar><w:top w:w="100"/><w:left w:w="200"/></w:tblCellMar></w:tblPrEx>${cell('b')}</w:tr>` + row(cell('c'))),
    parts: MODERN,
    pages: one(serif('72,80.91', 'a'), serif('82,97.41', 'b'), serif('72,108.91', 'c'), 'fill 72,83.5 100 x 16.5 EEEEEE'),
  },
  {
    name: 'a row with its own width, with a warning',
    body: table([2000], `<w:tr><w:tblPrEx><w:tblW w:w="9000" w:type="dxa"/></w:tblPrEx>${cell('a')}</w:tr>`),
    parts: MODERN,
    pages: one(serif('72,80.91', 'a')),
    warnings: ['unsupported element: tblPrEx'],
  },
]

const headers = (names: Record<string, string>, more: Record<string, string> = {}) => ({
  'word/_rels/document.xml.rels': `<Relationships>${Object.keys(names).map((name) => `<Relationship Id="${name}" Target="${name}.xml"/>`).join('')}</Relationships>`,
  ...Object.fromEntries(Object.entries(names).map(([name, body]) => [`word/${name}.xml`, `<w:hdr>${body}</w:hdr>`])),
  ...more,
})
const reference = (kind: 'header' | 'footer', type: string, id: string) => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`
/** A page with room for two lines of text, and 5 points between its edges and what repeats on it. */
const headed = (references: string, more = '', top = 400) =>
  `<w:sectPr>${references}<w:pgSz w:w="4000" w:h="1400"/><w:pgMar w:left="200" w:right="200" w:top="${top}" w:bottom="400" w:header="100" w:footer="100"/>${more}</w:sectPr>`
const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const field = (instruction: string, result: string) =>
  `${char('begin')}<w:r><w:instrText>${instruction}</w:instrText></w:r>${char('separate')}${run(result)}${char('end')}`
const BREAK = '<w:r><w:br w:type="page"/></w:r>'

/** Text that repeats on each page. */
const HEADERS: readonly Case[] = [
  {
    // Some programs write the character where Word writes `w:tab`.
    name: 'a tab character inside text as a tab',
    body: paragraph(run('a\tb'), '<w:tabs><w:tab w:val="right" w:pos="2000"/></w:tabs>'),
    pages: one(serif('72,80.91', 'a'), serif('167,80.91', 'b')),
  },
  {
    name: 'a header and a footer with the page number and the page count',
    body: ['a', 'b', 'c'].map((text) => paragraph(run(text))).join('') + headed(reference('header', 'default', 'h') + reference('footer', 'default', 'f')),
    parts: headers({ h: paragraph(run('H')), f: paragraph(field(' PAGE ', '9') + run('/') + `<w:fldSimple w:instr="NUMPAGES">${run('9')}</w:fldSimple>`) }),
    needs: ['Times New Roman: /0123456789Habc'],
    pages: [
      ['200 x 70', serif('10,28.91', 'a'), serif('10,40.41', 'b'), serif('10,13.91', 'H'), serif('10,62.41', '1'), serif('15,62.41', '/'), serif('17.78,62.41', '2')],
      ['200 x 70', serif('10,28.91', 'c'), serif('10,13.91', 'H'), serif('10,62.41', '2'), serif('15,62.41', '/'), serif('17.78,62.41', '2')],
    ],
  },
  {
    name: 'a field without a result, in a header',
    body: paragraph(run('a')) + headed(reference('header', 'default', 'h')),
    parts: headers({ h: `<w:p><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:fldChar w:fldCharType="begin"/><w:instrText>PAGE \\* ROMAN \\* MERGEFORMAT</w:instrText><w:fldChar w:fldCharType="end"/></w:r></w:p>` }),
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,13.91', 'I', '10pt FF0000')]],
  },
  {
    name: 'text below a tall header',
    body: paragraph(run('a')) + paragraph(run('b')) + headed(reference('header', 'default', 'h')),
    parts: headers({ h: lines('H', 'I') }),
    pages: ['a', 'b'].map((text) => ['200 x 70', serif('10,36.91', text), serif('10,13.91', 'H'), serif('10,25.41', 'I')]),
  },
  {
    name: 'text above a tall footer',
    body: paragraph(run('a')) + paragraph(run('b')) + headed(reference('footer', 'default', 'f')),
    parts: headers({ f: lines('F', 'G') }),
    pages: ['a', 'b'].map((text) => ['200 x 70', serif('10,28.91', text), serif('10,50.91', 'F'), serif('10,62.41', 'G')]),
  },
  {
    // A negative margin holds whatever the height of the header.
    name: 'text that a tall header does not move',
    body: paragraph(run('a')) + headed(reference('header', 'default', 'h'), '', -400),
    parts: headers({ h: lines('H', 'I') }),
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,13.91', 'H'), serif('10,25.41', 'I')]],
  },
  {
    name: 'other headers on the first page and on even pages, from a page number on',
    body: paragraph(run('a') + BREAK + run('b') + BREAK + run('c')) +
      headed(['first', 'even', 'default'].map((type) => reference('header', type, type)).join(''), '<w:pgNumType w:start="4" w:fmt="lowerRoman"/><w:titlePg/>'),
    parts: headers({ first: paragraph(run('F')), even: paragraph(run('E')), default: paragraph(run('D') + field('PAGE', '9')) },
      { 'word/settings.xml': '<w:settings><w:evenAndOddHeaders/></w:settings>' }),
    pages: [
      ['200 x 70', serif('10,28.91', 'a'), serif('10,13.91', 'F')],
      ['200 x 70', serif('10,28.91', 'b'), serif('10,13.91', 'D'), serif('17.22,13.91', 'v')],
      ['200 x 70', serif('10,28.91', 'c'), serif('10,13.91', 'E')],
    ],
  },
  {
    name: 'headers for the first page and for even pages that are turned off',
    body: paragraph(run('a')) + headed(['first', 'even', 'default'].map((type) => reference('header', type, type)).join(''), '<w:titlePg w:val="0"/>'),
    parts: headers({ first: paragraph(run('F')), even: paragraph(run('E')), default: paragraph(run('D')) }),
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,13.91', 'D')]],
  },
  {
    name: 'a header with the links of its own part, a border and a table',
    body: paragraph(run('a')) + headed(reference('header', 'default', 'h')),
    parts: headers({ h: table([2000], row(cell(`<w:p><w:hyperlink r:id="r1">${run('H')}</w:hyperlink></w:p>`)), `${FLUSH}<w:tblBorders>${border('top', 8)}</w:tblBorders>`) },
      { ...MODERN, 'word/_rels/h.xml.rels': LINKS['word/_rels/document.xml.rels'] }),
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,14.91', 'H'), 'fill 10,5 100 x 1 000000', 'link 10,6 7.22 x 11.07 https://example.com/a?b=1&c=2']],
  },
  {
    name: 'fields with the result that the file holds, with warnings',
    body: paragraph(field('DATE', 'a') + field('PAGE', 'b') + char('begin') + run('x') + char('separate') + field('REF x', 'c') + char('end')),
    pages: one(serif('72,80.91', 'abc')),
    warnings: ['unsupported element: field DATE', 'unsupported element: field PAGE', 'unsupported element: field REF', 'unsupported element: fldChar'],
  },
  {
    name: 'page numbers in a form that is not supported, with a warning',
    body: paragraph(run('a')) + headed(reference('header', 'default', 'h'), '<w:pgNumType w:fmt="hebrew1"/>'),
    parts: headers({ h: paragraph(field('PAGE', '9')) }),
    pages: [['200 x 70', serif('10,28.91', 'a'), serif('10,13.91', '1')]],
    warnings: ['unsupported element: pgNumType'],
  },
]

/** One paragraph with these lines. */
const broken = (texts: string, format = '') => paragraph([...texts].map((text) => run(text)).join('<w:r><w:br/></w:r>'), format)
/** A page with room for this many lines. */
const roomFor = (count: number) => page(4000, 840 + 230 * count, 'w:left="200" w:right="200" w:top="400" w:bottom="400"')
const pagesOf = (count: number, ...pages: string[]) =>
  pages.map((texts) => [`200 x ${42 + 11.5 * count}`, ...[...texts].map((text, index) => serif(`10,${(28.91 + 11.5 * index).toFixed(2)}`, text))])

/** The first and the last line of a paragraph never stand alone on a page. */
const LONE_LINES: readonly Case[] = [
  { name: 'a last line with the line before it', body: broken('abcd') + roomFor(3), pages: pagesOf(3, 'ab', 'cd') },
  { name: 'a first line with the line after it', body: paragraph(run('x')).repeat(2) + broken('abcd') + roomFor(3), pages: pagesOf(3, 'xx', 'ab', 'cd') },
  { name: 'a paragraph of two lines on one page', body: paragraph(run('x')).repeat(2) + broken('ab') + roomFor(3), pages: pagesOf(3, 'xx', 'ab') },
  { name: 'a paragraph of three lines on one page', body: paragraph(run('x')) + broken('abc') + roomFor(3), pages: pagesOf(3, 'x', 'abc') },
  { name: 'a heading with a paragraph that moves', body: paragraph(run('x')) + paragraph(run('h'), '<w:keepNext/>') + broken('abc') + roomFor(4), pages: pagesOf(4, 'x', 'habc') },
  { name: 'a paragraph of three lines on pages with room for two', body: broken('abc') + roomFor(2), pages: pagesOf(2, 'ab', 'c') },
  { name: 'a lone last line that the paragraph allows', body: broken('abcd', '<w:widowControl w:val="0"/>') + roomFor(3), pages: pagesOf(3, 'abc', 'd') },
  {
    name: 'a lone last line that a style allows',
    body: broken('abcd') + roomFor(3),
    parts: styles('<w:docDefaults><w:pPrDefault><w:pPr><w:widowControl w:val="0"/></w:pPr></w:pPrDefault></w:docDefaults>'),
    pages: pagesOf(3, 'abc', 'd'),
  },
  // Word ignores the rule there.
  { name: 'a lone last line in a table', body: table([2000], row(cell(broken('abcd')))) + roomFor(3), parts: MODERN, pages: pagesOf(3, 'abc', 'd') },
]

export const CASES: readonly Case[] = [
  ...HEADERS,
  ...LONE_LINES,
  ...DETAILS,
  ...FORMATTING,
  ...LISTS,
  ...IMAGES,
  ...TABLES,
  {
    name: 'an empty document',
    body: '',
    pages: [
      ['612 x 792'],
    ],
  },
  {
    name: 'an empty document without a font',
    body: '', fonts: [],
    pages: [
      ['612 x 792'],
    ],
  },
  {
    name: 'text without a font',
    body: paragraph(run('a')), fonts: [],
    fails: 'at least one font is needed',
  },
  {
    name: 'the page size',
    body: '<w:p/><w:sectPr><w:pgSz w:w="11900" w:h="16840"/></w:sectPr>',
    pages: [
      ['595 x 842'],
    ],
  },
  {
    name: 'paragraphs under each other',
    body: paragraph(run('One')) + paragraph(run('Two')),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | One',
        '72,92.41 10pt Liberation Serif | Two',
      ],
    ],
  },
  {
    name: 'wrapping',
    body: paragraph(run('aaaa bbbb cccc')) + page(2000, 4000, 'w:left="300" w:right="500" w:top="400" w:bottom="400"'),
    pages: [
      [
        '100 x 200',
        '15,28.91 10pt Liberation Serif | aaaa bbbb ',
        '15,40.41 10pt Liberation Serif | cccc',
      ],
    ],
  },
  {
    name: 'automatic page breaks',
    body: paragraph(run('Line')).repeat(3) + page(4000, 1400, 'w:left="200" w:right="200" w:top="400" w:bottom="400"'),
    pages: [
      [
        '200 x 70',
        '10,28.91 10pt Liberation Serif | Line',
        '10,40.41 10pt Liberation Serif | Line',
      ],
      [
        '200 x 70',
        '10,28.91 10pt Liberation Serif | Line',
      ],
    ],
  },
  {
    name: 'long text over pages',
    firstRunsOnly: true, body: paragraph(run(LOREM.repeat(8)) + run(LOREM, '<w:b/>')).repeat(30), fonts: SERIF_FAMILY,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | The parties agree that this clause survives the end of the contract. The parties agree that this clause survives the end ',
      ],
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | survives the end of the contract. The parties agree that this clause survives the end of the contract. The parties agree ',
      ],
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | The parties agree that this clause survives the end of the contract. ',
      ],
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | The parties agree that this clause survives the end of the contract. The parties agree that this clause survives the end ',
      ],
    ],
  },
  {
    name: 'mixed sizes',
    body: paragraph(run('aa', '<w:sz w:val="20"/>') + run('bb', '<w:sz w:val="40"/>')),
    pages: [
      [
        '612 x 792',
        '72,89.82 10pt Liberation Serif | aa',
        '80.88,89.82 20pt Liberation Serif | bb',
      ],
    ],
  },
  {
    name: 'bold and italic',
    body: paragraph(run('r') + run('b', '<w:b/>') + run('i', '<w:i/>') + run('x', '<w:b/><w:i/>')),
    fonts: SERIF_FAMILY,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | r',
        '75.33,80.91 10pt Liberation Serif Bold | b',
        '80.89,80.91 10pt Liberation Serif Italic | i',
        '83.67,80.91 10pt Liberation Serif Bold Italic | x',
      ],
    ],
  },
  {
    name: 'toggles set off',
    body: ['0', 'false', 'off', '1', 'true'].map((value) => paragraph(run('r', `<w:b w:val="${value}"/>`))).join(''),
    fonts: SERIF_FAMILY,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | r',
        '72,92.41 10pt Liberation Serif | r',
        '72,103.91 10pt Liberation Serif | r',
        '72,115.41 10pt Liberation Serif Bold | r',
        '72,126.91 10pt Liberation Serif Bold | r',
      ],
    ],
  },
  {
    name: 'line breaks',
    body: '<w:p><w:r><w:t>One</w:t><w:br/><w:br/><w:t>Two</w:t></w:r></w:p>',
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | One',
        '72,103.91 10pt Liberation Serif | Two',
      ],
    ],
  },
  {
    name: 'page breaks',
    body: '<w:p><w:r><w:t>One</w:t><w:br w:type="page"/><w:t>Two</w:t></w:r></w:p>',
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | One',
      ],
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | Two',
      ],
    ],
  },
  {
    name: 'alignment',
    body: ['left', 'start', 'center', 'right', 'end', 'both']
      .map((value) => paragraph(run('aaaa ') + run('b '), `<w:jc w:val="${value}"/>`))
      .join(''),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | aaaa b ',
        '72,92.41 10pt Liberation Serif | aaaa b ',
        '293.37,103.91 10pt Liberation Serif | aaaa b ',
        '514.75,115.41 10pt Liberation Serif | aaaa b ',
        '514.75,126.91 10pt Liberation Serif | aaaa b ',
        '72,138.41 10pt Liberation Serif | aaaa b ',
      ],
    ],
    warnings: ['unsupported element: jc'],
  },
  {
    name: 'words longer than a line',
    body: paragraph(run('a bbbbbbbbbb c')) + NARROW,
    pages: [
      [
        '44 x 200',
        '10,80.91 10pt Liberation Serif | a ',
        '10,92.41 10pt Liberation Serif | bbbb',
        '10,103.91 10pt Liberation Serif | bbbb',
        '10,115.41 10pt Liberation Serif | bb c',
      ],
    ],
  },
  {
    name: 'a word whose last letter overflows',
    body: paragraph(run('a bbbW')) + NARROW,
    pages: [
      [
        '44 x 200',
        '10,80.91 10pt Liberation Serif | a ',
        '10,92.41 10pt Liberation Serif | bbb',
        '10,103.91 10pt Liberation Serif | W',
      ],
    ],
  },
  {
    name: 'a large word at the end of a line',
    body: paragraph(run('aa ', '<w:sz w:val="40"/>') + run('bbbbb cccc', '<w:sz w:val="16"/>')) + NARROW,
    pages: [
      [
        '44 x 200',
        '10,89.82 20pt Liberation Serif | aa ',
        '10,102.13 8pt Liberation Serif | bbbbb ',
        '10,111.33 8pt Liberation Serif | cccc',
      ],
    ],
  },
  {
    name: 'lines taller than the page',
    body: paragraph(run('a', '<w:sz w:val="900"/>')).repeat(2) + page(4000, 1000, 'w:top="200" w:bottom="200"'),
    pages: [
      [
        '200 x 50',
        '72,411 450pt Liberation Serif | a',
      ],
      [
        '200 x 50',
        '72,411 450pt Liberation Serif | a',
      ],
    ],
  },
  {
    name: 'words cut across runs',
    body: paragraph(run('a bbb') + run('bbbb c', '<w:sz w:val="30"/>')) + NARROW,
    pages: [
      [
        '44 x 200',
        '10,80.91 10pt Liberation Serif | a ',
        '10,96.87 10pt Liberation Serif | bbb',
        '25,96.87 15pt Liberation Serif | b',
      ],
      [
        '44 x 200',
        '10,85.37 15pt Liberation Serif | bbb ',
        '10,102.62 15pt Liberation Serif | c',
      ],
    ],
  },
  {
    name: 'characters in several files',
    body: inFamily('Liberation Sans', 'Да, yes'), fonts: ['LiberationSans-latin.woff2', 'LiberationSans-cyrillic.woff2'],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | Да',
        '84.33,81.05 10pt Liberation Sans | , yes',
      ],
    ],
    needs: ['Liberation Sans:  ,esyДа'],
  },
  {
    name: 'files given for a family',
    body: inFamily('House', 'aД'), fonts: ['House=LiberationSans-latin.woff2', `House=${SERIF}`],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | a',
        '77.56,81.05 10pt Liberation Serif | Д',
      ],
    ],
    needs: ['House: aД'],
  },
  {
    name: 'a character of another family',
    body: inFamily('Liberation Sans', 'aД'), fonts: ['LiberationSans-latin.woff2', SERIF, 'LiberationSans-Bold.ttf'],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | aД',
      ],
    ],
    warnings: ['characters missing from the font: Д'],
    needs: ['Liberation Sans: aД'],
  },
  {
    name: 'a character of the last file',
    body: inFamily('House', 'aД'),
    fonts: ['House=LiberationSans-latin.woff2', `House=${SANS}`, 'House=LiberationSans-cyrillic.woff2'],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | a',
        '77.56,81.05 10pt Liberation Sans | Д',
      ],
    ],
    needs: ['House: aД'],
  },
  {
    name: 'a character that only the third file has',
    body: inFamily('House', 'aД'),
    fonts: ['House=LiberationSans-latin.woff2', 'House=LiberationSans-latin.woff2', 'House=LiberationSans-cyrillic.woff2'],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | a',
        '77.56,81.05 10pt Liberation Sans | Д',
      ],
    ],
    needs: ['House: aД'],
  },
  {
    name: 'missing characters',
    body: inFamily('Liberation Serif', 'a漢b字漢😀'),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a漢b字漢😀',
      ],
    ],
    warnings: ['characters missing from the font: 字漢😀'],
    needs: ['Liberation Serif: ab字漢😀'],
  },
  {
    name: 'a named font',
    body: inFamily('liberation SANS', 'a'), fonts: [SERIF, SANS],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | a',
      ],
    ],
    needs: ['liberation SANS: a'],
  },
  {
    name: 'a font of the same widths',
    body: inFamily('Arial', 'a') + inFamily('Times', 'a'), fonts: [SERIF, SANS],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | a',
        '72,92.41 10pt Liberation Serif | a',
      ],
    ],
    warnings: [
      'font replaced: Arial by Liberation Sans',
      'font replaced: Times by Liberation Serif',
    ],
    needs: [
      'Arial: a',
      'Times: a',
    ],
  },
  {
    name: 'an unknown font',
    body: inFamily('Papyrus', 'a').repeat(2), fonts: [SANS, SERIF],
    pages: [
      [
        '612 x 792',
        '72,81.05 10pt Liberation Sans | a',
        '72,92.55 10pt Liberation Sans | a',
      ],
    ],
    warnings: ['font replaced: Papyrus by Liberation Sans'],
    needs: ['Papyrus: a'],
  },
  {
    name: 'a missing bold',
    body: paragraph(run('a', '<w:rFonts w:ascii="Liberation Serif"/><w:b/>')),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
      ],
    ],
    warnings: ['font replaced: Liberation Serif Bold by Liberation Serif'],
    needs: ['Liberation Serif Bold: a'],
  },
  {
    name: 'no family',
    body: paragraph(run('a')), fonts: [SANS, SERIF],
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
      ],
    ],
    needs: ['Times New Roman: a'],
  },
  {
    name: 'characters per font',
    body: inFamily('Arial', 'baa') + inFamily('Georgia', 'é') + inFamily('Arial', 'Жb'),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | baa',
        '72,92.41 10pt Liberation Serif | é',
        '72,103.91 10pt Liberation Serif | Жb',
      ],
    ],
    warnings: [
      'font replaced: Arial by Liberation Serif',
      'font replaced: Georgia by Liberation Serif',
    ],
    needs: [
      'Arial: abЖ',
      'Georgia: é',
    ],
  },
  {
    name: 'document defaults',
    body: paragraph(run('a')),
    parts: styles(`<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Papyrus"/><w:sz w:val="30"/></w:rPr></w:rPrDefault>
      <w:pPrDefault><w:pPr><w:jc w:val="right"/></w:pPr></w:pPrDefault></w:docDefaults>`),
    pages: [
      [
        '612 x 792',
        '533.34,85.37 15pt Liberation Serif | a',
      ],
    ],
    warnings: ['font replaced: Papyrus by Liberation Serif'],
    needs: ['Papyrus: a'],
  },
  {
    name: 'the default paragraph style',
    body: paragraph(run('a')) + paragraph(run('a'), '<w:pStyle w:val="Nowhere"/>'),
    parts: styles('<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:sz w:val="24"/></w:rPr></w:style>'),
    pages: [
      [
        '612 x 792',
        '72,82.69 12pt Liberation Serif | a',
        '72,96.49 12pt Liberation Serif | a',
      ],
    ],
  },
  {
    name: 'styles based on others',
    body: paragraph(run('a'), '<w:pStyle w:val="Title"/>'),
    parts: styles(`<w:style w:type="paragraph" w:styleId="Title"><w:basedOn w:val="Base"/><w:rPr><w:sz w:val="40"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Base"><w:pPr><w:jc w:val="right"/></w:pPr>
      <w:rPr><w:rFonts w:ascii="Papyrus"/><w:sz w:val="24"/></w:rPr></w:style>`),
    pages: [
      [
        '612 x 792',
        '531.12,89.82 20pt Liberation Serif | a',
      ],
    ],
    warnings: ['font replaced: Papyrus by Liberation Serif'],
    needs: ['Papyrus: a'],
  },
  {
    name: 'direct over character over paragraph',
    body: paragraph(
      run('a', '<w:rStyle w:val="C"/><w:sz w:val="40"/>') + run('b', '<w:rStyle w:val="C"/>') + run('c'),
      '<w:pStyle w:val="P"/>',
    ),
    parts: styles(`<w:style w:type="paragraph" w:styleId="P"><w:rPr><w:rFonts w:ascii="One"/><w:sz w:val="20"/></w:rPr></w:style>
      <w:style w:type="character" w:styleId="C"><w:rPr><w:rFonts w:ascii="Two"/><w:sz w:val="30"/></w:rPr></w:style>`),
    pages: [
      [
        '612 x 792',
        '72,89.82 20pt Liberation Serif | a',
        '80.88,89.82 15pt Liberation Serif | b',
        '88.38,89.82 10pt Liberation Serif | c',
      ],
    ],
    warnings: [
      'font replaced: Two by Liberation Serif',
      'font replaced: One by Liberation Serif',
    ],
    needs: [
      'Two: ab',
      'One: c',
    ],
  },
  {
    name: 'toggles that cancel out',
    body: paragraph(run('a') + run('b', '<w:rStyle w:val="C"/>') + run('c', '<w:rStyle w:val="C"/><w:b/>'), '<w:pStyle w:val="P"/>'),
    parts: styles(`<w:style w:type="paragraph" w:styleId="P"><w:rPr><w:b/></w:rPr></w:style>
      <w:style w:type="character" w:styleId="C"><w:rPr><w:b/><w:i/></w:rPr></w:style>`),
    fonts: SERIF_FAMILY,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif Bold | a',
        '77,80.91 10pt Liberation Serif Italic | b',
        '82,80.91 10pt Liberation Serif Bold Italic | c',
      ],
    ],
  },
  {
    name: 'styles based on each other',
    body: paragraph(run('a'), '<w:pStyle w:val="A"/>'),
    parts: styles(`<w:style w:type="paragraph" w:styleId="A"><w:basedOn w:val="B"/></w:style>
      <w:style w:type="paragraph" w:styleId="B"><w:basedOn w:val="A"/><w:rPr><w:sz w:val="40"/></w:rPr></w:style>`),
    pages: [
      [
        '612 x 792',
        '72,89.82 20pt Liberation Serif | a',
      ],
    ],
  },
  {
    name: 'warnings of styles',
    body: paragraph(run('a', '<w:rStyle w:val="C"/>'), '<w:pStyle w:val="Used"/>'),
    parts: styles(`<w:docDefaults><w:pPrDefault><w:pPr><w:keepLines/></w:pPr></w:pPrDefault></w:docDefaults>
      <w:latentStyles><w:lsdException/></w:latentStyles>
      <w:style w:type="paragraph" w:styleId="Used"><w:basedOn w:val="Base"/></w:style>
      <w:style w:type="paragraph" w:styleId="Base"><w:name w:val="x"/><w:pPr><w:textAlignment/></w:pPr></w:style>
      <w:style w:type="character" w:styleId="C"><w:rPr><w:emboss/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Unused"><w:pPr><w:kinsoku/></w:pPr></w:style>`),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
      ],
    ],
    warnings: [
      'unsupported element: emboss',
      'unsupported element: keepLines',
      'unsupported element: textAlignment',
    ],
  },
  {
    name: 'theme fonts',
    body: paragraph(run('a', '<w:rFonts w:asciiTheme="majorHAnsi" w:ascii="Old"/>') + run('b', '<w:rFonts w:hAnsiTheme="minorAscii"/>')),
    parts: theme('Aptos Display', 'Aptos'),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
        '76.44,80.91 10pt Liberation Serif | b',
      ],
    ],
    warnings: [
      'font replaced: Aptos Display by Liberation Serif',
      'font replaced: Aptos by Liberation Serif',
    ],
    needs: [
      'Aptos Display: a',
      'Aptos: b',
    ],
  },
  {
    name: 'a theme without a font',
    body: paragraph(run('a', '<w:rFonts w:asciiTheme="majorAscii" w:ascii="One"/>') + run('b', '<w:rFonts w:hAnsi="Two"/>')),
    parts: theme('', 'Aptos'),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
        '76.44,80.91 10pt Liberation Serif | b',
      ],
    ],
    warnings: [
      'font replaced: One by Liberation Serif',
      'font replaced: Two by Liberation Serif',
    ],
    needs: [
      'One: a',
      'Two: b',
    ],
  },
  {
    name: 'the height of an empty paragraph',
    body: paragraph('', '<w:pStyle w:val="Big"/>') + paragraph('', '<w:pStyle w:val="Big"/><w:rPr><w:sz w:val="60"/><w:emboss/></w:rPr>') + paragraph(run('a')),
    parts: styles('<w:style w:type="paragraph" w:styleId="Big"><w:rPr><w:sz w:val="40"/></w:rPr></w:style>'),
    pages: [
      [
        '612 x 792',
        '72,138.41 10pt Liberation Serif | a',
      ],
    ],
  },
  {
    name: 'entities',
    body: paragraph(run('A &amp; B &lt; &#67;&#x44; &quot;&apos;&gt;')),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | A & B < CD "\'>',
      ],
    ],
  },
  {
    name: 'attributes with entities and quotes',
    body: paragraph(run('a', `<w:rFonts w:ascii='A&amp;B > "C"'/>`)),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
      ],
    ],
    warnings: ['font replaced: A&B > "C" by Liberation Serif'],
    needs: ['A&B > "C": a'],
  },
  {
    name: 'comments and instructions',
    body: `<!-- <w:p> --><?x <w:p> ?>${paragraph(run('a<!-- b -->c'))}`,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | ac',
      ],
    ],
  },
  {
    name: 'unknown elements',
    body: '<w:p><w:r><w:rPr><w:emboss/></w:rPr><w:t>A</w:t><w:drawing><w:t>x</w:t><w:drawing/></w:drawing></w:r><w:r><w:drawing/><w:t>B</w:t></w:r></w:p><w:altChunk/>',
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | AB',
      ],
    ],
    warnings: [
      'unsupported element: altChunk',
      'unsupported element: drawing',
      'unsupported element: emboss',
    ],
  },
  {
    name: 'unread parts',
    body: '',
    parts: {
      ...Object.fromEntries(['footer1', 'header1', 'numbering', 'settings'].map((part) => [`word/${part}.xml`, '<x/>'])),
      'word/endnotes.xml': '<w:endnotes><w:endnote w:type="separator"/><w:endnote w:id="1"><w:p/></w:endnote></w:endnotes>',
      // The line that would stand above the notes, but no note.
      'word/footnotes.xml': '<w:footnotes><w:footnote w:type="separator"/><w:footnote w:type="continuationSeparator"/></w:footnotes>',
    },
    pages: [
      ['612 x 792'],
    ],
    warnings: [
      'part not read: word/footer1.xml',
      'part not read: word/header1.xml',
      'part not read: word/endnotes.xml',
    ],
  },
  {
    name: 'tracked changes',
    body: `<w:p><w:ins>${run('A')}</w:ins><w:del>${run('x')}</w:del><w:moveTo>${run('B')}</w:moveTo><w:moveFrom>${run('y')}</w:moveFrom></w:p>`,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | AB',
      ],
    ],
  },
  {
    name: 'content controls and smart tags',
    body: `<w:sdt><w:sdtPr/><w:sdtContent><w:p>${run('A')}<w:sdt><w:sdtPr/><w:sdtContent>${run('B')}</w:sdtContent></w:sdt>
      <w:smartTag>${run('C')}</w:smartTag></w:p></w:sdtContent></w:sdt>`,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | ABC',
      ],
    ],
  },
  {
    name: 'links, fields and formulas',
    body: `<w:p><w:hyperlink>${run('A')}</w:hyperlink><w:fldSimple>${run('B')}</w:fldSimple>
      <m:oMathPara><m:oMath><m:r><m:t>C</m:t></m:r></m:oMath></m:oMathPara></w:p>`,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | ABC',
      ],
    ],
    warnings: [
      'unsupported element: fldSimple',
      'unsupported element: hyperlink',
      'unsupported element: oMath',
      'unsupported element: oMathPara',
    ],
  },
  {
    name: 'silent elements',
    body: `<w:p><w:pPr><w:outlineLvl/></w:pPr><w:proofErr/><w:bookmarkStart/><w:bookmarkEnd/>
      <w:r><w:rPr><w:lang/><w:noProof/><w:bCs/><w:iCs/><w:szCs/></w:rPr><w:lastRenderedPageBreak/></w:r></w:p>`,
    pages: [
      ['612 x 792'],
    ],
  },
  {
    name: 'unreadable numbers',
    body: paragraph(run('a', '<w:sz w:val="big"/>')) + '<w:sectPr><w:pgSz w:w="" w:h="8000"/></w:sectPr>',
    pages: [
      [
        '612 x 400',
        '72,80.91 10pt Liberation Serif | a',
      ],
    ],
  },
  {
    name: 'a truncated document',
    parts: { 'word/document.xml': '<w:document><w:body><w:p><w:r>' },
    fails: 'invalid XML: the document ends inside an element',
  },
  {
    name: 'mismatched tags',
    parts: { 'word/document.xml': '<w:document><w:body><w:p></w:r></w:p></w:body></w:document>' },
    fails: 'invalid XML: the end tag w:r matches no start tag',
  },
  {
    name: 'no main part',
    parts: { 'word/other.xml': '<x/>' },
    pages: [
      ['612 x 792'],
    ],
  },
]
