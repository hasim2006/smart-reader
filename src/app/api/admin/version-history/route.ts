import { NextResponse } from 'next/server';
import { getVersionHistory, saveSiteContent, addAuditLog } from '@/lib/serverStore';
import { getClientIp, requireAdminRequest } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

export async function GET(req: Request) {
  const auth = requireAdminRequest(req);
  if (!auth.ok) return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });

  try {
    const versions = getVersionHistory();
    return NextResponse.json({ success: true, versions });
  } catch (error) {
    return internalErrorResponse('admin/version-history:GET', error, 'Failed to fetch version history.');
  }
}

export async function POST(req: Request) {
  const auth = requireAdminRequest(req);
  if (!auth.ok) return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });

  try {
    const body = await req.json();
    const versionId = typeof body?.versionId === 'string' ? body.versionId.trim() : '';

    if (!versionId) {
      return NextResponse.json(
        { success: false, message: 'versionId is required to restore snapshot.' },
        { status: 400 }
      );
    }

    const versions = getVersionHistory();
    const snapshot = versions.find(v => v.id === versionId);

    if (!snapshot) {
      return NextResponse.json(
        { success: false, message: `Version snapshot "${versionId}" not found.` },
        { status: 404 }
      );
    }

    saveSiteContent(snapshot.content, auth.adminUser);

    addAuditLog(
      auth.adminUser,
      'Version Restored',
      `Restored website content snapshot from ${new Date(snapshot.timestamp).toLocaleString()}`,
      getClientIp(req)
    );

    return NextResponse.json({
      success: true,
      message: `Successfully restored website content to snapshot from ${new Date(snapshot.timestamp).toLocaleString()}`,
      restoredContent: snapshot.content
    });
  } catch (error) {
    return internalErrorResponse('admin/version-history:POST', error, 'Version restore failed.');
  }
}
