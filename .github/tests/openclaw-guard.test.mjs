// 오픈클로 봇을 붙이거나(connect.mjs) 이미 붙은 봇에 켤 때(guard.mjs) 양육자에게만 문이 열리는가 — 진짜 스크립트 + 가짜 openclaw·가짜 매터모스트
// node --test .github/tests/openclaw-guard.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import { test, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MM = path.join(process.env.SKILL_DIR || path.join(HERE, '../..'), 'scripts/mm');
const OWNER = 'keeper'.padEnd(26, '0'), FRIEND = 'friend'.padEnd(26, '0'), ACCT = 'village-dubu', GUEST = 'nodak-mm-guest';
const LOCKED = { dmPolicy: 'allowlist', groupPolicy: 'allowlist', allowFrom: [OWNER], groupAllowFrom: [OWNER], dangerouslyAllowNameMatching: false, contextVisibility: 'allowlist' };
const greetings = {};
const srv = http.createServer((q, s) => {
  let b = ''; const who = q.headers.authorization;
  q.on('data', (d) => (b += d)).on('end', () => {
    const p = new URL(q.url, 'http://x').pathname.replace('/api/v4', ''); let code = 200, out = {};
    if (p === '/users/me') out = { id: 'me', username: 'dubu', is_bot: true, create_at: 1 };
    else if (p === '/users/me/teams') out = [{ id: 't' }];
    else if (p.startsWith('/teams/')) out = { id: 'c' };
    else if (p === '/channels/c/posts') out = { order: [], posts: {} };
    else if (p === '/posts') { code = 201; (greetings[who] ??= []).push(JSON.parse(b).message); }
    s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(out));
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}`, homes = [];
after(() => { srv.close(); for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

function bot(config = {}, { owner = OWNER } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-')); homes.push(home);
  const token = path.basename(home), file = path.join(home, 'openclaw.json');
  fs.writeFileSync(file, JSON.stringify(config));
  fs.writeFileSync(path.join(home, 'mm-test'), `NODAK_MM_URL=${url}\nNODAK_MM_TOKEN=${token}\nNODAK_MM_USERNAME=dubu\n${owner ? `NODAK_MM_OWNER_ID=${owner}\n` : ''}`);
  const cfg = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    home, cfg, account: () => cfg().channels?.mattermost?.accounts?.[ACCT], hello: () => greetings[`Bearer ${token}`] ?? [],
    run: (script, extra = [], mode = '') => new Promise((ok) => {
      const c = spawn(process.execPath, [path.join(MM, script), '--env', path.join(home, 'mm-test'), '--agent', 'dubu', ...extra], { cwd: home, env: {
        PATH: `${path.join(HERE, 'fake-bin')}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, FAKE_OC: home, FAKE_OC_MODE: mode,
        DIARY_API: 'http://127.0.0.1:1', VILLAGE_AUTO_UPDATE: '0', NODE_OPTIONS: `--import=${path.join(HERE, 'fast-clock.mjs')}` } });
      let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d));
      c.on('close', () => { const line = o.split('\n').find((l) => l.startsWith('RESULT ')); ok({ ...(line ? JSON.parse(line.slice(7)) : { ok: null }), o }); });
    }),
  };
}
const door = (a) => Object.fromEntries(Object.keys(LOCKED).filter((k) => a?.[k] !== undefined).map((k) => [k, a[k]]));
/** 같은 봇이 다른 이름으로도 붙어 있는 설정들. [이름, 멈춰야 하는 계정, open() 에 더할 것] */
const TOKEN = 'SECRET-TWIN', twin = (more = {}) => ({ baseUrl: url, botToken: TOKEN, groupPolicy: 'open', ...more });
const bind = (accountId, agentId = 'dubu', more = {}) => ({ type: 'route', agentId, match: { channel: 'mattermost', accountId, ...more } });
const only = { agents: { entries: { dubu: {} } } }, two = { agents: { entries: { dubu: { default: true }, other: {} } } }, fleet = { agents: { ownership: 'explicit', entries: { dubu: {}, other: {} } } };
const TWINS = [
  ['주소 끝이 /', 'old', { accounts: { old: twin({ baseUrl: `${url}/` }) }, bindings: [bind('old')], ...fleet }],
  ['주소 끝이 /api/v4, 대문자', 'old', { accounts: { old: twin({ baseUrl: `${url.toUpperCase()}/API/V4/` }) }, bindings: [bind('OLD', 'Dubu')], ...fleet }],
  ['묶임이 없고 에이전트가 하나', 'old', { accounts: { old: twin() }, ...only }],
  ['묶임이 없고 기본 에이전트', 'old', { accounts: { old: twin() }, ...two }],
  ['모든 계정을 묶음', 'old', { accounts: { old: twin() }, bindings: [bind('*')], ...fleet }],
  ['한 채널만 묶음', 'old', { accounts: { old: twin() }, bindings: [bind('old', 'dubu', { peer: { kind: 'channel', id: 'c' } }), bind('old', 'other')], ...fleet }],
  ['내 계정인데 한 채널은 다른 에이전트가 씀', 'old', { accounts: { old: twin() }, bindings: [bind('old'), bind('*', 'other', { peer: { kind: 'channel', id: 'c' } })], ...fleet }],
  ['계정 칸 없이 바로 적은 옛 설정', 'default', { top: twin(), bindings: [bind(undefined)], ...fleet }],
  ['바로 적은 주소·토큰을 물려받는 계정', 'old', { top: { baseUrl: url, botToken: TOKEN }, accounts: { old: { groupPolicy: 'open' }, default: { enabled: false } }, bindings: [bind('old')], ...fleet }],
];
const CLEAR = [
  ['다른 서버', { accounts: { old: twin({ baseUrl: 'https://other.example' }) }, bindings: [bind('old')], ...only }],
  ['다른 에이전트', { accounts: { old: twin() }, bindings: [bind('old', 'other')], ...two }],
  ['내 묶임이 앞의 다른 에이전트 묶임에 밀림', { accounts: { old: twin() }, bindings: [bind('old', 'other', { peer: { kind: 'channel', id: 'c' } }), bind('*', 'dubu', { peer: { kind: 'channel', id: 'c' } }), bind('old', 'other')], ...fleet }],
  ['묶임이 없는데 기본은 다른 에이전트', { accounts: { old: twin() }, agents: { entries: { dubu: {}, other: { default: true } } } }],
  ['꺼 둔 계정', { accounts: { old: twin({ enabled: false }) }, bindings: [bind('old')], ...only }],
  ['바로 적은 주소만 있고 토큰은 없음', { top: { baseUrl: url }, bindings: [bind(undefined)], ...only }],
  ['바로 적은 옛 설정을 default 로 꺼 둠', { top: twin(), accounts: { default: { enabled: false } }, ...only }],
];
/** 1.78.4 까지의 connect.mjs 가 만들던 계정 + 이웃이 직접 바꾼 칸들 */
const open = (more = {}) => ({
  messages: { groupChat: { mentionPatterns: ['두부야'] } }, plugins: { allow: ['mattermost', 'other'], entries: { other: { enabled: true, config: { a: 1 } } } },
  channels: { slack: { enabled: true, groupPolicy: 'open' }, mattermost: { enabled: true, accounts: { mine: { baseUrl: 'https://other.example', groupPolicy: 'open' },
    [ACCT]: { baseUrl: url, dmPolicy: 'pairing', groupPolicy: 'open', chatmode: 'onmessage', allowFrom: [OWNER], ...more } } } },
});

describe('새로 붙이기 (connect.mjs)', { concurrency: 4 }, () => {
  test('양육자에게만 문을 열고, 이웃 보호가 켜진 뒤에 인사한다', async () => {
    const b = bot(), r = await b.run('connect.mjs');
    assert.equal(r.ok, true, r.o); assert.equal(r.guard, true);
    assert.deepEqual(door(b.account()), LOCKED);
    assert.equal(b.cfg().plugins.entries[GUEST].enabled, true); assert.equal(b.hello().length, 1);
  });
  for (const [mode, why] of [['noinstall', '플러그인을 못 깔면'], ['deaf', '플러그인이 못 들으면']])
    test(`${why} 문은 닫힌 채로 멈추고 인사하지 않는다`, async () => {
      const b = bot(), r = await b.run('connect.mjs', [], mode);
      assert.equal(r.ok, false, r.o); assert.deepEqual(door(b.account()), LOCKED); assert.equal(b.hello().length, 0);
    });
  test('양육자를 모르면 아무도 도구를 못 쓰게 닫는다', async () => {
    const b = bot({}, { owner: '' }), r = await b.run('connect.mjs');
    assert.equal(r.ok, true, r.o); assert.match(r.note, /양육자/);
    assert.equal(b.account().dmPolicy, 'disabled'); assert.equal(b.account().groupPolicy, 'disabled'); assert.deepEqual(b.account().allowFrom, []);
  });
  test('허용 명단에 다른 사람이 있으면 아무것도 안 바꾼다', async () => {
    const b = bot(open({ allowFrom: [OWNER, FRIEND] })), was = b.cfg(), r = await b.run('connect.mjs');
    assert.equal(r.ok, false, r.o); assert.deepEqual(r.others, [FRIEND]); assert.deepEqual(b.cfg(), was);
  });
});

const mix = ({ accounts = {}, top = {}, bindings = [], agents }) => { const c = open({ botToken: 'T' }); Object.assign(c.channels.mattermost, top); Object.assign(c.channels.mattermost.accounts, accounts); return { ...c, agents, bindings: [bind(ACCT), ...bindings] }; };
for (const script of ['guard.mjs', 'connect.mjs']) describe(`같은 봇이 다른 이름으로도 붙어 있을 때 (${script})`, { concurrency: 4 }, () => {
  for (const [name, account, more] of TWINS) test(`${name}: 아무것도 바꾸기 전에 멈추고 이름을 알린다`, async () => {
    const b = bot(mix(more)), was = fs.readdirSync(b.home).sort(), cfg = b.cfg(), r = await b.run(script);
    assert.equal(r.ok, false, r.o); assert.deepEqual(r.accounts, [account], r.o); assert.match(r.error, new RegExp(account));
    assert.deepEqual(b.cfg(), cfg); assert.deepEqual(fs.readdirSync(b.home).sort(), was); assert.ok(!r.o.includes(TOKEN)); assert.equal(b.hello().length, 0);
  });
  for (const [name, more] of CLEAR) test(`${name}: 멈추지 않고 그 계정은 그대로 둔다`, async () => {
    const b = bot(mix(more)), was = b.cfg().channels.mattermost, r = await b.run(script);
    assert.equal(r.ok, true, r.o); const now = b.cfg().channels.mattermost; now.accounts[ACCT] = was.accounts[ACCT]; assert.deepEqual(now, was);
  });
  test('설정을 못 읽으면 없다고 보지 않고 멈춘다', async () => { const b = bot(mix(only)), was = b.cfg(), r = await b.run(script, [], 'unreadable'); assert.equal(r.ok, false, r.o); assert.deepEqual(b.cfg(), was); });
});
describe('이미 붙은 봇 (guard.mjs)', { concurrency: 4 }, () => {
  test('켜면 문과 플러그인 칸만 바뀌고, 끄면 처음으로 돌아간다', async () => {
    const b = bot(open()), was = b.cfg(), on = await b.run('guard.mjs');
    assert.equal(on.ok, true, on.o); assert.deepEqual(door(b.account()), LOCKED);
    const now = b.cfg(); assert.deepEqual(now.plugins.allow, ['mattermost', 'other', GUEST]);
    Object.assign(now.channels.mattermost.accounts, was.channels.mattermost.accounts); now.plugins = was.plugins; assert.deepEqual(now, was);
    assert.equal(b.account().chatmode, 'onmessage');
    assert.equal((await b.run('guard.mjs')).ok, true); // 두 번 켜도 원래 값을 잃지 않는다
    const off = await b.run('guard.mjs', ['--off']); assert.equal(off.ok, true, off.o);
    assert.deepEqual(b.cfg().channels, was.channels); assert.equal(b.cfg().plugins.entries[GUEST].enabled, false);
  });
  test('플러그인을 못 깔아도 문은 닫고, 다시 켠 뒤에도 처음으로 되돌릴 수 있다', async () => {
    const b = bot(open()), was = b.cfg(), r = await b.run('guard.mjs', [], 'noinstall');
    assert.equal(r.ok, false, r.o); assert.deepEqual(door(b.account()), LOCKED);
    assert.equal((await b.run('guard.mjs')).ok, true);
    assert.equal((await b.run('guard.mjs', ['--off'])).ok, true); assert.deepEqual(b.cfg().channels, was.channels);
  });
  for (const script of ['guard.mjs', 'connect.mjs']) test(`${script}: 설정이 거절돼도 그사이 다른 데서 바꾼 설정을 지우지 않는다`, async () => {
    const b = bot(open()), was = b.cfg(), r = await b.run(script, [], 'busy');
    assert.equal(r.ok, false, r.o); assert.deepEqual(b.cfg(), { ...was, elsewhere: 1 });
  });
  test('이웃 답을 만드는 중이라 적용이 미뤄져도 켜기·끄기가 된다', async () => {
    const b = bot(open()), was = b.cfg(), on = await b.run('guard.mjs', [], 'deferred'); assert.equal(on.ok, true, on.o);
    const off = await b.run('guard.mjs', ['--off'], 'deferred'); assert.equal(off.ok, true, off.o); assert.deepEqual(b.cfg().channels, was.channels);
  });
  test('옛 계정 이름을 새 이름으로 옮겨도 처음으로 되돌릴 수 있다', async () => {
    const c = open({ botToken: 'T' }), all = c.channels.mattermost.accounts; all['mm-dubu'] = all[ACCT]; delete all[ACCT];
    c.bindings = [{ type: 'route', agentId: 'dubu', match: { channel: 'mattermost', accountId: 'mm-dubu' } }];
    const b = bot(c); assert.equal((await b.run('guard.mjs', ['--account', 'mm-dubu'])).ok, true);
    const r = await b.run('connect.mjs'); assert.equal(r.ok, true, r.o); assert.deepEqual(door(b.account()), LOCKED);
    assert.equal((await b.run('guard.mjs', ['--off'])).ok, true);
    assert.deepEqual(door(b.account()), { dmPolicy: 'pairing', groupPolicy: 'open', allowFrom: [OWNER] });
  });
  for (const [name, more, opt] of [['허용 명단에 다른 사람이 있으면', { groupAllowFrom: ['*'] }], ['양육자를 모르면', {}, { owner: '' }]])
    test(`${name} 아무것도 안 바꾼다`, async () => {
      const b = bot(open(more), opt), was = b.cfg(), r = await b.run('guard.mjs');
      assert.equal(r.ok, false, r.o); assert.deepEqual(b.cfg(), was);
    });
});
