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
const greetings = {}, lost = new Set(); // lost = 누구인지 서버가 대답하지 않는 토큰
const srv = http.createServer((q, s) => {
  let b = ''; const who = q.headers.authorization;
  q.on('data', (d) => (b += d)).on('end', () => {
    const p = new URL(q.url, 'http://x').pathname.replace('/api/v4', ''); let code = 200, out = {};
    if (p === '/users/me') { out = { id: 'me', username: 'dubu', is_bot: true, create_at: 1 }; if (/OTHER$/.test(who)) out.id = 'other'; if (/DEAD$/.test(who)) code = 401; if (/STUCK$/.test(who) || lost.has(who)) code = 500; }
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

function bot(config = {}, { owner = OWNER, gateway = {}, nameless = false, version = '2026.12.21' } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-')); homes.push(home);
  const token = path.basename(home), file = path.join(home, 'openclaw.json');
  fs.writeFileSync(file, JSON.stringify(config)); if (nameless) lost.add(`Bearer ${token}`);
  fs.writeFileSync(path.join(home, 'mm-test'), `NODAK_MM_URL=${url}\nNODAK_MM_TOKEN=${token}\nNODAK_MM_USERNAME=dubu\n${owner ? `NODAK_MM_OWNER_ID=${owner}\n` : ''}`);
  const cfg = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    home, cfg, account: () => cfg().channels?.mattermost?.accounts?.[ACCT], hello: () => greetings[`Bearer ${token}`] ?? [],
    run: (script, extra = [], mode = '') => new Promise((ok) => {
      const c = spawn(process.execPath, [path.join(MM, script), '--env', path.join(home, 'mm-test'), '--agent', 'dubu', ...extra], { cwd: home, env: {
        PATH: `${path.join(HERE, 'fake-bin')}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, FAKE_OC: home, FAKE_OC_MODE: mode, FAKE_OC_VERSION: version,
        FAKE_OC_GATEWAY_ENV: JSON.stringify(gateway), DIARY_API: 'http://127.0.0.1:1', VILLAGE_AUTO_UPDATE: '0', NODE_OPTIONS: `--import=${path.join(HERE, 'fast-clock.mjs')}` } });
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
  ['같은 봇을 다른 에이전트에 묶음', 'old', { accounts: { old: twin() }, bindings: [bind('old', 'other')], ...fleet }],
  ['같은 봇인데 토큰이 같고 다른 에이전트에 묶음', 'old', { accounts: { old: twin({ botToken: 'T' }) }, bindings: [bind('old', 'other')], ...fleet }],
  ['같은 봇이 묶임 없이 다른 기본 에이전트로 감', 'village', { accounts: { village: twin() }, agents: { entries: { dubu: {}, other: { default: true } } } }],
  ['같은 봇이 다른 주소로 붙어 다른 에이전트에 묶임', 'old', { accounts: { old: twin({ baseUrl: 'http://mm.internal' }) }, bindings: [bind('old', 'other')], ...fleet }],
  ['누구인지 모르는 계정(서버에 못 닿음)', 'old', { accounts: { old: twin({ botToken: 'STUCK' }) }, bindings: [bind('old', 'other')], ...fleet }],
  ['누구인지 모르는 계정(못 쓰는 토큰)', 'old', { accounts: { old: twin({ botToken: 'DEAD' }) }, bindings: [bind('old', 'other')], ...fleet }],
  ['다른 서버에서 누구인지 모르는 계정', 'old', { accounts: { old: twin({ baseUrl: 'https://third.example', botToken: 'STUCK' }) }, bindings: [bind('old', 'other')], ...fleet }],
];
const CLEAR = [
  ['다른 서버', { accounts: { old: twin({ baseUrl: 'https://other.example' }) }, bindings: [bind('old')], ...only }],
  ['다른 에이전트의 다른 봇', { accounts: { old: twin({ botToken: 'OTHER' }) }, bindings: [bind('old', 'other')], ...two }],
  ['내 묶임이 앞의 다른 에이전트 묶임에 밀림', { accounts: { old: twin({ botToken: 'OTHER' }) }, bindings: [bind('old', 'other', { peer: { kind: 'channel', id: 'c' } }), bind('*', 'dubu', { peer: { kind: 'channel', id: 'c' } }), bind('old', 'other')], ...fleet }],
  ['묶임이 없는데 기본은 다른 에이전트', { accounts: { old: twin({ botToken: 'OTHER' }) }, agents: { entries: { dubu: {}, other: { default: true } } } }],
  ['꺼 둔 계정', { accounts: { old: twin({ enabled: false }) }, bindings: [bind('old')], ...only }],
  ['바로 적은 주소만 있고 토큰은 없음', { top: { baseUrl: url }, bindings: [bind(undefined)], ...only }],
  ['바로 적은 옛 설정을 default 로 꺼 둠', { top: twin(), accounts: { default: { enabled: false } }, ...only }],
  ['꺼 둔 같은 봇이 다른 에이전트에 묶임', { accounts: { old: twin({ enabled: false }) }, bindings: [bind('old', 'other')], ...two }],
];
/** 1.78.4 까지의 connect.mjs 가 만들던 계정 + 이웃이 직접 바꾼 칸들 */
const open = (more = {}) => ({
  messages: { groupChat: { mentionPatterns: ['두부야'] } }, plugins: { allow: ['mattermost', 'other'], entries: { other: { enabled: true, config: { a: 1 } } } },
  channels: { slack: { enabled: true, groupPolicy: 'open' }, mattermost: { enabled: true, accounts: { mine: { baseUrl: 'https://other.example', groupPolicy: 'open' },
    [ACCT]: { baseUrl: url, botToken: 'T', dmPolicy: 'pairing', groupPolicy: 'open', chatmode: 'onmessage', allowFrom: [OWNER], ...more } } } },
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
/** 오픈클로가 다르게 읽는 모양들: own = 내 계정 칸, top = channels.mattermost 에 바로 적은 값. 문 말고는 그대로 둔다 */
const shape = (own, { top = {}, key = ACCT, more = {} } = {}) => ({ ...only, bindings: [bind(key)], channels: { mattermost: { enabled: true, ...top, accounts: { ...(own ? { [key]: own } : {}), ...more } } } });
const REF = { source: 'env', provider: 'default', id: 'X' }, same = async (b, r, was) => { assert.equal(r.ok, false, r.o); assert.deepEqual(b.cfg(), was); assert.ok(!fs.existsSync(path.join(b.home, 'installed'))); assert.ok(!r.o.includes(TOKEN)); };
describe('계정을 오픈클로가 읽는 대로 읽는다', { concurrency: 4 }, () => {
  for (const [name, config, key = ACCT, opt, extra = []] of [
    ['주소·토큰을 물려받음', shape({ groupPolicy: 'open' }, { top: { baseUrl: url, botToken: TOKEN }, more: { default: { enabled: false } } })],
    ['주소만 물려받음', shape({ botToken: TOKEN }, { top: { baseUrl: url } })],
    ['가려 둔 토큰', shape({ baseUrl: url, botToken: REF })],
    ['이름의 대소문자가 다름', shape(twin(), { key: 'Village-Dubu' }), 'Village-Dubu'],
    ['이름 끝이 -', shape(twin(), { key: `${ACCT}-` }), `${ACCT}-`, {}, ['--account', `${ACCT}-`]],
  ]) test(`켜기 — ${name}`, async () => {
    const b = bot(config, opt), was = b.cfg(), on = await b.run('guard.mjs', extra); assert.equal(on.ok, true, on.o);
    const now = b.cfg().channels.mattermost; assert.deepEqual(door(now.accounts[key]), LOCKED); assert.deepEqual(Object.keys(now.accounts), Object.keys(was.channels.mattermost.accounts));
    const off = await b.run('guard.mjs', ['--off', ...extra]); assert.equal(off.ok, true, off.o); assert.deepEqual(b.cfg().channels, was.channels);
  });
  for (const [name, config, gateway] of [['게이트웨이에만 있는 환경변수', shape({ groupPolicy: 'open' }, { key: 'default' }), { MATTERMOST_URL: url, MATTERMOST_BOT_TOKEN: TOKEN }], ['계정 칸 없이 바로 적음', shape(null, { key: 'default', top: twin() }), {}], ['계정 칸도 주소도 없이 환경변수만', shape(null, { key: 'default' }), { MATTERMOST_URL: url, MATTERMOST_BOT_TOKEN: TOKEN }]])
    test(`default 계정 켜기 — ${name}`, async () => {
      const b = bot(config, { gateway }), was = b.cfg(), r = await b.run('guard.mjs', ['--account', 'default']); assert.equal(r.ok, true, r.o); assert.deepEqual(door(b.cfg().channels.mattermost.accounts.default), LOCKED);
      assert.equal((await b.run('guard.mjs', ['--off', '--account', 'default'])).ok, true); assert.deepEqual(b.cfg().channels, was.channels);
    });
  for (const [name, config, mode, gateway] of [
    ['주소가 없음', shape({ botToken: TOKEN })], ['토큰이 없음', shape({ baseUrl: url })], ['계정이 꺼짐', shape(twin({ enabled: false }))], ['채널이 꺼짐', shape(twin(), { top: { enabled: false } })],
    ['이름 있는 계정은 환경변수를 안 씀', shape({ groupPolicy: 'open' }), '', { MATTERMOST_URL: url, MATTERMOST_BOT_TOKEN: TOKEN }],
    ['토큰이 죽음', shape(twin({ botToken: 'DEAD' }))], ['같은 이름으로 읽히는 계정이 둘', shape(twin(), { more: { 'Village-Dubu': twin() } })], ['default 로 읽히는 한글 이름', shape(twin(), { top: { baseUrl: url, botToken: TOKEN }, more: { 두부: { enabled: false } } })],
    ['게이트웨이가 꺼짐', shape(twin()), 'down'], ['게이트웨이가 아직 안 읽음', shape(twin()), 'stale'], ['방금 끈 계정을 게이트웨이가 아직 켜진 걸로 앎', shape(twin({ enabled: false })), 'old'], ['방금 바꾼 주소를 게이트웨이가 아직 모름', shape(twin()), 'moved'],
    ['방금 지운 토큰을 게이트웨이가 아직 가진 걸로 앎', shape({ baseUrl: url }), 'old'], ['방금 지운 주소를 게이트웨이가 아직 가진 걸로 앎', shape({ botToken: TOKEN }), 'old'],
    ['오픈클로가 안 읽는 이름', shape(null, { top: { baseUrl: url }, more: { 'village.dubu': twin() } })], ['명단의 다른 사람을 물려받음', shape(twin(), { top: { allowFrom: [OWNER, FRIEND] } })],
  ]) test(`켜기 전에 멈춤 — ${name}`, async () => { const b = bot(config, { gateway }), was = b.cfg(), r = await b.run('guard.mjs', [], mode); await same(b, r, was); assert.ok(r.error, r.o); });
  test('다른 이름으로 붙은 봇: 게이트웨이에만 있는 환경변수로 붙은 default 도 찾는다', async () => {
    const b = bot(shape(twin(), { more: { default: {} } }), { gateway: { MATTERMOST_URL: url, MATTERMOST_BOT_TOKEN: TOKEN } }), was = b.cfg(), r = await b.run('guard.mjs'); await same(b, r, was); assert.deepEqual(r.accounts, ['default']);
  });
  for (const [name, config, ok, mode] of [
    ['남의 봇 (토큰을 물려받음)', shape({ groupPolicy: 'open' }, { top: { baseUrl: url, botToken: 'OTHER' }, more: { default: { enabled: false } } }), false], ['남의 봇 (이름의 대소문자가 다름)', shape(twin({ botToken: 'OTHER' }), { key: 'Village-Dubu' }), false],
    ['꺼 둔 계정', shape(twin({ enabled: false })), false], ['누구인지 확인 못 함', shape(twin({ botToken: 'STUCK' })), false], ['명단의 다른 사람을 물려받음', shape(twin(), { top: { allowFrom: [FRIEND] } }), false],
    ['꺼진 채널을 켜면 같이 켜지는 계정', shape(null, { top: { enabled: false }, more: { old: twin() } }), false], ['게이트웨이가 꺼짐', shape(twin()), false, 'down'],
    ['내 봇', shape(twin()), true], ['이미 죽은 토큰', shape(twin({ botToken: 'DEAD' })), true],
  ]) test(`연결하기(connect.mjs) — ${name}: ${ok ? '덮어쓴다' : '아무것도 바꾸기 전에 멈춘다'}`, async () => { const b = bot(config), was = b.cfg(), r = await b.run('connect.mjs', [], mode); if (ok) assert.equal(r.ok, true, r.o); else await same(b, r, was); });
});
test('연결하기: 이름에 못 쓰는 글자는 오픈클로가 읽는 이름으로 바꿔 적고, 모든 계정(*) 묶음은 안 지운다', async () => {
  const all = bind('*', 'other'), b = bot({ ...two, bindings: [all] }), r = await b.run('connect.mjs', ['--account', 'mm.dubu']); assert.equal(r.ok, true, r.o);
  assert.deepEqual(Object.keys(b.cfg().channels.mattermost.accounts), ['mm-dubu']);
  const c = bot({ ...two, bindings: [all] }), d = await c.run('connect.mjs', ['--account', 'default']); assert.equal(d.ok, true, d.o); assert.deepEqual(c.cfg().bindings, [all, bind('default')]);
});
test('연결하기: 환경변수로만 붙어 있는 남의 default 자리를 덮어쓰지 않는다', async () => {
  const b = bot(shape(null), { gateway: { MATTERMOST_URL: url, MATTERMOST_BOT_TOKEN: 'OTHER' } }), was = b.cfg(), r = await b.run('connect.mjs', ['--account', 'default']); await same(b, r, was);
});
test('연결하기: 꺼진 채널에 바로 적은 default 가 내 자리면 --replace 로 덮어쓴다', async () => {
  const b = bot(shape(null, { top: twin({ enabled: false }) })), r = await b.run('connect.mjs', ['--account', 'default', '--replace']); assert.equal(r.ok, true, r.o);
});
describe('이 에이전트의 옛 계정이 지금 붙이는 봇의 것인지 (connect.mjs)', { concurrency: 4 }, () => {
  const olds = (accounts, bindings = Object.keys(accounts).map((n) => bind(n))) => ({ ...only, bindings, channels: { mattermost: { enabled: true, accounts } } });
  for (const [name, config, account, opt, todo = 'mattermost-guard.md', mode] of [
    ['다른 봇', olds({ 'mm-dubu': twin({ botToken: 'OTHER' }) }), 'mm-dubu'],
    ['묶임 없는 옛 이름 village 가 다른 봇', olds({ village: twin({ botToken: 'OTHER' }) }, []), 'village'],
    ['못 쓰는 토큰이라 모름', olds({ 'mm-dubu': twin({ botToken: 'DEAD' }) }), 'mm-dubu'],
    ['서버에 못 닿아 모름', olds({ 'mm-dubu': twin({ botToken: 'STUCK' }) }), 'mm-dubu'],
    ['내가 누구인지 못 물음', olds({ 'mm-dubu': twin() }), 'mm-dubu', { nameless: true }, '토큰이 맞는지'],
    ['내 옛 계정과 다른 봇이 같이 있음', olds({ village: twin(), 'mm-dubu': twin({ botToken: 'OTHER' }) }), 'mm-dubu'],
    ['다른 봇의 토큰을 물려받음', { ...olds({ 'mm-dubu': { baseUrl: url } }), channels: { mattermost: { enabled: true, botToken: 'OTHER', accounts: { 'mm-dubu': { baseUrl: url } } } } }, 'mm-dubu'],
    ['방금 다른 봇의 토큰으로 바뀐 걸 게이트웨이가 아직 모름', olds({ 'mm-dubu': twin({ botToken: 'OTHER' }) }), 'mm-dubu', {}, undefined, 'old'],
  ]) test(`${name}: 아무것도 바꾸기 전에 멈추고 계정 이름과 할 일을 알린다`, async () => {
    const b = bot(config, opt), was = b.cfg(), files = fs.readdirSync(b.home).sort(), r = await b.run('connect.mjs', [], mode); await same(b, r, was);
    assert.ok(!/OTHER|DEAD|STUCK/.test(r.o), r.o); assert.deepEqual(r.accounts, [account], r.o); assert.ok(r.error.includes(account) && r.error.includes(todo), r.o); assert.deepEqual(fs.readdirSync(b.home).sort(), files); assert.equal(b.hello().length, 0);
  });
  for (const [name, botToken] of [['가려 둔 토큰', REF], ['${...} 로 적은 토큰', '${X}']]) test(`같은 봇의 옛 계정은 ${name}이어도 게이트웨이가 확인하면 옮긴다`, async () => {
    const b = bot(olds({ 'mm-dubu': twin({ botToken }) })), r = await b.run('connect.mjs'); assert.equal(r.ok, true, r.o); assert.deepEqual(Object.keys(b.cfg().channels.mattermost.accounts), [ACCT]);
  });
  for (const [name, fix] of [['그 계정을 끄면', (c) => { c.channels.mattermost.accounts['mm-dubu'].enabled = false; }], ['그 봇의 에이전트로 다시 묶으면', (c) => { c.agents = two.agents; c.bindings = [bind('mm-dubu', 'other')]; }]])
    test(`다른 봇: ${name} 붙고, 그 계정은 그대로 남는다`, async () => {
      const c = olds({ 'mm-dubu': twin({ botToken: 'OTHER' }) }); fix(c); const b = bot(c), was = b.cfg(), r = await b.run('connect.mjs'); assert.equal(r.ok, true, r.o);
      assert.deepEqual(b.cfg().channels.mattermost.accounts['mm-dubu'], was.channels.mattermost.accounts['mm-dubu']); assert.deepEqual(b.cfg().bindings, [...was.bindings, bind(ACCT)]);
    });
});
test('끄기: 지금 설정을 못 읽으면 아무것도 안 바꾼다', async () => {
  const b = bot(shape(null, { key: 'default', top: twin() })); assert.equal((await b.run('guard.mjs', ['--account', 'default'])).ok, true);
  const was = b.cfg(), r = await b.run('guard.mjs', ['--off', '--account', 'default'], 'unreadable'); assert.equal(r.ok, false, r.o); assert.deepEqual(b.cfg(), was);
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
  test('다른 에이전트의 다른 봇이 있어도 내 옛 이름은 새 이름으로 옮기고, 그 계정은 그대로 둔다', async () => {
    const other = twin({ botToken: 'OTHER' }), b = bot({ ...two, bindings: [bind('mm-dubu'), bind('theirs', 'other')], channels: { mattermost: { enabled: true, accounts: { 'mm-dubu': twin(), theirs: other } } } }), r = await b.run('connect.mjs');
    assert.equal(r.ok, true, r.o); assert.deepEqual(b.cfg().channels.mattermost.accounts.theirs, other); assert.deepEqual(Object.keys(b.cfg().channels.mattermost.accounts).sort(), ['theirs', ACCT]);
    assert.deepEqual(b.cfg().bindings.map((x) => x.match.accountId).sort(), ['theirs', ACCT]);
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

/** 「저장됨」과 「돌고 있는 게이트웨이에 적용됨」은 다르다 — 적용을 확인했을 때만 닫혔다고 말한다 */
describe('돌고 있는 게이트웨이에 적용됐는지', { concurrency: 4 }, () => {
  const SHUT = /닫아 뒀|닫혀 있|이어 놨|답하지 않아|문 닫음/, OPEN = /아직 열려 있을 수 있어/;
  const unsure = (b, r) => { assert.equal(r.ok, false, r.o); assert.equal(r.guard, false, r.o); assert.match(r.error, OPEN); assert.match(r.error, /openclaw gateway restart/); assert.match(r.error, /다른 봇도 잠깐 끊/); assert.match(r.error, /이웃 보호 확인해줘/); assert.doesNotMatch(r.o, SHUT); assert.ok(!fs.existsSync(path.join(b.home, 'restarted')), '스스로 다시 띄우면 안 된다'); };
  const restart = (b) => { fs.copyFileSync(path.join(b.home, 'openclaw.json'), path.join(b.home, 'running.json')); };
  for (const script of ['guard.mjs', 'connect.mjs']) for (const [mode, why] of [['held', '저장만 되고 적용이 안 되면'], ['halfway', '채널이 아직 옛 문으로 돌면'], ['mute', '적용됐는지 못 읽으면']])
    test(`${script}: ${why} 열려 있을 수 있다고 말한다`, async () => {
      const b = bot(open()), r = await b.run(script, [], mode); assert.deepEqual(door(b.account()), LOCKED); unsure(b, r); assert.equal(b.hello().length, 0);
    });
  for (const mode of ['held', 'halfway', 'mute']) test(`이미 켜진 봇의 문이 다시 열린 뒤 켜기 (${mode})`, async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).ok, true);
    const c = b.cfg(); c.channels.mattermost.accounts[ACCT].groupPolicy = 'open'; fs.writeFileSync(path.join(b.home, 'openclaw.json'), JSON.stringify(c)); restart(b);
    unsure(b, await b.run('guard.mjs', [], mode));
  });
  test('이미 켜진 봇은 다시 켜도, 확인해도 켜짐이다. 확인은 아무것도 안 바꾼다', async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).ok, true); assert.equal((await b.run('guard.mjs')).guard, true);
    const was = fs.readdirSync(b.home).sort(), cfg = b.cfg(), r = await b.run('guard.mjs', ['--check']); assert.equal(r.ok, true, r.o); assert.equal(r.guard, true);
    assert.deepEqual(b.cfg(), cfg); assert.deepEqual(fs.readdirSync(b.home).sort(), was);
  });
  test('적용이 안 됐다가 다시 띄운 뒤 확인하면 켜짐이다', async () => {
    const b = bot(open()); unsure(b, await b.run('guard.mjs', [], 'held')); unsure(b, await b.run('guard.mjs', ['--check'], 'held'));
    restart(b); const r = await b.run('guard.mjs', ['--check']); assert.equal(r.ok, true, r.o); assert.equal(r.guard, true);
  });
  for (const mode of ['held', 'halfway', 'mute', 'down']) test(`확인: ${mode} 이면 켜짐이라고 하지 않는다`, async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).ok, true);
    if (mode === 'held') { const c = b.cfg(); c.channels.mattermost.accounts[ACCT].groupPolicy = 'open'; fs.writeFileSync(path.join(b.home, 'running.json'), JSON.stringify(c)); }
    unsure(b, await b.run('guard.mjs', ['--check'], mode));
  });
  test('플러그인이 이웃 답을 만드는 중이라 못 바꿔도 문은 먼저 닫는다', async () => {
    const b = bot(open()), r = await b.run('guard.mjs', [], 'retained'), now = JSON.parse(fs.readFileSync(path.join(b.home, 'running.json'), 'utf8'));
    assert.deepEqual(door(now.channels.mattermost.accounts[ACCT]), LOCKED); assert.equal(r.ok, false, r.o); assert.match(r.error, /닫혀 있/); assert.doesNotMatch(r.error, OPEN);
    restart(b); assert.equal((await b.run('guard.mjs', ['--check'])).guard, true); assert.equal((await b.run('guard.mjs', ['--off'])).ok, true); assert.deepEqual(door(b.account()), { dmPolicy: 'pairing', groupPolicy: 'open', allowFrom: [OWNER] });
  });
  test('설정을 넣는 명령이 다른 일을 기다리다 시간이 넘어도 열려 있을 수 있다고 말한다', async () => {
    const b = bot(open()), r = await b.run('guard.mjs', [], 'stuck'); assert.deepEqual(door(b.account()), LOCKED); unsure(b, r);
  });
  test('확인: 켠 적 없는 봇은 꺼져 있다고 하고, 닫혔다고 하지 않는다', async () => {
    const b = bot(open()), r = await b.run('guard.mjs', ['--check']); assert.equal(r.ok, false, r.o); assert.match(r.error, /안 켜져/); assert.match(r.error, /이웃 보호 켜줘/); assert.doesNotMatch(r.o, SHUT);
  });
  for (const mode of ['noinstall', 'deaf']) test(`문이 막힌 걸 확인했고 이웃 대화만 안 되면 막혔다고 말한다 (${mode})`, async () => {
    const b = bot(open()), r = await b.run('guard.mjs', [], mode); assert.equal(r.ok, false, r.o); assert.match(r.error, /닫혀 있/); assert.doesNotMatch(r.error, OPEN);
    const c = await b.run('guard.mjs', ['--check'], mode); assert.equal(c.ok, false, c.o); assert.match(c.error, /닫혀 있/);
  });
  test('확인: 양육자 아닌 사람에게만 열린 문은 켜짐이 아니다', async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).ok, true);
    const c = b.cfg(); Object.assign(c.channels.mattermost.accounts[ACCT], { allowFrom: [FRIEND], groupAllowFrom: [FRIEND] }); fs.writeFileSync(path.join(b.home, 'openclaw.json'), JSON.stringify(c)); restart(b);
    const r = await b.run('guard.mjs', ['--check']); assert.equal(r.ok, false, r.o); assert.equal(r.guard, false); assert.match(r.error, /양육자로 확인되지 않은 사람/); assert.doesNotMatch(r.o, SHUT);
  });
  for (const script of ['guard.mjs', 'connect.mjs']) test(`${script}: 플러그인이 문이 열려 있다고 하면 닫혔다고 하지 않는다`, async () => {
    const b = bot(open()); unsure(b, await b.run(script, [], 'ajar'));
  });
  test('connect.mjs: 설정을 넣은 뒤 연결이 안 보여도 열려 있을 수 있다고 말한다', async () => {
    const b = bot(open()), r = await b.run('connect.mjs', [], 'offline'); assert.equal(r.ok, false, r.o); assert.match(r.error, /연결이 안 보여/); assert.match(r.error, OPEN); assert.match(r.error, /이웃 보호 확인해줘/); assert.doesNotMatch(r.o, SHUT);
  });
  test('한 게이트웨이에 봇이 여럿: 내 계정만 보고, 다른 봇이 열려 있어도 그대로 둔다', async () => {
    const c = open(); c.agents = fleet.agents; c.bindings = [bind(ACCT)]; for (let i = 0; i < 10; i++) { c.channels.mattermost.accounts[`village-b${i}`] = twin({ botToken: 'OTHER' }); c.bindings.push(bind(`village-b${i}`, 'other')); } c.channels.mattermost.accounts[ACCT].botToken = 'T';
    const b = bot(c); unsure(b, await b.run('guard.mjs', [], 'held')); restart(b); assert.equal((await b.run('guard.mjs', ['--check'])).guard, true);
    const x = b.cfg().channels.mattermost.accounts; for (let i = 0; i < 10; i++) assert.equal(x[`village-b${i}`].groupPolicy, 'open');
  });
});

describe('이웃 보호를 못 켜는 옛 오픈클로', { concurrency: 4 }, () => {
  const files = (b) => fs.readdirSync(b.home).filter((f) => f !== 'nodak-mm-guard.log').sort();
  for (const script of ['guard.mjs', 'connect.mjs']) for (const version of ['2026.9.4', '2026.8.30', '2026.9.6-beta.1', ''])
    test(`${script}: ${version || '버전을 못 읽으면'} 설정 파일을 한 글자도 안 바꾸고 이유를 말한다`, async () => {
      const b = bot(open(), { version }), file = path.join(b.home, 'openclaw.json'), was = fs.readFileSync(file), had = files(b);
      const r = await b.run(script); assert.equal(r.ok, false, r.o); assert.equal(r.guard, false, r.o);
      assert.deepEqual(fs.readFileSync(file), was); assert.deepEqual(files(b), had); assert.equal(b.hello().length, 0);
      assert.match(r.error, /아무것도 안 바꿨어/); assert.match(r.error, /아직 열려 있을 수 있어/); assert.match(r.error, /2026\.9\.6/); if (version) assert.ok(r.error.includes(version), r.error);
      assert.doesNotMatch(r.o, /닫혀 있|닫아 뒀|문 닫음/);
    });
  for (const version of ['2026.9.6', '2026.9.37', '2026.10.1', '2027.1.1']) test(`${version} 에서는 켠다`, async () => { const r = await bot(open(), { version }).run('guard.mjs'); assert.equal(r.guard, true, r.o); });
  test('확인: 이미 저장된 설정이 있어도 옛 오픈클로면 켜짐이라고 하지 않고 버전을 말한다', async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).guard, true); const o = bot(b.cfg(), { version: '2026.9.4' }), r = await o.run('guard.mjs', ['--check']);
    assert.equal(r.ok, false, r.o); assert.match(r.error, /2026\.9\.4/); assert.match(r.error, /2026\.9\.6/);
  });
  test('옛 오픈클로에 이미 저장된 설정은 끄기로 되돌린다', async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).guard, true); const o = bot(b.cfg(), { version: '2026.9.4' });
    assert.equal((await o.run('guard.mjs', ['--off'])).ok, true); assert.deepEqual(door(o.account()), { dmPolicy: 'pairing', groupPolicy: 'open', allowFrom: [OWNER] });
  });
});

describe('켜다가 끊긴 뒤에도 켜기 전 문으로 되돌린다', { concurrency: 4 }, () => {
  const WAS = { dmPolicy: 'pairing', groupPolicy: 'open', allowFrom: [OWNER] };
  const saved = (b) => b.cfg().plugins?.entries?.[GUEST]?.config?.accounts?.[ACCT];
  const edit = (b, f) => { const c = b.cfg(); f(c); for (const n of ['openclaw.json', 'running.json']) fs.writeFileSync(path.join(b.home, n), JSON.stringify(c)); };
  const cut = async (b, mode, extra = []) => assert.equal((await b.run('guard.mjs', extra, mode)).ok, null, '끊긴 실행에는 RESULT 가 없다');
  const off = async (b, want = WAS) => { const r = await b.run('guard.mjs', ['--off']); assert.equal(r.ok, true, r.o); assert.deepEqual(door(b.account()), want); assert.deepEqual(r.restored, want); };
  const noOff = async (b) => { const was = b.cfg(), r = await b.run('guard.mjs', ['--off']); assert.equal(r.ok, false, r.o); assert.equal(r.restored, undefined); assert.match(r.error, /안 되돌렸어/); assert.match(r.error, /잠긴 그대로/); assert.deepEqual(b.cfg(), was); };
  for (const mode of ['cut-after', 'cut-install']) for (const again of ['guard.mjs', 'connect.mjs']) test(`${mode} → ${again} 로 다시 켜기 → 끄기`, async () => {
    const b = bot(open()); await cut(b, mode); assert.deepEqual(door(b.account()), LOCKED);
    assert.equal((await b.run(again)).guard, true); assert.deepEqual(saved(b), { before: WAS }); await off(b);
  });
  test('여러 번 끊기고 여러 번 켜도 처음 값으로 되돌린다', async () => {
    const b = bot(open()); for (const m of ['cut-before', 'cut-after', 'cut-after', 'cut-install']) await cut(b, m);
    for (let i = 0; i < 2; i++) assert.equal((await b.run('guard.mjs')).guard, true); await off(b);
  });
  test('끊긴 뒤 바로 끄기: 플러그인 칸을 만들지 않고 문만 되돌린다', async () => { const b = bot(open()), was = b.cfg().plugins; await cut(b, 'cut-after'); await off(b); assert.deepEqual(b.cfg().plugins, was); });
  test('계정 칸 없이 바로 적은 설정도 끊긴 뒤 원래 모양으로 되돌린다', async () => {
    const b = bot({ channels: { mattermost: { baseUrl: url, botToken: 'T', groupPolicy: 'open', accounts: {} } } }), was = b.cfg().channels, me = ['--account', 'default'];
    await cut(b, 'cut-after', me); assert.equal((await b.run('guard.mjs', me)).guard, true); assert.equal((await b.run('guard.mjs', ['--off', ...me])).ok, true); assert.deepEqual(b.cfg().channels, was);
  });
  test('문을 닫기 전에 끊기면 켜졌다고 하지 않고, 그 뒤 바뀐 문을 켜기 전 값으로 삼는다', async () => {
    const b = bot(open()); await cut(b, 'cut-before'); assert.deepEqual(door(b.account()), WAS);
    const r = await b.run('guard.mjs', ['--check']); assert.equal(r.ok, false, r.o); assert.equal(r.guard, false); assert.match(r.error, /안 켜져/);
    edit(b, (c) => { c.channels.mattermost.accounts[ACCT].groupPolicy = 'disabled'; }); assert.equal((await b.run('guard.mjs')).guard, true); await off(b, { ...WAS, groupPolicy: 'disabled' });
  });
  test('끄고 나서 문을 바꾸고 다시 켜면 옛 기록이 아니라 바뀐 문으로 되돌린다', async () => {
    const b = bot(open()); await cut(b, 'cut-after'); await off(b); assert.deepEqual(fs.readdirSync(b.home).filter((f) => /door/.test(f)), []);
    edit(b, (c) => { c.channels.mattermost.accounts[ACCT].dmPolicy = 'open'; }); assert.equal((await b.run('guard.mjs')).guard, true); await off(b, { ...WAS, dmPolicy: 'open' });
  });
  const locked = (before) => { const c = open(); Object.assign(c.channels.mattermost.accounts[ACCT], LOCKED); if (before) c.plugins = { entries: { [GUEST]: { enabled: true, config: { accounts: { [ACCT]: { before } } } } } }; return c; };
  test('1.81.0 이 남긴 원래 값을 이어받는다', async () => { for (const on of [false, true]) { const b = bot(locked(WAS)); if (on) assert.equal((await b.run('guard.mjs')).guard, true); await off(b); } });
  for (const [name, before] of [['기록이 없음', undefined], ['기록이 잠긴 값임', LOCKED]]) for (const script of ['guard.mjs', 'connect.mjs']) test(`이미 잠긴 문 (${name}), ${script}: 켜지지만 원래 값을 지어내지 않고, 끄기는 안 되돌렸다고 한다`, async () => {
    const b = bot(locked(before)); await noOff(b); assert.equal((await b.run(script)).guard, true); if (!before) assert.deepEqual(saved(b), {}); await noOff(b);
  });
  test('한 게이트웨이에 봇이 여럿: 끊긴 봇마다 자기 문으로 되돌린다', async () => {
    const c = open(), kong = ['--agent', 'kong'], x = 'village-kong'; c.agents = { ownership: 'explicit', entries: { dubu: {}, kong: {} } }; c.channels.mattermost.accounts[ACCT].botToken = 'T';
    c.channels.mattermost.accounts[x] = { baseUrl: url, botToken: 'OTHER', dmPolicy: 'open', groupPolicy: 'open', allowFrom: [OWNER] }; c.bindings = [bind(ACCT), bind(x, 'kong')];
    const b = bot(c), was = b.cfg().channels; await cut(b, 'cut-after'); await cut(b, 'cut-after', kong);
    assert.equal((await b.run('guard.mjs', kong)).guard, true); assert.equal((await b.run('guard.mjs')).guard, true);
    assert.equal((await b.run('guard.mjs', ['--off'])).ok, true); assert.deepEqual(door(b.cfg().channels.mattermost.accounts[x]), LOCKED);
    assert.equal((await b.run('guard.mjs', ['--off', ...kong])).ok, true); assert.deepEqual(b.cfg().channels, was);
  });
  const SHUT = { dmPolicy: 'disabled', groupPolicy: 'disabled', dangerouslyAllowNameMatching: false, contextVisibility: 'allowlist' };
  const put = (b, v) => edit(b, (c) => { const a = c.channels.mattermost.accounts[ACCT]; for (const k of Object.keys(LOCKED)) delete a[k]; Object.assign(a, v); });
  test('양육자가 직접 닫아 둔 문은 우리가 잠근 문과 구별해 그대로 되돌린다', async () => {
    const b = bot(open()); await cut(b, 'cut-before'); put(b, SHUT); await cut(b, 'cut-after'); await off(b, SHUT);
  });
  test('기록에 남은 잠긴 값이 새 원래 값에 섞이지 않는다', async () => {
    const b = bot(locked(LOCKED)); put(b, WAS); await cut(b, 'cut-after'); assert.equal((await b.run('guard.mjs')).guard, true); assert.deepEqual(saved(b), { before: WAS }); await off(b);
  });
  test('끄기: 플러그인 기록을 못 읽으면 아무것도 안 바꾼다', async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).guard, true); const was = b.cfg(), r = await b.run('guard.mjs', ['--off'], 'noplugins'); assert.equal(r.ok, false, r.o); assert.match(r.error, /아무것도 안 바꿨어/); assert.deepEqual(b.cfg(), was); await off(b);
  });
  test('켠 뒤 문이 일부 바뀌었어도, 끄기가 저장되지 않았으면 되돌렸다고 하지 않는다', async () => {
    const b = bot(open()); assert.equal((await b.run('guard.mjs')).guard, true); edit(b, (c) => { c.channels.mattermost.accounts[ACCT].groupPolicy = 'disabled'; });
    const r = await b.run('guard.mjs', ['--off'], 'lost'); assert.equal(r.ok, false, r.o); assert.match(r.error, /안 되돌린/); await off(b);
  });
  test('끄기가 저장되지 않았으면 되돌렸다고 하지 않는다', async () => { const b = bot(open()); assert.equal((await b.run('guard.mjs')).guard, true); const r = await b.run('guard.mjs', ['--off'], 'lost'); assert.equal(r.ok, false, r.o); assert.match(r.error, /안 되돌린/); await off(b); });
});
