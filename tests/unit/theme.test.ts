import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_THEME, isLoggedOutEntryPath, resolveTheme } from '../../src/components/theme';

test('stored theme takes precedence over OS preference', () => {
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
});

test('theme follows OS preference when storage is absent', () => {
  assert.equal(resolveTheme(null, true), 'dark');
  assert.equal(resolveTheme(undefined, false), 'light');
});

test('server fallback remains dark', () => {
  assert.equal(DEFAULT_THEME, 'dark');
});

test('logged-out entry paths force the dark launch experience only', () => {
  assert.equal(isLoggedOutEntryPath('/'), true);
  assert.equal(isLoggedOutEntryPath('/agent/login'), true);
  assert.equal(isLoggedOutEntryPath('/agent/signup'), true);
  assert.equal(isLoggedOutEntryPath('/agent/reset'), true);
  assert.equal(isLoggedOutEntryPath('/dashboard'), false);
  assert.equal(isLoggedOutEntryPath('/agent/home'), false);
});
