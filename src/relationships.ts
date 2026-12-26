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

/** A target is relative to `word/`, unless it starts with a slash. */
function partName(target: string): string {
  const path: string[] = []
  for (const step of (target.startsWith('/') ? target : `word/${target}`).split('/')) {
    if (step === '..') path.pop()
    else if (step !== '.' && step !== '') path.push(step)
  }
  return path.join('/')
}
