import { redirect } from 'next/navigation';
import CommandWorkspace from '@/components/command/CommandWorkspace';
import { getSession, requireAgent, requirePortalAccount } from '@/lib/auth';
import { getCommandIdentity } from '@/lib/command-crm/auth';
import { hasBlandDialingPreviewConfig, hasBlandWebhookPreviewConfig, hasCommandSupabaseAuth } from '@/lib/command-crm/config';
import { commandIsLiveProduction } from '@/lib/command-crm/command-env';
import { commandTwilioStatus } from '@/lib/command-crm/twilio-status';
import type { CommandView } from '@/lib/command-routes';
import { isPreviewDemoMode } from '@/lib/preview-demo';
import { buildThePersonEnabled } from '@/lib/financial-success/game-plan-flag';

async function getPortalAccountOrNull() {
  try { return await requirePortalAccount(); } catch { return null; }
}
async function getAgentOrNull() {
  try { return await requireAgent(); } catch { return null; }
}

/** Shared entry point for all direct Command Center URLs. */
export default async function CommandRoutePage({ view }: { view: CommandView }) {
  const gamePlanEnabled = buildThePersonEnabled();
  if (hasCommandSupabaseAuth()) {
    const returnTo = view === 'home' ? '/dashboard' : `/${view === 'ai-upline' ? 'ai' : view}`;
    let identity;
    try {
      identity = await getCommandIdentity();
    } catch {
      // Configuration and provision failures are intentionally shown as a
      // controlled unavailable state, never as a fallback to legacy auth.
      return <CommandWorkspace view={view} displayName="Command access setup required" role="Restricted" demoEnabled={false} liveMode={commandIsLiveProduction(process.env)} twilioStatus={commandTwilioStatus(process.env)} isOwner={false} blandWebhookConfigured={false} blandDialingConfigured={false} buildThePersonEnabled={gamePlanEnabled} />;
    }
    // Keep redirect outside the try/catch: Next implements redirect by
    // throwing, and catching it would accidentally render a protected page.
    if (!identity) redirect(`/agent/login?returnTo=${encodeURIComponent(returnTo)}`);
    return <CommandWorkspace view={view} displayName={identity.displayName} role={identity.role} demoEnabled={false} liveMode={commandIsLiveProduction(process.env)} twilioStatus={commandTwilioStatus(process.env)} isOwner={identity.role === 'owner'} blandWebhookConfigured={hasBlandWebhookPreviewConfig()} blandDialingConfigured={hasBlandDialingPreviewConfig()} buildThePersonEnabled={gamePlanEnabled} />;
  }

  const session = await getSession();
  if (!session) redirect(`/agent/login?returnTo=${encodeURIComponent(view === 'home' ? '/dashboard' : `/${view === 'ai-upline' ? 'ai' : view}`)}`);

  const demoEnabled = isPreviewDemoMode();
  if (session.kind === 'portal') {
    const account = await getPortalAccountOrNull();
    if (!account) redirect('/agent/login?returnTo=/dashboard');
    return <CommandWorkspace view={view} displayName={account.full_name || account.email} role={demoEnabled ? 'Preview Owner · Demo' : 'Restricted agent'} demoEnabled={demoEnabled} isOwner={demoEnabled} blandWebhookConfigured={hasBlandWebhookPreviewConfig()} blandDialingConfigured={hasBlandDialingPreviewConfig()} buildThePersonEnabled={gamePlanEnabled} />;
  }

  const agent = await getAgentOrNull();
  if (!agent) redirect('/agent/login?returnTo=/dashboard');
  const isOwner = agent.id === 'abel' || demoEnabled;
  const role = demoEnabled ? 'Preview Owner · Demo' : agent.id === 'abel' ? 'Owner' : agent.role === 'buyer' ? 'Buyer' : 'Independent Agent';
  return <CommandWorkspace view={view} displayName={agent.name || agent.username || agent.id} role={role} demoEnabled={demoEnabled} isOwner={isOwner} blandWebhookConfigured={hasBlandWebhookPreviewConfig()} blandDialingConfigured={hasBlandDialingPreviewConfig()} buildThePersonEnabled={gamePlanEnabled} />;
}
