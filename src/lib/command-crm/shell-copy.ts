/** Shell wording per mode. Pure so it can be unit-tested and used client-side. */
export type CommandShellMode = 'demo' | 'preview' | 'live';

/** Views where calls could be placed; only these show the practice-mode note when live. */
export const COMMAND_DIALER_VIEWS: readonly string[] = ['dialer', 'power-dialer', 'ai-power-dialer', 'inbound-calls', 'call-queue'];

export const LIVE_PRACTICE_NOTE = 'PRACTICE MODE · LIVE CALLING IS OFF UNTIL TWILIO IS CONNECTED';

export function commandShellMode(demoEnabled: boolean, liveMode: boolean): CommandShellMode {
  if (demoEnabled) return 'demo';
  return liveMode ? 'live' : 'preview';
}

export function commandShellCopy(mode: CommandShellMode, view: string): { badge: string; banner: string; notice: string; practiceNote: string | null } {
  if (mode === 'demo') return { badge: 'Preview workspace', banner: 'PREVIEW DEMO DATA · FICTIONAL · NO MESSAGES OR CALLS ARE SENT', notice: 'All CRM records are fictional. Messages and calls are not sent.', practiceNote: null };
  if (mode === 'preview') return { badge: 'Secure Preview data', banner: 'SECURE PREVIEW CRM DATA · PROVIDER MESSAGING AND DIALING REMAIN DISABLED', notice: 'Provider messaging and dialing remain disabled.', practiceNote: null };
  return {
    badge: 'Upline Command · Live',
    banner: 'UPLINE COMMAND · LIVE',
    notice: 'Live calling and texting turn on once Twilio is connected.',
    practiceNote: COMMAND_DIALER_VIEWS.includes(view) ? LIVE_PRACTICE_NOTE : null,
  };
}
