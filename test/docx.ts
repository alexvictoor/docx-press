import { crc32 } from 'node:zlib'

type Parts = Readonly<Record<string, string | Uint8Array>>

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

/** A docx with this body and, on option, other parts. */
export function docx(body: string, parts: Parts = {}): Buffer {
  const document = `<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`
  return zip({ 'word/document.xml': document, ...parts })
}

/** A paragraph in a font family. */
export function paragraphIn(family: string, text = 'a'): string {
  return `<w:p><w:r><w:rPr><w:rFonts w:ascii="${family}"/></w:rPr><w:t>${text}</w:t></w:r></w:p>`
}

function zip(parts: Parts): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const [path, content] of Object.entries(parts)) {
    const name = Buffer.from(path)
    const data = Buffer.from(content as string)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(name.length, 22)
    const rest = Buffer.alloc(14)
    rest.writeUInt32LE(offset, 10)
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name, data])
    locals.push(local)
    centrals.push(Buffer.from('PK\x01\x02\x14\x00'), common, rest, name)
    offset += local.length
  }
  const central = Buffer.concat(centrals)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(locals.length, 4)
  end.writeUInt16LE(locals.length, 6)
  end.writeUInt32LE(central.length, 8)
  end.writeUInt32LE(offset, 12)
  return Buffer.concat([...locals, central, Buffer.from('PK\x05\x06'), end])
}
