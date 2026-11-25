import { NextResponse } from 'next/server';
import { requireCommandIdentity, requireCommandOwner, CommandAuthError } from '@/lib/command-crm/auth';
import { hasCommandSupabaseAdmin } from '@/lib/command-crm/config';
import { CommandIntakeValidationError, normalizeCommandLead, recordFromSheetRow } from '@/lib/command-crm/intake';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { HostedSheetsError, sheetsJson } from '@/lib/hosted-sheets';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };
type SheetImportSource = 'master_leads' | 'facebook_leads';

function sourceConfig(source: SheetImportSource) {
  if (source === 'facebook_leads') {
    return {
      sheetId: process.env.UPLINE_FB_LEADS_SHEET_ID?.trim() || '',
      headerRange: 'A1:AZ1',
      dataRange: 'A2:AZ5000',
      label: 'Hosted Sheets · Facebook leads',
    };
  }
  return {
    sheetId: process.env.UPLINE_SHEETS_SPREADSHEET_ID?.trim() || '',
    headerRange: 'MASTER_LEADS!A1:AO1',
    dataRange: 'MASTER_LEADS!A2:AO5000',
    label: 'Hosted Sheets · MASTER_LEADS',
  };
}

function sourceFromBody(value: unknown): SheetImportSource | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = (value as Record<string, unknown>).source;
  return source === undefined || source === 'master_leads' ? 'master_leads' : source === 'facebook_leads' ? 'facebook_leads' : null;
}

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

export async function POST(request: Request) {
  if (!hasCommandSupabaseAdmin()) return NextResponse.json({ ok: false, error: 'Command import is unavailable.' }, { status: 503, headers });
  try {
    const body = await request.json().catch(() => null);
    const source = sourceFromBody(body);
    if (!source) return NextResponse.json({ ok: false, error: 'Invalid import source.' }, { status: 400, headers });
    const identity = requireCommandOwner(await requireCommandIdentity());
    const config = sourceConfig(source);
    if (!config.sheetId) return NextResponse.json({ ok: false, error: 'Hosted Sheets import is not configured.' }, { status: 503, headers });

    const [headersResponse, rowsResponse] = await Promise.all([
      sheetsJson(['sheets', 'get', config.sheetId, config.headerRange], { account: 'hosted-command-import' }),
      sheetsJson(['sheets', 'get', config.sheetId, config.dataRange], { account: 'hosted-command-import' }),
    ]);
    const sheetHeaders = headersResponse.values?.[0] || [];
    const rows = rowsResponse.values || [];
    if (!sheetHeaders.length) return NextResponse.json({ ok: false, error: 'Hosted Sheets headers are unavailable.' }, { status: 503, headers });

    const normalized: Array<{ sourceRow: number; lead: ReturnType<typeof normalizeCommandLead> }> = [];
    let rejected = 0;
    let duplicateRows = 0;
    const seenIds = new Set<string>();
    for (let index = 0; index < rows.length; index += 1) {
      try {
        const lead = normalizeCommandLead(recordFromSheetRow(sheetHeaders, rows[index]), 'sheets');
        // A source-specific stable ID prevents two Sheets tabs from colliding
        // while still avoiding any PII-derived synthetic identifier.
        lead.externalEventId = `sheet:${source}:${lead.externalEventId}`;
        if (seenIds.has(lead.externalEventId)) {
          duplicateRows += 1;
          continue;
        }
        seenIds.add(lead.externalEventId);
        normalized.push({ sourceRow: index + 2, lead });
      } catch (error) {
        if (error instanceof CommandIntakeValidationError) rejected += 1;
        else throw error;
      }
    }

    const admin = getCommandAdminClient();
    if (!admin || !identity.workspaceId) throw new CommandAuthError('CONFIGURATION');
    const existingEventIds = new Set<string>();
    for (const chunk of chunks(normalized.map((item) => item.lead.externalEventId), 250)) {
      if (!chunk.length) continue;
      const { data, error } = await admin
        .from('inbound_lead_events')
        .select('external_event_id')
        .eq('workspace_id', identity.workspaceId)
        .eq('source', 'sheets')
        .in('external_event_id', chunk);
      if (error) throw new Error('Command import preview could not inspect existing events.');
      for (const row of data || []) if (typeof row.external_event_id === 'string') existingEventIds.add(row.external_event_id);
    }

    const alreadyImported = normalized.filter((item) => existingEventIds.has(item.lead.externalEventId)).length;
    const skipped = duplicateRows + alreadyImported;
    const { data: batch, error: batchError } = await admin
      .from('import_batches')
      .insert({
        workspace_id: identity.workspaceId,
        source_label: config.label,
        // A batch starts non-confirmable. It becomes previewed only after all
        // normalized rows have staged successfully.
        status: 'failed',
        imported_count: 0,
        // Existing source events are staged as skipped rows and counted from
        // staging later. Only duplicate rows discarded before staging belong
        // in the immutable preflight baseline.
        skipped_count: duplicateRows,
        rejected_count: rejected,
        preview_skipped_count: duplicateRows,
        preview_rejected_count: rejected,
        created_by: identity.userId,
      })
      .select('id')
      .single();
    if (batchError || !batch?.id) throw new Error('Command import preview could not create a batch.');

    const stageRows = normalized.map(({ sourceRow, lead }) => ({
      import_batch_id: batch.id,
      agency_id: identity.agencyId,
      workspace_id: identity.workspaceId,
      source_row: sourceRow,
      external_event_id: lead.externalEventId,
      phone_e164: lead.phoneE164,
      first_name: lead.firstName,
      last_name: lead.lastName,
      email: lead.email,
      source: 'sheets',
      source_ad_set: lead.sourceAdSet,
      source_campaign: lead.sourceCampaign,
      source_created_at: lead.sourceCreatedAt,
      lead_profile: lead.leadProfile,
      status: existingEventIds.has(lead.externalEventId) ? 'skipped' : 'staged',
      ...(existingEventIds.has(lead.externalEventId) ? { error_code: 'duplicate_event' } : {}),
    }));
    try {
      for (const chunk of chunks(stageRows, 250)) {
        if (!chunk.length) continue;
        const { error } = await admin.from('command_import_staged_leads').insert(chunk);
        if (error) throw new Error('Command import preview could not stage normalized leads.');
      }
    } catch (error) {
      // A partial staging attempt must never masquerade as a reviewable batch.
      // The failed batch is retained only for server-side audit/recovery.
      await admin
        .from('import_batches')
        .update({ status: 'failed' })
        .eq('id', batch.id)
        .eq('workspace_id', identity.workspaceId);
      throw error;
    }

    const { data: activatedBatch, error: activateError } = await admin
      .from('import_batches')
      .update({ status: 'previewed' })
      .eq('id', batch.id)
      .eq('workspace_id', identity.workspaceId)
      .eq('status', 'failed')
      .select('id')
      .maybeSingle();
    if (activateError || !activatedBatch?.id) throw new Error('Command import preview could not be activated.');

    return NextResponse.json({
      ok: true,
      batchId: batch.id,
      source,
      staged: stageRows.filter((row) => row.status === 'staged').length,
      skipped,
      rejected,
    }, { headers });
  } catch (error) {
    if (error instanceof CommandAuthError) {
      const status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : 503;
      return NextResponse.json({ ok: false, error: status === 403 ? 'Owner access is required.' : 'Command import is unavailable.' }, { status, headers });
    }
    if (error instanceof HostedSheetsError) return NextResponse.json({ ok: false, error: 'Hosted Sheets import is unavailable.' }, { status: 503, headers });
    return NextResponse.json({ ok: false, error: 'Command import preview could not be created.' }, { status: 503, headers });
  }
}
