/**
 * Packs a folder into one uncompressed .zip. File contents are referenced, not
 * copied, so memory stays flat; they are read once for the checksum.
 */
const LIMIT = 0xffffffff; // larger needs the zip64 format

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

async function crc32(file: Blob): Promise<number> {
  let crc = ~0;
  for (let at = 0; at < file.size; at += 4 << 20) {
    const bytes = new Uint8Array(await file.slice(at, at + (4 << 20)).arrayBuffer());
    for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  }
  return ~crc >>> 0;
}

/** Little-endian fields: [size in bytes, value]. */
function record(fields: [2 | 4, number][]): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
    at += size;
  }
  return view.buffer;
}

/** Null when the folder is too big for a plain zip. */
export async function zip(name: string, entries: { path: string; file: File }[]): Promise<File | null> {
  const total = entries.reduce((sum, e) => sum + e.file.size + 1000, 0);
  if (total > LIMIT || entries.length > 65_000) return null;

  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const { path, file } of entries) {
    const encoded = new TextEncoder().encode(path);
    const d = new Date(file.lastModified);
    const shared: [2 | 4, number][] = [
      [2, 20], [2, 0x0800 /* UTF-8 names */], [2, 0 /* stored */],
      [2, (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)],
      [2, (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()],
      [4, await crc32(file)], [4, file.size], [4, file.size], [2, encoded.length], [2, 0],
    ];
    const local = record([[4, 0x04034b50], ...shared]);
    const central = record([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
    body.push(local, encoded, file);
    directory.push(central, encoded);
    offset += local.byteLength + encoded.length + file.size;
    directorySize += central.byteLength + encoded.length;
  }
  const end = record([
    [4, 0x06054b50], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, directorySize], [4, offset], [2, 0],
  ]);
  return new File([...body, ...directory, end], `${name}.zip`, { type: 'application/zip' });
}
