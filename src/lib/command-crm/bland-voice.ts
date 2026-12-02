import 'server-only';

export type BlandAgentConfig = { agentId: string; transferPhoneNumber?: string };
export type BlandCallRequest = { to: string; agent: BlandAgentConfig; metadata?: Record<string, string> };
export type BlandCallResult = { status: 'disabled'; callId?: never };

export class BlandDisabledError extends Error {
  constructor() { super('Bland outbound dialing is disabled; not wired'); this.name = 'BlandDisabledError'; }
}

/** Preview safety stub. It never performs network I/O. */
export async function startBlandCall(_request: BlandCallRequest): Promise<BlandCallResult> {
  throw new BlandDisabledError();
}
