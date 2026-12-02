/**
 * Preview rehearsal clock. Lets an owner rehearse a simulated session outside
 * calling hours: the dialing guard evaluates against the practice time instead
 * of the wall clock. Accepted ONLY for the simulated provider and never in
 * production; real providers always use the wall clock.
 */
export type DialerProviderName = "simulated" | "twilio" | "bland";

export function practiceClockAllowed(provider: DialerProviderName, env: Record<string, string | undefined> = process.env) {
  return provider === "simulated" && env.VERCEL_ENV !== "production";
}

/** Returns the validated practice start time, or null when not allowed / not provided / out of range. */
export function parsePracticeClock(value: unknown, provider: DialerProviderName, env: Record<string, string | undefined> = process.env) {
  if (typeof value !== "string" || !value.trim()) return null;
  if (!practiceClockAllowed(provider, env)) return null;
  const at = new Date(value);
  if (Number.isNaN(at.valueOf())) return null;
  const now = Date.now();
  if (Math.abs(at.valueOf() - now) > 14 * 86_400_000) return null;
  return at;
}

/** Session clock: practice start plus real elapsed time since the session started. */
export function sessionClock(practiceStart: string | null | undefined, sessionCreatedAt: string, realNow = new Date()) {
  if (!practiceStart) return realNow;
  const start = new Date(practiceStart);
  const created = new Date(sessionCreatedAt);
  if (Number.isNaN(start.valueOf()) || Number.isNaN(created.valueOf())) return realNow;
  return new Date(start.valueOf() + Math.max(0, realNow.valueOf() - created.valueOf()));
}
