# Upline Command — Preview and Go-Live Runbook

## Scope
This runbook is Preview-only. Do not promote to production, change DNS, repoint Zapier, buy/configure Twilio numbers, or send calls/SMS/email without Abel's explicit approval.

## Preview prerequisites
1. Bind an isolated Preview Supabase project (never production) and apply the Upline Command migrations, including RLS and the AI quota RPC.
2. Set Preview-only Vercel variables: 
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `UPLINE_COMMAND_WORKSPACE_ID`, `UPLINE_COMMAND_AGENCY_ID`
   - AI only: `UPLINE_COMMAND_AI_API_KEY`, `UPLINE_COMMAND_AI_MODEL`, `UPLINE_COMMAND_AI_BASE_URL` (dedicated Preview account/config only; never generic `OPENAI_API_KEY`).
3. Create the owner membership and least-privilege test agent. Verify RLS separately for owner and agent.
4. Deploy a new Preview build, authenticate, and test leads, policy ledger/KPIs, messaging drafts/permissions, AI source approval, and provider fail-closed behavior.

## Controlled provider readiness (still off)
Before any one-lane call test, Abel must explicitly approve the test number, test lead, calling window/compliance policy, Twilio Preview credentials, public callback URLs, and a rollback/stop plan. Messaging additionally requires approved sender identity, consent/opt-out verification, delivery callbacks, and an explicit send approval.

## AI readiness
Owner publishes reviewed, non-customer knowledge sources in AI Upline. Until dedicated Preview AI configuration and quota migration are verified, AI remains unavailable by design. It must return missing knowledge rather than infer premiums, eligibility, underwriting, or carrier facts.

## Go-live approval checklist
Abel must explicitly approve production promotion, target environment, migration/RLS results, controlled voice and messaging tests, sender/number configuration, intake endpoint/Zap change, data retention, monitoring, and rollback plan. No secret values belong in this document.
