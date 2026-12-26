import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { codec } from './node-codec.ts'
import { type Renderer, type RendererOptions, rendererFor } from './renderer.ts'
import { type FileName, type FontSource, download, folderUrl, fontsUnder } from './sources.ts'

export type { FontInput, Rendered, Renderer, RendererOptions } from './renderer.ts'
export type { FontAnswer, FontPart, FontRequest, FontSource } from './sources.ts'
export { embeddedFonts, googleFonts, installedFonts } from './sources.ts'

export const createRenderer = (options: RendererOptions): Promise<Renderer> => rendererFor(options, codec)

/** The font files of a folder or of a server, named like `LiberationSans-Bold.ttf`. `base` is a path or a URL. */
export function fontsFrom(base: string | URL, { fileName }: { fileName?: FileName } = {}): FontSource {
  const isUrl = base instanceof URL || /^(https?|file):/.test(base)
  const url = folderUrl(isUrl ? base : pathToFileURL(base))
  return fontsUnder(url, url.protocol === 'file:' ? readIfExists : download, fileName)
}

async function readIfExists(url: URL): Promise<Uint8Array | null> {
  try {
    return await readFile(url)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
