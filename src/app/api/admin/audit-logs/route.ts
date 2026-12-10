import { NextResponse } from 'next/server';
import { getAuditLogs } from '@/lib/serverStore';
import { requireAdminRequest } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

export async function GET(req: Request) {
  const auth = requireAdminRequest(req);
  if (!auth.ok) return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });

  try {
    const logs = getAuditLogs();
    return NextResponse.json({ success: true, logs });
  } catch (error) {
    return internalErrorResponse('admin/audit-logs:GET', error, 'Failed to fetch audit logs.');
  }
}
