/**
 * Twilio readiness for the CRM. Pure and value-free: callers get booleans only,
 * never SIDs, numbers, or secrets, so the result is safe to pass to the browser.
 */
export type CommandTwilioStatus = { configured: boolean; liveDialing: boolean; parallelDialing?: boolean };

type Env = Record<string, string | undefined>;

const REQUIRED_TWILIO_VARS = [
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_API_KEY_SID',
  'TWILIO_API_KEY_SECRET',
  'TWILIO_TWIML_APP_SID',
] as const;

/** Outbound caller ID: TWILIO_CALLER_ID first, TWILIO_SMS_FROM as a fallback. Server-only use. */
export function twilioCallerId(env: Env = process.env): string {
  return env.TWILIO_CALLER_ID?.trim() || env.TWILIO_SMS_FROM?.trim() || '';
}

export function commandTwilioStatus(env: Env = process.env): CommandTwilioStatus {
  const configured = REQUIRED_TWILIO_VARS.every((name) => Boolean(env[name]?.trim())) && Boolean(twilioCallerId(env));
  const liveDialing = configured && env.COMMAND_DIALER_PROVIDER === 'twilio' && env.COMMAND_LIVE_DIALING_ENABLED === 'true';
  // Power3 parallel dialing needs live dialing AND its own flag (default off).
  const parallelDialing = liveDialing && env.COMMAND_PARALLEL_DIALING_ENABLED === 'true';
  return { configured, liveDialing, parallelDialing };
}

/** True only when every live-dialing switch is on. Every outbound call path checks this first. */
export function twilioLiveDialingEnabled(env: Env = process.env): boolean {
  return commandTwilioStatus(env).liveDialing;
}

export const LIVE_DIALING_DISABLED = {
  ok: false,
  error: 'LIVE_DIALING_DISABLED',
  message: 'Live dialing is disabled. No voice token is issued and no calls are placed.',
} as const;
