import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireCommandIdentity, requireCommandOwner, CommandAuthError } from '@/lib/command-crm/auth';
import { hasCommandSupabaseAdmin } from '@/lib/command-crm/config';
import { persistCommandLead, type NormalizedCommandLead } from '@/lib/command-crm/intake';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function requestInput(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const batchId = typeof body.batchId === 'string' && UUID.test(body.batchId) ? body.batchId : null;
  const requested = Number(body.limit ?? 100);
  const limit = Number.isInteger(requested) && requested >= 1 && requested <= 250 ? requested : null;
  return batchId && limit ? { batchId, limit } : null;
}

function stagedLead(row: Record<string, unknown>): NormalizedCommandLead {
  return {
    source: 'sheets',
    externalEventId: String(row.external_event_id),
    phoneE164: String(row.phone_e164),
    firstName: typeof row.first_name === 'string' ? row.first_name : null,
    lastName: typeof row.last_name === 'string' ? row.last_name : null,
    email: typeof row.email === 'string' ? row.email : null,
    sourceAdSet: typeof row.source_ad_set === 'string' ? row.source_ad_set : null,
    sourceCampaign: typeof row.source_campaign === 'string' ? row.source_campaign : null,
    sourceCreatedAt: typeof row.source_created_at === 'string' ? row.source_created_at : null,
    leadProfile: row.lead_profile && typeof row.lead_profile === 'object' && !Array.isArray(row.lead_profile)
      ? row.lead_profile as Record<string, string | number>
      : {},
  };
}

export async function POST(request: Request) {
  if (!hasCommandSupabaseAdmin()) return NextResponse.json({ ok: false, error: 'Command import is unavailable.' }, { status: 503, headers });
  try {
    const input = requestInput(await request.json().catch(() => null));
    if (!input) return NextResponse.json({ ok: false, error: 'Invalid import confirmation.' }, { status: 400, headers });
    const identity = requireCommandOwner(await requireCommandIdentity());
    const admin = getCommandAdminClient();
    if (!admin || !identity.workspaceId) throw new CommandAuthError('CONFIGURATION');

    const { data: batch, error: batchError } = await admin
      .from('import_batches')
      .select('id,workspace_id,status,preview_skipped_count,preview_rejected_count')
      .eq('id', input.batchId)
      .eq('workspace_id', identity.workspaceId)
      .maybeSingle();
    if (batchError || !batch) return NextResponse.json({ ok: false, error: 'Import batch was not found.' }, { status: 404, headers });
    if (batch.status === 'failed') return NextResponse.json({ ok: false, error: 'Import batch is unavailable.' }, { status: 409, headers });

    const claimToken = randomUUID();
    const { data: claimed, error: claimError } = await admin.rpc('command_claim_import_staged_leads', {
      p_workspace_id: identity.workspaceId,
      p_import_batch_id: input.batchId,
      p_limit: input.limit,
      p_claim_token: claimToken,
    });
    if (claimError) throw new Error('Command import confirmation could not reserve staging.');

    for (const row of (claimed || []) as Array<Record<string, unknown>>) {
      const rowId = typeof row.id === 'string' ? row.id : null;
      if (!rowId) continue;
      try {
        const result = await persistCommandLead(identity.workspaceId, stagedLead(row));
        if (!result?.status) throw new Error('Command intake returned no status.');
        const duplicate = result.status === 'duplicate_event';
        const { error } = await admin
          .from('command_import_staged_leads')
          .update({
            status: duplicate ? 'skipped' : 'processed',
            ...(typeof result.contact_id === 'string' ? { contact_id: result.contact_id } : {}),
            processed_at: new Date().toISOString(),
            error_code: duplicate ? 'duplicate_event' : null,
          })
          .eq('id', rowId)
          .eq('import_batch_id', input.batchId)
          .eq('workspace_id', identity.workspaceId)
          .eq('status', 'processing')
          .eq('claim_token', claimToken);
        if (error) throw new Error('Command import confirmation could not finalize staging.');
      } catch {
        // A transient server/database fault releases only this request's claim
        // for a safe retry. The intake RPC event key remains the final
        // idempotency boundary if the provider response was lost after commit.
        await admin
          .from('command_import_staged_leads')
          .update({
            status: 'staged',
            error_code: 'persist_failed',
            claim_token: null,
            claimed_at: null,
          })
          .eq('id', rowId)
          .eq('import_batch_id', input.batchId)
          .eq('workspace_id', identity.workspaceId)
          .eq('status', 'processing')
          .eq('claim_token', claimToken);
      }
    }

    const { data: states, error: stateError } = await admin
      .from('command_import_staged_leads')
      .select('status')
      .eq('import_batch_id', input.batchId)
      .eq('workspace_id', identity.workspaceId);
    if (stateError) throw new Error('Command import confirmation could not calculate totals.');
    const counts = {
      processed: 0,
      skipped: Number(batch.preview_skipped_count || 0),
      rejected: Number(batch.preview_rejected_count || 0),
      staged: 0,
      processing: 0,
    };
    for (const item of states || []) {
      if (item.status === 'processed') counts.processed += 1;
      else if (item.status === 'skipped') counts.skipped += 1;
      else if (item.status === 'rejected') counts.rejected += 1;
      else if (item.status === 'processing') counts.processing += 1;
      else if (item.status === 'staged') counts.staged += 1;
    }
    const remaining = counts.staged + counts.processing;
    const { error: updateError } = await admin.from('import_batches').update({
      status: remaining === 0 ? 'confirmed' : 'previewed',
      imported_count: counts.processed,
      skipped_count: counts.skipped,
      rejected_count: counts.rejected,
    }).eq('id', input.batchId).eq('workspace_id', identity.workspaceId);
    if (updateError) throw new Error('Command import confirmation could not update the batch.');

    return NextResponse.json({
      ok: true,
      batchId: input.batchId,
      processed: counts.processed,
      skipped: counts.skipped,
      rejected: counts.rejected,
      remaining,
      complete: remaining === 0,
    }, { headers });
  } catch (error) {
    if (error instanceof CommandAuthError) {
      const status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : 503;
      return NextResponse.json({ ok: false, error: status === 403 ? 'Owner access is required.' : 'Command import is unavailable.' }, { status, headers });
    }
    return NextResponse.json({ ok: false, error: 'Command import confirmation could not be completed.' }, { status: 503, headers });
  }
}
