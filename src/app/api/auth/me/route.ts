import { NextResponse } from 'next/server';
import { getSession, getAgents, requirePortalAccount } from '@/lib/auth';
import { CommandAuthError, getCommandIdentity } from '@/lib/command-crm/auth';
import { hasCommandSupabaseAuth } from '@/lib/command-crm/config';

export const runtime = 'nodejs';

export async function GET() {
  if (hasCommandSupabaseAuth()) {
    try {
      const identity = await getCommandIdentity();
      if (!identity) return NextResponse.json({ ok: false }, { status: 401 });
      return NextResponse.json({ ok: true, agent: { id: identity.userId, name: identity.displayName, email: identity.email, role: identity.role } });
    } catch (error) {
      const status = error instanceof CommandAuthError && error.code === 'SETUP_REQUIRED' ? 403 : 503;
      return NextResponse.json({ ok: false, error: status === 403 ? 'Command access has not been provisioned for this account.' : 'Sign-in is temporarily unavailable.' }, { status });
    }
  }
  const sess = await getSession();
  if (!sess) return NextResponse.json({ ok: false }, { status: 401 });

  if (sess.kind === 'env') {
    const agent = getAgents().find((a) => a.id === sess.agentId);
    if (!agent) return NextResponse.json({ ok: false }, { status: 401 });
    return NextResponse.json({ ok: true, agent: { id: agent.id, name: agent.name, lang: agent.lang, username: agent.username } });
  }

  if (sess.kind === 'portal') {
    try {
      const account = await requirePortalAccount();
      return NextResponse.json({
        ok: true,
        agent: {
          id: account.id,
          name: account.full_name || account.email,
          email: account.email,
          lang: 'en',
          role: 'restricted_agent',
        },
      });
    } catch {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  return NextResponse.json({
    ok: true,
    agent: { id: sess.username, name: sess.username, lang: 'en', username: sess.username, buyer_code: sess.buyer_code, buyer_role: sess.buyer_role },
  });
}
