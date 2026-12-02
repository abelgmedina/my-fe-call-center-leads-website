import assert from "node:assert/strict";
import test from "node:test";
import { guessCsvMapping, parseCsv, previewCsv, splitFullName } from "../../src/lib/command-crm/csv-import";
import {
  dispositionTransition, effectivePowerLines, entryUpdateForDecision, evaluateDialability, nextEffectiveLines,
  resolveLeadTimezones, type GuardInput, type GuardResult,
} from "../../src/lib/command-crm/dialer-guard";
import { nextCallingWindowOpen, stateForZip } from "../../src/lib/command-crm/lead-timezones";
import {
  SimulatedDialerProvider, TwilioDialerProvider, liveDialingSwitches, orchestrateBatch, orchestrateSimulatedBatch, type CallRequest,
} from "../../src/lib/command-crm/dialer/provider";
import { parsePracticeClock, practiceClockAllowed, sessionClock } from "../../src/lib/command-crm/dialer/clock";

const reasonOf = (result: GuardResult) => (result.dialable ? null : result.reason);
const actionOf = (result: GuardResult) => (result.dialable ? "dial" : result.action);
const requests: CallRequest[] = [
  { line: 1, phone: "+12025550101", leadId: "a" },
  { line: 2, phone: "+12025550102", leadId: "b" },
  { line: 3, phone: "+12025550103", leadId: "c" },
];

test("CSV parser handles BOM, CRLF, quotes and commas", () => {
  const rows = parseCsv('\uFEFFFull Name,Phone,Source\r\n"Lovelace, Ada",(202) 555-0101,"Meta, form"\r\n');
  assert.deepEqual(rows, [["Full Name", "Phone", "Source"], ["Lovelace, Ada", "(202) 555-0101", "Meta, form"]]);
  const map = guessCsvMapping(rows[0]);
  assert.equal(map.phone, 1);
  const out = previewCsv(rows, map);
  assert.equal(out[0].outcome, "new");
  assert.equal(out[0].lead?.phoneE164, "+12025550101");
  // "Last, First" in a single name column: Lovelace is the last name.
  assert.equal(out[0].lead?.firstName, "Ada");
  assert.equal(out[0].lead?.lastName, "Lovelace");
});

test("full-name splitting handles Last, First and suffixes", () => {
  assert.deepEqual(splitFullName("Ada Lovelace"), { first: "Ada", last: "Lovelace" });
  assert.deepEqual(splitFullName("Mary Ann Smith"), { first: "Mary", last: "Ann Smith" });
  assert.deepEqual(splitFullName("Smith, Mary Ann"), { first: "Mary Ann", last: "Smith" });
  assert.deepEqual(splitFullName("Smith, John, Jr."), { first: "John", last: "Smith Jr." });
  assert.deepEqual(splitFullName("John Smith, Jr."), { first: "John", last: "Smith Jr." });
  assert.deepEqual(splitFullName("  Cher "), { first: "Cher", last: null });
  assert.deepEqual(splitFullName(""), { first: null, last: null });
});

test("CSV preview detects file/existing duplicates and invalid rows", () => {
  const rows = parseCsv("Name,Phone\nAda,2025550101\nBob,2025550101\nBad,12\n");
  const p = previewCsv(rows, guessCsvMapping(rows[0]), new Set(["+12025550101"]));
  assert.deepEqual(p.map((x) => x.outcome), ["duplicate_existing", "duplicate_file", "invalid"]);
});

const base: GuardInput = {
  mode: "power3", phone: "+12025550101", state: "CA",
  consent: { source: "form", timestamp: "2026-01-01T00:00:00Z" }, attemptsToday: 0, attemptsTotal: 0,
  now: new Date("2026-12-01T18:00:00Z"),
};

test("dial guard: skip reasons are permanent, consent rules per mode", () => {
  assert.equal(evaluateDialability(base).dialable, true);
  assert.equal(reasonOf(evaluateDialability({ ...base, consent: {} })), "consent_required");
  assert.equal(reasonOf(evaluateDialability({ ...base, suppressed: true })), "suppressed");
  assert.equal(reasonOf(evaluateDialability({ ...base, state: "XX", phone: "+19995550101" })), "timezone_unknown");
  assert.equal(reasonOf(evaluateDialability({ ...base, lastDisposition: "dnc" })), "terminal_disposition");
  assert.equal(reasonOf(evaluateDialability({ ...base, attemptsTotal: 6 })), "total_attempt_limit");
  const ai = evaluateDialability({ ...base, mode: "ai", consent: { source: "x", timestamp: "2026-01-01T00:00:00Z" } });
  assert.equal(reasonOf(ai), "written_consent_required");
  assert.equal(actionOf(ai), "skip");
  assert.equal(evaluateDialability({ ...base, mode: "ai", consent: { source: "x", timestamp: "2026-01-01T00:00:00Z", url: "https://example.test/c" } }).dialable, true);
  const manual = evaluateDialability({ ...base, mode: "manual", consent: {} });
  assert.equal(actionOf(manual), "acknowledge");
  assert.equal(evaluateDialability({ ...base, mode: "manual", consent: {}, manualAcknowledged: true }).dialable, true);
});

test("dial guard defers (never skips) outside the window, over the daily limit, or inside the retry gap", () => {
  // 06:00Z = 22:00 Pacific the evening before → defer to 08:00 Pacific (16:00Z).
  const late = evaluateDialability({ ...base, now: new Date("2026-12-02T06:00:00Z") });
  assert.equal(actionOf(late), "defer");
  assert.equal(reasonOf(late), "outside_calling_window");
  assert.ok(!late.dialable && late.action === "defer");
  if (!late.dialable && late.action === "defer") assert.equal(late.deferUntil, "2026-12-02T16:00:00.000Z");

  const daily = evaluateDialability({ ...base, attemptsToday: 3 });
  assert.equal(actionOf(daily), "defer");
  if (!daily.dialable && daily.action === "defer") assert.equal(daily.deferUntil, "2026-12-02T16:00:00.000Z");

  const gap = evaluateDialability({ ...base, lastAttemptAt: "2026-12-01T17:00:00Z" });
  assert.equal(reasonOf(gap), "attempt_gap");
  if (!gap.dialable && gap.action === "defer") assert.equal(gap.deferUntil, "2026-12-01T21:00:00.000Z");

  if (!late.dialable) {
    const update = entryUpdateForDecision(late, "2026-12-02T06:00:00.000Z");
    assert.equal(update.state, "queued");
    assert.equal(update.claimed_by_session_id, null);
    assert.equal("defer_reason" in update && update.defer_reason, "outside_calling_window");
  }
  const skipped = evaluateDialability({ ...base, suppressed: true });
  if (!skipped.dialable) assert.equal(entryUpdateForDecision(skipped, "x").state, "suppressed");
});

test("lead time zones cover territories, multi-zone states, ZIP and area-code fallbacks", () => {
  assert.deepEqual(resolveLeadTimezones("TX", null, null), ["America/Chicago", "America/Denver"]);
  assert.deepEqual(resolveLeadTimezones("TX", "79901", null), ["America/Denver"]);
  assert.deepEqual(resolveLeadTimezones("TX", "75201", null), ["America/Chicago"]);
  assert.deepEqual(resolveLeadTimezones("GU", null, "+16715550144"), ["Pacific/Guam"]);
  assert.deepEqual(resolveLeadTimezones("PR", null, null), ["America/Puerto_Rico"]);
  assert.deepEqual(resolveLeadTimezones("VI", null, null), ["America/St_Thomas"]);
  assert.deepEqual(resolveLeadTimezones("AS", null, null), ["Pacific/Pago_Pago"]);
  assert.deepEqual(resolveLeadTimezones("MP", null, null), ["Pacific/Saipan"]);
  assert.deepEqual(resolveLeadTimezones("HI", null, null), ["Pacific/Honolulu"]);
  assert.deepEqual(resolveLeadTimezones("DC", null, null), ["America/New_York"]);
  assert.deepEqual(resolveLeadTimezones(null, "90210", null), ["America/Los_Angeles"]);
  assert.deepEqual(resolveLeadTimezones(null, null, "+13105550143"), ["America/Los_Angeles"]);
  assert.deepEqual(resolveLeadTimezones(null, null, "+19995550101"), []);
  assert.equal(stateForZip("96910"), "GU");
  assert.equal(stateForZip("00901"), "PR");
  // Guam: 18:00Z = 04:00 next day in Guam → deferred until 08:00 ChST (22:00Z).
  const guam = evaluateDialability({ ...base, state: "GU", phone: "+16715550144" });
  assert.equal(reasonOf(guam), "outside_calling_window");
  if (!guam.dialable && guam.action === "defer") assert.equal(guam.deferUntil, "2026-12-01T22:00:00.000Z");
});

test("calling window respects DST and multi-zone intersections", () => {
  // March 8 2026 is the US spring-forward date; 08:00 EDT = 12:00Z.
  assert.equal(nextCallingWindowOpen(["America/New_York"], new Date("2026-03-08T07:00:00Z"))?.toISOString(), "2026-03-08T12:00:00.000Z");
  // Phoenix never observes DST; in July 08:00 MST = 15:00Z.
  assert.equal(nextCallingWindowOpen(["America/Phoenix"], new Date("2026-07-01T06:00:00Z"))?.toISOString(), "2026-07-01T15:00:00.000Z");
  // Both Chicago and Denver must be open: Denver 08:00 MST = 15:00Z in December.
  assert.equal(nextCallingWindowOpen(["America/Chicago", "America/Denver"], new Date("2026-12-01T12:00:00Z"))?.toISOString(), "2026-12-01T15:00:00.000Z");
});

test("power pacing steps 3→2→1 at the three-percent abandon limit and recovers", () => {
  assert.equal(effectivePowerLines(3, 100, 2), 3);
  assert.equal(effectivePowerLines(3, 100, 3), 2);
  assert.equal(effectivePowerLines(1, 100, 3), 1);
  assert.equal(nextEffectiveLines(3, 3, 10, 1), 2);
  assert.equal(nextEffectiveLines(2, 3, 10, 1), 1);
  assert.equal(nextEffectiveLines(1, 3, 10, 1), 1);
  assert.equal(nextEffectiveLines(1, 3, 100, 2), 2);
  assert.equal(nextEffectiveLines(3, 3, 0, 0), 3);
  assert.equal(nextEffectiveLines(3, 1, 0, 0), 1);
});

test("simulated provider is deterministic per seed and IDs are unique per prefix", async () => {
  const a = new SimulatedDialerProvider(42);
  const b = new SimulatedDialerProvider(42);
  assert.deepEqual(await a.placeCall(requests[0]), await b.placeCall(requests[0]));
  const s1 = new SimulatedDialerProvider(1, { idPrefix: "sim-aaaa-b1" });
  const s2 = new SimulatedDialerProvider(1, { idPrefix: "sim-bbbb-b1" });
  const ids = [...(await Promise.all(requests.map((r) => s1.placeCall(r)))), ...(await Promise.all(requests.map((r) => s2.placeCall(r))))].map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("orchestration bridges the first human, abandons other humans, drops later lines", async () => {
  const allHuman = new SimulatedDialerProvider(7, { odds: { human: 1, voicemail: 0, no_answer: 0, busy: 0 } });
  const result = await orchestrateBatch(allHuman, requests, { type: "phone", phone: "+12025550199" });
  assert.equal(result.lines.filter((l) => l.state === "bridged").length, 1);
  assert.equal(result.lines.filter((l) => l.state === "abandoned").length, 2);
  assert.ok(result.connected);
  assert.ok(allHuman.events.some((e) => e.type === "bridge"));
  assert.equal(allHuman.events.filter((e) => e.type === "abandon_message").length, 2);

  const nobody = new SimulatedDialerProvider(7, { odds: { human: 0, voicemail: 0.5, no_answer: 0.5, busy: 0 } });
  const quiet = await orchestrateBatch(nobody, requests, { type: "browser" });
  assert.equal(quiet.connected, null);
  assert.ok(quiet.lines.every((l) => l.state === "voicemail" || l.state === "no_answer"));

  const legacy = await orchestrateSimulatedBatch(new SimulatedDialerProvider(1), requests, "browser");
  assert.equal(legacy.lines.length, 3);
  if (legacy.connected) assert.equal(legacy.lines.filter((x) => x.state === "bridged").length, 1);
});

test("real providers refuse in Preview and live switches stay off by default", async () => {
  assert.deepEqual(liveDialingSwitches({}), { twilio: false, bland: false });
  await assert.rejects(() => new TwilioDialerProvider().placeCall(requests[0]), /LIVE_DIALING_DISABLED/);
});

test("practice clock is simulated-only, never production, bounded to 14 days", () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  assert.equal(practiceClockAllowed("simulated", {}), true);
  assert.equal(practiceClockAllowed("twilio", {}), false);
  assert.equal(practiceClockAllowed("simulated", { VERCEL_ENV: "production" }), false);
  assert.ok(parsePracticeClock(soon, "simulated", {}));
  assert.equal(parsePracticeClock(soon, "twilio", {}), null);
  assert.equal(parsePracticeClock(soon, "bland", {}), null);
  assert.equal(parsePracticeClock(soon, "simulated", { VERCEL_ENV: "production" }), null);
  assert.equal(parsePracticeClock(new Date(Date.now() + 20 * 86_400_000).toISOString(), "simulated", {}), null);
  assert.equal(parsePracticeClock("not a date", "simulated", {}), null);
  const clock = sessionClock("2026-12-01T20:00:00.000Z", "2026-12-02T09:00:00.000Z", new Date("2026-12-02T09:05:00.000Z"));
  assert.equal(clock.toISOString(), "2026-12-01T20:05:00.000Z");
  const real = new Date("2026-12-02T09:05:00.000Z");
  assert.equal(sessionClock(null, "2026-12-02T09:00:00.000Z", real), real);
});

test("disposition transitions requeue, close or suppress", () => {
  const now = new Date("2026-12-01T18:00:00Z");
  assert.deepEqual(dispositionTransition("dnc", now), { state: "suppressed", nextEligibleAt: null, suppressReason: "dnc" });
  assert.deepEqual(dispositionTransition("wrong_number", now), { state: "done", nextEligibleAt: null, suppressReason: "wrong_number" });
  assert.equal(dispositionTransition("sold", now).state, "done");
  assert.equal(dispositionTransition("not_interested", now).state, "done");
  assert.equal(dispositionTransition("no_answer", now, 240).nextEligibleAt, "2026-12-01T22:00:00.000Z");
  assert.equal(dispositionTransition("callback", now, 240, "2026-12-03T17:30:00Z").nextEligibleAt, "2026-12-03T17:30:00.000Z");
  // A callback in the past falls back to the retry gap.
  assert.equal(dispositionTransition("callback", now, 240, "2026-11-01T17:30:00Z").nextEligibleAt, "2026-12-01T22:00:00.000Z");
});
