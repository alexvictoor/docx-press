import { promisify } from 'node:util'
import { brotliDecompressSync, deflate, inflateRawSync } from 'node:zlib'
import type { Codec } from './codec.ts'

const MAX_OUTPUT = 512 * 1024 * 1024

export const codec: Codec = {
  inflateRaw: (data) => inflateRawSync(data, { maxOutputLength: MAX_OUTPUT }),
  // Off the main thread, so that pages are compressed side by side.
  deflate: promisify<Uint8Array, Uint8Array>(deflate),
  unbrotli: (data) => brotliDecompressSync(data, { maxOutputLength: MAX_OUTPUT }),
}
