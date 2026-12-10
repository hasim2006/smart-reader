import { NextResponse } from 'next/server';
import { getSiteContent, saveSiteContent, addAuditLog, SiteContent } from '@/lib/serverStore';
import { getClientIp, requireAdminRequest } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

export async function GET(req: Request) {
  const auth = requireAdminRequest(req);
  if (!auth.ok) return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });

  try {
    const content = getSiteContent();
    return NextResponse.json(
      { success: true, content },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    return internalErrorResponse('admin/content:GET', error, 'Failed to retrieve content.');
  }
}

export async function POST(req: Request) {
  const auth = requireAdminRequest(req);
  if (!auth.ok) return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });

  try {
    const body = await req.json();
    const content = body?.content;
    const actionDescription = typeof body?.actionDescription === 'string' ? body.actionDescription.slice(0, 300) : '';

    if (!content || typeof content !== 'object' || !content.hero || !content.general) {
      return NextResponse.json(
        { success: false, message: 'A valid structured site content payload is required.' },
        { status: 400 }
      );
    }

    saveSiteContent(content as SiteContent, auth.adminUser);

    addAuditLog(
      auth.adminUser,
      'Content Published',
      actionDescription || 'Updated website text, hero badges, FAQs, testimonials, and banners live.',
      getClientIp(req)
    );

    return NextResponse.json({
      success: true,
      message: 'Website content successfully updated and published live for all users!',
      content
    });
  } catch (error) {
    return internalErrorResponse('admin/content:POST', error, 'Failed to publish content.');
  }
}
