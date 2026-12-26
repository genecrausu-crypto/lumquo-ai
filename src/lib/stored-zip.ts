export type StoredZipFile = { path: string; bytes: Uint8Array };

export const STORED_ZIP_MAX_FILES = 256;

type ZipEntry = { path: string; nameBytes: Uint8Array; data: Uint8Array; crc: number };

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function validateStoredZipPath(path: string): string {
  const normalized = path.normalize("NFC");
  if (
    !normalized ||
    normalized.length > 1024 ||
    normalized.startsWith("/") ||
    normalized.includes("\\") ||
    normalized.includes(":") ||
    /[\u0000-\u001f\u007f<>:"|?*]/.test(normalized)
  ) {
    throw new Error("A package file has an unsafe path and cannot be exported.");
  }

  const segments = normalized.split("/");
  if (segments.some((segment) => {
    if (!segment || segment === "." || segment === ".." || segment.length > 255 || /[. ]$/.test(segment)) return true;
    const stem = segment.split(".")[0]?.toUpperCase() ?? "";
    return /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(stem);
  })) {
    throw new Error("A package file has an unsafe path and cannot be exported.");
  }
  return segments.join("/");
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

/** Creates an uncompressed ZIP with UTF-8 paths, CRC-32 checksums and bounded size. */
export function createStoredZip(
  files: StoredZipFile[],
  options: { maxBytes?: number; maxFiles?: number } = {},
): { blob: Blob; bytes: Uint8Array; fileCount: number; totalBytes: number } {
  const maxBytes = options.maxBytes ?? 30 * 1024 * 1024;
  const maxFiles = options.maxFiles ?? STORED_ZIP_MAX_FILES;
  if (!files.length) throw new Error("There are no files to include in this ZIP package.");
  if (files.length > maxFiles || files.length > STORED_ZIP_MAX_FILES) {
    throw new Error("This ZIP package contains too many files.");
  }

  const encoder = new TextEncoder();
  const names = new Set<string>();
  const entries: ZipEntry[] = [];
  let totalBytes = 0;

  for (const file of files) {
    const path = validateStoredZipPath(file.path);
    const folded = path.toLowerCase();
    if (names.has(folded)) {
      throw new Error("The package contains duplicate file paths that would overwrite each other in a ZIP.");
    }
    names.add(folded);

    const nameBytes = encoder.encode(path);
    if (nameBytes.length > 65535) throw new Error("A package filename is too long for ZIP format.");
    if (!Number.isSafeInteger(file.bytes.byteLength) || file.bytes.byteLength < 0) {
      throw new Error("A package file has invalid binary data.");
    }
    const data = new Uint8Array(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
    totalBytes += data.byteLength;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > maxBytes) {
      throw new Error("This ZIP package exceeds its allowed size limit.");
    }
    entries.push({ path, nameBytes, data, crc: crc32(data) });
  }

  entries.sort((left, right) => left.path.localeCompare(right.path));
  const localRecords: Uint8Array[] = [];
  const centralRecords: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const local = new Uint8Array(30 + entry.nameBytes.length + entry.data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x0021, true);
    localView.setUint32(14, entry.crc, true);
    localView.setUint32(18, entry.data.length, true);
    localView.setUint32(22, entry.data.length, true);
    localView.setUint16(26, entry.nameBytes.length, true);
    localView.setUint16(28, 0, true);
    local.set(entry.nameBytes, 30);
    local.set(entry.data, 30 + entry.nameBytes.length);
    localRecords.push(local);

    const central = new Uint8Array(46 + entry.nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x0021, true);
    centralView.setUint32(16, entry.crc, true);
    centralView.setUint32(20, entry.data.length, true);
    centralView.setUint32(24, entry.data.length, true);
    centralView.setUint16(28, entry.nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    central.set(entry.nameBytes, 46);
    centralRecords.push(central);
    localOffset += local.length;
  }

  const centralBytes = concatBytes(centralRecords);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralBytes.length, true);
  endView.setUint32(16, localOffset, true);
  endView.setUint16(20, 0, true);

  const bytes = concatBytes([...localRecords, centralBytes, end]);
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" }),
    bytes,
    fileCount: entries.length,
    totalBytes,
  };
}
