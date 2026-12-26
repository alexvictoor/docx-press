/** The document that the demo opens with. It uses only what the engine supports, and only fonts of the site. */
import { docx } from '../test/docx.ts'

const run = (text: string, properties = '') =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const paragraph = (runs: string, properties = '') => `<w:p><w:pPr>${properties}</w:pPr>${runs}</w:p>`
const style = (id: string, properties: string) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/>${properties}</w:style>`
const styled = (id: string, text: string) => paragraph(run(text), `<w:pStyle w:val="${id}"/>`)
const aligned = (value: string, text: string) => paragraph(run(text), `<w:jc w:val="${value}"/>`)

const SANS = '<w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/>'
const EMPTY = '<w:p/>'
const LINES =
  'The engine measures each word with the widths stored in the font file, then breaks the line where the next word no longer fits. '

const STYLES = `<w:styles>
  <w:docDefaults><w:rPrDefault><w:rPr>
    <w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif"/><w:sz w:val="24"/>
  </w:rPr></w:rPrDefault></w:docDefaults>
  ${style('Title', `<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr>${SANS}<w:b/><w:sz w:val="52"/></w:rPr>`)}
  ${style('Heading', `<w:rPr>${SANS}<w:b/><w:sz w:val="30"/></w:rPr>`)}
</w:styles>`

const BODY = [
  styled('Title', 'A docx, drawn in your browser'),
  EMPTY,
  paragraph(run('This page was a Word document a moment ago. ') + run('docx-press', '<w:b/>') +
    run(' read it, laid it out and wrote this PDF without a server. Choose a document of your own to replace it.')),
  EMPTY,
  styled('Heading', 'Text styles'),
  paragraph(run('Regular, ') + run('bold', '<w:b/>') + run(', ') + run('italic', '<w:i/>') + run(', ') +
    run('both', '<w:b/><w:i/>') + run(', ') + run('small', '<w:sz w:val="16"/>') + run(' and ') +
    run('large', '<w:sz w:val="40"/>') + run(', in one paragraph.')),
  EMPTY,
  styled('Heading', 'Alignment'),
  aligned('left', 'To the left'),
  aligned('center', 'In the centre'),
  aligned('right', 'To the right'),
  EMPTY,
  styled('Heading', 'Line breaks'),
  paragraph(run(LINES.repeat(4).trim())),
  '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
  styled('Heading', 'A second page'),
  paragraph(run('A page break brought the text here. Its letters are real text: select them, or search for a word in the toolbar.')),
  '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>',
].join('')

export const sample = (): Uint8Array => docx(BODY, { 'word/styles.xml': STYLES })
