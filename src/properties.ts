import { type Theme, themeFamily } from './theme.ts'
import type { XmlReader } from './xml.ts'

export type Alignment = 'left' | 'centre' | 'right'

/** The run properties that one place sets. An absent one is inherited. */
export interface RunProperties {
  style?: string | undefined
  family?: string | undefined
  size?: number | undefined
  bold?: boolean | undefined
  italic?: boolean | undefined
}

export interface ParagraphProperties {
  style?: string | undefined
  alignment?: Alignment | undefined
  /** Those of the paragraph mark, which gives an empty line its height. */
  mark: RunProperties
}

export function readRunProperties(reader: XmlReader, theme: Theme): RunProperties {
  const properties: RunProperties = {}
  reader.children('rPr', (name) => {
    if (name === 'rStyle') properties.style = reader.attribute('w:val')
    else if (name === 'rFonts') properties.family = readFamily(reader, theme)
    else if (name === 'sz') properties.size = halved(reader.number('w:val'))
    else if (name === 'b') properties.bold = reader.isOn()
    else if (name === 'i') properties.italic = reader.isOn()
    else reader.skip()
  })
  return properties
}

export function readParagraphProperties(reader: XmlReader, theme: Theme): ParagraphProperties {
  const properties: ParagraphProperties = { mark: {} }
  reader.children('pPr', (name) => {
    if (name === 'pStyle') properties.style = reader.attribute('w:val')
    else if (name === 'jc') properties.alignment = readAlignment(reader)
    else if (name === 'rPr') [properties.mark] = reader.capture(() => readRunProperties(reader, theme))
    else reader.skip()
  })
  return properties
}

/** The family for Latin text. A theme font wins over a named one. */
function readFamily(reader: XmlReader, theme: Theme): string | undefined {
  return (
    themeFamily(theme, reader.attribute('w:asciiTheme')) ??
    reader.attribute('w:ascii') ??
    themeFamily(theme, reader.attribute('w:hAnsiTheme')) ??
    reader.attribute('w:hAnsi')
  )
}

function readAlignment(reader: XmlReader): Alignment {
  switch (reader.attribute('w:val')) {
    case 'center':
      return 'centre'
    case 'right':
    case 'end':
      return 'right'
    case 'left':
    case 'start':
    case undefined:
      return 'left'
    default:
      reader.warn()
      return 'left'
  }
}

const halved = (value: number | undefined) => (value === undefined ? undefined : value / 2)
