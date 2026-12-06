import type { ParallelAttempt, ParallelSession, ParallelStore, ParallelTelephony } from '../../src/lib/command-crm/dialer/parallel';

export const SESSION = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const sid = (n: number) => 'CA' + n.toString(16).padStart(32, '0');

/** In-memory race store. claimBridge is a true compare-and-set (like the conditional UPDATE). */
export class FakeStore implements ParallelStore {
  session: ParallelSession = { id: SESSION, status: 'active', batchCount: 0, workspaceId: 'w', listId: 'l' };
  attempts = new Map<string, ParallelAttempt>();
  lines = new Map<number, { state: string; callSid: string }>();
  released: Array<{ entryId: string; how: unknown }> = [];
  suppressed: string[] = [];
  calls = new Map<string, { status?: string; answeredBy?: string; ended?: boolean }>();
  agentSid: string | null = sid(999);
  /** Simulated DB latency so concurrent answers interleave. */
  latencyMs = 5;

  addLead(n: number, batch = this.session.batchCount) {
    const a: ParallelAttempt = {
      id: `att-${n}`, callSid: sid(n), sessionId: SESSION, entryId: `entry-${n}`, workspaceId: 'w', listId: 'l', contactId: `c-${n}`,
      lineNumber: n, batch, outcome: 'dialing', disposition: null, phone: `+1916555000${n}`,
    };
    this.attempts.set(a.callSid, a);
    this.lines.set(n, { state: 'dialing', callSid: a.callSid });
    return a;
  }
  private wait() {
    return new Promise((r) => setTimeout(r, this.latencyMs));
  }
  async getAttempt(callSid: string) {
    await this.wait();
    const a = this.attempts.get(callSid);
    return a ? { ...a } : null;
  }
  async getSession() {
    await this.wait();
    return { ...this.session };
  }
  async claimBridge(_sessionId: string, batch: number) {
    await this.wait();
    if (this.session.status !== 'active' || this.session.batchCount !== batch) return false;
    this.session.batchCount = batch + 1;
    return true;
  }
  async updateAttempt(id: string, patch: { outcome?: string; disposition?: string | null }) {
    for (const a of this.attempts.values()) {
      if (a.id !== id) continue;
      if (patch.outcome) a.outcome = patch.outcome;
      if (patch.disposition !== undefined) a.disposition = patch.disposition;
    }
  }
  async setLine(_s: string, line: number, state: string, callSid: string) {
    const l = this.lines.get(line);
    if (l && l.callSid === callSid) l.state = state;
  }
  async activeLegs(_s: string, except: string) {
    return [...this.lines.values()].filter((l) => ['dialing', 'ringing'].includes(l.state) && l.callSid !== except).map((l) => l.callSid);
  }
  async releaseEntry(a: ParallelAttempt, how: unknown) {
    this.released.push({ entryId: a.entryId, how });
  }
  async logCall(callSid: string, patch: { status?: string; answeredBy?: string; ended?: boolean }) {
    this.calls.set(callSid, { ...(this.calls.get(callSid) || {}), ...patch });
  }
  async suppress(a: ParallelAttempt) {
    this.suppressed.push(a.phone);
  }
  async agentCallSid() {
    return this.agentSid;
  }
}

export class FakeTwilio implements ParallelTelephony {
  ended: string[] = [];
  messages: Array<{ to: string; content: Record<string, string | number> }> = [];
  async endCall(callSid: string) {
    this.ended.push(callSid);
  }
  async notifyAgent(to: string, content: Record<string, string | number>) {
    this.messages.push({ to, content });
  }
}
