# Command Dialer — Preview architecture

## Safety boundary

Preview defaults to **simulated**. The provider interfaces never construct a Twilio or Bland client, make network requests, buy numbers, send messages, or place calls. SimulatedDialerProvider is deterministic/seedable and returns only synthetic human, voicemail, no-answer, or busy outcomes. SimulatedBlandProvider queues a synthetic call ID for ledger/testing use.

Real provider classes are intentionally shape-only. They throw unless all of these are true at runtime: COMMAND_DIALER_PROVIDER=twilio (or COMMAND_AI_DIALER_PROVIDER=bland), provider credentials are present, and COMMAND_LIVE_DIALING_ENABLED=true. That final switch remains unset in Preview. No environment value is set by this change.

## Data and authorization

Migration 0016_command_dialer_preview.sql introduces owner-created CSV-import batches, normalized import staging, consent evidence, workspace suppression records, dial lists/entries, attempts, and persistent simulated sessions/lines. Browser roles get select-only RLS: owners see their agency; assigned agents see only lists assigned to them and contacts they already may read. Mutations are service-role server workflows after requireCommandIdentity; no browser write policy exists.

CSV commit is idempotent by batch key and uses command_commit_csv_import, not command_ingest_lead (which is intentionally not used because its legacy payload digest dependency is out of scope). It inserts normalized contacts, assignments, and consent evidence in a transaction. Files must remain ≤5 MB / 10,000 rows; server validation must repeat phone/email/date/mapping validation.

## Dialability guard

Every manual, Power3, and AI selection calls the same pure guard before a provider request. It requires documented consent; AI requires source + timestamp + written text/URL; manual needs an agent acknowledgement; suppression, terminal dispositions, attempt limits (3/day, 6 total, 4-hour gap), and 8:00–21:00 local window block calls. Timezone resolution fails closed; multi-zone states require a resolving ZIP or must be in-window in every state zone.

A 3-line batch atomically claims entries before simulation. First synthetic human bridges, remaining lines drop; a 3% abandonment pace guard reduces 3→2→1 and never exceeds three. A real bridge must reuse the existing Twilio token/TwiML routes and provider callback contract rather than create a second stack.

## Exact go-live checklist (not authorized by this preview)

1. Apply and verify migrations in an isolated Preview database; test concurrent claims and RLS with real Preview accounts.
2. Capture auditable written consent (source, timestamp, text or URL) for AI/power dialing; run DNC/STOP suppression import and validate inbound STOP insertion; verify calling-window timezone coverage and agent disposition training.
3. Set only after Abel explicitly approves a controlled lane: COMMAND_DIALER_PROVIDER=twilio, COMMAND_AI_DIALER_PROVIDER=bland as applicable, and separately COMMAND_LIVE_DIALING_ENABLED=true. Keep all unset for Preview simulation.
4. Twilio: approved account SID, API key + secret, approved caller-ID number, TwiML App SID, verified public status/cell-leg/dial-status callback URLs, browser Voice token path, A2P registration where messaging is involved, CNAM/STIR-SHAKEN caller identity review, recording/consent disclosures, and a chosen controlled test number.
5. Bland: API key, webhook signing secret, public webhook URL, validated agent transfer number, payload signature/replay test, and handoff/abandonment script.
6. Prove a one-lane test end-to-end: consent → DNC check → local-time guard → call callback → bridge → disposition → STOP/DNC suppression → attempt/abandon-rate reporting. Do not expand to Power3 until compliance and metrics pass.
