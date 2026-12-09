import { buildThePersonEnabled } from '@/lib/financial-success/game-plan-flag';
import { nextAction, overallProgress, type GamePlanTrack } from '@/lib/financial-success/game-plan';
import { financialContext, financialFailure, financialReply } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

export async function GET() {
  if (!buildThePersonEnabled()) return financialReply({ ok: false, error: 'Not found.' }, 404);
  try {
    const { identity, client } = await financialContext();
    const [tracksResult, stepsResult, checklistsResult, resourcesResult, planResult, progressResult, checklistProgressResult] = await Promise.all([
      client.from('btp_tracks').select('id,slug,title,summary,sort_order,is_active').eq('agency_id', identity.agencyId).eq('is_active', true).order('sort_order'),
      client.from('btp_step_templates').select('id,track_id,title,detail,why_it_matters,sort_order,is_placeholder,is_active,link_target').eq('agency_id', identity.agencyId).eq('is_active', true).order('sort_order'),
      client.from('btp_checklist_templates').select('id,step_template_id,label,sort_order,is_required,is_active').eq('agency_id', identity.agencyId).eq('is_active', true).order('sort_order'),
      client.from('btp_step_resources').select('id,step_template_id,title,href,is_partner,sort_order').eq('agency_id', identity.agencyId).order('sort_order'),
      client.from('btp_agent_plans').select('focus_track_id,weekly_commitment_minutes,share_progress_with_manager,share_notes_with_manager').eq('agency_id', identity.agencyId).eq('user_id', identity.userId).maybeSingle(),
      client.from('btp_step_progress').select('step_template_id,status,due_date,agent_note').eq('agency_id', identity.agencyId).eq('user_id', identity.userId),
      client.from('btp_checklist_progress').select('checklist_template_id,completed').eq('agency_id', identity.agencyId).eq('user_id', identity.userId),
    ]);
    for (const result of [tracksResult, stepsResult, checklistsResult, resourcesResult, planResult, progressResult, checklistProgressResult]) if (result.error) throw result.error;
    const stepProgress = new Map((progressResult.data ?? []).map((row) => [row.step_template_id, row]));
    const checklistProgress = new Map((checklistProgressResult.data ?? []).map((row) => [row.checklist_template_id, row.completed]));
    const checklists = checklistsResult.data ?? []; const resources = resourcesResult.data ?? [];
    const tracks: GamePlanTrack[] = (tracksResult.data ?? []).map((track) => ({
      id: track.id, slug: track.slug, title: track.title, summary: track.summary, sortOrder: track.sort_order, isActive: track.is_active,
      steps: (stepsResult.data ?? []).filter((step) => step.track_id === track.id).map((step) => {
        const progress = stepProgress.get(step.id);
        return {
          id: step.id, trackId: step.track_id, title: step.title, detail: step.detail, whyItMatters: step.why_it_matters, sortOrder: step.sort_order,
          isPlaceholder: step.is_placeholder, isActive: step.is_active, linkTarget: step.link_target,
          status: progress?.status ?? 'not_started', dueDate: progress?.due_date ?? null, agentNote: progress?.agent_note ?? null,
          checklist: checklists.filter((item) => item.step_template_id === step.id).map((item) => ({ id: item.id, label: item.label, isRequired: item.is_required, isActive: item.is_active, completed: checklistProgress.get(item.id) ?? false })),
          resources: resources.filter((item) => item.step_template_id === step.id).map((item) => ({ id: item.id, title: item.title, href: item.href, isPartner: item.is_partner })),
        };
      }),
    }));
    const plan = planResult.data ? { focusTrackId: planResult.data.focus_track_id, weeklyCommitmentMinutes: planResult.data.weekly_commitment_minutes, shareProgressWithManager: planResult.data.share_progress_with_manager, shareNotesWithManager: planResult.data.share_notes_with_manager } : { focusTrackId: null, weeklyCommitmentMinutes: null, shareProgressWithManager: false, shareNotesWithManager: false };
    return financialReply({ ok: true, tracks, plan, overall: overallProgress(tracks), nextAction: nextAction(tracks, plan.focusTrackId) });
  } catch (error) { return financialFailure(error); }
}
