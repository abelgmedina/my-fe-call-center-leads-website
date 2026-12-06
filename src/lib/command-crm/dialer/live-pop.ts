/** Local Voice-SDK phase for the live screen pop. Never waits on a poll. */
export type LivePopPhase = "dialing" | "ringing" | "connected" | null;

/**
 * Badge for the live lead card. The card is shown as soon as a lead is claimed;
 * this only picks Dialing… / Ringing / Connected. Voice SDK `accept` (phase
 * "connected") or a bridged line status wins immediately — do not wait for a
 * poll. After a no-answer or busy, return null so the card hides.
 */
export function liveScreenPopStatus(phase: LivePopPhase, lineState: string): "Dialing…" | "Ringing" | "Connected" | null {
  if (phase === "connected" || lineState === "bridged") return "Connected";
  if (lineState === "no_answer" || lineState === "busy") return null;
  if (phase === "ringing" || lineState === "ringing") return "Ringing";
  if (phase === "dialing" || lineState === "dialing") return "Dialing…";
  return null;
}
