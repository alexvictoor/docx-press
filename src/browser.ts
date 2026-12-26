import { codec } from './browser-codec.ts'
import { type Renderer, type RendererOptions, rendererFor } from './renderer.ts'
import { type FileName, type FontSource, download, folderUrl, fontsUnder } from './sources.ts'

export type { FontInput, Rendered, Renderer, RendererOptions } from './renderer.ts'
export type { FontAnswer, FontPart, FontRequest, FontSource } from './sources.ts'
export { embeddedFonts, googleFonts, installedFonts } from './sources.ts'

export const createRenderer = (options: RendererOptions): Promise<Renderer> => rendererFor(options, codec)

/** The font files of a folder on a server, named like `LiberationSans-Bold.ttf`. `base` is relative to the page. */
export const fontsFrom = (base: string | URL, { fileName }: { fileName?: FileName } = {}): FontSource =>
  fontsUnder(folderUrl(base, globalThis.document?.baseURI ?? globalThis.location.href), download, fileName)
