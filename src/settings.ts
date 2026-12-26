import { twips } from './properties.ts'
import { XmlReader } from './xml.ts'

/** What `settings.xml` says about the layout. */
export interface Settings {
  /** The distance between the tab stops that nobody sets, in points. */
  readonly tabWidth: number
  /** Whether the spaces after and before two paragraphs add up. Word takes the larger one otherwise. */
  readonly addsSpacing: boolean
  /** Whether the text of a table, and not its edge, lines up with the margin, as it did before Word 2013. */
  readonly alignsTableText: boolean
  /** Whether even pages have a header and a footer of their own. */
  readonly hasEvenHeaders: boolean
}

const WORD_2013 = 15

/** Word reads a document that names no version as one of Word 2007. */
export function readSettings(xml: string | undefined): Settings {
  let tabWidth = 36
  let addsSpacing = false
  let version = 12
  let hasEvenHeaders = false
  const reader = new XmlReader(xml ?? '')
  reader.elements((name) => {
    if (name === 'defaultTabStop') tabWidth = twips(reader, 'w:val') || tabWidth
    else if (name === 'doNotUseHTMLParagraphAutoSpacing') addsSpacing = reader.isOn()
    else if (name === 'evenAndOddHeaders') hasEvenHeaders = reader.isOn()
    else if (name === 'compatSetting' && reader.attribute('w:name') === 'compatibilityMode') {
      version = reader.number('w:val') ?? version
    }
  })
  return { tabWidth, addsSpacing, alignsTableText: version < WORD_2013, hasEvenHeaders }
}
