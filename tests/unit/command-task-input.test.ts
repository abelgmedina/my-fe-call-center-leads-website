import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTaskInput } from '../../src/lib/command-crm/task-input';
const leadId='11111111-1111-4111-8111-111111111111';
test('task validation requires scoped IDs, bounded title and an explicit timezone',()=>{
 assert.equal(parseTaskInput({action:'create',leadId,title:'Review',dueAt:'2026-11-30T10:00'}),null);
 assert.equal(parseTaskInput({action:'create',leadId,title:'x'.repeat(161),dueAt:'2026-11-30T10:00Z'}),null);
 assert.deepEqual(parseTaskInput({action:'create',leadId,title:' Review ',dueAt:'2026-11-30T10:00:00-08:00'}),{action:'create',leadId,title:'Review',dueAt:'2026-11-30T18:00:00.000Z'});
 assert.equal(parseTaskInput({action:'complete',leadId,taskId:'other'}),null);
 assert.deepEqual(parseTaskInput({action:'cancel',leadId,taskId:leadId,role:'owner'}),{action:'cancel',leadId,taskId:leadId});
});
