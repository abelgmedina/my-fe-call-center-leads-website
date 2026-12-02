import type { CommandTwilioStatus } from './twilio-status';

/** Shell wording per mode. Pure so it can be unit-tested and used client-side. */
export type CommandShellMode = 'demo' | 'preview' | 'live';

/** Views where calls could be placed; only these show the practice-mode note when live. */
export const COMMAND_DIALER_VIEWS: readonly string[] = ['dialer', 'power-dialer', 'ai-power-dialer', 'inbound-calls', 'call-queue'];

export const LIVE_PRACTICE_NOTE = 'PRACTICE MODE · LIVE CALLING IS OFF UNTIL TWILIO IS CONNECTED';
export const TWILIO_CONNECTED_DIALING_OFF = 'TWILIO CONNECTED · LIVE DIALING OFF';
export const TWILIO_CONNECTED_DIALING_ON = 'TWILIO CONNECTED · LIVE DIALING ON';

const NO_TWILIO: CommandTwilioStatus = { configured: false, liveDialing: false };

export function commandShellMode(demoEnabled: boolean, liveMode: boolean): CommandShellMode {
  if (demoEnabled) return 'demo';
  return liveMode ? 'live' : 'preview';
}

export type CommandShellCopy = { badge: string; banner: string; notice: string; practiceNote: string | null; twilioNote: string | null };

export function commandShellCopy(mode: CommandShellMode, view: string, twilio: CommandTwilioStatus = NO_TWILIO): CommandShellCopy {
  if (mode === 'demo') return { badge: 'Preview workspace', banner: 'PREVIEW DEMO DATA · FICTIONAL · NO MESSAGES OR CALLS ARE SENT', notice: 'All CRM records are fictional. Messages and calls are not sent.', practiceNote: null, twilioNote: null };
  if (mode === 'preview') return { badge: 'Secure Preview data', banner: 'SECURE PREVIEW CRM DATA · PROVIDER MESSAGING AND DIALING REMAIN DISABLED', notice: 'Provider messaging and dialing remain disabled.', practiceNote: null, twilioNote: null };
  const dialerView = COMMAND_DIALER_VIEWS.includes(view);
  return {
    badge: 'Upline Command · Live',
    banner: 'UPLINE COMMAND · LIVE',
    notice: !twilio.configured
      ? 'Live calling and texting turn on once Twilio is connected.'
      : twilio.liveDialing
        ? 'Twilio is connected and live dialing is on.'
        : 'Twilio is connected. Live dialing stays off until it is switched on.',
    // The practice note only appears while Twilio is not configured.
    practiceNote: dialerView && !twilio.configured ? LIVE_PRACTICE_NOTE : null,
    twilioNote: dialerView && twilio.configured ? (twilio.liveDialing ? TWILIO_CONNECTED_DIALING_ON : TWILIO_CONNECTED_DIALING_OFF) : null,
  };
}
