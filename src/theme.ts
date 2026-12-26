import { XmlReader } from './xml.ts'

/** The font families that styles name through the theme. */
export interface Theme {
  readonly major?: string | undefined
  readonly minor?: string | undefined
}

export function readTheme(xml: string): Theme {
  const reader = new XmlReader(xml)
  const theme: { major?: string | undefined; minor?: string | undefined } = {}
  reader.children('theme', (name) => {
    if (name === 'majorFont') theme.major = readLatin(reader)
    else if (name === 'minorFont') theme.minor = readLatin(reader)
    else if (name !== 'theme' && name !== 'themeElements' && name !== 'fontScheme') reader.skipSilently()
  })
  return theme
}

/** Takes a value of `w:asciiTheme`, such as `minorHAnsi`. */
export function themeFamily(theme: Theme, name: string | undefined): string | undefined {
  if (name === 'majorAscii' || name === 'majorHAnsi') return theme.major
  if (name === 'minorAscii' || name === 'minorHAnsi') return theme.minor
  return undefined
}

function readLatin(reader: XmlReader): string | undefined {
  let family: string | undefined
  reader.children(reader.name, (name) => {
    if (name === 'latin') family = reader.attribute('typeface') || undefined
    reader.skipSilently()
  })
  return family
}
