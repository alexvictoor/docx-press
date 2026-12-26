import { crc32, deflateSync } from 'node:zlib'

interface Png {
  readonly width: number
  readonly height: number
  readonly colourType: number
  readonly bits?: number
  /** The bytes of each row, without the filter. */
  readonly rows: readonly (readonly number[])[]
  /** The filter of each row, 0 when absent. The rows are then already filtered. */
  readonly filters?: readonly number[]
  readonly palette?: readonly number[]
  readonly transparency?: readonly number[]
  readonly interlaced?: boolean
}

export function png({ width, height, colourType, bits = 8, rows, filters = [], palette, transparency, interlaced }: Png): Uint8Array {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([bits, colourType, 0, 0, interlaced ? 1 : 0], 8)
  const data = deflateSync(Buffer.from(rows.flatMap((row, index) => [filters[index] ?? 0, ...row])))
  // Two chunks, because a file may cut its data anywhere.
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    ...(palette ? [chunk('PLTE', Buffer.from(palette))] : []),
    ...(transparency ? [chunk('tRNS', Buffer.from(transparency))] : []),
    chunk('IDAT', data.subarray(0, 3)),
    chunk('IDAT', data.subarray(3)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data])
  const framed = Buffer.alloc(body.length + 8)
  framed.writeUInt32BE(data.length, 0)
  framed.set(body, 4)
  framed.writeUInt32BE(crc32(body), body.length + 4)
  return framed
}

/** The headers of a JPEG file, which is all that a PDF writer reads. */
export function jpeg(components: number, isAdobe = false): Uint8Array {
  const adobe = [0xff, 0xee, 0, 14, ...Buffer.from('Adobe'), 0, 100, 0, 0, 0, 0, 0]
  const frame = [0xff, 0xc2, 0, 8 + components * 3, 8, 0, 3, 0, 5, components, ...new Array<number>(components * 3).fill(0)]
  return Uint8Array.from([0xff, 0xd8, ...(isAdobe ? adobe : []), 0xff, 0xdb, 0, 3, 0, ...frame, 0xff, 0xda, 0xff, 0xd9])
}
