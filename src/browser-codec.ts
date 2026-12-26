import type { Codec } from './codec.ts'

export const codec: Codec = {
  inflateRaw: (data) => through(new DecompressionStream('deflate-raw'), data),
  deflate: (data) => through(new CompressionStream('deflate'), data),
  // Browsers do not decompress brotli for a page yet.
  unbrotli: async (data) => (await import('brotli/decompress.js')).decompress(data),
}

async function through(stream: CompressionStream | DecompressionStream, data: Uint8Array): Promise<Uint8Array> {
  const written = new Blob([data as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(written).arrayBuffer())
}
