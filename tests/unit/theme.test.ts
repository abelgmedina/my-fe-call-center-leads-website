import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_THEME, resolveTheme } from '../../src/components/theme';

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
