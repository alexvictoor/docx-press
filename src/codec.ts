/** The decompressors of the platform. Each entry of the package supplies its own. */
export interface Codec {
  inflateRaw(data: Uint8Array): Uint8Array | Promise<Uint8Array>
  /** Compresses to the zlib format, for the streams of a PDF. */
  deflate(data: Uint8Array): Promise<Uint8Array>
  unbrotli(data: Uint8Array): Uint8Array | Promise<Uint8Array>
}
