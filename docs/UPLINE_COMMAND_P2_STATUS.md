# Upline Command CRM — P2 Preview status

_Last verified: 2026-11-29 (Preview only)._

## Completed implementation surface

- Durable Preview adapter and authenticated CRM records support Leads, manual quote preparation (no rate engine), Log a Sale, Book of Business KPIs, Leaderboard, Announcements, and Resources. Durable content/recruiting actions now retain form input on an adapter failure and surface the returned result instead of silently appearing to save.
- Quote preparation strips any premium-like input before persistence, writes `rateSource: manual-only` and a null premium, and has a unit test proving that boundary. A premium remains a separately verified manual policy-ledger entry.
- Dialer, Power Dialer, and Inbound Calls use durable review/rehearsal contracts when the isolated Preview database is configured. Live dialing is hard-off; no route can place calls, send messages, or return answering instructions.
- AI Upline is a server-side, fixed-topic, extractive Preview boundary. It only returns exact excerpts from authorized published resources, and fails closed until its dedicated Preview configuration and quota migration exist.
- Existing protected Preview deployment: `dpl_7Uuk5ob8QDZRRxqNTZ9i4vP1vtd1` at `https://my-fe-call-center-leads-website-k4pipti2b-abel-medinas-projects.vercel.app`. On 2026-11-29 it was Ready; authenticated health returned 200, while disabled AI and inbound endpoints returned their expected 503 fail-closed responses.

## Consolidated blockers and gates

1. **Isolated Preview Supabase binding and hosted verification** — Preview environment bindings are not confirmed here. Required migrations, RLS matrices, and real hosted concurrency checks must run against the isolated Preview project before durable CRM/voice/AI behavior can be activated. Do not use production data or credentials.
2. **Existing unrelated migration defect** — the external `upline-crm` migration `0003` has an invalid expression-`UNIQUE` definition. It remains excluded from the Command disposable SQL subset and must be repaired independently; do not bypass it in hosted migration work.
3. **Approved knowledge ingestion** — no reviewed Trello export or source text is available. AI Upline must return missing knowledge rather than infer carrier rules, premiums, eligibility, e-app steps, phone numbers, or underwriting guidance.
4. **Dedicated Preview AI configuration** — activation requires only dedicated server-side `UPLINE_COMMAND_AI_API_KEY`, explicit `UPLINE_COMMAND_AI_MODEL`, `UPLINE_COMMAND_AI_ENABLED=true`, and the documented quota migration. No production key, generic `OPENAI_API_KEY`, or paid API test is authorized.
5. **Twilio controlled test prerequisites** — no approved isolated test number/configuration, signed callback test, live dispatch boundary, exact-number consent/DNC and local-window proof, device/recording readiness, or abandonment-control verification exists. Keep dialing, SMS, email, and number/webhook changes off.
6. **Operational handoff source** — canonical run constraints are in `~/.openclaw/p2-operational/oc_p2_operational.txt`. A `/tmp` copy is disposable and must never be treated as authoritative.

## Explicitly out of scope without Abel’s approval

No production promotion, `uplineagent.com` change, DNS change, Zapier live-change, Twilio number/webhook change, real call/SMS/email, billing action, or copying production secrets into Preview.

## Next safe action

Continue adapter-safe implementation and verification without treating the missing Preview database binding as a stop condition. When Abel later authorizes/arranges the isolated Preview binding, apply the disposable migration subset and run hosted RLS/concurrency checks; never substitute production credentials or data.
