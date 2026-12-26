import { XmlReader } from './xml.ts'

/** The parts that a part of `word/` refers to, by the name of the reference. */
export function readRelationships(xml: string | undefined): Map<string, string> {
  const reader = new XmlReader(xml ?? '')
  const parts = new Map<string, string>()
  reader.elements(() => {
    const id = reader.attribute('Id')
    const target = reader.attribute('Target')
    if (id !== undefined && target !== undefined) parts.set(id, partName(target))
  })
  return parts
}

/** The addresses that the text links to, by the name of the reference. */
export function readLinks(xml: string | undefined): Map<string, string> {
  const reader = new XmlReader(xml ?? '')
  const links = new Map<string, string>()
  reader.elements(() => {
    const id = reader.attribute('Id')
    const address = reader.attribute('TargetMode') === 'External' ? addressOf(reader.attribute('Target') ?? '') : undefined
    if (id !== undefined && address !== undefined) links.set(id, address)
  })
  return links
}

/** The document is not trusted: a link may open a page or a message, but no file and no program. */
const SAFE = new Set(['http:', 'https:', 'mailto:', 'tel:'])

function addressOf(target: string): string | undefined {
  const url = URL.parse(target)
  return url && SAFE.has(url.protocol) ? url.href : undefined
}

/** A target is relative to `word/`, unless it starts with a slash. */
function partName(target: string): string {
  const path: string[] = []
  for (const step of (target.startsWith('/') ? target : `word/${target}`).split('/')) {
    if (step === '..') path.pop()
    else if (step !== '.' && step !== '') path.push(step)
  }
  return path.join('/')
}
