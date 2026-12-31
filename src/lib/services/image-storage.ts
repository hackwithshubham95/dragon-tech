// JanSahayak AI — Secure Evidence Image Storage
// Validates real file magic bytes (JPG/JPEG/PNG/WEBP), enforces 5 MB cap,
// and stores images securely outside PostgreSQL:
//   1) Vercel Blob object storage when BLOB_READ_WRITE_TOKEN is configured
//   2) Local protected directory data/uploads/evidence/<uuid>.<ext> served via /api/evidence/file/[filename]

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const SAFE_FILENAME_RE = /^[a-f0-9-]{36}\.(jpg|png|webp)$/i;

const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads', 'evidence');

export interface DetectedImageType {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
}

export interface StoredEvidenceImage {
  url: string;
  filename: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sha256: string;
  storageBackend: 'vercel_blob' | 'local_fs';
}

/**
 * Verifies real binary magic bytes so spoofed MIME types/extensions are rejected.
 */
export function detectImageMagicBytes(buf: Buffer): DetectedImageType | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

/**
 * Extracts image dimensions (width/height) directly from PNG, JPEG, or WEBP headers without native deps.
 */
export function readImageDimensions(buf: Buffer, mime: string): { width: number | null; height: number | null } {
  try {
    if (mime === 'image/png' && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === 'image/jpeg' && buf.length >= 4) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        const len = buf.readUInt16BE(offset + 2);
        // SOF0 / SOF1 / SOF2 markers contain height/width
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return {
            height: buf.readUInt16BE(offset + 5),
            width: buf.readUInt16BE(offset + 7),
          };
        }
        if (len < 2) break;
        offset += 2 + len;
      }
    }
    if (mime === 'image/webp' && buf.length >= 30) {
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') {
        const w = 1 + buf.readUIntLE(24, 3);
        const h = 1 + buf.readUIntLE(27, 3);
        return { width: w, height: h };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        const w = buf.readUInt16LE(26) & 0x3fff;
        const h = buf.readUInt16LE(28) & 0x3fff;
        return { width: w, height: h };
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const b1 = buf[21];
        const b2 = buf[22];
        const b3 = buf[23];
        const b4 = buf[24];
        const w = 1 + (((b2 & 0x3f) << 8) | b1);
        const h = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
        return { width: w, height: h };
      }
    }
  } catch {
    // Graceful null
  }
  return { width: null, height: null };
}

/**
 * Decodes and strictly validates an uploaded base64 payload or data URL.
 */
export function parseAndValidateImagePayload(rawBase64OrDataUrl: string, declaredMime?: string): {
  buffer: Buffer;
  detected: DetectedImageType;
  sha256: string;
} {
  let cleanBase64 = String(rawBase64OrDataUrl || '').trim();
  let effectiveMime = String(declaredMime || '').trim().toLowerCase();

  const dataUrlMatch = cleanBase64.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    effectiveMime = effectiveMime || dataUrlMatch[1].trim().toLowerCase();
    cleanBase64 = dataUrlMatch[2].trim();
  }

  if (!cleanBase64) {
    throw new Error('Missing image payload.');
  }

  if (effectiveMime && !ALLOWED_IMAGE_MIME_TYPES.has(effectiveMime)) {
    throw new Error('Only JPG, JPEG, PNG, and WEBP images are allowed.');
  }

  // Reject clearly oversized strings before allocating huge buffers
  const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
  if (estimatedBytes > MAX_IMAGE_BYTES + 4096) {
    throw new Error('Image exceeds the 5 MB size limit.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded image is empty or corrupted.');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds the 5 MB size limit.');
  }

  const detected = detectImageMagicBytes(buffer);
  if (!detected) {
    throw new Error('Invalid image file content. Only real JPG, JPEG, PNG, and WEBP images are accepted.');
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, detected, sha256 };
}

export async function storeEvidenceImage(
  rawBase64OrDataUrl: string,
  declaredMime?: string
): Promise<StoredEvidenceImage> {
  const { buffer, detected, sha256 } = parseAndValidateImagePayload(rawBase64OrDataUrl, declaredMime);
  const filename = `${crypto.randomUUID()}.${detected.ext}`;

  // Optional cloud object storage: Vercel Blob (zero extra SDK dependency)
  const blobToken = (process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  if (blobToken) {
    const res = await fetch(`https://blob.vercel-storage.com/evidence/${filename}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${blobToken}`,
        'Content-Type': detected.mime,
        'x-content-type': detected.mime,
        'x-add-random-suffix': 'false',
      },
      body: new Uint8Array(buffer),
    });
    if (!res.ok) {
      throw new Error(`Cloud image storage upload failed (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { url?: string };
    if (!data?.url) {
      throw new Error('Cloud image storage did not return a URL.');
    }
    return {
      url: data.url,
      filename,
      contentType: detected.mime,
      sizeBytes: buffer.length,
      sha256,
      storageBackend: 'vercel_blob',
    };
  }

  // Protected local filesystem storage (never saved as base64 in PostgreSQL)
  fs.mkdirSync(LOCAL_UPLOAD_DIR, { recursive: true });
  const targetPath = path.resolve(LOCAL_UPLOAD_DIR, filename);
  if (!targetPath.startsWith(LOCAL_UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.writeFileSync(targetPath, buffer);

  return {
    url: `/api/evidence/file/${filename}`,
    filename,
    contentType: detected.mime,
    sizeBytes: buffer.length,
    sha256,
    storageBackend: 'local_fs',
  };
}

export function readStoredLocalEvidence(filename: string): {
  buffer: Buffer;
  contentType: string;
} | null {
  if (!SAFE_FILENAME_RE.test(filename)) return null;
  const targetPath = path.resolve(LOCAL_UPLOAD_DIR, filename);
  if (!targetPath.startsWith(LOCAL_UPLOAD_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  const buffer = fs.readFileSync(targetPath);
  const ext = path.extname(filename).toLowerCase();
  const contentType =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return { buffer, contentType };
}

export function resolveLocalEvidencePathFromUrl(fileUrl?: string | null): string | null {
  const s = String(fileUrl || '').trim();
  const match = s.match(/^\/api\/evidence\/file\/([a-f0-9-]{36}\.(jpg|png|webp))$/i);
  if (!match) return null;
  const filename = match[1];
  const targetPath = path.resolve(LOCAL_UPLOAD_DIR, filename);
  if (!targetPath.startsWith(LOCAL_UPLOAD_DIR + path.sep)) return null;
  return fs.existsSync(targetPath) ? targetPath : null;
}
