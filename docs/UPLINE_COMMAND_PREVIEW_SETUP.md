# Upline Command Preview cutover

This runbook is for the isolated **Vercel Preview + Preview Supabase** cutover
only. It does not authorize a production deployment, `uplineagent.com` change,
DNS change, live Zap modification, Twilio webhook change, real call, SMS, or
email.

## 1. Bind the isolated Preview project securely

In Vercel, bind the following values to **Preview** only. Do not paste their
values into chat, source control, or public deployment logs.

| Variable | Purpose |
| --- | --- |
| `UPLINE_COMMAND_SUPABASE_ENABLED=true` | Explicitly enables the real Command path only when Vercel also sets `VERCEL_ENV=preview`. |
| `NEXT_PUBLIC_SUPABASE_URL` | Isolated Preview Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Isolated Preview Supabase anonymous key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Preview key for authorized Command routes and the intake RPC. |
| `UPLINE_COMMAND_INTAKE_SECRET` | A new, high-entropy Preview-only webhook secret. |

For the optional one-time Sheets importer, bind its existing hosted-adapter
configuration to Preview only:

`GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`,
`UPLINE_SHEETS_SPREADSHEET_ID`, and/or `UPLINE_FB_LEADS_SHEET_ID`.

The application fails closed: generic Supabase values, Production deployments,
and a missing explicit cutover flag do **not** activate this path.

## 2. Apply and provision the Preview database

Apply the Upline CRM migration history in numeric order through:

- `0008_upline_command_leads_policies.sql`
- `0009_upline_command_intake.sql`

Use the isolated Preview Supabase project only. Before enabling the app, verify:

1. Exactly one `agencies` row has `slug = 'upline-agent'`.
2. Exactly one `agency_workspaces` mapping exists for that agency. The app
   rejects an ambiguous mapping instead of guessing a workspace.
3. Abel's Preview auth user has an active `owner` membership and an
   `agent_profiles` row in that agency.
4. Any agent has an active `agent` membership/profile and is assigned only the
   leads they should see. Do not use a browser claim to grant a role.

Roles are intentionally narrow: `owner` has agency-wide Command authority;
`agent` sees only current assigned leads plus their own policy ledger; `admin`
does not gain cross-agent book/lead access by default. Disabled memberships,
unassigned leads, and prior writers of a reassigned lead remain restricted.

## 3. Preview smoke test

After Vercel redeploys, sign in through `/agent/login`, then open `/dashboard`.
Check:

1. The header reports secure Preview data, not fictional/demo data.
2. An owner can create a lead note, task/callback, stage move, manual quote
   prep, policy sale, announcement, resource, and recruiting candidate.
3. An agent can access only their current assigned lead and their own policy
   ledger; a disabled agent has no access; an unassigned lead is owner-only.
4. Home KPIs, Book of Business, and Leaderboard reflect durable policy records.
5. Messaging/dialing remains provider-gated—no real outbound action is enabled
   by this cutover.

## 4. Controlled Sheets import (no raw rows in the browser)

An authenticated owner can prepare a normalized, durable preview batch:

```http
POST /api/command/import/sheets/preview
Content-Type: application/json

{"source":"master_leads"}
```

Use `{"source":"facebook_leads"}` for the Facebook sheet. The response has
only aggregate counts and an opaque `batchId`; raw Sheet rows are never sent to
the browser. Confirm no more than 250 staged leads at a time:

```http
POST /api/command/import/sheets/confirm
Content-Type: application/json

{"batchId":"<opaque batch id>","limit":100}
```

The server claims staging rows atomically before replaying them through the
same idempotent intake RPC used for webhooks. A partial staging failure is
marked failed rather than presented as an importable batch.

## 5. Exact Zap change for Abel to approve later

**No live Zap has been changed.** Once Abel approves a controlled Preview test,
add a new disabled/test-only Webhooks-by-Zapier POST action (or update a cloned
test Zap) with:

```text
POST https://<approved-preview-host>/api/command/intake/meta
Content-Type: application/json
x-upline-webhook-secret: <UPLINE_COMMAND_INTAKE_SECRET stored in Zapier>
```

Map the JSON body as follows. `external_event_id` must be the stable Meta
`leadgen_id` (or another stable provider event ID); do not map a generic row
`id` or synthesize one from PII.

```json
{
  "external_event_id": "{{Meta leadgen_id}}",
  "full_name": "{{Full Name}}",
  "phone": "{{Phone Number}}",
  "email": "{{Email}}",
  "address": "{{Street Address}}",
  "city": "{{City}}",
  "state": "{{State}}",
  "postal_code": "{{ZIP}}",
  "dob": "{{DOB}}",
  "age": "{{Age}}",
  "beneficiary": "{{Beneficiary}}",
  "beneficiary_relationship": "{{Beneficiary Relationship}}",
  "requested_coverage": "{{Coverage Requested}}",
  "source": "{{Lead Source}}",
  "ad_set": "{{Ad Set Name}}",
  "campaign": "{{Campaign Name}}",
  "timestamp": "{{Created Time}}"
}
```

The endpoint normalizes North American phone numbers to E.164, deduplicates by
provider event then phone, preserves an existing assignment, and creates a
durable opportunity/task/activity for a new external event. It never infers
SMS consent, never stores the raw webhook body, and returns only opaque IDs and
status. Keep the test Zap disabled until the Preview database, RLS matrix, and
one test payload are verified.
