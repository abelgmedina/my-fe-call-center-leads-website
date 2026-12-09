import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { containsSensitiveFinancialDetail } from '../../src/lib/financial-success';
import { buildThePersonEnabled } from '../../src/lib/financial-success/game-plan-flag';
import { isGamePlanStatus, isOverdue, isRealDate, isSafeGamePlanText, isUuid, nextAction, overallProgress, stepChecklistFraction, textIsSafeForGamePlan, trackProgress, type GamePlanTrack } from '../../src/lib/financial-success/game-plan';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
function track(number: number, steps: GamePlanTrack['steps']): GamePlanTrack { return { id: id(number), slug: `track_${number}`, title: `Track ${number}`, summary: 'Educational steps.', sortOrder: number, isActive: true, steps }; }
function step(number: number, status: GamePlanTrack['steps'][number]['status'], dueDate: string | null = null) { return { id: id(number + 100), trackId: id(1), title: `Step ${number}`, detail: 'Do this.', whyItMatters: 'It helps.', sortOrder: number, isPlaceholder: false, isActive: true, linkTarget: null, status, dueDate, agentNote: null, checklist: [], resources: [] }; }

test('game plan progress excludes skipped steps and calculates checklist fractions', () => {
  const first = step(1, 'done'); const second = { ...step(2, 'in_progress'), checklist: [{ id: id(21), label: 'Required complete', isRequired: true, isActive: true, completed: true }, { id: id(22), label: 'Required open', isRequired: true, isActive: true, completed: false }] };
  const third = step(3, 'skipped'); const item = track(1, [first, second, third]);
  assert.equal(stepChecklistFraction(first), 1); assert.equal(stepChecklistFraction(second), 0.5);
  assert.deepEqual(trackProgress(item), { completed: 1, total: 2, percent: 50 }); assert.deepEqual(overallProgress([item]), { completed: 1, total: 2, percent: 50 });
});

test('next action favors the focus track and then uses due dates', () => {
  const one = track(1, [step(1, 'not_started', '2026-12-12'), step(2, 'not_started', '2026-12-10')]); const two = track(2, [step(3, 'not_started', '2026-12-09')]);
  assert.equal(nextAction([one, two], null)?.stepTitle, 'Step 2'); assert.equal(nextAction([one, two], two.id)?.stepTitle, 'Step 3');
});

test('overdue uses Los Angeles calendar day and ignores done and skipped', () => {
  const now = new Date('2026-12-09T01:30:00.000Z');
  assert.equal(isOverdue(step(1, 'in_progress', '2026-12-07'), now), true);
  assert.equal(isOverdue(step(2, 'done', '2026-12-07'), now), false);
  assert.equal(isOverdue(step(3, 'skipped', '2026-12-07'), now), false);
});

test('validators require safe UUID, status, and real dates', () => {
  assert.equal(isUuid(id(1)), true); assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isGamePlanStatus('done'), true); assert.equal(isGamePlanStatus('complete'), false);
  assert.equal(isRealDate('2026-02-28'), true); assert.equal(isRealDate('2026-02-30'), false);
  assert.equal(isSafeGamePlanText('Review official resources.', 500), true); assert.equal(isSafeGamePlanText('123-45-6789', 500), false); assert.equal(isSafeGamePlanText(`No${String.fromCharCode(8212)}dash`, 500), false); assert.equal(isSafeGamePlanText('x'.repeat(501), 500), false);
});

test('safe text mirror rejects the existing sensitive examples and dash characters', () => {
  for (const value of ['123-45-6789', 'routing number 021000021', 'my password is secret', 'my full credit report', 'my exact balance is $100']) {
    assert.equal(containsSensitiveFinancialDetail(value), true, value); assert.equal(textIsSafeForGamePlan(value), false, value);
  }
  assert.equal(textIsSafeForGamePlan(`Official resources ${String.fromCharCode(8211)} review`), false);
  assert.equal(textIsSafeForGamePlan('Review official guidance this week.'), true);
});

test('feature flag requires exactly true', () => {
  assert.equal(buildThePersonEnabled({ BUILD_THE_PERSON_ENABLED: 'true' }), true);
  assert.equal(buildThePersonEnabled({ BUILD_THE_PERSON_ENABLED: 'TRUE' }), false);
  assert.equal(buildThePersonEnabled({}), false);
});

test('new game plan files keep copy free of restricted dash and promise language', () => {
  const files = [
    'src/lib/financial-success/game-plan.ts', 'src/lib/financial-success/game-plan-flag.ts',
    'src/app/api/financial-success/game-plan/route.ts', 'src/app/api/financial-success/game-plan/step/route.ts', 'src/app/api/financial-success/game-plan/checklist/route.ts', 'src/app/api/financial-success/game-plan/plan/route.ts',
    'src/components/financial-success/game-plan/GamePlanDashboard.tsx', 'src/components/financial-success/game-plan/TrackCard.tsx', 'src/components/financial-success/game-plan/TrackDetail.tsx', 'src/components/financial-success/game-plan/StepRow.tsx', 'src/components/financial-success/game-plan/Disclosures.tsx',
    'supabase/migrations/202612082000_build_the_person.sql', 'supabase/migrations/202612082001_build_the_person_seed.sql',
  ];
  const banned = ['fix your ' + 'credit', 'guaran' + 'teed', 'raise your ' + 'score', 'remove neg' + 'ative'];
  for (const file of files) { const content = readFileSync(resolve(process.cwd(), file), 'utf8').toLowerCase(); assert.equal(content.includes(String.fromCharCode(8211)), false, file); assert.equal(content.includes(String.fromCharCode(8212)), false, file); for (const phrase of banned) assert.equal(content.includes(phrase), false, `${file}: ${phrase}`); }
});

test('every seeded string passes the same safety check the database enforces', () => {
  const seed = readFileSync(resolve(process.cwd(), 'supabase/migrations/202612082001_build_the_person_seed.sql'), 'utf8');
  const strings = [...seed.matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1].replace(/''/g, "'"));
  assert.ok(strings.length > 50);
  for (const value of strings) assert.equal(textIsSafeForGamePlan(value), true, value);
});
