/** The document that the demo opens with. It shows what the engine supports, and uses only the fonts of the site. */
import { docx } from '../test/docx.ts'
import { png } from '../test/images.ts'

const run = (text: string, properties = '') =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const paragraph = (runs: string, properties = '') => `<w:p><w:pPr>${properties}</w:pPr>${runs}</w:p>`
const styled = (id: string, text: string, more = '') => paragraph(run(text), `<w:pStyle w:val="${id}"/>${more}`)
const item = (list: number, level: number, text: string) =>
  paragraph(run(text), `<w:pStyle w:val="Item"/><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>`)
const colour = (value: string) => `<w:color w:val="${value}"/>`

const SANS = '<w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/>'
const LINES =
  'The engine measures each word with the widths stored in the font file, then breaks the line where the next word no longer fits. '

const style = (id: string, properties: string, type = 'paragraph') =>
  `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${id}"/>${properties}</w:style>`
const line = (side: string) => `<w:${side} w:val="single" w:sz="4" w:color="9FB8AC"/>`

const STYLES = `<w:styles>
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif"/><w:sz w:val="23"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="269" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  ${style('Title', `<w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr>${SANS}<w:b/><w:sz w:val="50"/></w:rPr>`)}
  ${style('Heading', `<w:pPr><w:spacing w:before="280" w:after="100"/></w:pPr><w:rPr>${SANS}<w:b/>${colour('1B6B4A')}<w:sz w:val="28"/></w:rPr>`)}
  ${style('Item', '<w:pPr><w:spacing w:after="80"/><w:contextualSpacing/></w:pPr>')}
  ${style(
    'Report',
    `<w:pPr><w:spacing w:after="0" w:line="240"/></w:pPr>
    <w:tblPr><w:tblBorders>${['top', 'bottom', 'insideH'].map(line).join('')}</w:tblBorders>
      <w:tblCellMar><w:top w:w="70"/><w:left w:w="120"/><w:bottom w:w="70"/><w:right w:w="120"/></w:tblCellMar></w:tblPr>
    <w:tblStylePr w:type="firstRow"><w:rPr>${SANS}<w:b/>${colour('FFFFFF')}</w:rPr><w:tcPr><w:shd w:val="clear" w:fill="1B6B4A"/></w:tcPr></w:tblStylePr>
    <w:tblStylePr w:type="band2Horz"><w:tcPr><w:shd w:val="clear" w:fill="EAF7F0"/></w:tcPr></w:tblStylePr>`,
    'table',
  )}
</w:styles>`

const level = (index: number, format: string, text: string) =>
  `<w:lvl w:ilvl="${index}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/>
  <w:pPr><w:ind w:left="${(index + 1) * 480}" w:hanging="${index === 0 ? 360 : 480}"/></w:pPr>
  <w:rPr>${format === 'bullet' ? '<w:rFonts w:ascii="Symbol"/>' : ''}${colour('1B6B4A')}</w:rPr></w:lvl>`
const NUMBERING = `<w:numbering>
  <w:abstractNum w:abstractNumId="0">${level(0, 'decimal', '%1.')}${level(1, 'decimal', '%1.%2')}</w:abstractNum>
  <w:abstractNum w:abstractNumId="1">${level(0, 'bullet', '\uf0b7')}</w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`

/** A sheet of paper with lines of text, on a transparent ground. */
function drawIcon(): Uint8Array {
  const [width, height] = [96, 120]
  const pixel = (x: number, y: number): number[] => {
    const fold = x + (height - y) - (width + height - 30)
    if (fold > 0) return [0, 0, 0, 0]
    if (x > width - 30 && y < 30) return [16, 78, 52, 255]
    const isText = x > 16 && x < (y > 90 ? 52 : 80) && y > 40 && y < 104 && y % 14 < 5
    return isText ? [255, 255, 255, 255] : [40, 150 - y / 3, 105 - y / 4, 255]
  }
  const rows = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => pixel(x, y)).flat())
  return png({ width, height, colourType: 6, rows })
}

const ICON = `<w:r><w:drawing><wp:inline><wp:extent cx="${48 * 12700}" cy="${60 * 12700}"/><a:graphic><a:graphicData><pic:pic>
  <pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`

const cell = (width: number, content: string, more = '') =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${more}</w:tcPr>${content}</w:tc>`
const text = (value: string, alignment = 'left') => paragraph(run(value), `<w:jc w:val="${alignment}"/>`)
const reportRow = ([name = '', quantity = '', price = '']: readonly string[], more = '') =>
  `<w:tr><w:trPr>${more}</w:trPr>${cell(4800, text(name))}${cell(2000, text(quantity, 'right'))}${cell(2200, text(price, 'right'))}</w:tr>`
const table = (properties: string, columns: readonly number[], rows: string) =>
  `<w:tbl><w:tblPr>${properties}</w:tblPr><w:tblGrid>${columns.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`

const BODY = [
  table(
    '<w:tblCellMar><w:left w:w="0"/><w:right w:w="0"/></w:tblCellMar>',
    [1300, 7700],
    `<w:tr>${cell(1300, paragraph(ICON, '<w:spacing w:after="0"/>'))}${cell(
      7700,
      styled('Title', 'A docx, drawn in your browser') +
        paragraph(run('docx-press', '<w:b/>') + run(' read this Word document, laid it out and wrote the PDF without a server.'), '<w:spacing w:after="0"/>'),
      '<w:vAlign w:val="center"/>',
    )}</w:tr>`,
  ),
  styled('Heading', 'Text'),
  paragraph(
    run('Regular, ') + run('bold', '<w:b/>') + run(', ') + run('italic', '<w:i/>') + run(', ') + run('small', '<w:sz w:val="16"/>') +
      run(', ') + run('large', '<w:sz w:val="36"/>') + run(', ') + run('in colour', colour('C2255C')) + run(', ') +
      run('highlighted', '<w:highlight w:val="yellow"/>') + run(' or ') + run('spaced out', '<w:spacing w:val="40"/>') + run('.'),
  ),
  paragraph(run(LINES.repeat(2).trim()), '<w:shd w:val="clear" w:fill="EAF7F0"/><w:ind w:left="360" w:right="360"/>'),
  styled('Heading', 'Lists'),
  item(1, 0, 'Choose a docx file'),
  item(1, 1, 'with the button above'),
  item(1, 1, 'or by dropping it on the page'),
  item(1, 0, 'Read the PDF, search it, print it or save it'),
  item(2, 0, 'Bullets use a character that every font has'),
  styled('Heading', 'Tables'),
  table(
    '<w:tblStyle w:val="Report"/><w:tblLook w:firstRow="1" w:noVBand="1"/>',
    [4800, 2000, 2200],
    reportRow(['Item', 'Quantity', 'Price'], '<w:tblHeader/>') +
      [['Paper', '12', '48.00'], ['Pencils', '30', '15.00'], ['Envelopes', '100', '9.50'], ['Stamps', '100', '139.00']]
        .map((cells) => reportRow(cells))
        .join(''),
  ),
  '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
  styled('Heading', 'A second page'),
  paragraph(run('A page break brought the text here. Its letters are real text: select them, or search for a word in the toolbar.')),
  '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>',
].join('')

export const sample = (): Uint8Array =>
  docx(BODY, {
    'word/styles.xml': STYLES,
    'word/numbering.xml': NUMBERING,
    'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rId1" Target="media/icon.png"/></Relationships>',
    'word/media/icon.png': drawIcon(),
  })
