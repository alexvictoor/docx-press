import {
  type Alignment,
  type ParagraphProperties,
  type RunProperties,
  readParagraphProperties,
  readRunProperties,
} from './properties.ts'
import type { Theme } from './theme.ts'
import { XmlReader } from './xml.ts'

export interface TextStyle {
  readonly family: string | undefined
  readonly size: number
  readonly bold: boolean
  readonly italic: boolean
}

interface Style {
  basedOn?: string | undefined
  run: RunProperties
  paragraph: ParagraphProperties
  unsupported: Set<string>
}

/** The size Word uses when no style sets one. */
const DEFAULT_SIZE = 10

const emptyStyle = (): Style => ({ run: {}, paragraph: { mark: {} }, unsupported: new Set() })

/** The styles of a document, with their inheritance resolved. */
export class Styles {
  #defaults = emptyStyle()
  #defaultParagraph: string | undefined
  readonly #byId = new Map<string, Style>()

  static read(xml: string, theme: Theme): Styles {
    const reader = new XmlReader(xml)
    const styles = new Styles()
    const own = new Map<string, Style>()
    reader.children('styles', (name) => {
      if (name === 'docDefaults') {
        styles.#defaults = readStyle(reader, theme)
      } else if (name === 'style') {
        const id = reader.attribute('w:styleId')
        const isDefault = ['1', 'true', 'on'].includes(reader.attribute('w:default') ?? '')
        const isParagraph = reader.attribute('w:type') === 'paragraph'
        const style = readStyle(reader, theme)
        if (id === undefined) return
        if (isParagraph && isDefault) styles.#defaultParagraph = id
        own.set(id, style)
      } else if (name !== 'styles') {
        reader.skipSilently()
      }
    })
    for (const id of own.keys()) styles.#byId.set(id, resolve(id, own))
    return styles
  }

  alignment(direct: ParagraphProperties): Alignment {
    return (
      direct.alignment ??
      this.#paragraph(direct)?.paragraph.alignment ??
      this.#defaults.paragraph.alignment ??
      'left'
    )
  }

  textStyle(paragraph: ParagraphProperties, direct: RunProperties): TextStyle {
    const character = this.#character(direct)?.run ?? {}
    const block = this.#paragraph(paragraph)?.run ?? {}
    const base = this.#defaults.run
    return {
      family: direct.family ?? character.family ?? block.family ?? base.family,
      size: direct.size ?? character.size ?? block.size ?? base.size ?? DEFAULT_SIZE,
      bold: direct.bold ?? toggled(block.bold, character.bold) ?? base.bold ?? false,
      italic: direct.italic ?? toggled(block.italic, character.italic) ?? base.italic ?? false,
    }
  }

  /** The unsupported elements that apply to every document. */
  unsupportedDefaults(): Iterable<string> {
    return this.#defaults.unsupported
  }

  unsupportedInParagraph(properties: ParagraphProperties): Iterable<string> {
    return this.#paragraph(properties)?.unsupported ?? []
  }

  unsupportedInRun(properties: RunProperties): Iterable<string> {
    return this.#character(properties)?.unsupported ?? []
  }

  /** The style of a paragraph, or the default one when it names none that exists. */
  #paragraph({ style }: ParagraphProperties): Style | undefined {
    return this.#byId.get(style ?? '') ?? this.#byId.get(this.#defaultParagraph ?? '')
  }

  #character({ style }: RunProperties): Style | undefined {
    return this.#byId.get(style ?? '')
  }
}

/** A property that both styles turn on cancels out. */
function toggled(paragraph: boolean | undefined, character: boolean | undefined): boolean | undefined {
  if (paragraph === undefined || character === undefined) return paragraph ?? character
  return paragraph !== character
}

/** Merges a style with the ones it is based on. Stops where the chain comes back on itself. */
function resolve(id: string, own: ReadonlyMap<string, Style>): Style {
  const resolved = emptyStyle()
  const seen = new Set<string>()
  let next: string | undefined = id
  while (next !== undefined && !seen.has(next)) {
    const style = own.get(next)
    if (!style) break
    const { run, paragraph } = resolved
    run.family ??= style.run.family
    run.size ??= style.run.size
    run.bold ??= style.run.bold
    run.italic ??= style.run.italic
    paragraph.alignment ??= style.paragraph.alignment
    for (const element of style.unsupported) resolved.unsupported.add(element)
    seen.add(next)
    next = style.basedOn
  }
  return resolved
}

function readStyle(reader: XmlReader, theme: Theme): Style {
  const [style, unsupported] = reader.capture(() => {
    const style = emptyStyle()
    reader.children(reader.name, (name) => {
      if (name === 'basedOn') style.basedOn = reader.attribute('w:val')
      else if (name === 'rPr') style.run = readRunProperties(reader, theme)
      else if (name === 'pPr') style.paragraph = readParagraphProperties(reader, theme)
      else if (name !== 'rPrDefault' && name !== 'pPrDefault') reader.skipSilently()
    })
    return style
  })
  return { ...style, unsupported }
}
