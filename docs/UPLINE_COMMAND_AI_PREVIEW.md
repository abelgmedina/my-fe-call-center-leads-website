# Preview AI Upline

Implementation only; no provider calls, environment changes or migration application were performed for this milestone.

## Boundary

POST /api/command/ai requires the real Command cookie identity, active configured-agency membership, same-origin request and JSON containing exactly one fixed topic: resources, quoting, onboarding or compliance. Free-text/customer prompts and extra fields are rejected. The live UI offers those topics; the original browser-local demo remains separate and unchanged.

The server uses only the authenticated user's RLS-visible resource_library rows in their agency, rechecks publication (including for owners), archive and assignment visibility, and selects descriptions. It does not query contacts, leads, policies, notes, transcripts or messages. Resource URLs are never fetched. Owners must publish only reviewed non-customer knowledge in the resource library. Publication is the existing approval boundary, not an assertion that imported Trello content exists.

No approved Trello export is present. The UI and fallback explicitly say that knowledge has not been imported. Missing/unsupported evidence yields a missing_knowledge result, never a fabricated answer. Output is extractive: at most three source IDs with exact excerpts validated against the actual bounded source text. Model prose is discarded. Excerpts are not personalized quotes or eligibility determinations; source accuracy still requires owner review.

## Explicit activation prerequisites (Preview only)

Existing isolated Preview Supabase setup and verified RLS are required. Apply workspace migration upline-crm/supabase/migrations/0012_command_ai_quota.sql through the approved SQL harness before activation. Supply a dedicated server-only UPLINE_COMMAND_AI_API_KEY, explicit UPLINE_COMMAND_AI_MODEL supporting Responses structured output, and UPLINE_COMMAND_AI_ENABLED=true. The existing VERCEL_ENV=preview and UPLINE_COMMAND_SUPABASE_ENABLED=true gate must also pass. There is no fallback to OPENAI_API_KEY, client key or production activation. Do not copy production secrets.

Quota is durable, service-role-only and reserved atomically BEFORE provider calls: 20/member/day and 200/agency/day, UTC. Agency advisory transaction lock protects concurrent aggregate checks. Current active membership is rechecked inside the RPC. Failed and missing-knowledge attempts count; a missing migration/database failure blocks the provider. No prompts/results are persisted. Old quota counters may be retained or removed through a separately approved retention operation.

## Limits

512-byte request; fixed intents only; up to 100 newest visible resource rows examined and 1000 assignments; up to 8 sources, 4000 characters each, 12000 total; 1200 provider output tokens; 32000-byte response; 3 excerpts of 20–800 characters; 12-second provider timeout. No tools, browsing, autonomous actions or retry. Responses store=false is sent; this does not promise zero provider-side retention under the provider's account policy. Errors do not expose provider payloads or keys. No raw prompt/provider logging.

The bounded selection is not a complete search index; omitted older sources may yield a truthful missing answer. Free-form chat is intentionally not enabled because customer text cannot reliably be de-identified with regex. An approved privacy/knowledge ingestion milestone is needed before expanding this boundary.

## Verification

Focused unit tests use injected mock transport, never a real provider. They cover topic allowlist, publication/assignment scope, context bounds, exact citation rejection, Responses request shape, safe failures, refusal fallback and streamed byte limits. Parent owns full build/deploy and actual PostgreSQL concurrency/RLS harness. Before activation, verify anonymous/authenticated RPC denial; inactive membership rejection; per-member 21st and agency 201st attempt rejection; concurrent calls cannot exceed caps; drafts/owner-only/other-agency/other-assignee resources cannot reach the provider. Also test HTTP auth/origin/disabled flag errors. No production deployment or paid provider test is authorized by this document.
