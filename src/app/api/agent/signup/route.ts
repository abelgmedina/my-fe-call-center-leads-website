import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAgents, setSession } from '@/lib/auth';
import { CommandAuthError, provisionCommandSignupAgent } from '@/lib/command-crm/auth';
import { hasCommandSupabaseAuth } from '@/lib/command-crm/config';
import { createCommandServerClient } from '@/lib/command-crm/supabase';
import { createPortalAccountInStore, isGitHubStoreConfigured } from '@/lib/github-store';
import { hashPassword } from '@/lib/passwords';
import { consumeRateLimit, requestFingerprint } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SignupBody = {
  email?: unknown;
  password?: unknown;
  full_name?: unknown;
};

function cleanText(value: unknown, max: number) {
  return String(value || '').trim().slice(0, max);
}

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function POST(req: Request) {
  const attempt = consumeRateLimit('portal-signup', requestFingerprint(req), 8, 60 * 60 * 1000);
  if (!attempt.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many account attempts. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(attempt.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as SignupBody | null;
    const email = cleanText(body?.email, 254).toLowerCase();
    const password = String(body?.password || '');
    const full_name = cleanText(body?.full_name, 120);

    if (!validEmail(email)) return jsonError('Enter a valid email address.', 400);
    if (password.length < 12 || password.length > 128) {
      return jsonError('Use a password between 12 and 128 characters.', 400);
    }

    if (hasCommandSupabaseAuth()) {
      const supabase = await createCommandServerClient();
      if (!supabase) return jsonError('Account creation is not configured yet.', 503);
      const callback = new URL('/api/command/auth/callback?returnTo=%2Fdashboard', req.url).toString();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: callback,
          // Migration 0008 provisions this marker as an agent only. It never
          // accepts a role from the browser or allows self-elevation.
          data: { command_signup: true, full_name },
        },
      });
      if (error) {
        const status = /already|registered|exists/i.test(error.message) ? 409 : 400;
        return jsonError(status === 409 ? 'An account already exists for this email. Sign in instead.' : 'We could not create your account. Please check the details and try again.', status);
      }
      if (!data.user) return jsonError('We could not create your account. Please try again.', 503);
      try {
        await provisionCommandSignupAgent({ userId: data.user.id, email, fullName: full_name });
      } catch (provisionError) {
        // The Auth user may require email confirmation, but it must not look
        // like a usable Command account until its lowest-privilege profile is
        // durably provisioned.
        return jsonError(
          provisionError instanceof CommandAuthError && provisionError.code === 'SETUP_REQUIRED'
            ? 'Command enrollment has not been configured yet.'
            : 'We could not provision restricted Command access. Please try again later.',
          503,
        );
      }
      return NextResponse.json({
        ok: true,
        needsEmailConfirmation: !data.session,
        redirectTo: data.session ? '/dashboard' : '/agent/login?checkEmail=1',
      });
    }

    // Do not let a public account shadow an existing internal login.
    if (getAgents().some((agent) => agent.username.toLowerCase() === email)) {
      return jsonError('An account already exists for this email. Sign in instead.', 409);
    }

    const password_hash = hashPassword(password);
    let account: { id: string; email: string; full_name?: string };

    if (isGitHubStoreConfigured()) {
      account = await createPortalAccountInStore({ email, full_name, password_hash });
    } else {
      const { db } = await import('@/lib/db');
      const existingBuyer = db.prepare('select username from buyer_users where lower(username) = lower(?)').get(email) as { username: string } | undefined;
      const existingPortal = db.prepare('select id from portal_accounts where lower(email) = lower(?)').get(email) as { id: string } | undefined;
      if (existingBuyer || existingPortal) throw new Error('ACCOUNT_EXISTS');

      const now = Date.now();
      account = { id: `portal_${crypto.randomUUID()}`, email, full_name };
      db.prepare(
        `insert into portal_accounts (
          id, email, full_name, password_hash, status, created_at, updated_at
        ) values (?, ?, ?, ?, 'active', ?, ?)`
      ).run(account.id, email, full_name, password_hash, now, now);
    }

    await setSession({ kind: 'portal', accountId: account.id, email: account.email });
    return NextResponse.json({
      ok: true,
      account: { email: account.email, full_name: account.full_name || '' },
      redirectTo: '/dashboard',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === 'ACCOUNT_EXISTS') {
      return jsonError('An account already exists for this email. Sign in instead.', 409);
    }
    return jsonError('We could not create your account right now. Please try again.', 500);
  }
}
