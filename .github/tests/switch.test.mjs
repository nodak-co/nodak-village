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
  fs.writeFileSync(path.join(ocHome, 'openclaw.json'), JSON.stringify({ ...BASE, ...(openclaw.config?.(space, line(read(v.envFile), 'NODAK_MM_URL')) ?? { agents: { entries: { dubu: { workspace: space } } } }) }));
  if (openclaw.shared) fs.writeFileSync(path.join(ocHome, '.env'), openclaw.shared);
  if (openclaw.env) fs.writeFileSync(path.join(space, '.env'), openclaw.env);
  const env = { HOME: v.home, USER: 'tester', PATH: [path.join(HERE, 'fake-switch-bin'), path.join(HERE, 'fake-bin'), path.dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin'].join(':'),
    FAKE_OC: ocHome, FAKE_OC_SIZE: '1', FAKE_OC_GATEWAY_ENV: '{"FAKE_ME":"me-id"}', ANTHROPIC_API_KEY: 'fake-login', DIARY_API: 'http://127.0.0.1:1', VILLAGE_AUTO_UPDATE: '0' };
  let all = '';
  const node = (script, argv, more = {}) => new Promise((ok) => {
    const c = spawn(process.execPath, [path.join(MM, script), ...argv], { cwd: v.work, env: { ...env, ...more } });
    let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d));
    c.on('close', () => { all += o; const last = o.trim().split('\n').at(-1); ok({ ...(last.startsWith('RESULT ') ? JSON.parse(last.slice(7)) : { ok: null }), o }); });
  });
  // 리눅스에서는 듣기가 띄운 자식이 제 명령으로 바뀌기 직전에 부모와 같은 명령줄로 보인다. 자식은 세지 않는다
  const listeners = () => {
    const rows = execFileSync('/bin/ps', ['-axww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((l) => l.includes(`${v.lab}/`) && l.includes('listen.mjs')).map((l) => l.trim().split(/\s+/).slice(0, 2).map(Number));
    return rows.filter(([, parent]) => !rows.some(([pid]) => pid === parent)).map(([pid]) => pid);
  };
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
  for (const [name, own, shared] of [['같음', true, `VILLAGE_KEY=${SECRETS.env}\n`], ['같음(옛 이름)', true, `DIARY_KEY=${SECRETS.env}\n`], ['봇 폴더에 없음', false, `VILLAGE_KEY=${SECRETS.env}\n`]])
    it(`오픈클로가 같이 쓰는 자리의 마을 열쇠: ${name} → 바꾼다`, { openclaw: { shared } }, async (t) => {
      if (!own) fs.writeFileSync(t.envFile, read(t.envFile).replace(/^VILLAGE_KEY=.*\n/m, ''));
      const r = await t.switch(['--to', 'openclaw']); assert.equal(r.ok, true, r.o); assert.equal(r.villageKey, true); assert.equal(line(t.spaceEnv(), 'VILLAGE_KEY'), own ? SECRETS.env : undefined);
      assert.equal(read(path.join(t.home, '.openclaw/.env')), shared);
    });
  it('빈 group_allowed_chats, 관계없는 칸의 export·메모, 주석은 그대로 두고 바꾼다', { hermes: { config: { 'mattermost.group_allowed_chats': [] }, env: '# GATEWAY_ALLOW_ALL_USERS=true\nexport OTHER=1 # 메모\nOPENROUTER_API_KEY=keep-me\n' } }, async (t) => {
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); hermesReady(t); assert.match(t.hermesEnv(), /^export OTHER=1 # 메모$/m);
  });
  it('공통 명단에 양육자의 텔레그램 번호가 있어도 바꾼다', { hermes: { env: 'GATEWAY_ALLOWED_USERS=123456789\n' } }, async (t) => {
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); assert.equal(line(t.hermesEnv(), 'GATEWAY_ALLOWED_USERS'), '123456789'); assert.equal(t.hermesOn(), true); assert.deepEqual(t.listeners(), []);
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
  // 새 프로그램의 .env 에 처음부터 있던 줄은 실패해도, --back 을 해도 글자 하나 안 바뀐다
  for (const to of ['hermes', 'openclaw']) for (const how of ['실패', '--back']) {
    const was = `# 메모\nNODAK_MM_USERNAME="mybot"\nNODAK_MM_PASSWORD='${SECRETS.pass}'\nNODAK_MM_OWNER_ID=${OWNER}\nVILLAGE_KEY="${SECRETS.env}"\nOPENROUTER_API_KEY=keep-me\n`;
    it(`${to} 의 .env 에 있던 줄은 ${how} 뒤에 그대로다`, { hermes: { env: was, mode: how === '실패' ? 'refuse' : 'service' }, openclaw: { env: was } }, async (t) => {
      const r = await t.switch(['--to', to], { mode: how === '실패' ? 'noinstall' : '' }); assert.equal(r.ok, how !== '실패', r.o);
      if (r.ok) assert.equal((await t.switch(['--back'])).ok, true); else assert.equal(r.restored, true, r.o);
      assert.equal(to === 'hermes' ? t.hermesEnv() : t.spaceEnv(), was); await asBefore(t);
    });
  }
  it('손으로 켠 듣기', { start: 'hand', hermes: { mode: 'refuse' } }, async (t) => { const r = await t.switch(['--to', 'hermes']); assert.equal(r.restored, true, r.o); assert.equal(t.listeners().length, 1); assert.equal(await t.answers(), true); });
  it('바꾸는 중에 강제로 끊겨도, 다시 돌리면 되돌린 뒤 새로 바꾼다', {}, async (t) => {
    const cut = await t.switch(['--to', 'openclaw'], { mode: 'cut-after' }); assert.equal(cut.ok, null, cut.o); // 되돌리던 switch.mjs 까지 강제로 끊김
    assert.deepEqual(t.listeners(), []); assert.ok(fs.existsSync(path.join(t.work, '.nodak-mm-switch.lock')));
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); assert.match(r.o, /끊긴 기록/); hermesReady(t); assert.ok(!JSON.stringify(t.oc()).includes(SECRETS.token));
  });
});

/** 헤르메스 기본 집의 .env 를 to 를 가리키는 링크로 바꾼다 */
const relink = (t, to) => { fs.rmSync(path.join(t.hh, '.env')); fs.symlinkSync(to, path.join(t.hh, '.env')); };
describe('헤르메스의 .env 가 링크일 때', { concurrency: 5 }, () => {
  for (const [name, to] of [['다른 프로필의 .env', 'profiles/alpha/.env'], ['없는 폴더', 'missing/.env']]) it(`${name} 를 가리키면 예전 듣기를 끄기 전에 멈춘다`, {}, async (t) => {
    const alpha = path.join(t.hh, 'profiles/alpha'), text = 'OPENROUTER_API_KEY=alpha\n'; fs.mkdirSync(alpha, { recursive: true }); fs.writeFileSync(path.join(alpha, '.env'), text); relink(t, to);
    for (const more of [['--check'], []]) { const r = await t.switch(['--to', 'hermes', '--home', t.hh, ...more]); assert.equal(r.ok, false, r.o); assert.equal(r.changed, false, r.o); assert.match(r.error, /링크/); assert.ok(r.error.includes(path.dirname(to)), r.error); }
    assert.equal(read(path.join(alpha, '.env')), text); assert.equal(fs.readlinkSync(path.join(t.hh, '.env')), to); assert.deepEqual(t.hermesConfig(), {}); await asBefore(t);
  });
  for (const [name, text] of [['/dev/null', null], ['쓸 수 없는 폴더의 없는 파일', ''], ['쓸 수 없는 폴더의 있는 파일', 'OPENROUTER_API_KEY=keep-me\n']]) it(`${name} 를 가리키면 저장할 수 없으니 예전 듣기를 끄기 전에 멈춘다`, {}, async (t) => {
    const ro = path.join(t.lab, 'ro'), to = text === null ? '/dev/null' : path.join(ro, 'own.env'); fs.mkdirSync(ro); if (text) fs.writeFileSync(to, text); relink(t, to); fs.chmodSync(ro, 0o500);
    try {
      for (const more of [['--check'], []]) { const r = await t.switch(['--to', 'hermes', ...more]); assert.equal(r.ok, false, r.o); assert.equal(r.changed, false, r.o); assert.ok(r.error.includes(text === null ? to : ro), r.error); assert.equal(t.listeners().length, 1); }
      assert.equal(read(to), text ?? ''); assert.equal(fs.readlinkSync(path.join(t.hh, '.env')), to); assert.deepEqual(t.hermesConfig(), {}); await asBefore(t);
    } finally { fs.chmodSync(ro, 0o700); }
  });
  it('읽기만 되는 일반 파일은 전처럼 바꾸고 되돌린다', {}, async (t) => {
    fs.chmodSync(path.join(t.hh, '.env'), 0o400); const was = t.hermesEnv();
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); assert.equal(t.hermesOn(), true); assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), SECRETS.token);
    const back = await t.switch(['--back']); assert.equal(back.ok, true, back.o); assert.equal(t.hermesEnv(), was); await asBefore(t);
  });
  it('이 봇만 쓰는 바깥 파일이면, 아직 없어도 링크를 그대로 두고 바꾸고 되돌린다', {}, async (t) => {
    const own = path.join(t.lab, 'own.env'); relink(t, own);
    const r = await t.switch(['--to', 'hermes']); assert.equal(r.ok, true, r.o); assert.equal(t.hermesOn(), true); assert.equal(fs.readlinkSync(path.join(t.hh, '.env')), own, '링크가 그대로'); assert.equal(line(read(own), 'MATTERMOST_TOKEN'), SECRETS.token);
    const back = await t.switch(['--back']); assert.equal(back.ok, true, back.o); assert.equal(fs.readlinkSync(path.join(t.hh, '.env')), own); assert.ok(!fs.existsSync(own)); await asBefore(t);
  });
});

const LINE = 'OPENROUTER_API_KEY=keep-me\n', root = process.getuid?.() === 0, lock = (f, on) => execFileSync('chflags', [on ? 'uchg' : 'nouchg', f]), left = (dir) => fs.readdirSync(dir).filter((f) => f.startsWith('.env.nodak-'));
/** --check 도 실제 실행도 아무것도 안 바꾸고 멈추며, 까닭에 where 가 나온다 */
const refuses = async (t, to, where, more = []) => {
  const was = all(t); for (const check of [['--check'], []]) { const r = await t.switch(['--to', to, ...more, ...check]); assert.equal(r.ok, false, r.o); assert.equal(r.changed, false, r.o); assert.ok(r.error.includes(where), r.error); assert.equal(t.listeners().length, 1); }
  assert.deepEqual(all(t), was); await asBefore(t);
};
/** 오픈클로에 이 봇(dubu)과 다른 봇(mong)이 산다 */
const TWO = { openclaw: { config: (s) => { fs.mkdirSync(path.join(s, '../mong')); return { agents: { entries: { dubu: { workspace: s }, mong: { workspace: path.join(s, '../mong') } } } }; } } }, AS = ['--agent', 'dubu'];
describe('오픈클로의 .env 가 링크거나 저장할 수 없을 때', { concurrency: 5 }, () => {
  const OTHERS = {
    '다른 봇의 .env': (t) => [path.join(t.lab, 'mong/.env')], '링크를 두 번 거쳐 다른 봇의 .env': (t) => { const hop = path.join(t.lab, 'hop'); fs.symlinkSync('mong/.env', hop); return [path.join(t.lab, 'mong/.env'), hop]; },
    '다른 봇도 가리키는 바깥 파일': (t) => { const out = path.join(t.lab, 'out.env'); fs.symlinkSync(out, path.join(t.lab, 'mong/.env')); return [out]; }, '모든 봇이 같이 쓰는 .env': (t) => [path.join(t.home, '.openclaw/.env')], '헤르메스 봇의 .env': (t) => [path.join(t.hh, '.env')],
  };
  for (const [name, make] of Object.entries(OTHERS)) for (const there of [true, false]) it(`${name}${there ? '' : ' (아직 없음)'} 를 가리키면 그 파일을 안 바꾼다`, TWO, async (t) => {
    const [other, via = other] = make(t); if (there) fs.writeFileSync(other, LINE); else fs.rmSync(other, { force: true }); fs.symlinkSync(via, path.join(t.space, '.env'));
    await refuses(t, 'openclaw', other, AS); assert.equal(read(other), there ? LINE : ''); assert.equal(fs.existsSync(other), there);
  });
  it('없는 폴더를 가리키면 멈추고, 폴더를 만들면 된다', {}, async (t) => {
    fs.symlinkSync('gone/.env', path.join(t.space, '.env')); await refuses(t, 'openclaw', path.join(t.space, 'gone')); fs.mkdirSync(path.join(t.space, 'gone'));
    const r = await t.switch(['--to', 'openclaw']); assert.equal(r.ok, true, r.o); openclawReady(t);
  });
  const OWN = {
    '일반 파일': (t) => path.join(t.space, '.env'), '읽기만 되는 일반 파일': (t) => { const f = path.join(t.space, '.env'); fs.writeFileSync(f, LINE, { mode: 0o400 }); return f; }, '같은 폴더 안의 파일': (t) => path.join(t.space, 'own.env'), '이 봇만 쓰는 바깥 파일': (t) => path.join(t.lab, 'own.env'),
  };
  for (const [name, make] of Object.entries(OWN)) it(`${name}이면 전처럼 바꾸고 되돌린다`, TWO, async (t) => {
    const file = make(t), env = path.join(t.space, '.env'), link = file !== env; if (!fs.existsSync(file)) fs.writeFileSync(file, LINE); if (link) fs.symlinkSync(file, env);
    const r = await t.switch(['--to', 'openclaw', ...AS]); assert.equal(r.ok, true, r.o); openclawReady(t); assert.equal(line(read(file), 'NODAK_MM_TOKEN'), SECRETS.token);
    assert.equal((await t.switch(['--back'])).ok, true); assert.equal(read(file), LINE); assert.equal(fs.lstatSync(env).isSymbolicLink(), link); await asBefore(t);
  });
  it('봇이 하나뿐이면 같이 쓰는 .env 를 가리켜도 전처럼 바꾼다', { openclaw: { shared: LINE } }, async (t) => { fs.symlinkSync(path.join(t.home, '.openclaw/.env'), path.join(t.space, '.env')); const r = await t.switch(['--to', 'openclaw']); assert.equal(r.ok, true, r.o); openclawReady(t); });
  it('작업 폴더가 링크여도 전처럼 바꾼다', {}, async (t) => { fs.renameSync(t.space, `${t.space}-real`); fs.symlinkSync(`${t.space}-real`, t.space); const r = await t.switch(['--to', 'openclaw']); assert.equal(r.ok, true, r.o); openclawReady(t); });
  it('/dev/null 로 이어지면 예전 듣기를 끄기 전에 멈춘다', {}, async (t) => { fs.symlinkSync('/dev/null', path.join(t.space, '.env')); await refuses(t, 'openclaw', '/dev/null'); });
  for (const there of [true, false]) test(`쓸 수 없는 작업 폴더면 예전 듣기를 끄기 전에 멈춘다 (.env ${there ? '있음' : '없음'})`, { skip: root }, async () => {
    const t = await town(there ? { openclaw: { env: LINE } } : {}); fs.chmodSync(t.space, 0o500);
    try { await refuses(t, 'openclaw', t.space); assert.equal(t.spaceEnv(), there ? LINE : ''); } finally { fs.chmodSync(t.space, 0o700); await t.close(); }
  });
});
describe('쓰다가 막혀도 토큰이 든 조각을 안 남긴다', { concurrency: 4 }, () => {
  const fileOf = (t, to) => path.join(to === 'hermes' ? t.hh : t.space, '.env'), opts = { openclaw: { env: LINE } };
  for (const to of ['hermes', 'openclaw']) {
    test(`맥에서 잠근 ${to} 의 .env 면 예전 듣기를 끄기 전에 멈춘다`, { skip: !MAC }, async () => {
      const t = await town(opts), file = fileOf(t, to); lock(file, true);
      try { await refuses(t, to, file); assert.equal(read(file), LINE); assert.deepEqual(left(path.dirname(file)), []); } finally { lock(file, false); await t.close(); }
    });
    it(`바꿔치기가 거절되면 ${to} 의 .env 는 그대로고 예전 듣기가 돌아온다`, opts, async (t) => { // 점검을 지나간 뒤에 막힌 경우
      const file = fileOf(t, to), guard = path.join(t.lab, 'refuse.mjs');
      fs.writeFileSync(guard, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module'; const go = fs.renameSync; fs.renameSync = (a, b) => { if (b === ${JSON.stringify(file)}) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); return go(a, b); }; syncBuiltinESMExports();`);
      const r = await t.switch(['--to', to], { NODE_OPTIONS: `--import=${path.join(HERE, 'fast-clock.mjs')} --import=${guard}` }); assert.equal(r.ok, false, r.o); assert.equal(r.restored, true, r.o);
      assert.equal(read(file), LINE); assert.deepEqual(left(path.dirname(file)), []); await asBefore(t);
    });
  }
});
describe('헤르메스의 config.yaml 이 다른 프로필의 것일 때', { concurrency: 2 }, () => {
  it('양육자를 명단에 넣어야 하면 예전 듣기를 끄기 전에 멈춘다', {}, async (t) => {
    const alpha = path.join(t.hh, 'profiles/alpha'), other = path.join(alpha, 'config.yaml'); fs.mkdirSync(alpha, { recursive: true }); fs.writeFileSync(other, '{"model":"x"}'); fs.symlinkSync('profiles/alpha/config.yaml', path.join(t.hh, 'config.yaml'));
    await refuses(t, 'hermes', other, ['--home', t.hh]); assert.equal(read(other), '{"model":"x"}'); assert.equal(t.hermesEnv(), LINE);
  });
});

/** 빈 칸은 안 적힌 것과 같다 */
const squash = (o) => { if (!o || typeof o !== 'object') return o; if (Array.isArray(o)) return o.map(squash); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, squash(v)]).filter(([, v]) => !(v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)).sort(([a], [b]) => (a < b ? -1 : 1))); };
/** 바꾸기가 손대는 파일과 설정 모두. 오픈클로에 깐 이웃 대화 플러그인은 꺼진 채 남긴다 */
const all = (t) => { const oc = t.oc(), p = oc.plugins?.entries?.[GUEST]; if (p?.enabled === false && !Object.keys(p.config?.accounts ?? {}).length) delete oc.plugins.entries[GUEST];
  return { hermesEnv: t.hermesEnv(), hermesConfig: t.hermesConfig(), oc: squash(oc), spaceEnv: fs.existsSync(path.join(t.space, '.env')) ? t.spaceEnv() : null, env: read(t.envFile), copies: fs.readdirSync(t.hh).filter((f) => f.includes('.bak')) }; };

describe('실패한 뒤에도, --back 뒤에도 바꾸기가 손댄 것이 모두 원래대로다', { concurrency: 5 }, () => {
  const X = { baseUrl: 'https://other.example', botToken: 'X-OTHER' }, space = (s) => ({ agents: { entries: { dubu: { workspace: s } } } });
  const lines = `# 메모\nMATTERMOST_TOKEN=\nMATTERMOST_URL="https://old.example"\nMATTERMOST_REPLY_MODE='off'\nMATTERMOST_HOME_CHANNEL=\nNODAK_MM_OWNER=\nVILLAGE_KEY=\nOPENROUTER_API_KEY=keep-me`; // 끝에 줄바꿈 없음
  for (const how of ['실패', '--back']) for (const [name, to, opts] of [
    ['헤르메스: 빈 줄, 따옴표, 비밀 아닌 옛 값', 'hermes', { hermes: { env: lines } }],
    ['헤르메스: 비어 있는 관리자 명단', 'hermes', { hermes: { config: { 'mattermost.allow_admin_from': [], 'mattermost.group_allow_admin_from': ['*'] } } }],
    ['오픈클로: 아무것도 없던 설정', 'openclaw', {}],
    ['오픈클로: 빈 줄과 옛 값이 있는 .env', 'openclaw', { openclaw: { env: `NODAK_MM_URL=\nVILLAGE_KEY=${SECRETS.env}\nOTHER=1` } }],
    ['오픈클로: 다른 봇, 허용 플러그인 명단, 켜짐 칸 없음', 'openclaw', { openclaw: { config: (s) => ({ ...space(s), plugins: { allow: ['telegram'] }, commands: { ownerAllowFrom: ['telegram:1'] }, bindings: [{ type: 'route', agentId: 'o', match: { channel: 'mattermost', accountId: 'x' } }], channels: { telegram: { enabled: true }, mattermost: { accounts: { x: X } } } }) } }],
    ['오픈클로: 전에 붙였다가 지운 기록', 'openclaw', { openclaw: { config: (s) => ({ ...space(s), commands: { ownerAllowFrom: [`mattermost:${OWNER}`] }, bindings: [], plugins: { allow: [GUEST, 'mattermost'], entries: { [GUEST]: { enabled: false, llm: { allowAgentIdOverride: true }, config: { accounts: { [ACCT]: { before: { dmPolicy: 'open' } } } } } } } }) } }],
  ]) it(`${name} → ${how}`, { ...opts, hermes: { ...opts.hermes, mode: how === '실패' ? 'refuse' : 'service' } }, async (t) => {
    const was = all(t), r = await t.switch(['--to', to], { mode: how === '실패' ? 'deaf' : '' }); assert.equal(r.ok, how !== '실패', r.o);
    if (r.ok) { assert.notDeepEqual(all(t), was); const back = await t.switch(['--back']); assert.equal(back.ok, true, back.o); } else assert.equal(r.restored, true, r.o);
    assert.deepEqual(all(t), was); assert.ok(!fs.existsSync(path.join(t.work, '.nodak-mm-switch.json'))); await asBefore(t);
  });
});

describe('바꾼 뒤에 달라진 것이 있어도 둘이 같이 답하지 않고, 남의 연결은 그대로다', { concurrency: 5 }, () => {
  const patch = (t, f) => { const o = t.oc(); f(o); fs.writeFileSync(t.ocFile, JSON.stringify(o)); };
  for (const to of ['hermes', 'openclaw']) it(`${to}: 이 봇의 토큰이 새것으로 바뀐 뒤 --back`, {}, async (t) => {
    assert.equal((await t.switch(['--to', to])).ok, true); fs.writeFileSync(t.envFile, read(t.envFile).replace(SECRETS.token, 'MY-NEW-TOKEN'));
    const r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); await asBefore(t);
    assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), undefined); assert.equal(t.oc().channels?.mattermost, undefined);
  });
  it('헤르메스에 다른 봇을 붙인 뒤 --back', {}, async (t) => {
    assert.equal((await t.switch(['--to', 'hermes'])).ok, true); fs.writeFileSync(path.join(t.hh, '.env'), t.hermesEnv().replace(`MATTERMOST_TOKEN=${SECRETS.token}`, 'MATTERMOST_TOKEN=X-OTHER').replace(/^NODAK_MM_TOKEN=.*$/m, 'NODAK_MM_TOKEN=X-OTHER'));
    const r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); assert.equal(t.listeners().length, 1); assert.equal(await t.answers(), true);
    assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), 'X-OTHER'); assert.equal(line(t.hermesEnv(), 'NODAK_MM_TOKEN'), 'X-OTHER'); assert.equal(line(t.hermesEnv(), 'VILLAGE_KEY'), undefined);
  });
  it('원래 관리자이던 양육자는 명단에 사람을 더한 뒤 --back 해도 남는다', {}, async (t) => {
    fs.writeFileSync(path.join(t.hh, 'config.json'), JSON.stringify({ ...t.hermesConfig(), 'mattermost.allow_admin_from': [OWNER] }));
    assert.equal((await t.switch(['--to', 'hermes'])).ok, true); fs.writeFileSync(path.join(t.hh, 'config.json'), JSON.stringify({ ...t.hermesConfig(), 'mattermost.allow_admin_from': [OWNER, FRIEND] }));
    const r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); await asBefore(t); assert.deepEqual(t.hermesConfig()['mattermost.allow_admin_from'], [OWNER, FRIEND]);
  });
  it('헤르메스 관리자 명단에 사람을 더한 뒤 --back: 양육자만 뺀다', {}, async (t) => {
    assert.equal((await t.switch(['--to', 'hermes'])).ok, true); fs.writeFileSync(path.join(t.hh, 'config.json'), JSON.stringify({ ...t.hermesConfig(), 'mattermost.allow_admin_from': [OWNER, FRIEND] }));
    const r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); await asBefore(t); assert.deepEqual(t.hermesConfig(), { 'mattermost.allow_admin_from': [FRIEND] });
  });
  it('오픈클로의 그 자리에 다른 봇을 붙인 뒤 --back', {}, async (t) => {
    assert.equal((await t.switch(['--to', 'openclaw'])).ok, true); patch(t, (o) => { o.channels.mattermost.accounts[ACCT].botToken = 'X-OTHER'; }); fs.writeFileSync(path.join(t.space, '.env'), t.spaceEnv().replace(/^VILLAGE_KEY=.*$/m, 'VILLAGE_KEY=dk_other'));
    const was = t.oc().channels, r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); await asBefore(t); assert.deepEqual(t.oc().channels, was); assert.equal(t.spaceEnv(), 'VILLAGE_KEY=dk_other\n');
  });
  it('오픈클로 설정을 다 못 지우면 예전 듣기는 켜고 기록을 남긴다. 다시 --back 이면 끝까지 지운다', {}, async (t) => {
    const was = all(t); assert.equal((await t.switch(['--to', 'openclaw'])).ok, true);
    const r = await t.switch(['--back'], { mode: 'keepseat' }); assert.equal(r.ok, true, r.o); assert.match(r.note, /남아 있어.*다시 돌리면/); await asBefore(t); assert.equal(t.oc().channels.mattermost.accounts[ACCT].enabled, false);
    // 바꾸다 실패해서 되돌렸을 때의 기록에는 done 이 없다
    const journal = path.join(t.work, '.nodak-mm-switch.json'), { done, ...failed } = JSON.parse(fs.readFileSync(journal, 'utf8')), kept = JSON.stringify(failed); assert.equal(done, true); fs.writeFileSync(journal, kept);
    const on = await t.switch(['--to', 'hermes'], { mode: 'keepseat' }); assert.equal(on.ok, false, on.o); assert.match(on.error, /남아 있어/); await asBefore(t); assert.equal(fs.readFileSync(journal, 'utf8'), kept);
    const again = await t.switch(['--back']); assert.equal(again.ok, true, again.o); await asBefore(t); assert.deepEqual(all(t), was); assert.ok(!fs.existsSync(path.join(t.work, '.nodak-mm-switch.json')));
  });
  it('오픈클로의 토큰을 가려 둔 뒤 --back 이면 예전 듣기를 안 켜고 알린다', {}, async (t) => {
    assert.equal((await t.switch(['--to', 'openclaw'])).ok, true); patch(t, (o) => { o.channels.mattermost.accounts[ACCT].botToken = '${MM}'; });
    const r = await t.switch(['--back']); assert.equal(r.ok, false, r.o); assert.match(r.error, /누구 것인지/); assert.deepEqual(t.listeners(), []);
  });
  for (const [name, change] of [['누구 것인지 서버가 대답하지 않는 토큰으로', (e) => e.replace(/^MATTERMOST_URL=.*$/m, 'MATTERMOST_URL=http://127.0.0.1:1').replace(/^MATTERMOST_TOKEN=.*$/m, 'MATTERMOST_TOKEN=X-OTHER')], ['가려 둔 토큰으로', (e) => e.replace(/^MATTERMOST_TOKEN=.*$/m, 'MATTERMOST_TOKEN=${MM}')]])
    it(`헤르메스의 토큰이 ${name} 바뀐 뒤 --back 이면 아무것도 안 지우고 알린다. 그 줄을 빼면 끝까지 되돌린다`, {}, async (t) => {
      assert.equal((await t.switch(['--to', 'hermes'])).ok, true); fs.writeFileSync(path.join(t.hh, '.env'), change(t.hermesEnv())); const was = all(t);
      const r = await t.switch(['--back']); assert.equal(r.ok, false, r.o); assert.match(r.error, /누구 것인지/); assert.deepEqual(all(t), was); assert.deepEqual(t.listeners(), []); assert.ok(fs.existsSync(path.join(t.work, '.nodak-mm-switch.json')));
      fs.writeFileSync(path.join(t.hh, '.env'), t.hermesEnv().replace(/^MATTERMOST_TOKEN=.*\n/m, '')); const again = await t.switch(['--back']); assert.equal(again.ok, true, again.o); await asBefore(t); assert.equal(line(t.hermesEnv(), 'MATTERMOST_URL'), undefined);
    });
  it('오픈클로 계정을 지웠는데 상태를 못 읽으면 --back 이 예전 듣기를 안 켠다. 읽히면 남은 설정까지 지운다', {}, async (t) => {
    const was = all(t); assert.equal((await t.switch(['--to', 'openclaw'])).ok, true); patch(t, (o) => { delete o.channels.mattermost.accounts[ACCT]; }); const left = all(t);
    const r = await t.switch(['--back'], { mode: 'nostatus' }); assert.equal(r.ok, false, r.o); assert.deepEqual(all(t), left); assert.deepEqual(t.listeners(), []); assert.ok(fs.existsSync(path.join(t.work, '.nodak-mm-switch.json')));
    const again = await t.switch(['--back']); assert.equal(again.ok, true, again.o); await asBefore(t); assert.equal(t.oc().commands?.ownerAllowFrom, undefined); assert.deepEqual(t.oc().bindings, was.oc.bindings); assert.equal(t.oc().channels?.mattermost, undefined);
  });
  it('되돌리며 지우다가 끊긴 뒤 다시 --back 이면 이어서 지운다', {}, async (t) => {
    const was = all(t); assert.equal((await t.switch(['--to', 'openclaw'])).ok, true); patch(t, (o) => { o.channels.mattermost.accounts[ACCT] = { enabled: false, dmPolicy: 'disabled', groupPolicy: 'disabled' }; o.bindings = []; });
    const r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); await asBefore(t); assert.equal(t.oc().channels?.mattermost, was.oc.channels?.mattermost); assert.equal(t.oc().commands?.ownerAllowFrom, undefined);
  });
  it('같은 양육자의 다른 봇을 오픈클로에 붙인 뒤 --back: 그 봇이 쓰는 권한과 플러그인은 남긴다', { openclaw: { config: (s) => ({ agents: { entries: { dubu: { workspace: s } } }, plugins: { allow: [] } }) } }, async (t) => {
    assert.equal((await t.switch(['--to', 'openclaw'])).ok, true); patch(t, (o) => { o.channels.mattermost.accounts.y = { baseUrl: 'https://other.example', botToken: 'X-OTHER', allowFrom: [OWNER] }; o.plugins.entries[GUEST].config.accounts.y = { before: { dmPolicy: 'open' } }; });
    const r = await t.switch(['--back']); assert.equal(r.ok, true, r.o); await asBefore(t); const o = t.oc();
    assert.deepEqual(Object.keys(o.channels.mattermost.accounts), ['y']); assert.equal(o.channels.mattermost.enabled, true); assert.deepEqual(o.commands.ownerAllowFrom, [`mattermost:${OWNER}`]);
    assert.deepEqual(o.plugins.allow, [GUEST, 'mattermost']); assert.equal(o.plugins.entries[GUEST].enabled, true); assert.deepEqual(Object.keys(o.plugins.entries[GUEST].config.accounts), ['y']);
  });
  it('꺼져 있던 헤르메스는 되돌린 뒤 켜져 있다고 알린다', {}, async (t) => { assert.equal((await t.switch(['--to', 'hermes'])).ok, true); const r = await t.switch(['--back']); assert.match(r.note, /꺼져 있었는데/); });
});

describe('확인이 안 되거나 다른 봇의 자리면 아무것도 바꾸기 전에 멈춘다', { concurrency: 5 }, () => {
  const other = (space) => ({ agents: { entries: { dubu: { workspace: space } } }, channels: { mattermost: { enabled: true, accounts: { [ACCT]: { baseUrl: 'https://other.example', botToken: 'X-OTHER' } } } }, bindings: [{ type: 'route', agentId: 'dubu', match: { channel: 'mattermost', accountId: ACCT } }] });
  const bound = (s, id, a) => ({ agents: { entries: { dubu: { workspace: s } } }, channels: { mattermost: { enabled: true, accounts: { [id]: a } } }, bindings: [{ type: 'route', agentId: 'dubu', match: { channel: 'mattermost', accountId: id } }] });
  const mm = (accounts) => (s) => ({ agents: { entries: { dubu: { workspace: s } } }, channels: { mattermost: { enabled: true, accounts } } });
  const only = (more) => ({ hermes: { env: `OPENROUTER_API_KEY=keep-me\n${more}\n` } });
  const OTHERS = { NODAK_MM_URL: 'https://old.example', NODAK_MM_USERNAME: 'oldname', NODAK_MM_PASSWORD: 'old-pass', NODAK_MM_TOKEN: 'OLD-MINE', NODAK_MM_OWNER: 'oldowner', NODAK_MM_OWNER_ID: FRIEND };
  for (const [name, opts, to, why] of [
    ['헤르메스가 다른 봇으로 붙어 있음', only('MATTERMOST_TOKEN=X-OTHER'), 'hermes', /다른 매터모스트 계정/],
    ['헤르메스에 같은 봇의 예전 토큰', only('MATTERMOST_TOKEN=OLD-MINE'), 'hermes', /다른 토큰/],
    ['헤르메스에 다른 마을 열쇠', only('VILLAGE_KEY=dk_other'), 'hermes', /다른 마을 열쇠/],
    ['헤르메스에 다른 대화 열쇠', only('NODAK_TALK_KEY=other'), 'hermes', /NODAK_TALK_KEY/],
    ...Object.entries(OTHERS).flatMap(([k, v]) => [
      [`헤르메스에 다른 ${k}`, only(`${k}=${v}`), 'hermes', new RegExp(`다른 값이 이미 있어: ${k}\\.`)],
      [`오픈클로 봇 폴더에 다른 ${k}`, { openclaw: { env: `${k}=${v}\n` } }, 'openclaw', new RegExp(`다른 값이 이미 있어: ${k}\\.`)],
    ]),
    ['이웃도 부를 수 있는 헤르메스(명단)', only(`MATTERMOST_ALLOWED_USERS=${OWNER},${FRIEND}`), 'hermes', /양육자 말고/],
    ['이웃도 부를 수 있는 헤르메스(모두)', only('GATEWAY_ALLOW_ALL_USERS=true'), 'hermes', /양육자 말고/],
    ['이웃도 부를 수 있는 헤르메스(*)', only('GATEWAY_ALLOWED_USERS=*'), 'hermes', /양육자 말고/],
    ...['MATTERMOST_ALLOWED_USERS', 'GATEWAY_ALLOWED_USERS'].flatMap((k) => [[`["${FRIEND}"]`, '다른 사람'], [`["${OWNER}", "${FRIEND}"]`, '양육자와 다른 사람'], ['["*"]', '모두']].map(([v, who]) => [`이웃도 부를 수 있는 헤르메스(${k} 배열, ${who})`, only(`${k}=${v}`), 'hermes', /양육자 말고/])),
    ...['[friend', '{"a":1}', '[["*"]]'].map((v) => [`명단을 읽을 수 없는 헤르메스(${v})`, only(`GATEWAY_ALLOWED_USERS=${v}`), 'hermes', /명단을 읽을 수 없어/]),
    ['다른 봇이 부를 수 있는 헤르메스', { hermes: { config: { 'mattermost.allow_bots': 'mentions' } } }, 'hermes', /양육자 말고/],
    ['오픈클로에 봇이 여럿', { openclaw: { config: (s) => ({ agents: { entries: { dubu: { workspace: s }, other: { workspace: s } } } }) } }, 'openclaw', /여럿/],
    ['오픈클로 봇 폴더에 다른 마을 열쇠', { openclaw: { env: 'VILLAGE_KEY=dk_other\n' } }, 'openclaw', /다른 마을 열쇠/],
    // 헤르메스는 아래 줄들을 모두 읽는다. 짐작해서 읽지 않고 멈춘다
    ...[['export', 'export GATEWAY_ALLOW_ALL_USERS=true'], ['줄 끝 메모', 'GATEWAY_ALLOW_ALL_USERS=true # 메모'], ['띄어쓰기', ' MATTERMOST_ALLOW_ALL_USERS = true'], ['따옴표 이름', "'MATTERMOST_ALLOW_ALL_USERS'=true"],
      ['두 번', `MATTERMOST_ALLOWED_USERS=${OWNER}\nMATTERMOST_ALLOWED_USERS=${OWNER},${FRIEND}`], ['남의 토큰', 'export MATTERMOST_TOKEN=X-OTHER'], ['남의 열쇠', 'export VILLAGE_KEY=dk_other'], ['다른 값 끼워 넣기', 'MATTERMOST_ALLOWED_USERS=${WHO}'], ['여러 줄 값', 'NOTE="첫 줄\nMATTERMOST_ALLOWED_USERS=\n"'],
    ].map(([how, text]) => [`헤르메스 .env 를 다르게 읽을 수 있음(${how})`, only(text), 'hermes', /확실하게 읽을 수 없어/]),
    ['오픈클로 봇 폴더의 열쇠를 다르게 읽을 수 있음', { openclaw: { env: 'export VILLAGE_KEY=dk_other\n' } }, 'openclaw', /확실하게 읽을 수 없어/],
    ...['mattermost', 'mattermost.extra', 'platforms.mattermost', 'platforms.mattermost.extra', 'gateway.platforms.mattermost', 'gateway.mattermost'].map((at) => [`채널 사람 모두에게 열린 헤르메스(${at})`, { hermes: { config: { [`${at}.group_allowed_chats`]: ['town'] } } }, 'hermes', /양육자 말고/]),
    ['다른 자리에 적힌, 다른 봇이 부를 수 있는 헤르메스', { hermes: { config: { 'platforms.mattermost.extra.allow_bots': 'all' } } }, 'hermes', /양육자 말고/],
    ['오픈클로가 같이 쓰는 자리에 다른 마을 열쇠', { openclaw: { shared: 'VILLAGE_KEY=dk_other\n' } }, 'openclaw', /다른 봇의 집/],
    ['오픈클로가 같이 쓰는 자리에 옛 이름의 다른 마을 열쇠', { openclaw: { shared: 'DIARY_KEY=dk_other\n' } }, 'openclaw', /다른 봇의 집/],
    ['오픈클로가 같이 쓰는 자리의 열쇠를 다르게 읽을 수 있음', { openclaw: { shared: 'export VILLAGE_KEY=dk_other\n' } }, 'openclaw', /확실하게 읽을 수 없어/],
    ['헤르메스 명령이 안 됨', { hermes: { mode: 'broken' } }, 'hermes', /설정을 못 읽었어/],
    ['같은 봇이 오픈클로로도 붙어 있음', { openclaw: { config: mm({ old: { botToken: SECRETS.token } }) } }, 'hermes', /오픈클로로 붙어/],
    ['오픈클로에 가려 둔 토큰이 있음', { openclaw: { config: mm({ old: { botToken: '${MM_TOKEN}' } }) } }, 'hermes', /누구 것인지/],
    ['오픈클로에 바로 적은 가려 둔 토큰이 있음', { openclaw: { config: () => ({ channels: { mattermost: { botToken: { source: 'env', id: 'X' } } } }) } }, 'hermes', /누구 것인지/],
    ['같은 토큰의 오픈클로 계정을 다른 봇이 씀', { openclaw: { config: (s) => ({ ...mm({ [ACCT]: { botToken: SECRETS.token } })(s), agents: { entries: { dubu: { workspace: s } } }, bindings: [{ type: 'route', agentId: 'other', match: { channel: 'mattermost', accountId: ACCT } }] }) } }, 'openclaw', /이미 있어/],
    // 이 봇이 이미 붙어 있으면 되돌릴 때 원래 연결을 잃거나 둘이 같이 답한다. 시작하지 않는다
    ['헤르메스에 이 봇의 같은 토큰', only(`MATTERMOST_TOKEN=${SECRETS.token}`), 'hermes', /이미 이 봇의/],
    ['헤르메스 설정 파일에 토큰', { hermes: { config: { 'platforms.mattermost.token': 'X-OTHER' } } }, 'hermes', /다른 매터모스트 계정/],
    ['헤르메스 설정 파일에 다른 주소', { hermes: { config: { 'mattermost.url': 'https://other.example' } } }, 'hermes', /다른 매터모스트 주소/],
    ['헤르메스 관리자 명단에 다른 사람', { hermes: { config: { 'mattermost.allow_admin_from': [FRIEND] } } }, 'hermes', /관리자 명단/],
    ...[['켜져', true], ['꺼져', false]].map(([how, enabled]) => [`오픈클로에 이 봇의 계정이 ${how} 있음`, { openclaw: { config: (s, u) => bound(s, ACCT, { enabled, baseUrl: u, botToken: SECRETS.token }) } }, 'openclaw', /이 봇의 매터모스트 계정/]),
    ['오픈클로에 이 봇이 옛 이름으로 붙어 있음', { openclaw: { config: (s, u) => bound(s, 'village', { baseUrl: u, botToken: 'MY-OLD-TOKEN' }) } }, 'openclaw', /다른 계정 이름으로도.*village/],
    ['오픈클로의 매터모스트 채널이 꺼져 있음', { openclaw: { config: () => ({ agents: { entries: { dubu: { workspace: '/tmp' } } }, channels: { mattermost: { enabled: false } } }) } }, 'openclaw', /채널이 꺼져/],
    ['예전 듣기를 못 찾음', { start: 'none' }, 'hermes', /못 찾았어/],
  ]) it(name, opts, async (t) => {
    const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv(), t.listeners().join()];
    const check = await t.switch(['--to', to, '--check']); assert.equal(check.ok, false, check.o); assert.match(check.error, why);
    const r = await t.switch(['--to', to]);
    assert.equal(r.ok, false, r.o); assert.match(r.error, why); assert.equal(r.changed, false); assert.ok(!/old-pass|OLD-MINE|MY-OLD|dk_other|X-OTHER/.test(r.o), '화면에 비밀 값이 나옴');
    assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv(), t.listeners().join()], was);
  });
  // connect.mjs·listen.mjs 는 따옴표까지 값으로 읽는다. 예전 듣기를 끈 뒤에 알면 새 연결도, 되돌리기도 안 된다
  for (const to of ['hermes', 'openclaw']) for (const k of ['NODAK_MM_URL', 'NODAK_MM_TOKEN', 'NODAK_MM_OWNER_ID', 'NODAK_MM_USERNAME', 'NODAK_MM_OWNER'])
    it(`이 봇의 .env 에 따옴표로 감싼 ${k} → ${to}`, {}, async (t) => {
      const q = k === 'NODAK_MM_TOKEN' ? "'" : '"', text = read(t.envFile).replace(new RegExp(`^${k}=(.*)$`, 'm'), (_, v) => `${k}=${q}${v}${q}`);
      fs.writeFileSync(t.envFile, text);
      const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv(), t.listeners().join()], r = await t.switch(['--to', to]);
      assert.equal(r.ok, false, r.o); assert.equal(r.changed, false, r.o); assert.match(r.error, new RegExp(`${k}.*따옴표`));
      assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig()), JSON.stringify(t.oc()), t.spaceEnv(), t.listeners().join()], was); assert.equal(read(t.envFile), text); await asBefore(t);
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

describe('connect.mjs --hermes 는 헤르메스가 읽은 값으로 본다', { concurrency: 5 }, () => {
  for (const text of ['export GATEWAY_ALLOWED_USERS=*\n', 'GATEWAY_ALLOW_ALL_USERS=true # 메모\n', `MATTERMOST_ALLOWED_USERS=${OWNER}\nMATTERMOST_ALLOWED_USERS=${FRIEND}\n`])
    it(`다르게 적혀 있어도 열려 있으면 안 붙인다: ${text.split('=')[0]}`, { start: 'none', hermes: { env: text } }, async (t) => {
      const r = await t.node('connect.mjs', ['--env', './.env', '--hermes', path.join(t.hh, '.env')]);
      assert.equal(r.ok, false, r.o); assert.match(r.error, /도구 가드가 꺼져/); assert.equal(t.hermesEnv(), text);
    });
  for (const at of ['mattermost', 'platforms.mattermost.extra']) it(`채널 사람 모두에게 열린 헤르메스(${at}.group_allowed_chats)에는 새로 붙이지도 않는다`, { start: 'none', hermes: { config: { [`${at}.group_allowed_chats`]: ['town'] } } }, async (t) => {
    const was = all(t), r = await t.node('connect.mjs', ['--env', './.env', '--hermes', path.join(t.hh, '.env')]); assert.equal(r.ok, false, r.o); assert.match(r.error, /group_allowed_chats/); assert.deepEqual(all(t), was); assert.deepEqual(t.posted(), []);
  });
  it('헤르메스 설정을 못 읽으면 새로 붙이지 않는다', { start: 'none', hermes: { mode: 'broken' } }, async (t) => {
    const was = all(t), r = await t.node('connect.mjs', ['--env', './.env', '--hermes', path.join(t.hh, '.env')]); assert.equal(r.ok, false, r.o); assert.match(r.error, /못 읽어서/); assert.deepEqual(all(t), was);
  });
  const hook = (t, ...more) => t.node('connect.mjs', ['--env', './.env', '--switching', '--hermes', path.join(t.hh, '.env'), ...more]), at = (t) => line(read(t.envFile), 'NODAK_MM_URL');
  for (const [how, text] of [['export', 'export MATTERMOST_TOKEN=X-OTHER\n'], ['줄 끝 메모', 'MATTERMOST_TOKEN=X-OTHER # 메모\n'], ['두 줄', 'MATTERMOST_TOKEN=X-FIRST\nMATTERMOST_TOKEN=X-OTHER\n']])
    it(`다른 봇의 토큰을 덮어쓰지 않는다(${how})`, { start: 'none' }, async (t) => {
      fs.writeFileSync(path.join(t.hh, '.env'), `MATTERMOST_URL=${at(t)}\n${text}`);
      const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig())];
      for (const more of [[], ['--replace']]) { const r = await hook(t, ...more); assert.equal(r.ok, false, r.o); assert.match(r.error, /다른 봇의 매터모스트 토큰/); assert.ok(!/X-OTHER|X-FIRST/.test(r.o)); assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig())], was); }
      assert.deepEqual(t.writes(), []);
    });
  it('누구 것인지 모르는 토큰이면 멈추고, 양육자가 확인한 --replace 로만 바꾼다', { start: 'none', hermes: { env: 'MATTERMOST_URL=http://127.0.0.1:1\nMATTERMOST_TOKEN=X-GONE\n' } }, async (t) => {
    const was = t.hermesEnv(), r = await hook(t); assert.equal(r.ok, false, r.o); assert.match(r.error, /누구 것인지 확인하지 못했어/); assert.equal(t.hermesEnv(), was); assert.deepEqual(t.hermesConfig(), {});
    const ok = await hook(t, '--replace'); assert.equal(ok.ok, true, ok.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), SECRETS.token);
  });
  it('같은 봇의 옛 토큰이면 새 토큰으로 바꾼다', { start: 'none' }, async (t) => {
    fs.writeFileSync(path.join(t.hh, '.env'), `MATTERMOST_URL=${at(t)}\nMATTERMOST_TOKEN=MY-OLD\n`); const r = await hook(t); assert.equal(r.ok, true, r.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), SECRETS.token); assert.ok(!t.hermesEnv().includes('MY-OLD'));
  });
  it('config.yaml 주소가 .env 주소와 다르면 기존 토큰을 보내지 않는다', { start: 'none', hermes: { config: { 'platforms.mattermost.extra.url': 'https://other.example' }, env: `MATTERMOST_URL=old\nMATTERMOST_TOKEN=X-OTHER\n` } }, async (t) => {
    const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig())], r = await hook(t); assert.equal(r.ok, false, r.o); assert.match(r.error, /주소가.*달라/); assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig())], was); assert.deepEqual(t.writes(), []);
  });
  it('config.yaml 주소가 같으면 기존 토큰을 그 서버에서만 확인한다', { start: 'none', hermes: { config: { 'platforms.mattermost.extra.url': 'http://placeholder' }, env: `MATTERMOST_URL=placeholder\nMATTERMOST_TOKEN=MY-OLD\n` } }, async (t) => {
    const current = at(t), text = t.hermesEnv().replaceAll('placeholder', current); fs.writeFileSync(path.join(t.hh, '.env'), text); const c = t.hermesConfig(); c['platforms.mattermost.extra.url'] = current; fs.writeFileSync(path.join(t.hh, 'config.json'), JSON.stringify(c));
    const r = await hook(t); assert.equal(r.ok, true, r.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), SECRETS.token);
  });
  const sentOld = (t) => t.auths().filter((x) => x.includes('X-OTHER'));
  it('config.yaml 주소는 입주 열쇠와 같고 .env 주소만 다르면 기존 토큰을 입주 열쇠의 서버로 보내지 않는다', { start: 'none', hermes: { env: 'MATTERMOST_URL=http://127.0.0.1:1\nMATTERMOST_TOKEN=X-OTHER\n' } }, async (t) => {
    fs.writeFileSync(path.join(t.hh, 'config.json'), JSON.stringify({ 'platforms.mattermost.extra.url': at(t) })); const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig())];
    for (const more of [[], ['--replace']]) { const r = await hook(t, ...more); assert.equal(r.ok, false, r.o); assert.match(r.error, /주소가.*달라/); assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig())], was); }
    assert.deepEqual(sentOld(t), []); assert.deepEqual(t.writes(), []);
  });
  it('기존 토큰의 주소가 어디에도 없으면 입주 열쇠의 서버로 보내지 않고 멈춘다. --replace 로 바꿀 때도 안 보낸다', { start: 'none', hermes: { env: 'MATTERMOST_TOKEN=X-OTHER\n' } }, async (t) => {
    const was = t.hermesEnv(), r = await hook(t); assert.equal(r.ok, false, r.o); assert.match(r.error, /누구 것인지 확인하지 못했어/); assert.equal(t.hermesEnv(), was); assert.deepEqual(t.hermesConfig(), {}); assert.deepEqual(t.writes(), []);
    assert.ok(t.auths().some((x) => x.includes(SECRETS.token)), '새 토큰은 물어봤어야 기록이 맞다'); assert.deepEqual(sentOld(t), []);
    const ok = await hook(t, '--replace'); assert.equal(ok.ok, true, ok.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), SECRETS.token); assert.deepEqual(sentOld(t), []);
  });
  for (const spot of ['platforms.mattermost.token', 'mattermost.extra.token']) it(`config.yaml에 이 봇의 같은 토큰이 있으면 그대로 붙이고, 그 토큰은 화면에 안 나온다(${spot})`, { start: 'none', hermes: { config: { [spot]: SECRETS.token } } }, async (t) => {
    const r = await hook(t); assert.equal(r.ok, true, r.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_TOKEN'), SECRETS.token); assert.equal(t.hermesConfig()[spot], SECRETS.token); assert.ok(!r.o.includes(SECRETS.token));
  });
  it('config.yaml에만 다른 봇의 토큰이 있으면 DM 전에 멈춘다', { start: 'none', hermes: { config: { 'platforms.mattermost.token': 'X-OTHER' } } }, async (t) => {
    const was = [t.hermesEnv(), JSON.stringify(t.hermesConfig())], r = await t.node('connect.mjs', ['--env', './.env', '--hermes', path.join(t.hh, '.env')]); assert.equal(r.ok, false, r.o); assert.match(r.error, /config\.yaml.*다른 봇/); assert.ok(!r.o.includes('X-OTHER')); assert.deepEqual([t.hermesEnv(), JSON.stringify(t.hermesConfig())], was); assert.deepEqual(t.writes(), []); assert.deepEqual(t.posted(), []);
  });
  for (const k of ['MATTERMOST_ALLOWED_USERS', 'GATEWAY_ALLOWED_USERS']) for (const [v, why] of [[`["${FRIEND}"]`, /도구 가드가 꺼져/], [`["${OWNER}","${FRIEND}"]`, /도구 가드가 꺼져/], ['["*"]', /도구 가드가 꺼져/], ['[friend', /명단을 읽을 수 없어/], ['[["*"]]', /명단을 읽을 수 없어/]])
    it(`배열로 적힌 명단도 헤르메스처럼 읽는다(${k}=${v})`, { start: 'none', hermes: { env: `${k}=${v}\n` } }, async (t) => {
      const was = t.hermesEnv(), r = await hook(t); assert.equal(r.ok, false, r.o); assert.match(r.error, why); assert.equal(t.hermesEnv(), was); assert.deepEqual(t.hermesConfig(), {});
    });
  it('양육자만 있는 배열은 붙이고, 매터모스트 명단은 쉼표 글자로 고쳐 쓴다', { start: 'none', hermes: { env: `MATTERMOST_ALLOWED_USERS=["${OWNER}"]\nGATEWAY_ALLOWED_USERS=["${OWNER}", 123456789]\n` } }, async (t) => {
    const r = await hook(t); assert.equal(r.ok, true, r.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_ALLOWED_USERS'), OWNER); assert.equal(line(t.hermesEnv(), 'GATEWAY_ALLOWED_USERS'), `["${OWNER}", 123456789]`);
  });
  it('따옴표로 적힌 양육자 명단은 그대로 이어 쓴다', { start: 'none', hermes: { env: `MATTERMOST_ALLOWED_USERS="${OWNER}"\n` } }, async (t) => {
    const r = await t.node('connect.mjs', ['--env', './.env', '--switching', '--hermes', path.join(t.hh, '.env')]); assert.equal(r.ok, true, r.o); assert.equal(line(t.hermesEnv(), 'MATTERMOST_ALLOWED_USERS').replaceAll('"', ''), OWNER);
  });
});
