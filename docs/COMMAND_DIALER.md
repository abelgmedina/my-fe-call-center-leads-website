# Command Dialer — Preview architecture

## Safety boundary

Preview defaults to **simulated**. The provider interfaces never construct a Twilio or Bland client, make network requests, buy numbers, send messages, or place calls. SimulatedDialerProvider is deterministic/seedable and returns only synthetic human, voicemail, no-answer, or busy outcomes. SimulatedBlandProvider queues a synthetic call ID for ledger/testing use.

Real provider classes are intentionally shape-only. They throw unless all of these are true at runtime: COMMAND_DIALER_PROVIDER=twilio (or COMMAND_AI_DIALER_PROVIDER=bland), provider credentials are present, and COMMAND_LIVE_DIALING_ENABLED=true. That final switch remains unset in Preview. No environment value is set by this change.

## Data and authorization

Migrations 0016_command_dialer_preview.sql, 0017_command_dialer_claims_preview.sql and 0018_command_dialer_defer_and_dedupe.sql introduce CSV-import batches, normalized import staging, consent evidence, workspace suppression records, dial lists/entries, attempts, and persistent simulated sessions/lines. Browser roles get select-only RLS: owners see their agency; assigned agents see only lists assigned to them and contacts they already may read. Mutations are service-role server workflows after requireCommandIdentity; no browser write policy exists.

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

## Lead import

Approved agents can import CSV, one Google Sheet tab, or reviewed direct-mail PDFs. Mapping auto-detect handles a single name column as "First Last", "Last, First", and suffixes. Phones normalize to E.164; duplicates are detected in-file and against existing contacts (app-level normalization plus, since 0018, the SQL commit compares US numbers on their last 10 digits so legacy rows saved without +1 are not duplicated). An agent's API request is pinned server-side to their profile: it cannot assign to the owner pool/another agent, create a list from another user's batch, or add a contact not assigned to that agent. A duplicate that belongs to someone else is reported only as "already in the CRM" and is never staged or added to that agent's list. Owners retain explicit assignment controls.

The tab loader reads a Google Sheet through the hosted service account when configured; otherwise it uses Google’s read-only public CSV endpoint. For that fallback, the sheet must be **Anyone with the link · Viewer**. The CRM never writes to Sheets.

PDF extraction is local browser PDF text extraction with free client-side Tesseract OCR for scanned pages; every page has an editable review row and optional thumbnail before it reaches the normal CSV preview/commit path. `COMMAND_PDF_AI_EXTRACT_ENABLED` defaults off and currently exposes only an inert adapter seam—there is no paid vision API/key wiring. PDF/direct-mail imports emit no consent evidence, default source to `Direct mail · <file name>`, and only offer a Manual Dialer list. The existing guard requires a human acknowledgement for a manual call and blocks Power3/AI without consent.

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

## Power3 parallel dialing (live, flag-gated)

Flag: `COMMAND_PARALLEL_DIALING_ENABLED=true` (default **off**; also needs the live-dialing switches). With it off,
the Power Dialer shows the single-line live dialer exactly as before and every parallel endpoint answers 403 / refuses.

How it works:

1. **Start Power3** creates a session (`requested_lines=3`) and the browser phone connects with
   `{mode: parallel, sessionId}`. `browser-outbound` checks the flag, the session and the agent, records the agent
   CallSid, and parks the agent in a silent, unrecorded conference `cmd-<sessionId>` (no beep, empty waitUrl,
   `endConferenceOnExit`).
2. **Fill** claims leads one at a time with the same server guard as single-line (consent, DNC/suppression,
   8am–9pm lead-local, daily/total attempt limits, retry gap) and places up to 3 REST calls from `TWILIO_CALLER_ID`
   with `MachineDetection=Enable`, `AsyncAmd=true` and an async AMD callback. The browser never supplies a number.
3. **First human wins.** When a lead answers, `/parallel/answer?batch=N` (signed) does one conditional UPDATE on
   `dialer_sessions_v2.batch_count` (N → N+1). The single winner gets `<Conference>` TwiML in the same response,
   so the bridge happens as soon as the person answers. After the response, the agent's browser gets a Twilio
   UserDefinedMessage (entry id only) and the preloaded lead card pops; an SSE stream
   (`/api/command/dialer/parallel/events`, 250 ms server reads) is the fallback. Other legs are cancelled and
   re-queued without a penalty gap.
4. **Abandonment.** Any other answer (agent busy, paused or gone) immediately hears the safe-harbor message:
   Upline AI / Upline Agent insurance agency, callback (916) 249-0849, "press 9" to be added to the do-not-call list
   (`suppression_list`, reason `dnc`), then hang-up. It is recorded as `abandoned`.
5. **Machines.** Async AMD `machine_*`/`fax` on the connected leg → hang up, disposition `voicemail` (No answer/VM),
   agent freed. On an abandoned leg it is reclassified as voicemail (not an abandonment). No voicemail drop.
6. **3% guard.** Abandonment rate = abandoned ÷ (bridged + abandoned), parallel attempts, rolling 30 days, per
   workspace. It is shown on the dialer; above 3% the session drops to 1 line automatically.
7. **Auto-continue** refills to the effective line count after each disposition / when all lines have ended.
8. If the agent's conference ends, `/parallel/conference` pauses the session and cancels ringing legs.

All Twilio webhooks are signature-verified. Nothing is recorded. Design note: bridging happens on answer and AMD
cleans up afterwards, because holding a live person until AMD finishes (often 2–4 s) would itself breach the
2-second abandonment rule.
