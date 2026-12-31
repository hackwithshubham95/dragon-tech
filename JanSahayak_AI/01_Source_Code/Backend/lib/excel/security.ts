// JanSahayak AI - Hardened Pre-Parse .xlsx ZIP & XML Security Inspector
// Defense-in-depth executed BEFORE passing any untrusted upload buffer into exceljs-hardened.
// Uses Node.js built-in zlib only (no undocumented transitive imports).

import zlib from 'zlib';

export const EXCEL_LIMITS = {
  MAX_UPLOAD_BYTES: 4 * 1024 * 1024, // 4 MB compressed upload
  MAX_ZIP_ENTRIES: 80,
  MAX_SINGLE_ENTRY_BYTES: 10 * 1024 * 1024, // 10 MB single uncompressed XML
  MAX_TOTAL_UNCOMPRESSED_BYTES: 20 * 1024 * 1024, // 20 MB total uncompressed
  MAX_COMPRESSION_RATIO: 100, // reject zip bombs
  MAX_DATA_ROWS: 2000,
  MAX_COL_INDEX: 200,
  MAX_ROW_INDEX: 10000,
  MAX_SPAN_CELLS: 1000,
} as const;

export interface ZipEntrySummary {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
}

const EOCD_SIG = 0x06054b50;
const CDH_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

function colLettersToNumber(letters: string): number {
  let num = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const code = upper.charCodeAt(i);
    if (code < 65 || code > 90) return -1;
    num = num * 26 + (code - 64);
  }
  return num;
}

function checkCellRangeBounds(rangeStr: string, maxCells: number, label: string): void {
  const parts = String(rangeStr || '').split(/[\s,]+/).filter(Boolean);
  for (const part of parts) {
    const [startRaw, endRaw] = part.split(':');
    const parseRef = (ref: string) => {
      const m = /^([A-Za-z]{1,4})(\d{1,8})$/.exec(ref.replace(/\$/g, ''));
      if (!m) return null;
      return { col: colLettersToNumber(m[1]), row: parseInt(m[2], 10) };
    };
    const s = parseRef(startRaw || '');
    const e = endRaw ? parseRef(endRaw) : s;
    if (!s || !e) continue;
    if (s.col > EXCEL_LIMITS.MAX_COL_INDEX || e.col > EXCEL_LIMITS.MAX_COL_INDEX) {
      throw new Error(`Rejected workbook: ${label} references column outside allowed bounds.`);
    }
    if (s.row > EXCEL_LIMITS.MAX_ROW_INDEX || e.row > EXCEL_LIMITS.MAX_ROW_INDEX) {
      throw new Error(`Rejected workbook: ${label} references row outside allowed bounds.`);
    }
    const cols = Math.abs(e.col - s.col) + 1;
    const rows = Math.abs(e.row - s.row) + 1;
    if (maxCells > 0 && cols * rows > maxCells) {
      throw new Error(`Rejected workbook: ${label} spans too many cells (${cols * rows}).`);
    }
  }
}

function findEocdOffset(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

function inflateBounded(raw: Buffer, method: number, maxBytes: number): Buffer {
  if (method === 0) {
    if (raw.length > maxBytes) {
      throw new Error('Rejected workbook: uncompressed XML entry exceeds safety limit.');
    }
    return raw;
  }
  if (method === 8) {
    const out = zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
    return out;
  }
  throw new Error(`Rejected workbook: unsupported ZIP compression method (${method}).`);
}

function inspectXmlContent(entryName: string, xmlText: string): void {
  const lowerName = entryName.toLowerCase();

  // Block XXE / DTD / entity expansion attacks
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error(`Rejected workbook: disallowed DTD/ENTITY declaration in ${entryName}.`);
  }

  // Block external links or remote targets in relationships
  if (lowerName.endsWith('.rels') && /TargetMode\s*=\s*["']External["']/i.test(xmlText)) {
    throw new Error(`Rejected workbook: external relationship reference detected in ${entryName}.`);
  }

  // CVE-2026-128342: unbounded sheetId in workbook.xml
  if (lowerName === 'xl/workbook.xml') {
    for (const m of xmlText.matchAll(/sheetId\s*=\s*["'](\d+)["']/gi)) {
      const sheetId = Number(m[1]);
      if (!Number.isFinite(sheetId) || sheetId < 1 || sheetId > 1000) {
        throw new Error('Rejected workbook: invalid or unbounded sheetId.');
      }
    }
    // CVE-2026-128340: oversized definedName ranges
    for (const m of xmlText.matchAll(/<definedName\b[^>]*>([^<]*)<\/definedName>/gi)) {
      const body = m[1];
      const rangeMatch = /([A-Za-z]{1,4}\$?\d{1,8}\s*:\s*\$?[A-Za-z]{1,4}\$?\d{1,8})/.exec(body);
      if (rangeMatch) {
        checkCellRangeBounds(rangeMatch[1].replace(/\s+/g, ''), EXCEL_LIMITS.MAX_SPAN_CELLS, 'definedName');
      }
    }
  }

  // Worksheet checks (CVE-2026-128338, 128339, 128341, 128343 + formulas)
  if (lowerName.startsWith('xl/worksheets/') && lowerName.endsWith('.xml')) {
    // Reject any formula element (<f>...</f> or <f .../>)
    if (/<(?:[a-z0-9_]+:)?f(?:\s|>|\/)/i.test(xmlText)) {
      throw new Error(`Rejected workbook: formulas are not permitted in uploaded templates (${entryName}).`);
    }

    // Reject unbounded <col max="..."> (CVE-2026-128338)
    for (const m of xmlText.matchAll(/<col\b[^>]*\bmax\s*=\s*["'](\d+)["']/gi)) {
      const maxCol = Number(m[1]);
      if (!Number.isFinite(maxCol) || maxCol > EXCEL_LIMITS.MAX_COL_INDEX) {
        throw new Error(`Rejected workbook: unbounded column max (${maxCol}) in ${entryName}.`);
      }
    }
    for (const m of xmlText.matchAll(/<col\b[^>]*\bmin\s*=\s*["'](\d+)["']/gi)) {
      const minCol = Number(m[1]);
      if (!Number.isFinite(minCol) || minCol > EXCEL_LIMITS.MAX_COL_INDEX) {
        throw new Error(`Rejected workbook: unbounded column min (${minCol}) in ${entryName}.`);
      }
    }

    // Reject unbounded <row r="..."> (CVE-2026-128343)
    for (const m of xmlText.matchAll(/<row\b[^>]*\br\s*=\s*["'](\d+)["']/gi)) {
      const rNum = Number(m[1]);
      if (!Number.isFinite(rNum) || rNum < 1 || rNum > EXCEL_LIMITS.MAX_ROW_INDEX) {
        throw new Error(`Rejected workbook: row index (${rNum}) exceeds allowed limit in ${entryName}.`);
      }
    }

    // Reject oversized mergeCell ranges (CVE-2026-128339)
    for (const m of xmlText.matchAll(/<mergeCell\b[^>]*\bref\s*=\s*["']([^"']+)["']/gi)) {
      checkCellRangeBounds(m[1], EXCEL_LIMITS.MAX_SPAN_CELLS, 'mergeCell');
    }

    // Reject unbounded dataValidation sqref (CVE-2026-128341)
    // Template legitimately uses rows 2:5000 on single columns, so validate col <= 200 and row <= 10000 (maxCells=0 disables span cap here).
    for (const m of xmlText.matchAll(/<dataValidation\b[^>]*\bsqref\s*=\s*["']([^"']+)["']/gi)) {
      checkCellRangeBounds(m[1], 0, 'dataValidation sqref');
    }
  }

  // Drawing anchor checks (CVE-2026-128344)
  if (lowerName.startsWith('xl/drawings/') && lowerName.endsWith('.xml')) {
    for (const m of xmlText.matchAll(/<xdr:(col|row)>\s*(\d+)\s*<\/xdr:\1>/gi)) {
      const idx = Number(m[2]);
      const tag = m[1].toLowerCase();
      if (tag === 'col' && idx > EXCEL_LIMITS.MAX_COL_INDEX) {
        throw new Error(`Rejected workbook: oversized drawing anchor column (${idx}).`);
      }
      if (tag === 'row' && idx > EXCEL_LIMITS.MAX_ROW_INDEX) {
        throw new Error(`Rejected workbook: oversized drawing anchor row (${idx}).`);
      }
    }
  }
}

/**
 * Validates raw uploaded .xlsx bytes BEFORE calling exceljs-hardened.
 * Throws a safe, descriptive error message if any structural or security check fails.
 */
export function validateXlsxUploadBuffer(buf: Buffer): { entries: ZipEntrySummary[]; totalUncompressed: number } {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Rejected file: empty or invalid .xlsx file.');
  }
  if (buf.length > EXCEL_LIMITS.MAX_UPLOAD_BYTES) {
    throw new Error(
      `Rejected file: upload exceeds maximum size of ${Math.round(EXCEL_LIMITS.MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`
    );
  }
  // ZIP local file header magic bytes PK\x03\x04
  if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    throw new Error('Rejected file: invalid .xlsx signature (not a ZIP workbook).');
  }

  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset < 0) {
    throw new Error('Rejected file: missing ZIP end-of-central-directory header.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > EXCEL_LIMITS.MAX_ZIP_ENTRIES) {
    throw new Error(`Rejected workbook: invalid entry count (${totalEntries}).`);
  }
  if (cdOffset + cdSize > buf.length) {
    throw new Error('Rejected workbook: corrupt ZIP central directory bounds.');
  }

  const entries: ZipEntrySummary[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;
  let hasContentTypes = false;
  let hasWorkbook = false;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== CDH_SIG) {
      throw new Error('Rejected workbook: corrupt ZIP central directory entry.');
    }

    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const name = buf.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    // Reject path traversal & absolute entry names
    const lowerName = name.toLowerCase();
    if (name.includes('..') || name.startsWith('/') || name.startsWith('\\') || /^[a-zA-Z]:/.test(name)) {
      throw new Error(`Rejected workbook: unsafe ZIP path detected (${name}).`);
    }

    // Reject macros, embedded binaries, ActiveX, and external links
    if (
      lowerName.includes('vbaproject') ||
      lowerName.includes('/macros/') ||
      lowerName.includes('/activex/') ||
      lowerName.includes('/embeddings/') ||
      lowerName.includes('/externallinks/')
    ) {
      throw new Error(`Rejected workbook: disallowed embedded content (${name}).`);
    }

    if (uncompressedSize > EXCEL_LIMITS.MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`Rejected workbook: entry exceeds single-file uncompressed limit (${name}).`);
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > EXCEL_LIMITS.MAX_COMPRESSION_RATIO) {
      throw new Error(`Rejected workbook: suspicious compression ratio (zip bomb guard) in ${name}.`);
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > EXCEL_LIMITS.MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Rejected workbook: total uncompressed size exceeds safety limit.');
    }

    if (lowerName === '[content_types].xml') hasContentTypes = true;
    if (lowerName === 'xl/workbook.xml') hasWorkbook = true;

    entries.push({ name, compressionMethod, compressedSize, uncompressedSize });

    // Inflate XML & .rels entries with hard byte limit and inspect contents
    if (lowerName.endsWith('.xml') || lowerName.endsWith('.rels')) {
      if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== LFH_SIG) {
        throw new Error(`Rejected workbook: invalid local file header for ${name}.`);
      }
      const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buf.length) {
        throw new Error(`Rejected workbook: truncated ZIP entry data for ${name}.`);
      }

      const rawSlice = buf.subarray(dataStart, dataEnd);
      const inflated = inflateBounded(rawSlice, compressionMethod, EXCEL_LIMITS.MAX_SINGLE_ENTRY_BYTES);
      // Verify actual inflated bytes against zip-bomb threshold too
      if (compressedSize > 0 && inflated.length / compressedSize > EXCEL_LIMITS.MAX_COMPRESSION_RATIO) {
        throw new Error(`Rejected workbook: actual inflated ratio exceeds limit in ${name}.`);
      }
      const xmlText = inflated.toString('utf8');
      inspectXmlContent(name, xmlText);
    }
  }

  if (!hasContentTypes || !hasWorkbook) {
    throw new Error('Rejected file: missing required Excel workbook XML structure.');
  }

  return { entries, totalUncompressed };
}
