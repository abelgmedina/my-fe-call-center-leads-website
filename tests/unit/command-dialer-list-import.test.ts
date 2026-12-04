import assert from 'node:assert/strict';
import test from 'node:test';
import { ageFromDob, guessCsvMapping, normalizeCsvLead, parseCsv, previewCsv } from '../../src/lib/command-crm/csv-import';
import { parseSheetTabRef, parseSpreadsheetId, publicSheetCsvUrl, sheetTabRange, sheetValuesToCsv, validTabName } from '../../src/lib/command-crm/sheet-source';

// Fictional test leads only (555-01xx numbers, example.test emails).
const INSTANT_FORM_HEADERS = [
  'id', 'created_time', 'full_name', 'phone_number', 'email', 'city', 'state', 'zip_code',
  'what_is_your_date_of_birth?', 'who_would_be_your_beneficiary?', 'how_much_coverage_are_you_looking_for?',
  'do_you_currently_use_tobacco?', 'best_time_to_call',
];
const ROW = ['l:1001', '2026-12-03T09:42:00-08:00', 'Test Lead One', '(555) 010-0101', 'test.one@example.test', 'Sacramento', 'ca', '95814',
  '1958-03-14', 'Jamie Test (spouse)', '$15,000', 'No', 'Mornings'];

test('Instant Form headers auto-map by keyword without reusing a column', () => {
  const m = guessCsvMapping(INSTANT_FORM_HEADERS);
  assert.equal(m.fullName, 2);
  assert.equal(m.phone, 3);
  assert.equal(m.email, 4);
  assert.equal(m.city, 5);
  assert.equal(m.state, 6);
  assert.equal(m.zip, 7);
  assert.equal(m.dob, 8);
  assert.equal(m.beneficiary, 9);
  assert.equal(m.coverage, 10);
  assert.equal(m.leadDate, 1);
  const used = Object.values(m);
  assert.equal(new Set(used).size, used.length);
});

test('a lead keeps city, DOB-derived age, beneficiary, coverage, lead date and unmapped form answers', () => {
  const m = guessCsvMapping(INSTANT_FORM_HEADERS);
  const lead = normalizeCsvLead(ROW, 2, m, INSTANT_FORM_HEADERS);
  assert.equal(lead.phoneE164, '+15550100101');
  assert.equal(lead.firstName, 'Test');
  assert.equal(lead.lastName, 'Lead One');
  assert.equal(lead.profile.city, 'Sacramento');
  assert.equal(lead.profile.state_or_region, 'CA');
  assert.equal(lead.profile.postal_code, '95814');
  assert.equal(lead.profile.date_of_birth, '1958-03-14');
  assert.equal(typeof lead.profile.age, 'number');
  assert.equal(lead.profile.beneficiary_name, 'Jamie Test (spouse)');
  assert.equal(lead.profile.requested_coverage, '$15,000');
  assert.equal(lead.profile.source_timestamp, '2026-12-03T09:42:00-08:00');
  assert.deepEqual(lead.profile.form_answers, {
    id: 'l:1001',
    'do_you_currently_use_tobacco?': 'No',
    best_time_to_call: 'Mornings',
  });
});

test('an explicit age wins over DOB; DOB age math handles birthdays', () => {
  assert.equal(ageFromDob('1958-03-14', new Date('2026-03-13T12:00:00Z')), 67);
  assert.equal(ageFromDob('1958-03-14', new Date('2026-03-14T12:00:00Z')), 68);
  assert.equal(ageFromDob('3/14/1958', new Date('2026-12-04T12:00:00Z')), 68);
  assert.equal(ageFromDob('not a date'), null);
  const lead = normalizeCsvLead(['Test Two', '5550100102', '1958-03-14', '70'], 2, { fullName: 0, phone: 1, dob: 2, age: 3 });
  assert.equal(lead.profile.age, 70);
});

test('dedupe: in-file and existing phones are flagged; mapping is still required for phone', () => {
  const csv = 'Name,Phone\nTest A,555-010-0103\nTest B,(555) 010-0103\nTest C,555 010 0104\n';
  const rows = parseCsv(csv);
  const preview = previewCsv(rows, guessCsvMapping(rows[0]), new Set(['+15550100104']));
  assert.deepEqual(preview.map((r) => r.outcome), ['new', 'duplicate_file', 'duplicate_existing']);
});

test('Google Sheet links and tab names are validated before any read', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  assert.equal(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), id);
  assert.equal(parseSpreadsheetId(id), id);
  assert.equal(parseSpreadsheetId(`http://docs.google.com/spreadsheets/d/${id}/edit`), null);
  assert.equal(parseSpreadsheetId(`https://evil.example/spreadsheets/d/${id}`), null);
  assert.equal(parseSpreadsheetId('https://docs.google.com/document/d/abc/edit'), null);
  assert.equal(validTabName('  Dec Leads  '), 'Dec Leads');
  assert.equal(validTabName(''), null);
  assert.equal(validTabName('x'.repeat(101)), null);
  assert.equal(validTabName('bad\ntab'), null);
  assert.deepEqual(parseSheetTabRef({ url: id, tab: 'FB Leads' }), { spreadsheetId: id, tab: 'FB Leads' });
  assert.equal(parseSheetTabRef({ url: id }), null);
  assert.equal(sheetTabRange("Abel's Leads"), "'Abel''s Leads'!A1:AZ10001");
  assert.equal(publicSheetCsvUrl({ spreadsheetId: id, tab: 'Dec Leads' }), `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=Dec%20Leads`);
});

test('a sheet tab becomes CSV with a Source Tab column and survives the CSV pipeline', () => {
  const { csv, rows } = sheetValuesToCsv([
    ['full_name', 'phone_number', 'notes'],
    ['Test "Quoted" Lead', '555-010-0105', 'Line one, with comma'],
    ['Test Short Row', '555-010-0106'],
  ], 'FB Instant Form');
  assert.equal(rows, 2);
  const parsed = parseCsv(csv);
  assert.deepEqual(parsed[0], ['full_name', 'phone_number', 'notes', 'Source Tab']);
  assert.deepEqual(parsed[1], ['Test "Quoted" Lead', '555-010-0105', 'Line one, with comma', 'FB Instant Form']);
  assert.deepEqual(parsed[2], ['Test Short Row', '555-010-0106', '', 'FB Instant Form']);
  const mapping = guessCsvMapping(parsed[0]);
  assert.equal(mapping.sourceTab, 3);
  const preview = previewCsv(parsed, mapping);
  assert.equal(preview[0].lead?.profile.source_tab, 'FB Instant Form');
  // An existing Source Tab column is kept, not duplicated.
  assert.deepEqual(parseCsv(sheetValuesToCsv([['Name', 'Phone', 'source_tab'], ['T', '5550100107', 'Mine']], 'X').csv)[0], ['Name', 'Phone', 'source_tab']);
  assert.throws(() => sheetValuesToCsv([['Name', 'Phone']], 'Empty'), /SHEET_TAB_EMPTY/);
});
