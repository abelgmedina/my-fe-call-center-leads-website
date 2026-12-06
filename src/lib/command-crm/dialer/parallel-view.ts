/** Client-safe helpers for the Power3 parallel dialer UI (no Twilio import). */
export type ParallelLineView = { line: number; state: string; entryId: string | null };

const IN_FLIGHT = new Set(["dialing", "ringing", "answered"]);

/** The bridged line to pop, unless that lead was already dispositioned in this browser. */
export function parallelPopEntry(lines: ParallelLineView[], dispositioned: Set<string>): ParallelLineView | null {
  return lines.find((l) => l.state === "bridged" && l.entryId && !dispositioned.has(l.entryId)) || null;
}

/** Refill when nothing is ringing and nobody is connected (and at least one line has finished). */
export function shouldAutoRefill(lines: ParallelLineView[], connected: boolean): boolean {
  if (connected) return false;
  if (lines.some((l) => IN_FLIGHT.has(l.state) || l.state === "bridged")) return false;
  return lines.some((l) => ["no_answer", "busy", "voicemail", "abandoned", "dropped", "completed"].includes(l.state));
}

/** Identity of a line snapshot (auto-continue refills at most once per snapshot). */
export function refillKey(lines: ParallelLineView[]): string {
  return lines.map((l) => `${l.line}:${l.state}:${l.entryId || ""}`).join("|");
}
