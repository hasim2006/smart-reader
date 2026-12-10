import { NextResponse } from 'next/server';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { addAuditLog } from '@/lib/serverStore';
import { getClientIp, requireAdminRequest } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf', 'docx', 'csv', 'txt', 'md']);
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/csv',
  'text/plain',
  'text/markdown'
]);

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function hasValidMagicBytes(ext: string, buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  switch (ext) {
    case 'pdf':
      return buffer.subarray(0, 4).toString('utf8') === '%PDF';
    case 'png':
      return buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    case 'jpg':
    case 'jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'gif':
      return buffer.subarray(0, 4).toString('ascii') === 'GIF8';
    case 'webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'docx':
      return buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    default:
      return !buffer.subarray(0, 512).includes(0x00);
  }
}

export async function POST(req: Request) {
  const auth = requireAdminRequest(req);
  if (!auth.ok) return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const rawMediaType = (formData.get('mediaType') as string) || 'image';
    const mediaType = rawMediaType.replace(/[^a-zA-Z0-9_-]/g, '') || 'asset';

    if (!file) {
      return NextResponse.json({ success: false, message: 'No file uploaded.' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { success: false, message: 'File size exceeds maximum allowed limit of 10MB.' },
        { status: 413 }
      );
    }

    const originalName = path.basename(file.name);
    if (originalName.includes('..')) {
      return NextResponse.json({ success: false, message: 'Invalid filename.' }, { status: 400 });
    }

    const rawExt = originalName.split('.').pop()?.toLowerCase() || '';
    if (!rawExt || !ALLOWED_EXTENSIONS.has(rawExt)) {
      return NextResponse.json(
        { success: false, message: `File extension .${rawExt} is not permitted for upload.` },
        { status: 400 }
      );
    }

    if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { success: false, message: `File MIME type "${file.type}" is not authorized.` },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!hasValidMagicBytes(rawExt, buffer)) {
      return NextResponse.json(
        { success: false, message: `Security Scan Failed: File content does not match .${rawExt} signature.` },
        { status: 400 }
      );
    }

    const uploadsDir = path.resolve(process.cwd(), 'public', 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const safeFileName = `${mediaType}_${crypto.randomUUID()}.${rawExt}`;
    const filePath = path.resolve(uploadsDir, safeFileName);
    if (!filePath.startsWith(uploadsDir + path.sep)) {
      return NextResponse.json({ success: false, message: 'Invalid upload path.' }, { status: 400 });
    }

    fs.writeFileSync(filePath, buffer);

    const mediaUrl = `/uploads/${safeFileName}`;
    addAuditLog(
      auth.adminUser,
      'Media Uploaded',
      `Uploaded validated file ${originalName} (${(file.size / 1024).toFixed(0)} KB) -> ${mediaUrl}`,
      getClientIp(req)
    );

    return NextResponse.json({
      success: true,
      message: `File ${originalName} successfully validated and uploaded.`,
      mediaUrl,
      fileName: safeFileName,
      sizeBytes: file.size
    });
  } catch (error) {
    return internalErrorResponse('admin/upload-media:POST', error, 'Media upload could not be processed.');
  }
}
