import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import { type ImageFile, readImage } from '../src/images.ts'
import { codec } from '../src/node-codec.ts'
import { jpeg, png } from './images.ts'

const read = async (file: Uint8Array): Promise<ImageFile> => {
  const image = await readImage(file, codec)
  assert.ok(image)
  return image
}
const samples = (stream: { data: Uint8Array } | undefined) => [...inflateSync(stream?.data ?? new Uint8Array())]

test('hands the data of a plain PNG over as it is', async () => {
  const image = await read(png({ width: 2, height: 1, colourType: 2, rows: [[1, 2, 3, 4, 5, 6]] }))

  assert.equal(
    image.entries,
    '/Width 2/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8/DecodeParms<</Predictor 15/Colors 3/BitsPerComponent 8/Columns 2>>',
  )
  assert.equal(image.filter, 'FlateDecode')
  assert.deepEqual(samples(image), [0, 1, 2, 3, 4, 5, 6])
  assert.equal(image.mask, undefined)
})

test('reads a PNG with a palette', async () => {
  const image = await read(png({ width: 8, height: 1, colourType: 3, bits: 1, rows: [[0b10101010]], palette: [255, 0, 0, 0, 255, 16] }))

  assert.match(image.entries, /\/ColorSpace\[\/Indexed\/DeviceRGB 1<ff000000ff10>\]\/BitsPerComponent 1\//)
})

test('splits the transparency of a PNG from its colours', async () => {
  const image = await read(png({ width: 2, height: 1, colourType: 6, rows: [[1, 2, 3, 128, 4, 5, 6, 255]] }))

  assert.equal(image.entries, '/Width 2/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8')
  assert.deepEqual(samples(image), [1, 2, 3, 4, 5, 6])
  assert.equal(image.mask?.entries, '/Width 2/Height 1/ColorSpace/DeviceGray/BitsPerComponent 8')
  assert.deepEqual(samples(image.mask), [128, 255])
})

test('undoes each filter of a PNG', async () => {
  // Grey and alpha. Every row decodes to 10 20 30 40, with the filters none, sub, up, average and Paeth.
  const rows = [[10, 20, 30, 40], [10, 20, 20, 20], [0, 0, 0, 0], [5, 10, 10, 10], [0, 0, 0, 0]]
  const image = await read(png({ width: 2, height: 5, colourType: 4, rows, filters: [0, 1, 2, 3, 4] }))

  assert.deepEqual(samples(image), [10, 30, 10, 30, 10, 30, 10, 30, 10, 30])
  assert.deepEqual(samples(image.mask), [20, 40, 20, 40, 20, 40, 20, 40, 20, 40])
})

test('keeps the high byte of a transparent PNG with 16 bits', async () => {
  const image = await read(png({ width: 1, height: 1, colourType: 4, bits: 16, rows: [[7, 99, 8, 99]] }))

  assert.deepEqual([samples(image), samples(image.mask)], [[7], [8]])
})

test('reads the transparent entries of a palette and a transparent colour', async () => {
  const palette = await read(png({ width: 3, height: 1, colourType: 3, bits: 2, rows: [[0b00011000]], palette: [1, 1, 1, 2, 2, 2, 3, 3, 3], transparency: [0, 128] }))
  const colour = await read(png({ width: 1, height: 1, colourType: 2, rows: [[1, 2, 3]], transparency: [0, 1, 0, 2, 0, 3] }))

  assert.deepEqual(samples(palette.mask), [0, 128, 255])
  assert.match(colour.entries, /\/Mask\[1 1 2 2 3 3\]/)
})

test('embeds a JPEG whole, grey, in colour or for print', async () => {
  const [grey, colour, print, adobe] = await Promise.all([jpeg(1), jpeg(3), jpeg(4), jpeg(4, true)].map(read))

  assert.equal(grey?.entries, '/Width 5/Height 3/ColorSpace/DeviceGray/BitsPerComponent 8')
  assert.equal(colour?.entries, '/Width 5/Height 3/ColorSpace/DeviceRGB/BitsPerComponent 8')
  assert.equal(print?.entries, '/Width 5/Height 3/ColorSpace/DeviceCMYK/BitsPerComponent 8')
  // Adobe stores the four inks upside down.
  assert.equal(adobe?.entries, '/Width 5/Height 3/ColorSpace/DeviceCMYK/BitsPerComponent 8/Decode[1 0 1 0 1 0 1 0]')
  assert.equal(colour?.filter, 'DCTDecode')
  assert.deepEqual(colour?.data, jpeg(3))
})

test('returns nothing for a file it cannot draw', async () => {
  const dot = png({ width: 1, height: 1, colourType: 6, rows: [[1, 2, 3, 4]] })
  const files = [
    new Uint8Array(),
    Buffer.from('GIF89a'),
    dot.subarray(0, 50),
    png({ width: 1, height: 1, colourType: 2, rows: [[1, 2, 3]], interlaced: true }),
    png({ width: 9, height: 9, colourType: 6, rows: [[1, 2, 3, 4]] }),
    png({ width: 0, height: 1, colourType: 2, rows: [[]] }),
    jpeg(3).subarray(0, 12),
  ]

  assert.deepEqual(await Promise.all(files.map((file) => readImage(file, codec))), files.map(() => undefined))
})
