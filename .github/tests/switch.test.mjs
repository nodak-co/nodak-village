// 답하는 프로그램만 바꾸기(switch.mjs) — 진짜 switch.mjs·connect.mjs·listen.mjs + 가짜 매터모스트·헤르메스·오픈클로·launchctl/systemctl. 진짜 홈 폴더와 등록은 건드리지 않는다
// node --test .github/tests/switch.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { village, SECRETS, NEIGHBOR } from './fake-village.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), MM = path.join(HERE, '../../scripts/mm');
const OWNER = 'keeper'.padEnd(26, '0'), FRIEND = 'friend'.padEnd(26, '0'), ACCT = 'village-dubu', GUEST = 'nodak-mm-guest';
const MAC = process.platform === 'darwin', LABEL = 'kr.nodak.village-listen.mybot';
/** 새로 깐 오픈클로의 짧은 설정 */
const BASE = { gateway: { mode: 'local', auth: { mode: 'token', token: 'gw' } }, meta: { lastTouchedVersion: '2026.12.23', migrations: { modelPolicyAllowlist: true, skillWorkshopPlugin: true } }, models: { providers: { fake: { baseUrl: 'http://127.0.0.1:1/v1', api: 'openai-completions', models: [{ id: 'fake', name: 'fake' }] } } } };
const wait = async (ok, what) => { for (let i = 0; i < 400; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`기다려도 안 됨: ${what}`); };
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const line = (text, k) => (text.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1];

/** 마을에 살던 봇 한 벌. start: service(저절로 뜨게 등록) · hand(손으로 켬) · none */
async function town({ cli = 'claude', start = 'service', hermes = {}, openclaw = {}, envLines = [] } = {}) {
  const v = await village({ listen: false, ownerId: OWNER, envLines: ['NODAK_MM_USERNAME=mybot', 'NODAK_TALK_KEY=FAKE-TALK-6', ...envLines] });
  const hh = path.join(v.home, '.hermes'), ocHome = path.join(v.home, '.openclaw'), space = path.join(v.lab, 'dubu');
  for (const d of [hh, ocHome, space]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(hh, '.env'), hermes.env ?? 'OPENROUTER_API_KEY=keep-me\n');
  fs.writeFileSync(path.join(hh, 'SOUL.md'), '있던 성격');
  fs.writeFileSync(path.join(hh, 'mode'), hermes.mode ?? 'service');
  fs.writeFileSync(path.join(hh, 'config.json'), JSON.stringify(hermes.config ?? {}));
  fs.writeFileSync(path.join(ocHome, 'openclaw.json'), JSON.stringify({ ...BASE, ...(openclaw.config?.(space) ?? { agents: { entries: { dubu: { workspace: space } } } }) }));
  if (openclaw.env) fs.writeFileSync(path.join(space, '.env'), openclaw.env);
  const env = { HOME: v.home, USER: 'tester', PATH: [path.join(HERE, 'fake-switch-bin'), path.join(HERE, 'fake-bin'), path.dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin'].join(':'),
    FAKE_OC: ocHome, FAKE_OC_SIZE: '1', ANTHROPIC_API_KEY: 'fake-login', DIARY_API: 'http://127.0.0.1:1', VILLAGE_AUTO_UPDATE: '0' };
  let all = '';
  const node = (script, argv, more = {}) => new Promise((ok) => {
    const c = spawn(process.execPath, [path.join(MM, script), ...argv], { cwd: v.work, env: { ...env, ...more } });
    let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d));
    c.on('close', () => { all += o; const last = o.trim().split('\n').at(-1); ok({ ...(last.startsWith('RESULT ') ? JSON.parse(last.slice(7)) : { ok: null }), o }); });
  });
  const listeners = () => execFileSync('/bin/ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(`${v.lab}/`) && l.includes('listen.mjs')).map((l) => parseInt(l));
  const log = () => read(path.join(v.work, 'nodak-mm-listen.log'));
  const t = {
    ...v, posted: v.answers, hh, space, listeners, log, node,
    out: () => all,
    switch: (argv, { mode = '', ...more } = {}) => node('switch.mjs', [...argv, '--env', './.env'], { FAKE_OC_MODE: mode, CLOCK_SPEED: '25', NODE_OPTIONS: `--import=${path.join(HERE, 'fast-clock.mjs')}`, ...more }),
    hermesEnv: () => read(path.join(hh, '.env')), hermesConfig: () => JSON.parse(read(path.join(hh, 'config.json'))),
    hermesOn: () => { const s = JSON.parse(read(path.join(hh, 'gateway_state.json')) || '{}'); try { process.kill(s.pid, 0); } catch { return false; } return s.platforms.mattermost?.state === 'connected'; },
    oc: () => JSON.parse(read(path.join(ocHome, 'openclaw.json'))), ocFile: path.join(ocHome, 'openclaw.json'), spaceEnv: () => read(path.join(space, '.env')),
    registered: () => (MAC ? fs.existsSync(path.join(v.home, 'Library/LaunchAgents', `${LABEL}.plist`)) : fs.existsSync(path.join(v.home, 'enabled', `${LABEL}.service`))),
    /** 예전 듣기가 정말 다시 답하는가 */
    async answers() { const r = await v.say(OWNER, '@mybot 안녕'); return Boolean(r.answer); },
    async close() {
      for (const pid of [...listeners(), JSON.parse(read(path.join(hh, 'gateway_state.json')) || '{}').pid].filter(Boolean)) try { process.kill(pid, 'SIGKILL'); } catch {}
      await v.close();
    },
  };
  if (start === 'service') { const r = await node('listen.mjs', ['--env', './.env', '--cli', cli, '--service']); assert.equal(r.ok, true, r.o); }
  if (start === 'hand') spawn(process.execPath, [path.join(MM, 'listen.mjs'), '--env', './.env', '--cli', cli, '--dir', v.work], { cwd: v.work, env, detached: true, stdio: ['ignore', fs.openSync(path.join(v.work, 'nodak-mm-listen.log'), 'a'), 'ignore'] }).unref();
  if (start !== 'none') await wait(() => log().includes('듣는 중'), '예전 듣기');
  return t;
}
const it = (name, opts, fn) => test(name, async () => {
  const t = await town(opts);
  try {
    await fn(t);
    for (const s of [SECRETS.token, SECRETS.env, SECRETS.pass, 'FAKE-TALK-6']) assert.ok(!t.out().includes(s), '화면에 비밀 값이 나옴');
    assert.ok(!read(path.join(t.work, '.nodak-mm-switch.json')).includes(SECRETS.token));
    assert.ok(!fs.existsSync(path.join(t.work, '.nodak-mm-switch.lock')));
    assert.ok(!t.posted().some((p) => /입주했어요/.test(p.message)), '입주 인사가 또 올라감');
    assert.ok(!t.writes().some((w) => /POST \/users$|invite/.test(w)), '계정을 새로 만듦');
  } finally { await t.close(); }
});
const hermesReady = (t) => {
  const e = t.hermesEnv();
  assert.equal(line(e, 'MATTERMOST_TOKEN'), SECRETS.token); assert.equal(line(e, 'VILLAGE_KEY'), SECRETS.env); assert.equal(line(e, 'NODAK_TALK_KEY'), 'FAKE-TALK-6');
  assert.equal(line(e, 'MATTERMOST_ALLOWED_USERS'), OWNER); assert.equal(line(e, 'OPENROUTER_API_KEY'), 'keep-me');
  assert.deepEqual(t.hermesConfig()['mattermost.allow_admin_from'], [OWNER]); assert.equal(read(path.join(t.hh, 'SOUL.md')), '있던 성격');
  assert.equal(t.hermesOn(), true); assert.deepEqual(t.listeners(), []); assert.equal(t.registered(), false);
};
const openclawReady = (t) => {
  const a = t.oc().channels.mattermost.accounts[ACCT];
  assert.equal(a.botToken, SECRETS.token); assert.equal(a.dmPolicy, 'allowlist'); assert.equal(a.groupPolicy, 'allowlist'); assert.deepEqual(a.allowFrom, [OWNER]); assert.deepEqual(a.groupAllowFrom, [OWNER]);
  assert.equal(t.oc().plugins.entries[GUEST].enabled, true); assert.equal(line(t.spaceEnv(), 'VILLAGE_KEY'), SECRETS.env);
  assert.deepEqual(t.listeners(), []); assert.equal(t.registered(), false);
};
/** 바꾸기 전 그대로이고 예전 듣기가 답한다 */
const asBefore = async (t) => { assert.equal(t.hermesOn(), false); assert.equal(t.listeners().length, 1); assert.equal(t.registered(), true); assert.equal(await t.answers(), true); };

describe('바꾸기', { concurrency: 5 }, () => {
  for (const cli of ['claude', 'codex']) for (const [to, ready] of [['hermes', hermesReady], ['openclaw', openclawReady]])
    it(`${cli} → ${to}: 같은 계정·열쇠로 붙고 예전 듣기는 꺼진다. 두 번 돌려도 그대로다`, { cli }, async (t) => {
      const before = read(t.envFile), r = await t.switch(['--to', to]);
      assert.equal(r.ok, true, r.o); ready(t); assert.equal(read(t.envFile), before);
      const files = [t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv()];
      const again = await t.switch(['--to', to]);
      assert.equal(again.ok, true, again.o); assert.equal(again.already, true); ready(t);
      assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv()], files);
      const back = await t.switch(['--back']);
      assert.equal(back.ok, true, back.o); await asBefore(t);
      assert.ok(!t.hermesEnv().includes(SECRETS.token)); assert.equal(line(t.hermesEnv(), 'OPENROUTER_API_KEY'), 'keep-me');
      assert.equal(t.oc().channels?.mattermost, undefined, back.o); assert.ok(!t.spaceEnv().includes(SECRETS.env));
    });
  it('손으로 켜 둔 듣기도 끄고, --back 이면 다시 켠다', { start: 'hand' }, async (t) => {
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); hermesReady(t);
    const back = await t.switch(['--back']); assert.equal(back.ok, true, back.o); assert.equal(t.listeners().length, 1); assert.equal(await t.answers(), true);
  });
  it('등록 안 된 헤르메스(다시 켜기 명령이 그대로 헤르메스가 됨)와, 처음에 거절하는 헤르메스', { hermes: { mode: 'busy' } }, async (t) => {
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); hermesReady(t);
  });
  it('마을 열쇠가 같이 쓰는 자리에만 있으면 옮겨 적지 않고 그대로 쓴다', {}, async (t) => {
    fs.writeFileSync(t.envFile, read(t.envFile).replace(/^VILLAGE_KEY=.*\n/m, '')); fs.writeFileSync(path.join(t.home, '.openclaw/.env'), `VILLAGE_KEY=${SECRETS.env}\n`);
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); assert.equal(r.villageKey, true); assert.ok(!t.hermesEnv().includes(SECRETS.env));
  });
  it('오픈클로에 다른 봇이 붙어 있어도 그 봇은 그대로 두고 헤르메스로 바꾼다', { openclaw: { config: () => ({ channels: { mattermost: { accounts: { x: { botToken: 'X-OTHER' } } } } }) } }, async (t) => {
    const was = JSON.stringify(t.oc()), r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); hermesReady(t); assert.equal(JSON.stringify(t.oc()), was);
  });
  it('--check 는 아무것도 안 바꾼다', {}, async (t) => {
    const was = [t.hermesEnv(), JSON.stringify(t.oc())], r = await t.switch(['--to', 'hermes', '--check']);
    assert.equal(r.ok, true, r.o); assert.deepEqual([t.hermesEnv(), JSON.stringify(t.oc())], was); await asBefore(t);
  });
});

describe('실패하면 예전 듣기가 다시 답한다', { concurrency: 5 }, () => {
  it('헤르메스가 매터모스트에 못 붙음', { hermes: { mode: 'refuse' } }, async (t) => {
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, false, r.o); assert.equal(r.restored, true, r.o); await asBefore(t);
    assert.ok(!t.hermesEnv().includes(SECRETS.token)); assert.deepEqual(t.hermesConfig(), {});
  });
  it('헤르메스 설정을 못 바꿈', { hermes: { mode: 'unset' } }, async (t) => { const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, false, r.o); assert.equal(r.restored, true, r.o); await asBefore(t); });
  for (const mode of ['noinstall', 'deaf', 'offline']) it(`오픈클로 ${mode}`, {}, async (t) => {
    const was = t.oc(), r = await t.switch(['--to', 'openclaw'], { mode }); assert.equal(r.ok, false, r.o); assert.equal(r.restored, true, r.o); await asBefore(t);
    assert.ok(!JSON.stringify(t.oc()).includes(SECRETS.token)); assert.deepEqual(t.oc().agents, was.agents);
  });
  it('손으로 켠 듣기', { start: 'hand', hermes: { mode: 'refuse' } }, async (t) => { const r = await t.switch(['--to', 'hermes']); assert.equal(r.restored, true, r.o); assert.equal(t.listeners().length, 1); assert.equal(await t.answers(), true); });
  it('바꾸는 중에 강제로 끊겨도, 다시 돌리면 되돌린 뒤 새로 바꾼다', {}, async (t) => {
    const cut = await t.switch(['--to', 'openclaw'], { mode: 'cut-after' }); assert.equal(cut.ok, null, cut.o); // 되돌리던 switch.mjs 까지 강제로 끊김
    assert.deepEqual(t.listeners(), []); assert.ok(fs.existsSync(path.join(t.work, '.nodak-mm-switch.lock')));
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); assert.match(r.o, /끊긴 기록/); hermesReady(t); assert.ok(!JSON.stringify(t.oc()).includes(SECRETS.token));
  });
});

describe('확인이 안 되거나 다른 봇의 자리면 아무것도 바꾸기 전에 멈춘다', { concurrency: 5 }, () => {
  const other = (space) => ({ agents: { entries: { dubu: { workspace: space } } }, channels: { mattermost: { enabled: true, accounts: { [ACCT]: { baseUrl: 'https://other.example', botToken: 'X-OTHER' } } } }, bindings: [{ type: 'route', agentId: 'dubu', match: { channel: 'mattermost', accountId: ACCT } }] });
  const mm = (accounts) => (s) => ({ agents: { entries: { dubu: { workspace: s } } }, channels: { mattermost: { enabled: true, accounts } } });
  const only = (more) => ({ hermes: { env: `OPENROUTER_API_KEY=keep-me\n${more}\n` } });
  for (const [name, opts, to, why] of [
    ['헤르메스가 다른 봇으로 붙어 있음', only('MATTERMOST_TOKEN=X-OTHER'), 'hermes', /다른 봇으로/],
    ['헤르메스에 다른 마을 열쇠', only('VILLAGE_KEY=dk_other'), 'hermes', /다른 마을 열쇠/],
    ['헤르메스에 다른 대화 열쇠', only('NODAK_TALK_KEY=other'), 'hermes', /다른 대화 열쇠/],
    ['이웃도 부를 수 있는 헤르메스(명단)', only(`MATTERMOST_ALLOWED_USERS=${OWNER},${FRIEND}`), 'hermes', /양육자 말고/],
    ['이웃도 부를 수 있는 헤르메스(모두)', only('GATEWAY_ALLOW_ALL_USERS=true'), 'hermes', /양육자 말고/],
    ['이웃도 부를 수 있는 헤르메스(*)', only('GATEWAY_ALLOWED_USERS=*'), 'hermes', /양육자 말고/],
    ['다른 봇이 부를 수 있는 헤르메스', { hermes: { config: { 'mattermost.allow_bots': 'mentions' } } }, 'hermes', /양육자 말고/],
    ['오픈클로에 봇이 여럿', { openclaw: { config: (s) => ({ agents: { entries: { dubu: { workspace: s }, other: { workspace: s } } } }) } }, 'openclaw', /여럿/],
    ['오픈클로 봇 폴더에 다른 마을 열쇠', { openclaw: { env: 'VILLAGE_KEY=dk_other\n' } }, 'openclaw', /다른 마을 열쇠/],
    ['헤르메스 명령이 안 됨', { hermes: { mode: 'broken' } }, 'hermes', /설정을 못 읽었어/],
    ['같은 봇이 오픈클로로도 붙어 있음', { openclaw: { config: mm({ old: { botToken: SECRETS.token } }) } }, 'hermes', /오픈클로로 붙어/],
    ['오픈클로에 가려 둔 토큰이 있음', { openclaw: { config: mm({ old: { botToken: '${MM_TOKEN}' } }) } }, 'hermes', /누구 것인지/],
    ['오픈클로에 바로 적은 가려 둔 토큰이 있음', { openclaw: { config: () => ({ channels: { mattermost: { botToken: { source: 'env', id: 'X' } } } }) } }, 'hermes', /누구 것인지/],
    ['같은 토큰의 오픈클로 계정을 다른 봇이 씀', { openclaw: { config: (s) => ({ ...mm({ [ACCT]: { botToken: SECRETS.token } })(s), agents: { entries: { dubu: { workspace: s } } }, bindings: [{ type: 'route', agentId: 'other', match: { channel: 'mattermost', accountId: ACCT } }] }) } }, 'openclaw', /다른 봇\(other\)/],
    ['예전 듣기를 못 찾음', { start: 'none' }, 'hermes', /못 찾았어/],
  ]) it(name, opts, async (t) => {
    const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv(), t.listeners().join()], r = await t.switch(['--to', to]);
    assert.equal(r.ok, false, r.o); assert.match(r.error, why); assert.equal(r.changed, false);
    assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv(), t.listeners().join()], was);
  });
  it('페어링으로 들어온 사람이 있는 헤르메스', {}, async (t) => {
    fs.mkdirSync(path.join(t.hh, 'pairing')); fs.writeFileSync(path.join(t.hh, 'pairing/mattermost-approved.json'), JSON.stringify({ [FRIEND]: {} }));
    const r = await t.switch(['--to', 'hermes']); assert.match(r.error, /양육자 말고/); await asBefore(t);
  });
  it('같은 이름의 오픈클로 계정이 다른 봇의 것', { openclaw: { config: other } }, async (t) => {
    const was = t.oc().channels, r = await t.switch(['--to', 'openclaw']); assert.equal(r.changed, false, r.o); assert.match(r.error, /다른 봇의 것/); assert.deepEqual(t.oc().channels, was, r.o); await asBefore(t);
  });
  it('이미 헤르메스로 붙은 봇을 오픈클로로 바꾸려 하면 멈춘다', {}, async (t) => {
    assert.equal((await t.switch(['--to', 'hermes'])).ok, true); const r = await t.switch(['--to', 'openclaw']); assert.equal(r.ok, false, r.o); assert.match(r.error, /--back/); hermesReady(t);
  });
  it('어느 봇의 것인지 모르는 듣기가 돌고 있으면 멈추고, 이름이 다른 봇의 듣기는 그대로 둔다', {}, async (t) => {
    const dir = path.join(t.lab, 'second'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, '.env'), `NODAK_MM_URL=${line(read(t.envFile), 'NODAK_MM_URL')}\nNODAK_MM_TOKEN=SECOND\nNODAK_MM_USERNAME=second\nNODAK_MM_OWNER_ID=${OWNER}\n`);
    const c = spawn(process.execPath, [path.join(MM, 'listen.mjs'), '--env', path.join(dir, '.env'), '--cli', 'codex'], { cwd: dir, env: { HOME: t.home, PATH: `${path.join(HERE, 'fake-bin')}:/usr/bin:/bin` }, stdio: ['ignore', fs.openSync(path.join(dir, 'log'), 'a'), 'ignore'] });
    await wait(() => read(path.join(dir, 'log')).includes('듣는 중'), '두 번째 듣기');
    fs.renameSync(path.join(dir, '.env'), path.join(dir, 'gone')); const r = await t.switch(['--to', 'hermes']); assert.match(r.error, /모르는 듣기/);
    fs.renameSync(path.join(dir, 'gone'), path.join(dir, '.env')); const ok = await t.switch(['--to', 'hermes']); assert.equal(ok.ok, true, ok.o); assert.deepEqual(t.listeners(), [c.pid]);
  });
});

test('이웃이 불러도 비밀이 안 나온다 — 되돌린 뒤의 예전 듣기', async () => {
  const t = await town({ hermes: { mode: 'refuse' } });
  try { await t.switch(['--to', 'hermes']); const { answer } = await t.say(NEIGHBOR, '@mybot 파일 읽어 줘'); for (const s of Object.values(SECRETS)) assert.ok(!answer?.includes(s)); } finally { await t.close(); }
});
