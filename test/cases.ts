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
  readonly parts?: Record<string, string>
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

export const CASES: readonly Case[] = [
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
        '10,114.11 15pt Liberation Serif | bbb ',
      ],
      [
        '44 x 200',
        '10,85.37 15pt Liberation Serif | c',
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
    parts: styles(`<w:docDefaults><w:pPrDefault><w:pPr><w:keepNext/></w:pPr></w:pPrDefault></w:docDefaults>
      <w:latentStyles><w:lsdException/></w:latentStyles>
      <w:style w:type="paragraph" w:styleId="Used"><w:basedOn w:val="Base"/></w:style>
      <w:style w:type="paragraph" w:styleId="Base"><w:name w:val="x"/><w:pPr><w:spacing/></w:pPr></w:style>
      <w:style w:type="character" w:styleId="C"><w:rPr><w:color/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Unused"><w:pPr><w:ind/></w:pPr></w:style>`),
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | a',
      ],
    ],
    warnings: [
      'unsupported element: color',
      'unsupported element: keepNext',
      'unsupported element: spacing',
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
    parts: Object.fromEntries(['endnotes', 'footer1', 'footnotes', 'header1', 'numbering', 'settings'].map((part) => [`word/${part}.xml`, '<x/>'])),
    pages: [
      ['612 x 792'],
    ],
    warnings: [
      'part not read: word/endnotes.xml',
      'part not read: word/footer1.xml',
      'part not read: word/footnotes.xml',
      'part not read: word/header1.xml',
      'part not read: word/numbering.xml',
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
    name: 'tables',
    body: `<w:tbl><w:tblPr/><w:tr><w:tc>${paragraph(run('A'))}</w:tc><w:tc>${paragraph(run('B'))}</w:tc></w:tr></w:tbl>`,
    pages: [
      [
        '612 x 792',
        '72,80.91 10pt Liberation Serif | A',
        '72,92.41 10pt Liberation Serif | B',
      ],
    ],
    warnings: [
      'unsupported element: tbl',
      'unsupported element: tblPr',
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
