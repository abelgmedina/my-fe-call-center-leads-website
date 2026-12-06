# Command Dialer — Preview architecture

## Safety boundary

Preview defaults to **simulated**. The provider interfaces never construct a Twilio or Bland client, make network requests, buy numbers, send messages, or place calls. SimulatedDialerProvider is deterministic/seedable and returns only synthetic human, voicemail, no-answer, or busy outcomes. SimulatedBlandProvider queues a synthetic call ID for ledger/testing use.

Real provider classes are intentionally shape-only. They throw unless all of these are true at runtime: COMMAND_DIALER_PROVIDER=twilio (or COMMAND_AI_DIALER_PROVIDER=bland), provider credentials are present, and COMMAND_LIVE_DIALING_ENABLED=true. That final switch remains unset in Preview. No environment value is set by this change.

## Data and authorization

Migrations 0016_command_dialer_preview.sql, 0017_command_dialer_claims_preview.sql and 0018_command_dialer_defer_and_dedupe.sql introduce owner-created CSV-import batches, normalized import staging, consent evidence, workspace suppression records, dial lists/entries, attempts, and persistent simulated sessions/lines. Browser roles get select-only RLS: owners see their agency; assigned agents see only lists assigned to them and contacts they already may read. Mutations are service-role server workflows after requireCommandIdentity; no browser write policy exists.

CSV commit is idempotent by batch key and uses command_commit_csv_import, not command_ingest_lead (which is intentionally not used because its legacy payload digest dependency is out of scope). It inserts normalized contacts, assignments, and consent evidence in a transaction. Files must remain ≤5 MB / 10,000 rows; server validation must repeat phone/email/date/mapping validation.

## Dialability guard

Every manual, Power3, and AI selection runs the same pure guard (`src/lib/command-crm/dialer-guard.ts`) before any provider request. Results are one of:

- **dial** — all checks pass.
- **skip** (permanent until data changes): no consent (Power3 and AI), no written consent for AI (source + timestamp + text or URL), DNC/STOP suppression (checked against the E.164-normalized phone), terminal disposition (sold, not interested, wrong number, DNC), total-attempt limit, unknown time zone, invalid phone.
- **defer** (entry stays `queued` with `next_eligible_at` + `defer_reason`): outside 8:00–21:00 in the lead's local time → deferred to the next open minute; daily limit reached (3 per lead-local day) → next local morning; inside the retry gap (default 4 h) → when the gap ends. Out-of-window leads are never dropped.
- **acknowledge** (manual only): no consent on file. The agent must confirm before the call; the acknowledgement (user + time) is saved in the attempt metadata.

Time zones (`lead-timezones.ts`): all 50 states, DC, PR, VI, GU, MP, AS; USPS 3-digit ZIP → state; ZIP rules split multi-zone states (TX El Paso → Mountain, FL panhandle → Central, TN/KY/IN/ID splits, etc.); a curated area-code fallback is used only when state and ZIP are both missing. Ambiguous multi-zone leads must be in-window in **every** possible zone. Unknown → skip (fail closed). DST is handled by `Intl` time zones.

## Sessions, pacing and dispositions

`/api/command/dialer/simulated` keeps a durable session (`dialer_sessions_v2`, lines in `dialer_session_lines_v2`). Actions: `start`, `next` (dial one batch), `disposition`, `defer` (manual skip-for-now), `pause`, `resume`, `stop`; `GET` returns state so a refresh or second tab recovers the session. One open session per agent.

- Claims use `command_claim_dial_list_entries(session, limit, p_now)` (0018), `FOR UPDATE SKIP LOCKED`, service-role only.
- Batch: up to 3 lines; the first human (by answer time) is bridged to the agent's browser or phone; any other human who answers is **abandoned** and hears the abandonment message; lines still ringing are dropped. No new batch can start while a bridged lead awaits a disposition.
- Pacing: abandon rate = abandoned ÷ answered humans over the session. At ≥3% the session steps down 3→2→1; below 3% it adds a line back (never more than requested, never more than 3).
- Dispositions: sold / not interested → done; wrong number → done + suppression; DNC → suppressed + suppression row; callback → requeued at the chosen time (≤30 days); talked / voicemail / no answer / busy → requeued after the retry gap. Each disposition writes a `call` activity event on the contact.
- Simulated call IDs are unique per session and batch (`sim-<session8>-b<n>-l<line>-…`); attempt-insert failures release the claims and fail the request.

## Preview practice clock

For rehearsal outside calling hours, a simulated session (and the simulated AI queue) may carry a **practice clock**: the guard evaluates against practice-start + real elapsed time. It is accepted only for the simulated provider, never when `VERCEL_ENV=production`, and only within ±14 days of now (also enforced in SQL). Real providers always use the wall clock.

## CSV import

Owner-only. Mapping UI with auto-detect; a single name column handles "First Last", "Last, First", and suffixes. Phones normalize to E.164; duplicates are detected in-file and against existing contacts (app-level normalization plus, since 0018, the SQL commit compares US numbers on their last 10 digits so legacy rows saved without +1 are not duplicated). The owner can assign the whole import to an agent (validated to be in the agency) and then create a manual, Power3, or AI dial list from the batch; the list is shared with that agent.

## Exact go-live checklist (not authorized by this preview)

1. Apply and verify migrations in an isolated Preview database; test concurrent claims and RLS with real Preview accounts.
2. Capture auditable written consent (source, timestamp, text or URL) for AI/power dialing; run DNC/STOP suppression import and validate inbound STOP insertion; verify calling-window timezone coverage and agent disposition training.
3. Set only after Abel explicitly approves a controlled lane: COMMAND_DIALER_PROVIDER=twilio, COMMAND_AI_DIALER_PROVIDER=bland as applicable, and separately COMMAND_LIVE_DIALING_ENABLED=true. Keep all unset for Preview simulation.
4. Twilio (env names: TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_TWIML_APP_SID, TWILIO_CALLER_ID): approved account SID, API key + secret, approved caller-ID number, TwiML App SID, verified public status/cell-leg/dial-status callback URLs, browser Voice token path, A2P registration where messaging is involved, CNAM/STIR-SHAKEN caller identity review, recording/consent disclosures, and a chosen controlled test number.
5. Bland (env names: BLAND_API_KEY, BLAND_WEBHOOK_SECRET): API key, webhook signing secret, public webhook URL, validated agent transfer number, payload signature/replay test, and handoff/abandonment script.
6. Prove a one-lane test end-to-end: consent → DNC check → local-time guard → call callback → bridge → disposition → STOP/DNC suppression → attempt/abandon-rate reporting. Do not expand to Power3 until compliance and metrics pass.

## Live Twilio calling (browser, single line)

Live calling is **off** unless all of these are true: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY_SID`,
`TWILIO_API_KEY_SECRET`, `TWILIO_TWIML_APP_SID`, `TWILIO_CALLER_ID` (or `TWILIO_SMS_FROM`) are set, `PUBLIC_BASE_URL` is the https
app URL, `COMMAND_DIALER_PROVIDER=twilio` and `COMMAND_LIVE_DIALING_ENABLED=true`. Env changes need a new deployment. With any of
them missing, `/api/twilio/token` and `/api/command/dialer/live` answer 403 `LIVE_DIALING_DISABLED` and the simulated dialer is shown.

Flow: the agent starts a session (`POST /api/command/dialer/live` `start`), `next` claims one lead and runs the guard (consent,
DNC, terminal disposition, attempt limits, 8am–9pm lead-local time), then the browser phone (`/api/twilio/token`, identity
`command_<supabase user id>`) calls `device.connect({ sessionId, entryId })`. Twilio requests `/api/twilio/voice/browser-outbound`
(signature verified); the server re-loads the lead, re-runs the guard, picks the number itself (a browser-supplied `To` is
ignored), records the attempt + `call_logs` row and returns `<Dial callerId=TWILIO_CALLER_ID>` to the lead. Lead-leg status events
post to `/api/twilio/voice/command-status` (ringing → answered → completed). Unanswered/busy leads are re-queued automatically; an
answered call shows the screen pop and stays with the agent until a disposition is saved (DNC / wrong number add suppression).
Calls are **not recorded**. Parallel (Power3) bridging and voicemail detection are not part of live calling; it is one line, and the
agent dispositions voicemail manually.

Twilio console: the TwiML app voice URL is `/api/twilio/voice/browser-outbound`; the number's status callback should be
`/api/twilio/voice/command-status`.
