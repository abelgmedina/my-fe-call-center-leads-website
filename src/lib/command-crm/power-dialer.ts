export type CommandCallIntelligence = {
  id: string;
  lead_id: string | null;
  direction: string | null;
  from_number: string | null;
  to_number: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  status: string | null;
  disposition: string | null;
  summary: string | null;
  transcript: string | null;
  recording_url: string | null;
  transferred_to: string | null;
  transferred_at: string | null;
};

export const COMMAND_TIME_ZONE = 'America/Los_Angeles';
export const ABANDON_RATE_MINIMUM_CALLS = 10;

function zonedParts(value: Date, timeZone = COMMAND_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(value);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: read('year'), month: read('month'), day: read('day'), hour: read('hour'), minute: read('minute'), second: read('second') };
}

function zoneOffsetAt(value: Date, timeZone = COMMAND_TIME_ZONE) {
  const parts = zonedParts(value, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - value.valueOf();
}

function zonedMidnight(year: number, month: number, day: number, timeZone = COMMAND_TIME_ZONE) {
  const guess = new Date(Date.UTC(year, month - 1, day));
  const initial = new Date(guess.valueOf() - zoneOffsetAt(guess, timeZone));
  return new Date(guess.valueOf() - zoneOffsetAt(initial, timeZone));
}

export function pacificTodayBounds(now = new Date()) {
  const today = zonedParts(now);
  const start = zonedMidnight(today.year, today.month, today.day);
  const tomorrow = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
  const end = zonedMidnight(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate());
  return { start, end };
}

export function isPacificToday(value: string | null | undefined, now = new Date()) {
  if (!value) return false;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return false;
  const { start, end } = pacificTodayBounds(now);
  return parsed >= start && parsed < end;
}

export function escapeIlikePattern(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function maskPhone(value: string | null | undefined) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length < 4) return 'Hidden';
  const prefix = digits.length === 11 && digits.startsWith('1') ? '+1 ' : '';
  return prefix + '••• ••• ' + digits.slice(-4);
}

export function callIsTransfer(call: Pick<CommandCallIntelligence, 'transferred_at' | 'transferred_to' | 'status' | 'disposition'>) {
  return Boolean(call.transferred_at || call.transferred_to || /transfer/i.test(String(call.status || '') + ' ' + String(call.disposition || '')));
}

export function callIsAbandoned(call: Pick<CommandCallIntelligence, 'status' | 'disposition'>) {
  return /(?:^|[\s_-])(abandoned|no[\s_-]?answer|missed)(?:$|[\s_-])/i.test(String(call.status || '') + ' ' + String(call.disposition || ''));
}

export function powerDialerStats(calls: CommandCallIntelligence[], now = new Date()) {
  const today = calls.filter((call) => isPacificToday(call.started_at, now));
  const abandoned = today.filter(callIsAbandoned).length;
  const abandonRate = today.length >= ABANDON_RATE_MINIMUM_CALLS ? abandoned / today.length : null;
  return { todayCalls: today.length, hotTransfers: today.filter(callIsTransfer).length, abandoned, abandonRate, abandonRateSampleSize: today.length };
}
