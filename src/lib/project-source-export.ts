export type ProjectSourceFile = {
  path: string;
  content: string;
  version: number;
  is_current: boolean;
};

export const PROJECT_SOURCE_EXPORT_MAX_BYTES = 30 * 1024 * 1024;
const MAX_PROJECT_SOURCE_FILES = 200;
const MANIFEST_PATH = "_lumquo/manifest.json";
const README_PATH = "_lumquo/README.md";

type ZipEntry = { name: string; nameBytes: Uint8Array; data: Uint8Array; crc: number };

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

function safeProjectPath(path: string): string {
  const normalized = path.normalize("NFC");
  if (
    !normalized ||
    normalized.length > 1024 ||
    normalized.startsWith("/") ||
    normalized.includes("\\") ||
    normalized.includes(":") ||
    /[\u0000-\u001f\u007f<>:"|?*]/.test(normalized)
  ) {
    throw new Error("A project file has an unsafe path and cannot be exported.");
  }

  const segments = normalized.split("/");
  if (segments.some((segment) => {
    if (!segment || segment === "." || segment === ".." || segment.length > 255 || /[. ]$/.test(segment)) return true;
    const stem = segment.split(".")[0]?.toUpperCase() ?? "";
    return /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(stem);
  })) {
    throw new Error("A project file has an unsafe path and cannot be exported.");
  }
  return segments.join("/");
}

function projectExportSlug(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "lumquo-project";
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

/** Builds a portable, uncompressed ZIP containing only current project-file revisions. */
export function createProjectSourceZip(input: {
  projectTitle: string;
  projectId: string;
  files: ProjectSourceFile[];
  exportedAt?: string;
}): { filename: string; blob: Blob; bytes: Uint8Array; fileCount: number; totalBytes: number } {
  const currentFiles = input.files.filter((file) => file.is_current);
  if (!currentFiles.length) throw new Error("There are no current project source files to export.");
  if (currentFiles.length > MAX_PROJECT_SOURCE_FILES) {
    throw new Error("This project has too many current files for one ZIP export.");
  }

  const encoder = new TextEncoder();
  const names = new Set<string>();
  const entries: ZipEntry[] = [];
  let totalBytes = 0;

  for (const file of currentFiles) {
    const name = safeProjectPath(file.path);
    const foldedName = name.toLowerCase();
    if (names.has(foldedName)) {
      throw new Error("The project contains duplicate file paths that would overwrite each other in a ZIP.");
    }
    names.add(foldedName);

    const data = encoder.encode(file.content);
    totalBytes += data.byteLength;
    if (totalBytes > PROJECT_SOURCE_EXPORT_MAX_BYTES) {
      throw new Error("Project source exports are limited to 30 MB of text files.");
    }
    if (!Number.isInteger(file.version) || file.version < 1) {
      throw new Error("A project file has an invalid revision number.");
    }
    entries.push({ name, nameBytes: encoder.encode(name), data, crc: crc32(data) });
  }

  const reservedNames = [MANIFEST_PATH.toLowerCase(), README_PATH.toLowerCase()];
  if (reservedNames.some((name) => names.has(name))) {
    throw new Error("A project file uses a reserved Lumquo export path. Rename it before exporting.");
  }

  entries.sort((left, right) => left.name.localeCompare(right.name));
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const manifest = {
    format: "lumquo-project-source-export",
    version: 1,
    project_id: input.projectId,
    project_title: input.projectTitle,
    exported_at: exportedAt,
    source_file_count: entries.length,
    source_bytes: totalBytes,
    files: entries.map((entry) => {
      const file = currentFiles.find((candidate) => safeProjectPath(candidate.path) === entry.name)!;
      return { path: entry.name, version: file.version, size_bytes: entry.data.byteLength };
    }),
    execution_note: "This archive contains source files only. It does not mean the project has been run or tested in its target engine.",
  };
  const manifestData = encoder.encode(JSON.stringify(manifest, null, 2) + "\n");
  const readmeData = encoder.encode(
    "# " + input.projectTitle + "\n\n" +
    "Exported from Lumquo on " + exportedAt + ".\n\n" +
    "This archive contains the current saved project-file revisions and a machine-readable manifest. " +
    "Import the files into the intended editor or game engine and run the project's own checks before release. " +
    "Lumquo has not executed or tested these files in the target environment.\n",
  );

  entries.push(
    { name: MANIFEST_PATH, nameBytes: encoder.encode(MANIFEST_PATH), data: manifestData, crc: crc32(manifestData) },
    { name: README_PATH, nameBytes: encoder.encode(README_PATH), data: readmeData, crc: crc32(readmeData) },
  );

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
    filename: projectExportSlug(input.projectTitle) + "-source.zip",
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" }),
    bytes,
    fileCount: currentFiles.length,
    totalBytes,
  };
}
