import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';

const port = 36_000 + Math.floor(Math.random() * 1_000);
const baseUrl = `http://127.0.0.1:${port}`;
let dataDir = '';
let server: ChildProcess | undefined;
let qaCookie = '';

async function waitForHealth() {
  let lastError: unknown;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError || new Error('Timed out waiting for local preview health endpoint.');
}

async function page(pathname: string) {
  return fetch(`${baseUrl}${pathname}`, { headers: { cookie: qaCookie }, redirect: 'manual' });
}

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'upline-command-preview-'));
  const nextBin = join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
  server = spawn(process.execPath, [nextBin, 'start', '-p', String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      VERCEL_ENV: 'preview',
      UPLINE_PREVIEW_DEMO: 'true',
      UPLINE_DATA_DIR: dataDir,
      AUTH_SECRET: 'local-preview-test-only-secret',
      AGENTS_CONFIG_JSON: JSON.stringify([
        { id: 'qa-preview', name: 'Preview QA', lang: 'en', username: 'preview-qa@example.test', password: 'not-a-real-password', role: 'internal' },
      ]),
      OWNER_LOGIN_EMAIL: '',
      OWNER_LOGIN_ENFORCED: '',
      GITHUB_DATA_TOKEN: '',
      GITHUB_DATA_REPO: '',
      GITHUB_DATA_PATH: '',
      GOOGLE_SERVICE_ACCOUNT_EMAIL: '',
      GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: '',
      UPLINE_SHEETS_SPREADSHEET_ID: '',
      UPLINE_FB_LEADS_SHEET_ID: '',
      TWILIO_ACCOUNT_SID: '',
      TWILIO_AUTH_TOKEN: '',
      PUBLIC_BASE_URL: '',
    },
    stdio: 'ignore',
  });
  await waitForHealth();

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'preview-qa@example.test', password: 'not-a-real-password' }),
  });
  assert.equal(login.status, 200);
  qaCookie = login.headers.get('set-cookie')?.split(';', 1)[0] || '';
  assert.match(qaCookie, /^oc_agent=/);
});

after(async () => {
  server?.kill('SIGTERM');
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

test('the dashboard remains authenticated and loads fictional Preview data', async () => {
  const anonymous = await fetch(`${baseUrl}/dashboard`, { redirect: 'manual' });
  assert.equal(anonymous.status, 307);
  assert.equal(anonymous.headers.get('location'), '/agent/login?returnTo=%2Fdashboard');

  const response = await page('/dashboard');
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /Upline Agent/);
  assert.match(body, /Command Center/);
  assert.match(body, /PREVIEW DEMO DATA.*FICTIONAL/);
  assert.match(body, /Preview QA/);
  assert.match(body, /Month AP leaders/);
  assert.match(body, /Latest team direction/);
  const sidebar = body.slice(body.indexOf('<aside'), body.indexOf('</aside>'));
  assert.doesNotMatch(sidebar, /Leaderboard/);
  assert.doesNotMatch(sidebar, /Announcements/);
  assert.match(sidebar, /Agent Portal/);
});

test('every direct Command Center route renders in the isolated Preview workspace', async () => {
  const routes = new Map([
    ['/quoter', 'Smart Quoter'],
    ['/recruiting', 'Recruiting'],
    ['/leads', 'Leads'],
    ['/messaging', 'Messaging'],
    ['/dialer', 'Dialer'],
    ['/power-dialer', 'Power Dialer'],
    ['/ai-power-dialer', 'AI Power Dialer'],
    ['/messaging-setup', 'Messaging Setup'],
    ['/leaderboard', 'Leaderboard'],
    ['/announcements', 'Announcements'],
    ['/resources', 'Resources'],
    ['/agent-portal', 'Agent Portal'],
    ['/inbound-calls', 'Inbound Calls'],
    ['/ai', 'AI Upline'],
    ['/log-a-sale', 'Log a Sale'],
    ['/book-of-business', 'Book of Business'],
    ['/agency-control', 'Agency Control'],
    ['/agent-approvals', 'Agent Approvals'],
    ['/agents', 'Agents'],
    ['/lead-catalog', 'Lead Catalog'],
    ['/call-queue', 'Call Queue'],
    ['/system-health', 'System Health'],
    ['/settings', 'Settings'],
  ]);

  for (const [pathname, title] of routes) {
    const response = await page(pathname);
    assert.equal(response.status, 200, pathname);
    const body = await response.text();
    assert.match(body, new RegExp(title), pathname);
    assert.match(body, /PREVIEW DEMO DATA.*FICTIONAL/, pathname);
  }
});

test('legacy Ops routes use the unified Preview shell only when the demo gate is enabled', async () => {
  const redirects = new Map([
    ['/ops', '/agency-control'],
    ['/ops/pipeline', '/leads'],
    ['/ops/call-queue', '/call-queue'],
    ['/ops/dialer', '/power-dialer'],
    ['/ops/calls', '/inbound-calls'],
    ['/ops/agents', '/agents'],
    ['/ops/agent-approvals', '/agent-approvals'],
    ['/ops/lead-purchase', '/lead-catalog'],
    ['/ops/admin', '/system-health'],
    ['/agent', '/inbound-calls'],
  ]);

  for (const [pathname, destination] of redirects) {
    const response = await fetch(`${baseUrl}${pathname}`, { redirect: 'manual' });
    assert.equal(response.status, 307, pathname);
    assert.equal(response.headers.get('location'), destination, pathname);
  }
});

test('simulated dialer, AI queue, import and dial-list APIs refuse anonymous callers and never dial', async () => {
  const calls: Array<[string, string, unknown]> = [
    ['GET', '/api/command/dialer/simulated?mode=power3', null],
    ['POST', '/api/command/dialer/simulated', { action: 'start', mode: 'power3', listId: '00000000-0000-4000-8000-000000000000' }],
    ['POST', '/api/command/ai-dialer/simulated', { listId: '00000000-0000-4000-8000-000000000000', transferPhone: '+12025550199' }],
    ['POST', '/api/command/import/csv/commit', { csv: 'Name,Phone\nA,2025550101\n', filename: 'x.csv' }],
    ['POST', '/api/command/dial-lists', { name: 'x', mode: 'power3', contactIds: ['00000000-0000-4000-8000-000000000000'] }],
    ['POST', '/api/command/import/sheet-tab', { url: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', tab: 'Leads' }],
    ['GET', '/api/command/dialer/screen-pop?phone=%2B12025550101', null],
    ['POST', '/api/command/dialer/live-disposition', { contactId: '00000000-0000-4000-8000-000000000000', disposition: 'sold' }],
    ['GET', '/api/command/dialer/live', null],
    ['POST', '/api/command/dialer/live', { action: 'start', listId: '00000000-0000-4000-8000-000000000000' }],
    ['POST', '/api/command/dialer/live', { action: 'next', sessionId: '00000000-0000-4000-8000-000000000000' }],
  ];
  for (const [method, pathname, body] of calls) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    assert.ok(response.status >= 400, `${method} ${pathname} returned ${response.status}`);
    const json = (await response.json().catch(() => null)) as { ok?: boolean } | null;
    assert.notEqual(json?.ok, true, `${method} ${pathname}`);
  }
});

test('live Twilio dialing stays off: token and live dialer refuse, unsigned webhooks dial nothing', async () => {
  for (const [method, pathname, body] of [
    ['GET', '/api/twilio/token', null],
    ['GET', '/api/command/dialer/live', null],
    ['POST', '/api/command/dialer/live', { action: 'start', listId: '00000000-0000-4000-8000-000000000000' }],
    ['GET', '/api/command/dialer/parallel', null],
    ['POST', '/api/command/dialer/parallel', { action: 'start', listId: '00000000-0000-4000-8000-000000000000' }],
    ['POST', '/api/command/dialer/parallel', { action: 'fill', sessionId: '00000000-0000-4000-8000-000000000000' }],
    ['GET', '/api/command/dialer/parallel/events?sessionId=00000000-0000-4000-8000-000000000000', null],
  ] as Array<[string, string, unknown]>) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: qaCookie },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    assert.ok([401, 403].includes(response.status), `${method} ${pathname} returned ${response.status}`);
    const text = await response.text();
    assert.doesNotMatch(text, /<Dial|"token"/i, `${pathname} must not return a token or TwiML`);
  }
  for (const pathname of [
    '/api/twilio/voice/browser-outbound', '/api/twilio/voice/command-status', '/api/twilio/voice/fallback', '/api/twilio/voice/inbound',
    '/api/twilio/voice/parallel/answer?batch=0', '/api/twilio/voice/parallel/amd', '/api/twilio/voice/parallel/status',
    '/api/twilio/voice/parallel/optout', '/api/twilio/voice/parallel/conference',
  ]) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: 'client:command_11111111-2222-4333-8444-555555555555', To: '+12025550142', CallSid: 'CA' + '0'.repeat(32), mode: 'parallel', sessionId: '00000000-0000-4000-8000-000000000000', AnsweredBy: 'human', Digits: '9' }),
    });
    assert.ok([400, 403, 503].includes(response.status), `${pathname} returned ${response.status}`);
    assert.doesNotMatch(await response.text(), /<Dial|<Number|<Conference/i, `${pathname} must never return a dial or conference instruction without a valid signature`);
  }
});

test('the Preview power dialer offers the screen-pop rehearsal with fictional leads', async () => {
  const response = await page('/power-dialer');
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /Screen pop rehearsal/);
  assert.match(body, /Fictional leads · no call is placed/);
});
