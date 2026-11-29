# Durable voice Preview milestone

This is a durable **review/rehearsal** workflow, not a live phone system. No environment flag can enable dialing in these routes. Every preflight records LIVE_DIALING_OFF, PROVIDER_UNVERIFIED and ABANDONMENT_UNVERIFIED. No Twilio client is imported or called.

## Activation prerequisites (not performed)
Apply workspace-repository migration `0010_command_voice_preview.sql` after 0001–0009 to the isolated Preview database. Provision a disabled queue and fictional assigned test records via trusted administration. New tables have RLS and no browser grants; the service-role RPC rechecks active membership, agency/workspace and assignment. Never use real data before database isolation tests pass.

## Test in Preview
1. Open /dialer or /power-dialer under real Command auth. Choose a configured queue and 1–3 review lanes.
2. Reserve next for review. Reload; the lease survives. Concurrent agents must not receive the same contact; leases expire after ten minutes.
3. Recheck gates. Expect a blocked decision, never a call. Missing exact-number consent/DNC review/timezone/recording permission and stale presence must be denied.
4. Save a review disposition. It applies a one-day cooldown and reserves the next record without dialing. DNC is sticky; no connected/called outcome is fabricated.
5. Close the session to release reservations.
6. /inbound-calls reads authorized canonical call_events. Only terminal calls can be wrapped. Reassigned callers disappear from the former agent's projection.

## Inbound boundary
command_voice_receive_inbound is a service-only normalized adapter for caller matching, duplicate CallSid handling and monotonic terminal status. The Preview-only `/api/command/voice/inbound` status callback verifies Twilio signatures against its exact configured URL, account, direction, and normalized field allowlist before invoking it. Duplicate CallSids are handled by the database. It returns only a status acknowledgment, never answer/dial TwiML. Unmatched/ambiguous callers stay owner-only. Existing live Twilio endpoints were not modified.

## Required DB verification before activation
The Command migration subset through 0011 executes in disposable PGlite PostgreSQL with Supabase auth stubs (pgcrypto extension installation omitted; built-in UUID generation used). This is not hosted Supabase or concurrency proof. The unrelated 0003 Event Scout migration has a pre-existing expression-UNIQUE syntax error and was excluded from this subset check. Apply to disposable Preview and test anonymous/agent/disabled-agent/owner/service-role matrices, cross-workspace queue IDs, reassignment during a lease, parallel reservation races, expiry recovery, concurrent duplicate inbound events and terminal callback reordering. Migration is not yet applied.

## Controlled one-lane test plan — separate explicit approval required
Abel selects the dedicated test number and destination, approves provider configuration and disclosures, and authorizes exactly one lane. First verify signed callbacks, exact-number consent, DNC, state/local windows, fresh device presence, recording policy and abandonment controls; then implement/review the still-absent live provider dispatch boundary. Observe the durable attempt and terminal callback, reconcile wrap-up, and shut down. Two/three live lanes remain blocked until separately reviewed. This milestone does not meet that activation gate.

## Dedicated Preview callback configuration

Leave disabled until separately approved. Configure only isolated Preview values: `UPLINE_COMMAND_VOICE_CALLBACK_ENABLED`, `UPLINE_COMMAND_VOICE_CALLBACK_URL` (exact HTTPS path above), `UPLINE_COMMAND_VOICE_ACCOUNT_SID`, `UPLINE_COMMAND_VOICE_AUTH_TOKEN`, `UPLINE_COMMAND_VOICE_AGENCY_ID`, `UPLINE_COMMAND_VOICE_WORKSPACE_ID`, `UPLINE_COMMAND_VOICE_QUEUE_ID`. The existing Preview Supabase enable flag and credentials are also required. Generic production Twilio variables are never used. No number webhook was changed; a real callback test remains unperformed.
