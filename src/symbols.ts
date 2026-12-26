/** Characters of the symbol fonts of Windows, by the code they have there. Those fonts are not free, so each one becomes
 * the closest character that common fonts have. */
const SYMBOL: Readonly<Record<number, string>> = { 0xa7: '♣', 0xa8: '♦', 0xb7: '•', 0xde: '→', 0xae: '→', 0x2d: '−' }
const WINGDINGS: Readonly<Record<number, string>> = {
  0x6c: '●',
  0x6e: '■',
  0x6f: '□',
  0x71: '□',
  0x72: '□',
  0x73: '♦',
  0x75: '♦',
  0x76: '♦',
  0x77: '♦',
  0x9e: '•',
  0x9f: '•',
  0xa1: '○',
  0xa7: '▪',
  0xa8: '□',
  0xd8: '►',
  0xe0: '→',
  0xe8: '→',
  0xf0: '→',
  0xfc: '√',
  0xfe: '√',
}
const FONTS: Readonly<Record<string, Readonly<Record<number, string>>>> = { symbol: SYMBOL, wingdings: WINGDINGS }
const OTHERS = new Set(['wingdings 2', 'wingdings 3', 'webdings'])

/** Nothing when the family is not a symbol font. */
export function fromSymbolFont(family: string | undefined, text: string): string | undefined {
  const name = family?.toLowerCase() ?? ''
  const characters = FONTS[name]
  if (!characters && !OTHERS.has(name)) return undefined
  // Word stores these codes from 0xF000.
  return Array.from(text, (c) => (c === ' ' ? c : (characters?.[(c.codePointAt(0) ?? 0) & 0xff] ?? '•'))).join('')
}
