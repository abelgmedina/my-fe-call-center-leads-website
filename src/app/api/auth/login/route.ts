import { NextResponse } from 'next/server';
import { AuthDependencyUnavailableError, setSession, verifyLogin } from '@/lib/auth';
import { hasCommandSupabaseAuth } from '@/lib/command-crm/config';
import { createCommandServerClient } from '@/lib/command-crm/supabase';
import { consumeRateLimit, requestFingerprint } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type LoginBody = { username?: unknown; password?: unknown };

function loginBody(value: unknown): LoginBody | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as LoginBody : null;
}

function response(body: Record<string, unknown>, status = 200, headers: HeadersInit = {}) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      ...headers,
    },
  });
}

export async function POST(req: Request) {
  try {
    const body = loginBody(await req.json().catch(() => null));
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!username || !password) return response({ ok: false, error: 'Missing credentials' }, 400);

    const attempt = consumeRateLimit('login', requestFingerprint(req, username.toLowerCase()), 10, 15 * 60 * 1000);
    if (!attempt.allowed) {
      return response(
        { ok: false, error: 'Too many sign-in attempts. Please try again later.' },
        429,
        { 'Retry-After': String(attempt.retryAfterSeconds) }
      );
    }

    // Once Command Supabase is configured, it is the only authentication
    // authority for this login surface. Do not fall through to GitHub/SQLite.
    if (hasCommandSupabaseAuth()) {
      const supabase = await createCommandServerClient();
      if (!supabase) return response({ ok: false, error: 'Sign-in is not configured yet.' }, 503);
      const { data, error } = await supabase.auth.signInWithPassword({ email: username, password });
      if (error || !data.user) return response({ ok: false, error: 'Invalid login' }, 401);
      return response({ ok: true, agent: { id: data.user.id, name: data.user.email || 'Upline member', role: 'supabase' } });
    }

    const resu = await verifyLogin(username, password);
    if (!resu) return response({ ok: false, error: 'Invalid login' }, 401);

    if (resu.kind === 'env') {
      await setSession({ kind: 'env', agentId: resu.agent.id });
      return response({ ok: true, agent: { id: resu.agent.id, name: resu.agent.name, lang: resu.agent.lang, role: resu.agent.role || 'internal' } });
    }

    if (resu.kind === 'portal') {
      await setSession({ kind: 'portal', accountId: resu.account.id, email: resu.account.email });
      return response({
        ok: true,
        agent: {
          id: resu.account.id,
          name: resu.account.full_name || resu.account.email,
          email: resu.account.email,
          lang: 'en',
          role: 'restricted_agent',
        },
      });
    }

    await setSession({ kind: 'buyer', username: resu.buyer.username, buyer_code: resu.buyer.buyer_code, buyer_role: resu.buyer.buyer_role });
    return response({ ok: true, agent: { id: resu.buyer.username, name: resu.buyer.username, lang: 'en', role: 'buyer', buyer_code: resu.buyer.buyer_code, buyer_role: resu.buyer.buyer_role } });
  } catch (error) {
    if (error instanceof AuthDependencyUnavailableError) {
      return response(
        { ok: false, error: 'Sign-in is temporarily unavailable. Please try again shortly.' },
        503,
        { 'Retry-After': '60' }
      );
    }
    return response({ ok: false, error: 'Unable to sign in right now. Please try again shortly.' }, 500);
  }
}
