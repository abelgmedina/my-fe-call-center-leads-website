import { NextRequest, NextResponse } from 'next/server';
import { createCommandServerClient } from '@/lib/command-crm/supabase';

export const dynamic = 'force-dynamic';

/** Completes Supabase email confirmation / magic-link redirects without exposing tokens to browser code. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const requested = request.nextUrl.searchParams.get('returnTo') || '/dashboard';
  const returnTo = requested.startsWith('/') && !requested.startsWith('//') ? requested : '/dashboard';
  const supabase = await createCommandServerClient();
  if (!supabase || !code) return NextResponse.redirect(new URL('/agent/login?error=login-link-invalid', request.url));

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL('/agent/login?error=login-link-invalid', request.url));
  return NextResponse.redirect(new URL(returnTo, request.url));
}
