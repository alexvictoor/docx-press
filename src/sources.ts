import type { FontRequest } from './fonts.ts'

export type { FontRequest }

/** One file of a font that comes in several, usually one per script. It is loaded for the characters it covers. */
export interface FontPart {
  covers(codePoint: number): boolean
  load(): Promise<Uint8Array>
}

/** Answers a request for one face with the bytes of a font file, with the parts of a font, or with null when it
 * has none. */
export type FontSource = (request: FontRequest) => FontAnswer | Promise<FontAnswer>
export type FontAnswer = Uint8Array | readonly FontPart[] | null

export type FileName = (request: FontRequest) => string | null

/** The renderer reads these from each document, and never keeps them for the next one. */
export const EMBEDDED: unique symbol = Symbol('embedded fonts')

/** The fonts stored inside the docx itself. */
export const embeddedFonts = (): typeof EMBEDDED => EMBEDDED

interface InstalledFont {
  readonly family: string
  readonly style: string
  blob(): Promise<Blob>
}

const STYLES: Readonly<Record<string, RegExp>> = {
  Regular: /^(regular|normal|roman|book)$/i,
  Bold: /^bold$/i,
  Italic: /^(italic|oblique)$/i,
  BoldItalic: /^bold (italic|oblique)$/i,
}

const styleOf = ({ bold, italic }: FontRequest) => (bold ? 'Bold' : '') + (italic ? 'Italic' : '') || 'Regular'

/**
 * The fonts installed on the computer, in Chrome and Edge. It finds none elsewhere.
 * The first render that uses it must follow a click, because the browser asks for permission.
 */
export function installedFonts(): FontSource {
  let listing: Promise<readonly InstalledFont[]> | undefined
  return async (request) => {
    const { queryLocalFonts } = globalThis as { queryLocalFonts?: () => Promise<readonly InstalledFont[]> }
    if (!queryLocalFonts) return null
    listing ??= queryLocalFonts
      .call(globalThis)
      .then((faces) => {
        // Chrome answers a refused permission with an empty list.
        if (faces.length === 0) throw new Error('the browser gave no access to the installed fonts')
        return faces
      })
      .catch((error: unknown) => {
        listing = undefined
        throw error
      })
    const family = request.family.toLowerCase()
    const style = STYLES[styleOf(request)]
    const face = (await listing).find((face) => face.family.toLowerCase() === family && style?.test(face.style))
    return face ? new Uint8Array(await (await face.blob()).arrayBuffer()) : null
  }
}

/** `Liberation Sans` in bold gives `LiberationSans-Bold.ttf`. The family comes from the docx, so it is not trusted. */
const defaultFileName: FileName = (request) =>
  `${request.family.replace(/[^\p{L}\p{N}_-]/gu, '')}-${styleOf(request)}.ttf`

/** Reads the files under a folder URL, which ends with a slash. */
export function fontsUnder(
  base: URL,
  read: (url: URL) => Promise<Uint8Array | null>,
  fileName: FileName = defaultFileName,
): FontSource {
  return async (request) => {
    const name = fileName(request)
    if (!name) return null
    const url = new URL(name.split('/').map(encodeURIComponent).join('/'), base)
    return url.href.startsWith(base.href) ? read(url) : null
  }
}

export async function download(url: URL): Promise<Uint8Array | null> {
  const response = await fetch(url)
  if (response.status === 404 || response.status === 410) return null
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

export function folderUrl(base: string | URL, relativeTo?: string): URL {
  const url = new URL(base, relativeTo)
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url
}

/**
 * The free fonts of Google Fonts, or of a server with the same API.
 * That server sees the IP address of the caller and the names of the fonts, never the text.
 */
export function googleFonts({ url = 'https://fonts.googleapis.com/css2' }: { url?: string } = {}): FontSource {
  return async ({ family, bold, italic }) => {
    const request = new URL(url)
    const name = family.replace(/[^\p{L}\p{N} _-]/gu, '')
    request.searchParams.set('family', `${name}:ital,wght@${Number(italic)},${bold ? 700 : 400}`)
    const response = await fetch(request).catch((error: unknown) => unreadable(request, error))
    // An unknown family, or a family without this style.
    if (!response || response.status === 400 || response.status === 404) return null
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const css = await response.text()
    const parts = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].flatMap(([, rule = '']) => partOf(rule, request))
    return parts.length > 0 ? parts : null
  }
}

/**
 * Google answers an unknown family without the header that lets a page read the answer, and `fetch` fails as it
 * does offline. A request that does not read the answer tells the two apart.
 */
async function unreadable(request: URL, error: unknown): Promise<null> {
  await fetch(request, { mode: 'no-cors' }).catch(() => {
    throw error
  })
  return null
}

function partOf(rule: string, base: URL): FontPart[] {
  const file = rule.match(/url\(["']?([^"')]+)["']?\)/)?.[1]
  if (!file) return []
  const address = new URL(file, base)
  // Google serves Calibri and other fonts from /l/, under a licence that forbids copying them, so not for a PDF.
  if (address.pathname.startsWith('/l/')) return []
  const ranges = rule.match(/unicode-range:([^;]*)/)?.[1]?.split(',').map(rangeOf)
  return [
    {
      covers: (codePoint) => !ranges || ranges.some(([first, last]) => first <= codePoint && codePoint <= last),
      load: async () => {
        const bytes = await download(address)
        if (!bytes) throw new Error('a font file is missing')
        return bytes
      },
    },
  ]
}

/** Reads `U+0400-045F`, `U+20AC` or `U+04??`. */
function rangeOf(text: string): [number, number] {
  const [first = '', last = first] = text.trim().replace(/^U\+/i, '').split('-')
  return [Number.parseInt(first.replaceAll('?', '0'), 16), Number.parseInt(last.replaceAll('?', 'F'), 16)]
}
