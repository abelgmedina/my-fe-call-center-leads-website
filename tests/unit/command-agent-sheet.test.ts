import assert from 'node:assert/strict';
import test from 'node:test';
import { googleSheetEmbedUrl, normalizeGoogleSheetUrl } from '../../src/lib/command-crm/agent-sheet';

test('normalizes supported docs.google.com spreadsheet URLs', () => {
  assert.equal(normalizeGoogleSheetUrl(' https://docs.google.com/spreadsheets/d/abc_123-XYZ/edit?usp=sharing#gid=0 '), 'https://docs.google.com/spreadsheets/d/abc_123-XYZ/edit?usp=sharing');
  assert.equal(normalizeGoogleSheetUrl('https://docs.google.com/spreadsheets/u/0/d/abc123/edit?rm=minimal'), 'https://docs.google.com/spreadsheets/u/0/d/abc123/edit?rm=minimal');
  assert.equal(googleSheetEmbedUrl('https://docs.google.com/spreadsheets/d/abc123/edit?usp=sharing'), 'https://docs.google.com/spreadsheets/d/abc123/edit?usp=sharing&rm=minimal');
});

test('rejects non-Sheets, unsafe, credentialed, and malformed URLs', () => {
  for (const value of [
    'http://docs.google.com/spreadsheets/d/abc123/edit',
    'https://spreadsheets.google.com/d/abc123/edit',
    'https://google.com/spreadsheets/d/abc123/edit',
    'https://docs.google.com.evil.test/spreadsheets/d/abc123/edit',
    'https://user:pass@docs.google.com/spreadsheets/d/abc123/edit',
    'https://docs.google.com/document/d/abc123/edit',
    'javascript:alert(1)',
    'data:text/html,hello',
    '',
    'https://docs.google.com/spreadsheets/d/',
  ]) assert.equal(normalizeGoogleSheetUrl(value), null, value);
  assert.equal(normalizeGoogleSheetUrl('https://docs.google.com/spreadsheets/d/' + 'a'.repeat(2049)), null);
});
