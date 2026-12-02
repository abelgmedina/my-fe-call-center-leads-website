/**
 * Dialer provider interfaces. Preview uses the simulated providers only: no
 * network, no credentials, no Twilio/Bland client construction. The real
 * providers are shape-only and refuse every call until all go-live switches
 * are set (see docs/COMMAND_DIALER.md); even then they are stubs in Preview.
 */

export type SimOutcome = "human" | "voicemail" | "no_answer" | "busy";
export type CallRequest = { line: number; phone: string; leadId: string };
export type SimCall = { id: string; outcome: SimOutcome; delayMs: number; request: CallRequest };
export type AgentTarget = { type: "browser" } | { type: "phone"; phone: string };

export interface DialerProvider {
  readonly name: "simulated" | "twilio";
  placeCall(request: CallRequest): Promise<SimCall>;
  hangup(callId: string): Promise<void>;
  bridgeToAgent(callId: string, target: AgentTarget): Promise<void>;
  /** Plays the required abandonment message to an answered call no agent could take. */
  playAbandonMessage(callId: string): Promise<void>;
}

export type SimOdds = { human: number; voicemail: number; no_answer: number; busy: number };
export const DEFAULT_SIM_ODDS: SimOdds = { human: 0.24, voicemail: 0.24, no_answer: 0.37, busy: 0.15 };

function nextSeed(seed: number) {
  return (Math.imul(seed, 1664525) + 1013904223) >>> 0;
}

export function seedFromString(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0 || 1;
}

export class SimulatedDialerProvider implements DialerProvider {
  readonly name = "simulated" as const;
  private seed: number;
  private readonly idPrefix: string;
  private readonly odds: SimOdds;
  readonly events: Array<{ type: "place" | "hangup" | "bridge" | "abandon_message"; callId: string }> = [];
  constructor(seed = 1, options: { idPrefix?: string; odds?: SimOdds } = {}) {
    this.seed = seed >>> 0 || 1;
    this.idPrefix = options.idPrefix || "sim";
    this.odds = options.odds || DEFAULT_SIM_ODDS;
  }
  async placeCall(request: CallRequest): Promise<SimCall> {
    this.seed = nextSeed(this.seed);
    const r = this.seed / 2 ** 32;
    const { human, voicemail, no_answer } = this.odds;
    const outcome: SimOutcome =
      r < human ? "human" : r < human + voicemail ? "voicemail" : r < human + voicemail + no_answer ? "no_answer" : "busy";
    this.seed = nextSeed(this.seed);
    const delayMs = outcome === "busy" ? 400 + (this.seed % 600) : outcome === "no_answer" ? 25_000 : 2_000 + (this.seed % 9_000);
    const call = { id: `${this.idPrefix}-l${request.line}-${this.seed.toString(36)}`, outcome, delayMs, request };
    this.events.push({ type: "place", callId: call.id });
    return call;
  }
  async hangup(callId: string) {
    this.events.push({ type: "hangup", callId });
  }
  async bridgeToAgent(callId: string, _target: AgentTarget) {
    this.events.push({ type: "bridge", callId });
  }
  async playAbandonMessage(callId: string) {
    this.events.push({ type: "abandon_message", callId });
  }
}

export function liveDialingSwitches(env: Record<string, string | undefined> = process.env) {
  return {
    twilio:
      env.COMMAND_DIALER_PROVIDER === "twilio" &&
      env.COMMAND_LIVE_DIALING_ENABLED === "true" &&
      Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET && env.TWILIO_TWIML_APP_SID && env.TWILIO_CALLER_ID),
    bland:
      env.COMMAND_AI_DIALER_PROVIDER === "bland" &&
      env.COMMAND_LIVE_DIALING_ENABLED === "true" &&
      Boolean(env.BLAND_API_KEY && env.BLAND_WEBHOOK_SECRET),
  };
}

/**
 * Shape of the real Twilio provider. Mapping when enabled after approval:
 * placeCall → calls.create({ to, from: TWILIO_CALLER_ID, machineDetection: 'Enable',
 * statusCallback: /api/twilio/voice/dial-status, url: TwiML that parks the lead in a
 * per-session conference }); bridgeToAgent → join the agent's browser client (existing
 * /api/twilio/token + browser-outbound TwiML) or dial the agent phone into the conference;
 * hangup → calls(id).update({ status: 'completed' }); playAbandonMessage → TwiML <Say>
 * with the required abandonment notice, then hang up. Every method refuses in Preview.
 */
export class TwilioDialerProvider implements DialerProvider {
  readonly name = "twilio" as const;
  private refuse(): never {
    throw new Error("LIVE_DIALING_DISABLED");
  }
  async placeCall(_request: CallRequest): Promise<SimCall> {
    this.refuse();
  }
  async hangup(_callId: string): Promise<void> {
    this.refuse();
  }
  async bridgeToAgent(_callId: string, _target: AgentTarget): Promise<void> {
    this.refuse();
  }
  async playAbandonMessage(_callId: string): Promise<void> {
    this.refuse();
  }
}

export type BatchLine = {
  line: number;
  call: SimCall;
  state: "bridged" | "abandoned" | "dropped" | "voicemail" | "no_answer" | "busy";
};

/**
 * One parallel batch: place up to 3 calls; the first answered human (by answer
 * time) is bridged to the agent. Other humans that answer while the agent is
 * busy are abandoned (abandonment message played, counted against the 3%
 * guard). Lines still ringing when the bridge happens are dropped.
 */
export async function orchestrateBatch(provider: DialerProvider, requests: CallRequest[], target: AgentTarget) {
  const calls = await Promise.all(requests.slice(0, 3).map((request) => provider.placeCall(request)));
  const humans = calls.filter((c) => c.outcome === "human").sort((a, b) => a.delayMs - b.delayMs);
  const first = humans[0] || null;
  const lines: BatchLine[] = [];
  if (first) await provider.bridgeToAgent(first.id, target);
  for (const call of calls) {
    let state: BatchLine["state"];
    if (first && call.id === first.id) state = "bridged";
    else if (call.outcome === "human") {
      await provider.playAbandonMessage(call.id);
      state = "abandoned";
    } else if (first && call.delayMs > first.delayMs) {
      await provider.hangup(call.id);
      state = "dropped";
    } else state = call.outcome;
    lines.push({ line: call.request.line, call, state });
  }
  return { lines, connected: first };
}

/** @deprecated kept for older tests; delegates to orchestrateBatch with a browser target. */
export async function orchestrateSimulatedBatch(provider: DialerProvider, requests: CallRequest[], _target = "browser") {
  return orchestrateBatch(provider, requests, { type: "browser" });
}

export type AiQueueInput = { phone: string; leadId: string; transferPhoneNumber: string; metadata?: Record<string, string> };

export class SimulatedBlandProvider {
  readonly name = "simulated" as const;
  private seed: number;
  constructor(seed = 1, private readonly idPrefix = "sim-bland") {
    this.seed = seed >>> 0 || 1;
  }
  async queueAiCall(input: AiQueueInput) {
    this.seed = nextSeed(this.seed);
    return { providerCallId: `${this.idPrefix}-${this.seed.toString(36)}`, status: "queued" as const, input };
  }
}

/**
 * Shape of the real Bland provider: POST /v1/calls with phone_number, task/pathway,
 * transfer_phone_number = the agent's E.164 number, webhook = /api/voice/bland/webhook,
 * metadata { workspace_id, lead_id }. Refuses in Preview.
 */
export class BlandProvider {
  readonly name = "bland" as const;
  async queueAiCall(_input: AiQueueInput): Promise<never> {
    throw new Error("LIVE_DIALING_DISABLED");
  }
}
