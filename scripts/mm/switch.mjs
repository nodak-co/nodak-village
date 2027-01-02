#!/usr/bin/env node
// 클로드 코드·코덱스로 사는 봇의 답하는 프로그램만 헤르메스나 오픈클로로 바꾼다. 집·매터모스트 계정·마을 열쇠는 그대로 쓴다
//   node switch.mjs --to hermes   --env ./.env [--home <헤르메스 집>] [--check]
//   node switch.mjs --to openclaw --env ./.env [--agent <agentId>] [--check]
//   node switch.mjs --back --env ./.env          바꾸기 전으로
//   --check: 바꿀 수 있는지만 본다 (아무것도 안 바꾼다)   --old-off: 예전 듣기가 어디에도 안 켜져 있는 걸 양육자가 확인했을 때
// 순서: 점검 → 예전 듣기(listen.mjs) 끄기 → 새 프로그램에 연결 → 붙은 것 확인. 어디서든 실패하면 새 연결을 빼고 예전 듣기를 다시 켠다.
// 새 프로그램에 이 봇이 이미 붙어 있으면 시작하지 않는다. 그래서 되돌릴 때 빼는 연결은 늘 이 명령이 넣은 것이다
// 하던 일은 봇 폴더의 .nodak-mm-switch.json 에 적는다(토큰 없음). 중간에 꺼졌으면 다음에 돌릴 때 먼저 바꾸기 전으로 되돌린다.
// 몇 분 걸리니 백그라운드로 돌린다. 결과는 마지막 줄 RESULT {...} 한 줄. 토큰·열쇠는 찍지 않는다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { linkEnd, ownConfig, ownEnv, ownOpenclawEnv, profileArgs, spotFor } from '../_hermes.mjs';
import { PLUGIN, lockFor, patchConfig, readConfig, readVillage, tooOld, twins } from './guest-guard.mjs';
import { accountKey, makeWhois } from './openclaw-guest/index.mjs';
import { oddKeys } from './env-file.mjs';
import { makeGet, mattermostSettings, people } from './hermes-settings.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] === undefined || process.argv[i + 1].startsWith('--') ? true : process.argv[++i];
}
const HERE = path.dirname(fileURLToPath(import.meta.url)), MAC = process.platform === 'darwin';
const NAMES = { hermes: '헤르메스', openclaw: '오픈클로' };
const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let unlock = () => {};
const finish = (o) => { unlock(); console.log('RESULT ' + JSON.stringify(o)); process.exit(o.ok ? 0 : 1); };
const stop = (error) => finish({ ok: false, changed: false, error: `${error} 아무것도 안 바꿨어.` });
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } };
const valueIn = (text, k) => (text.match(new RegExp(`^[ \\t]*${k}[ \\t]*=(.*)$`, 'm')) || [])[1]?.trim().replace(/^(["'])(.*)\1$/, '$2') || '';
/** .env 를 읽는다. names 칸이 프로그램마다 다르게 읽힐 수 있게 적혀 있으면 바꾸기 전에 멈춘다 */
function readEnv(file, names) {
  const text = readText(file), odd = oddKeys(text, names);
  if (odd.length) stop(`${file} 의 ${odd.join(', ')} 줄을 확실하게 읽을 수 없어 (export, 줄 끝 메모, 두 번 적힘, 띄어쓰기 같은 것). 양육자에게 보여 주고 「이름=값」 한 줄씩만 남긴 뒤 다시 해 줘.`);
  return text;
}
const KEYS = 'NODAK_\\w+|VILLAGE_KEY|DIARY_KEY';
const endOf = (p) => { try { return linkEnd(p); } catch { return path.resolve(p); } }; // 아직 없는 파일을 가리키는 링크도 끝까지 따라간다. 링크를 지우고 새 파일을 만들지 않게
const writeEnv = (file, text) => {
  const at = endOf(file), tmp = `${at}.nodak-${process.pid}`;
  try { fs.writeFileSync(tmp, text, { mode: 0o600 }); fs.renameSync(tmp, at); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; } // 새 파일에는 토큰과 열쇠가 들어 있다
};
/** writeEnv 로 고칠 수 있는 이 봇의 .env 인지 바꾸기 전에 본다. 안 되면 되돌리기도 안 되어 예전 듣기가 꺼진 채 남는다. own 은 다른 봇의 파일이면 던진다 */
function checkSeat(file, own) {
  let end; try { end = own(file); spotFor(file, end); } catch (e) { stop(`${e.message}.`); }
  try { fs.accessSync(path.dirname(end), fs.constants.W_OK); } catch { stop(`${path.dirname(end)} 에 쓸 수 없어서 ${file} 을 고칠 수 없어. 권한이나 잠금을 봐 줘.`); }
  // 파일이 읽기만 되는 것(EACCES)은 바꿔치기할 수 있어서 괜찮다. 맥에서 잠근 파일(EPERM)은 바꿔치기도 안 된다
  try { fs.accessSync(end, fs.constants.W_OK); } catch (e) { if (e.code === 'EPERM') stop(`${end} 이 잠겨 있어서 고칠 수 없어. 맥이면 Finder 의 「정보 가져오기」에서 「잠금」을 푼 뒤 다시 해 줘.`); }
}
const lineIn = (text, k) => (text.match(new RegExp(`^${k}=.*$`, 'm')) || [])[0];
const putLine = (text, k, line) => (lineIn(text, k) === undefined ? `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n` : text.replace(new RegExp(`^${k}=.*$`, 'm'), () => line));
/** .env 에 값을 넣는다. 이미 같은 값인 줄은 그대로 둔다 */
function putValues(file, values) {
  let text = readText(file);
  for (const [k, v] of Object.entries(values)) if (valueIn(text, k) !== v) text = putLine(text, k, `${k}=${v}`);
  writeEnv(file, text);
}
/** 되돌릴 때 쓸 .env 의 원래 줄들. 없던 줄은 null. 비밀 값이 든 줄은 바꾸기가 손대지 않으니(다른 값이면 시작 전에 멈춘다) 기록에 남기지 않고 true 로만 적는다 */
function linesOf(file, keys) {
  const text = readText(file);
  return { made: !fs.existsSync(file), open: Boolean(text) && !text.endsWith('\n'), lines: Object.fromEntries(keys.map((k) => [k, /TOKEN|PASSWORD|KEY/.test(k) && valueIn(text, k) ? true : lineIn(text, k) ?? null])) };
}
function restoreLines(file, { made, open, lines }, keys = Object.keys(lines)) {
  const now = readText(file);
  let text = now;
  for (const k of keys) if (lines[k] === null) text = text.replace(new RegExp(`^${k}=.*\\n?`, 'gm'), ''); else if (lines[k] !== true) text = putLine(text, k, lines[k]);
  if (made && !text) return fs.rmSync(endOf(file), { force: true });
  if (open) text = text.replace(/\n$/, '');
  if (text !== now) writeEnv(file, text); // 넣기 전에 막혔으면 되돌릴 것이 없다
}

let started = false, token = ''; // started = 바꾸기 시작했나
process.on('uncaughtException', (e) => finish({ ok: false, error: `오류가 났어: ${String(e.message).replaceAll(token || '\n', '***').slice(0, 200)}. ${started ? '같은 명령을 다시 돌리면 먼저 바꾸기 전으로 되돌려.' : '아무것도 안 바꿨어.'}` }));

if (process.platform === 'win32') stop('윈도우에서는 아직 저절로 못 바꿔.');
const to = args.to;
if (!args.back && !NAMES[to]) stop('--to hermes 나 --to openclaw 를 넣어 줘.');
const envPath = real(args.env && args.env !== true ? args.env : './.env'), dir = path.dirname(envPath);
const envText = readEnv(envPath, KEYS), mine = (k) => valueIn(envText, k);
// connect.mjs·listen.mjs 는 따옴표까지 값으로 읽어서, 이대로 끄면 새 연결도 예전 듣기로 되돌리기도 안 될 수 있다
const quoted = [...envText.matchAll(/^(NODAK_MM_\w+)=["']/gm)].map((m) => m[1]);
if (quoted.length) stop(`${envPath} 의 ${quoted.join(', ')} 값이 따옴표로 감싸여 있어. 양육자에게 말하고 값은 그대로 둔 채 앞뒤 따옴표만 지운 뒤 다시 해 줘.`);
token = mine('NODAK_MM_TOKEN');
const url = mine('NODAK_MM_URL'), ownerId = mine('NODAK_MM_OWNER_ID'), username = mine('NODAK_MM_USERNAME');
if (!url || !token) stop(`${envPath} 에 매터모스트 계정이 없어. 마을에 살던 봇의 폴더에서 돌려 줘.`);
if (!ownerId) stop(`${envPath} 에 양육자가 안 적혀 있어. join.mjs --owner <양육자 아이디> 를 먼저 돌려 줘.`);

const journalFile = path.join(dir, '.nodak-mm-switch.json');
const journal = JSON.parse(readText(journalFile) || 'null');
const save = (j) => { fs.writeFileSync(`${journalFile}.tmp`, JSON.stringify(j, null, 2), { mode: 0o600 }); fs.renameSync(`${journalFile}.tmp`, journalFile); };

// ── 예전 듣기(listen.mjs) ──
const run = (bin, argv) => execFileSync(bin, argv, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
const quiet = (bin, argv) => { try { return run(bin, argv); } catch { return ''; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** 그 .env 가 이 봇의 것인가. 못 읽으면 undefined */
function sameBot(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return undefined; }
  if (valueIn(text, 'NODAK_MM_TOKEN') === token) return true;
  return Boolean(username) && valueIn(text, 'NODAK_MM_USERNAME') === username && valueIn(text, 'NODAK_MM_URL') === url;
}
const unknownListener = (what) => started || stop(`이 컴퓨터에 어느 봇의 것인지 모르는 듣기가 있어: ${what}. 양육자에게 보여 주고 정리한 뒤 다시 해 줘.`);
const lastEnv = (argv) => { const i = argv.lastIndexOf('--env'); return i < 0 ? './.env' : argv[i + 1]; }; // 같은 옵션이 두 번이면 listen.mjs 는 뒤의 것을 쓴다

/** 지금 도는 이 봇의 listen.mjs 들 */
function processes() {
  const found = [];
  for (const line of run('ps', ['-axww', '-o', 'pid=,command=']).split('\n')) {
    const [, pid, command] = line.match(/^\s*(\d+)\s+(.*)$/) ?? [];
    if (!command || !/node\S* .*listen\.mjs(\s|$)/.test(command) || !/mm\/listen\.mjs| --(cli|cmd) /.test(command)) continue;
    if (/\s--(once|service)(\s|$)/.test(command) || /^\S*\b(ba|z|da|fi)?sh\s/.test(command)) continue;
    const env = [...command.matchAll(/ --env (.+?)(?= --|$)/g)].at(-1)?.[1] ?? './.env';
    let cwd = '';
    if (!path.isAbsolute(env)) {
      cwd = MAC ? (quiet('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']).match(/^n(.*)$/m) || [])[1] : (() => { try { return fs.readlinkSync(`/proc/${pid}/cwd`); } catch { return ''; } })();
      if (!cwd) { if (alive(+pid)) unknownListener(`프로세스 ${pid}`); continue; }
    }
    const same = sameBot(path.resolve(cwd || '/', env));
    if (same === undefined && alive(+pid)) unknownListener(`프로세스 ${pid}`);
    if (same) found.push({ pid: +pid, command });
  }
  return found;
}

const SERVICES = path.join(os.homedir(), MAC ? 'Library/LaunchAgents' : '.config/systemd/user'), OFF = '.nodak-off';
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&amp;/g, '&');
/** 이 봇의 듣기를 저절로 띄우는 등록들 (listen.mjs --service 가 만든 것) */
function services() {
  const names = fs.existsSync(SERVICES) ? fs.readdirSync(SERVICES).filter((n) => n.startsWith('kr.nodak.village-listen.') && n.endsWith(MAC ? '.plist' : '.service')) : [];
  return names.flatMap((name) => {
    const file = path.join(SERVICES, name), text = fs.readFileSync(file, 'utf8');
    const argv = MAC ? [...((text.match(/<key>ProgramArguments<\/key><array>(.*?)<\/array>/s) || [])[1] ?? '').matchAll(/<string>(.*?)<\/string>/gs)].map((m) => unxml(m[1]))
      : [...((text.match(/^ExecStart=(.*)$/m) || [])[1] ?? '').matchAll(/"(?:[^"\\]|\\.)*"/g)].map((m) => JSON.parse(m[0]));
    const cwd = MAC ? unxml((text.match(/<key>WorkingDirectory<\/key><string>(.*?)<\/string>/s) || [])[1] ?? '/') : (text.match(/^WorkingDirectory=(.*)$/m) || [])[1] ?? '/';
    const same = argv.length ? sameBot(path.resolve(cwd, lastEnv(argv))) : undefined;
    const on = MAC ? Boolean(quiet('launchctl', ['list', name.slice(0, -6)])) : /^(active|activating)$/m.test(quiet('systemctl', ['--user', 'is-active', name]));
    if (same === undefined && on) unknownListener(name);
    if (!same || (!on && !MAC && !/^enabled$/m.test(quiet('systemctl', ['--user', 'is-enabled', name])))) return [];
    return [{ kind: 'service', name, file, log: MAC ? unxml((text.match(/<key>StandardOutPath<\/key><string>(.*?)<\/string>/s) || [])[1] ?? '') : (text.match(/^StandardOutput=append:(.*)$/m) || [])[1] ?? '' }];
  });
}

/** 예전 듣기를 다시 켜는 데 필요한 것 모두 */
function findOld(live) {
  const old = services();
  // 등록 없이 손으로 켠 것. 등록이 있으면 되돌릴 때 등록만 켜도 된다
  if (!old.length && live.length) {
    const cli = (live[0].command.match(/ --cli (claude|codex)(\s|$)/) || [])[1], folder = ([...live[0].command.matchAll(/ --dir (.+?)(?= --|$)/g)].at(-1) || [])[1];
    if (!cli) stop('예전 듣기를 어떻게 켰는지 몰라서, 실패하면 다시 켤 수 없어. listen.mjs --service 로 등록한 뒤 다시 해 줘.');
    if (folder && !path.isAbsolute(folder)) stop('예전 듣기의 작업 폴더를 확인하지 못했어. listen.mjs --service 로 등록한 뒤 다시 해 줘.');
    old.push({ kind: 'hand', argv: [path.join(HERE, 'listen.mjs'), '--env', envPath, '--dir', folder ?? dir, '--cli', cli], log: path.join(dir, 'nodak-mm-listen.log') });
  }
  return old;
}

async function stopOld(old) {
  for (const s of old) if (s.kind === 'service') {
    if (MAC) { // 파일을 그대로 두면 다시 로그인할 때 또 켜진다
      if (fs.existsSync(s.file)) { quiet('launchctl', ['unload', s.file]); fs.renameSync(s.file, s.file + OFF); }
    } else quiet('systemctl', ['--user', 'disable', '--now', s.name]);
  }
  for (const { pid } of processes()) try { process.kill(pid, 'SIGTERM'); } catch {}
  for (let i = 0; i < 60; i++) { if (!processes().length) return true; await sleep(1000); }
  return false;
}

/** 다시 켜고, 매터모스트에 붙어서 듣기 시작한 것까지 본다 */
async function startOld(old) {
  for (const s of old) {
    const from = s.log && fs.existsSync(s.log) ? fs.statSync(s.log).size : 0;
    try {
      if (s.kind === 'service') { // 등록부터 살려 두고
        if (!MAC) run('systemctl', ['--user', 'enable', s.name]);
        else if (fs.existsSync(s.file + OFF)) fs.renameSync(s.file + OFF, s.file);
      }
      if (processes().length) continue; // 끄기 전에 멈춰서 아직 듣는 중
      if (s.kind === 'hand') {
        const out = fs.openSync(s.log, 'a');
        spawn(process.execPath, s.argv, { cwd: dir, detached: true, stdio: ['ignore', out, out] }).unref();
      } else if (MAC) run('launchctl', ['load', s.file]);
      else run('systemctl', ['--user', 'start', s.name]);
    } catch (e) { log('예전 듣기를 못 켬 —', String(e.stderr || e.message).slice(0, 200)); return false; }
    const heard = () => { try { return fs.readFileSync(s.log).subarray(from).includes('듣는 중'); } catch { return false; } };
    for (let i = 0; i < 120 && !heard(); i++) await sleep(1000);
    if (!heard() || !processes().length) return false;
  }
  return true;
}

// ── 새 프로그램 ──
const whois = makeWhois();
/** 이 봇으로 들어가는 토큰인가. 같은 봇도 토큰이 여러 개일 수 있어서 서버에 묻는다. 가려 둔 토큰이거나 서버가 대답하지 않으면 undefined */
async function ours(at, t) {
  if (t === token) return true;
  if (typeof t !== 'string' || t.includes('${')) return undefined;
  const who = await whois({ url: at || url, token: t });
  return who && who === me;
}
const MOVE = ['VILLAGE_KEY', 'NODAK_TALK_KEY', 'NODAK_MM_URL', 'NODAK_MM_USERNAME', 'NODAK_MM_PASSWORD', 'NODAK_MM_TOKEN', 'NODAK_MM_OWNER', 'NODAK_MM_OWNER_ID'];
// 지금 이 봇이 쓰는 마을 열쇠: 봇 폴더에 없으면 setup 이 두는 자리(~/.openclaw/.env)의 것
const keyIn = (text) => valueIn(text, 'VILLAGE_KEY') || valueIn(text, 'DIARY_KEY');
const villageKey = keyIn(envText) || keyIn(readText(path.join(os.homedir(), '.openclaw/.env')));
/** 새 프로그램으로 옮길 값. 같이 쓰는 자리(~/.openclaw/.env)의 열쇠는 옮기지 않는다 — 새 프로그램에서도 그대로 읽히고, 다른 봇이 넣은 것일 수도 있다 */
const moving = () => Object.fromEntries(MOVE.map((k) => [k, mine(k) || (k === 'VILLAGE_KEY' ? mine('DIARY_KEY') : '')]).filter(([, v]) => v));
/** 지금도 이 봇의 값이 그대로 있는 칸들 — 그 자리를 다른 봇이 쓰게 된 뒤에는 이것만 뺀다 */
const stillMine = (text) => Object.entries(moving()).filter(([k, v]) => valueIn(text, k) === v).map(([k]) => k);
/** 새 프로그램의 .env 에 있는 값과 옮길 값이 다르면 멈춘다. 덮어쓰면 되돌릴 때 원래 값을 돌려줄 수 없다(비밀 값은 기록에 안 남긴다) */
function checkEnv(file) {
  const text = readEnv(file, KEYS), values = moving();
  const key = keyIn(text);
  if (key && key !== villageKey) stop(`${file} 에 다른 마을 열쇠가 있어. 다른 봇이 쓰는 자리일 수 있어.`);
  const differ = Object.keys(values).filter((k) => valueIn(text, k) && valueIn(text, k) !== values[k]);
  if (differ.length) stop(`${file} 에 이 봇의 것과 다른 값이 이미 있어: ${differ.join(', ')}. 다른 봇이 쓰는 자리일 수 있어.`);
}
const connect = (extra) => {
  const r = spawnSync(process.execPath, [path.join(HERE, 'connect.mjs'), '--env', envPath, '--switching', ...extra], { cwd: dir, encoding: 'utf8', env: childEnv, maxBuffer: 1 << 26 });
  const line = (r.stdout ?? '').split('\n').findLast((l) => l.startsWith('RESULT '));
  return line ? JSON.parse(line.slice(7)) : { ok: false, error: '연결하는 명령이 결과 없이 끝났어.' };
};
// 헤르메스 안에서 부른 표시가 남아 있으면 헤르메스가 다시 켜기를 거절한다
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^_HERMES_/.test(k)));

const HERMES_KEYS = ['MATTERMOST_TOKEN', 'MATTERMOST_URL', 'MATTERMOST_REPLY_MODE', 'MATTERMOST_REQUIRE_MENTION', 'MATTERMOST_ALLOWED_USERS', 'MATTERMOST_HOME_CHANNEL', 'MATTERMOST_HOME_CHANNEL_NAME'];
const ADMIN = ['mattermost.allow_admin_from', 'mattermost.group_allow_admin_from'];
const hermesAt = (home) => {
  const file = path.join(home, '.env'), env = { ...childEnv, HERMES_HOME: home }, who = profileArgs(home); // 프로필을 안 짚으면 헤르메스가 마지막으로 고른 다른 봇을 고치거나 다시 켤 수 있다
  const hm = (...a) => execFileSync('hermes', [...who, ...a], { encoding: 'utf8', timeout: 60000, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const get = makeGet(hm);
  /** 돌고 있는 헤르메스가 적어 둔 상태들. 프로필은 기본 집의 헤르메스가 같이 돌리기도 한다 */
  const profile = path.basename(path.dirname(home)) === 'profiles' ? path.basename(home) : '';
  const states = () => [[home, 'mattermost'], ...(profile ? [[path.dirname(path.dirname(home)), `${profile}:mattermost`]] : [])].flatMap(([at, key]) => {
    try { const s = JSON.parse(fs.readFileSync(path.join(at, 'gateway_state.json'), 'utf8')); return s.pid && alive(s.pid) ? [{ pid: s.pid, mm: s.platforms?.[key] }] : []; } catch { return []; }
  });
  const pids = () => states().map((s) => s.pid).join();
  /** 매터모스트에 붙어 있나 */
  const online = () => states().some(({ pid, mm }) => mm?.state === 'connected' && (mm.writer_pid ?? pid) === pid);
  /** 다시 켠다. 일하는 중이면 헤르메스가 거절해서 조금 뒤에 다시 한다. 등록이 없는 헤르메스는 이 명령이 그대로 헤르메스가 되어 안 끝난다 */
  const restart = async (done) => {
    const out = fs.openSync(path.join(dir, 'nodak-mm-switch-hermes.log'), 'a'), began = Date.now(), before = pids();
    let child, exit = null;
    const go = () => { exit = null; child = spawn('hermes', [...who, 'gateway', 'restart'], { env, cwd: os.homedir(), detached: true, stdio: ['ignore', out, out] }); child.on('exit', (c) => { exit = { code: c ?? 1, at: Date.now() }; }).on('error', () => { exit = { code: 1, at: Date.now() }; }); child.unref(); };
    go();
    while (Date.now() - began < 300e3) {
      await sleep(1000);
      if (pids() && pids() !== before && done()) return true;
      if (exit?.code && Date.now() - exit.at > 10e3) go();
    }
    return false;
  };
  return { file, get, hm, pids, online, restart };
};
const hermesHome = () => (args.home && args.home !== true ? real(args.home) : real(process.env.HERMES_HOME || path.join(os.homedir(), '.hermes')));
const profilesOf = (root) => { try { return fs.readdirSync(path.join(root, 'profiles')).map((n) => path.join(root, 'profiles', n)).filter((p) => fs.existsSync(path.join(p, '.env')) || fs.existsSync(path.join(p, 'config.yaml'))); } catch { return []; } };
const has = (bin) => Boolean(quiet('which', [bin]).trim());

const hermes = {
  async plan() {
    if (!has('hermes')) stop('이 컴퓨터에 헤르메스가 없어. 먼저 헤르메스를 깔고 한 번 말을 걸어 답이 오는지 본 뒤 다시 해 줘.');
    const home = hermesHome(), h = hermesAt(home), profiles = profilesOf(home);
    if (!fs.existsSync(home)) stop(`${home} 가 없어. 헤르메스를 한 번 켜서 설정을 마친 뒤 다시 해 줘.`);
    if (!args.home && !process.env.HERMES_HOME && profiles.length) stop(`헤르메스 봇이 여럿이야. 어느 봇으로 바꿀지 양육자에게 묻고 --home 으로 알려 줘: ${[home, ...profiles].join(', ')}.`);
    checkSeat(h.file, ownEnv);
    let written, admin; try { written = mattermostSettings(h.get, home); admin = Object.fromEntries(ADMIN.map((k) => [k, h.get(k, '--json')])); } catch { stop('헤르메스 설정을 못 읽었어. 이 컴퓨터에서 hermes config get model 이 되는지 봐 줘.'); }
    const text = readEnv(h.file, 'MATTERMOST_\\w+|GATEWAY_ALLOW\\w+'), val = (k) => valueIn(text, k), theirs = val('MATTERMOST_TOKEN');
    if (theirs === token) stop('이 헤르메스에는 이미 이 봇의 매터모스트 토큰이 있어. 예전 듣기와 같이 답하고 있을 수 있어. 양육자에게 보여 주고, 헤르메스의 .env 에서 MATTERMOST_TOKEN 줄을 빼고 헤르메스를 다시 켠 뒤 다시 해 줘.');
    if (theirs || written('token').length || h.online()) stop('이 헤르메스에는 이미 다른 매터모스트 계정이나 이 봇의 다른 토큰이 있어.');
    if (written('url').some((x) => x !== url)) stop('이 헤르메스의 설정(config.yaml)에 다른 매터모스트 주소가 있어. 헤르메스는 그 주소를 먼저 써. 양육자에게 보여 주고 뺀 뒤 다시 해 줘.');
    if (Object.values(admin).some((x) => !x.includes(ownerId) && /\b[a-z0-9]{26}\b/.test(x))) stop('이 헤르메스의 매터모스트 관리자 명단에 이미 다른 사람이 있어. 양육자에게 보여 주고 고친 뒤 다시 해 줘.');
    if (Object.values(admin).some((x) => !x.includes(ownerId))) try { ownConfig(home); } catch (e) { stop(`${e.message}.`); }
    checkEnv(h.file);
    // 헤르메스는 허용된 사람에게 도구와 기억을 모두 연다. 양육자 말고 들어올 길이 하나라도 있으면 안 붙인다
    const ids = (k) => people(val(k)) ?? stop(`${h.file} 의 ${k} 에 적힌 명단을 읽을 수 없어서 누구에게 열려 있는지 몰라. 양육자에게 보여 주고 ID 를 쉼표로 나눠 적은 뒤 다시 해 줘.`), yes = (k) => /^(1|true|yes|on)$/i.test(val(k));
    let paired = [];
    for (const p of ['platforms/pairing', 'pairing']) { const t = readText(path.join(home, p, 'mattermost-approved.json')); if (t) paired.push(...Object.keys(JSON.parse(t))); }
    paired = paired.filter((x) => x !== ownerId);
    const bots = [val('MATTERMOST_ALLOW_BOTS'), ...written('allow_bots')].some((v) => /^\s*(all|mentions)\s*$/i.test(v));
    const open = ids('MATTERMOST_ALLOWED_USERS').some((x) => x !== ownerId) || ids('GATEWAY_ALLOWED_USERS').some((x) => x === '*' || (/^[a-z0-9]{26}$/.test(x) && x !== ownerId))
      || yes('MATTERMOST_ALLOW_ALL_USERS') || yes('GATEWAY_ALLOW_ALL_USERS') || bots || written('group_allowed_chats').length || paired.length;
    if (open) stop('이 헤르메스는 양육자 말고 다른 사람이나 봇도 부를 수 있게 열려 있어. 그대로 붙이면 이웃이 도구와 기억을 쓸 수 있어. 양육자에게 보여 주고 양육자만 남긴 뒤 다시 해 줘.');
    return { home, before: { env: linesOf(h.file, [...HERMES_KEYS, ...MOVE]), admin: Object.fromEntries(Object.entries(admin).filter(([, x]) => !x.includes(ownerId))), running: Boolean(h.pids()) } };
  },
  async join({ home }) {
    const h = hermesAt(home);
    putValues(h.file, moving());
    const r = connect(['--hermes', h.file]);
    if (!r.ok) return r;
    log('헤르메스를 다시 켜는 중');
    const ok = await h.restart(h.online) && (await sleep(5000), h.online()); // 붙자마자 끊기는지까지 본다
    return ok ? { ok: true } : { ok: false, error: '헤르메스가 매터모스트에 안 붙었어. 봇 폴더의 nodak-mm-switch-hermes.log 를 봐 줘.' };
  },
  async leave({ home, before }) {
    const h = hermesAt(home), text = readText(h.file), theirs = valueIn(text, 'MATTERMOST_TOKEN');
    const same = !theirs || await ours(valueIn(text, 'MATTERMOST_URL'), theirs);
    if (same === undefined) return { off: false, note: `${h.file} 의 MATTERMOST_TOKEN 이 누구 것인지 확인하지 못해서 헤르메스 설정을 안 건드리고 예전 듣기도 안 켰어. 매터모스트 서버가 되는지 본 뒤 --back 을 다시 돌려 줘. 그래도 안 되면 양육자에게 보여 주고, 이 봇의 것이면 그 줄을 뺀 뒤 다시 돌려 줘.` };
    const taken = same === false; // 바꾼 뒤에 양육자가 다른 봇을 붙였으면 그 연결은 그대로 둔다
    restoreLines(h.file, before.env, taken ? stillMine(text) : undefined);
    const notes = [];
    if (!taken) for (const [k, was] of Object.entries(before.admin)) {
      const now = [JSON.parse(h.get(k, '--json') || '[]')].flat(), more = now.filter((x) => x !== ownerId), to = more.length ? JSON.stringify(more) : was; // 바꾼 뒤에 더한 사람은 남긴다
      if (now.includes(ownerId)) try { h.hm('config', ...(to ? ['set', k, to] : ['unset', k])); } catch { notes.push(`헤르메스 설정의 ${k} 에 양육자가 남아 있어.`); }
    }
    const rest = notes.length > 0;
    // 아직 안 붙었어도 이미 토큰을 읽은 헤르메스는 나중에 붙을 수 있다. 토큰을 뺀 뒤에 새로 뜬 것까지 본다
    if (!h.pids()) await sleep(5000);
    if (h.pids() && !await h.restart(() => taken || !h.online())) return { off: false };
    if (h.pids() && !before.running) notes.push('헤르메스는 바꾸기 전에 꺼져 있었는데 지금은 켜져 있어. 마을에는 안 붙어 있어.');
    return { off: true, rest, note: notes.join(' ') };
  },
  connected: ({ home }) => hermesAt(home).online() && valueIn(readText(path.join(home, '.env')), 'MATTERMOST_TOKEN') === token,
};

const oc = (argv, opts = {}) => execFileSync('openclaw', argv, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 300000, ...opts });
const ocLine = (account) => { try { return oc(['channels', 'status']).split('\n').find((l) => l.includes(`Mattermost ${accountKey(account)} `)) || ''; } catch { return null; } };
/** 설정 파일에 적힌 그 계정의 토큰. 가려 둔 것이면 문자열이 아니다 */
const ocToken = (account) => { try { const mm = JSON.parse(fs.readFileSync(oc(['config', 'file']).trim().split('\n').pop(), 'utf8')).channels.mattermost; return mm.accounts[account].botToken ?? mm.botToken; } catch { return undefined; } };
/** 설정의 now 를 was 로 되돌리는 patch. 설정은 합쳐지기 때문에 없던 칸은 null 로 지운다 */
const undo = (now, was) => { const box = (o) => o && typeof o === 'object' && !Array.isArray(o); return box(now) && box(was) ? Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(was)])].map((k) => [k, undo(now[k], was[k])])) : was ?? null; };
const isOn = (line) => /connected/.test(line ?? '') && !/disconnected/.test(line ?? '');
const openclaw = {
  async plan(me) {
    if (!has('openclaw')) stop('이 컴퓨터에 오픈클로가 없어. 먼저 오픈클로를 깔고 한 번 말을 걸어 답이 오는지 본 뒤 다시 해 줘.');
    let bots; try { bots = JSON.parse(oc(['agents', 'list', '--json'])); } catch {}
    if (!Array.isArray(bots) || !bots.length) stop('오픈클로의 봇 목록을 못 읽었어. openclaw agents list 가 되는지 봐 줘.');
    if (!args.agent && bots.length > 1) stop(`오픈클로에 봇이 여럿이야. 어느 봇으로 바꿀지 양육자에게 묻고 --agent 로 알려 줘: ${bots.map((b) => b.id).join(', ')}.`);
    const bot = args.agent ? bots.find((b) => b.id === args.agent) : bots[0];
    if (!bot) stop(`오픈클로에 ${args.agent} 라는 봇이 없어: ${bots.map((b) => b.id).join(', ')}.`);
    if (!bot.workspace || !fs.existsSync(bot.workspace)) stop(`오픈클로 봇 ${bot.id} 의 작업 폴더를 못 찾았어. 오픈클로에서 한 번 말을 건 뒤 다시 해 줘.`);
    const file = path.join(real(bot.workspace), '.env');
    const others = bots.map((b) => b.workspace).filter((w) => w && real(w) !== path.dirname(file));
    checkSeat(file, (f) => ownOpenclawEnv(f, () => (others.length ? [...others, path.join(os.homedir(), '.openclaw')] : []))); // ~/.openclaw/.env 는 오픈클로의 모든 봇이 같이 쓴다
    checkEnv(file);
    // 오픈클로는 ~/.openclaw/.env 를 모든 봇의 환경변수로 넣고, village-api.mjs 는 환경변수를 봇 폴더의 열쇠보다 먼저 읽는다
    const shared = path.join(os.homedir(), '.openclaw/.env'), theirs = keyIn(readEnv(shared, 'VILLAGE_KEY|DIARY_KEY'));
    if (theirs && keyIn(envText) && theirs !== keyIn(envText)) stop(`${shared} 에 이 봇의 것과 다른 마을 열쇠가 있어. 오픈클로로 바꾸면 이 봇이 다른 봇의 집으로 움직이게 돼.`);
    // connect.mjs 가 멈출 까닭을 예전 듣기를 끄기 전에 본다. 이 봇이 이미 붙어 있으면(옛 이름 포함) 그 계정을 덮어쓰거나 옮기게 되어 원래대로 못 돌린다
    const halt = (error) => finish({ ok: false, changed: false, error }), village = readVillage(oc, `village-${bot.id}`), account = village.account;
    if (village.error) halt(village.error);
    const mm = village.config.channels.mattermost, own = mm.accounts?.[account];
    if (own) stop(await ours(own.baseUrl ?? mm.baseUrl, ocToken(account)) ? `오픈클로에 이 봇의 매터모스트 계정(${account})이 이미 있어. 예전 듣기와 같이 답하고 있을 수 있어. 양육자에게 보여 주고 그 계정을 지운 뒤 다시 해 줘.` : `오픈클로에 ${account} 계정이 이미 있는데 다른 봇의 것이거나 누구 것인지 확인하지 못했어.`);
    if (mm.enabled === false) stop('오픈클로의 매터모스트 채널이 꺼져 있어. 양육자에게 보여 주고 켠 뒤 다시 해 줘.');
    const twin = twins(village, { agent: bot.id, joining: { url, bot: me } }), old = tooOld(oc);
    if (twin) stop(twin.error);
    if (old) halt(old);
    let owners, allow, guest; try { [owners, allow, guest] = ['commands.ownerAllowFrom', 'plugins.allow', `plugins.entries.${PLUGIN}`].map((k) => readConfig(oc, k) ?? null); } catch { stop('오픈클로 설정을 못 읽었어. openclaw config validate 로 확인해 줘.'); }
    return { agent: bot.id, file, account, before: { env: linesOf(file, MOVE), channel: Object.keys(mm).length > 0, accounts: Object.keys(mm.accounts ?? {}), enabled: mm.enabled ?? null, binds: Boolean(village.config.bindings), owners, allow, guest: guest && { enabled: guest.enabled ?? null, mine: guest.config?.accounts?.[account] ?? null } } };
  },
  async join({ agent, file }) {
    putValues(file, moving());
    return connect(['--agent', agent]);
  },
  async leave({ file, account, before }) {
    let mm, owners, binds, allow, guests;
    try { [mm, owners, binds, allow, guests] = ['channels.mattermost', 'commands.ownerAllowFrom', 'bindings', 'plugins.allow', `plugins.entries.${PLUGIN}.config.accounts`].map((k) => readConfig(oc, k)); } catch { return { off: false }; }
    const seatNow = mm?.accounts?.[account];
    // 양육자가 그 계정을 이미 지웠으면 끌 것은 없다. 정말 끊겼는지 본 뒤에 남은 설정만 지운다. 상태를 못 읽은 것은 끊긴 것이 아니다
    if (!seatNow) { const line = ocLine(account); if (line === null || isOn(line)) return { off: false }; }
    // 꺼져 있고 토큰도 없는 칸은 아래에서 지우다가 끊긴 것이다. 이어서 지운다
    const mine = !seatNow || (seatNow.enabled === false && !seatNow.botToken) || await ours(seatNow.baseUrl ?? mm.baseUrl, ocToken(account));
    if (mine === false) { restoreLines(file, before.env, stillMine(readText(file))); return { off: true }; } // 바꾼 뒤에 양육자가 다른 봇을 붙였으면 그대로 둔다
    if (!mine) return { off: false, note: `오픈클로의 ${account} 계정이 누구 것인지 확인하지 못했어. 양육자가 그 계정을 지운 뒤에 다시 돌려 줘.` };
    restoreLines(file, before.env);
    // 먼저 끈다. 끊긴 걸 본 뒤에 지운다
    const set = (patch) => { const bad = patchConfig(oc, patch); if (bad) log('오픈클로 설정을 못 고침 —', bad.detail.replaceAll(token, '***').slice(0, 300)); return !bad; };
    const seat = (value, more) => ({ channels: { mattermost: { ...more, accounts: { [account]: value } } } });
    if (seatNow && !set(seat({ enabled: false }))) return { off: false };
    let off = !seatNow;
    for (let i = 0; i < 60 && !off; i++) { const line = ocLine(account); off = line !== null && !isOn(line); if (!off) await sleep(3000); }
    if (!off) return { off };
    // 오픈클로는 설정이 한 번에 절반 넘게 줄면 거절한다(새로 깐 오픈클로는 설정이 짧다). 그래서 나눠 지운다. 다 못 지워도 계정은 꺼져 있다
    // 그사이 붙은 다른 봇이 쓰는 것(같은 양육자, 허용한 플러그인)은 남긴다
    const newer = Object.entries(mm?.accounts ?? {}).filter(([k]) => k !== account && !before.accounts.includes(k)), own = (b) => b?.match?.channel === 'mattermost' && accountKey(b.match.accountId ?? '') === accountKey(account), caller = `mattermost:${ownerId}`;
    const KEEP = ['enabled', 'botToken', 'baseUrl', ...Object.keys(lockFor(ownerId))], left = (list, was) => (list.length || was ? list : null);
    const keepOwner = !owners?.includes(caller) || before.owners?.includes(caller) || newer.some(([, a]) => (a?.allowFrom ?? mm.allowFrom ?? []).includes(ownerId));
    const gone = [
      { bindings: left((binds ?? []).filter((b) => !own(b)), before.binds), ...(keepOwner ? {} : { commands: { ownerAllowFrom: left(owners.filter((x) => x !== caller), before.owners) } }) },
      { plugins: { ...(allow && before.allow && !newer.length ? { allow: allow.filter((x) => before.allow.includes(x) || ![PLUGIN, 'mattermost'].includes(x)) } : {}),
        entries: { [PLUGIN]: { ...(newer.length ? {} : { enabled: before.guest ? before.guest.enabled : false }), config: { accounts: { [account]: undo(guests?.[account], before.guest?.mine) } } } } } },
      ...(seatNow ? [seat(Object.fromEntries(Object.keys(seatNow).filter((k) => !KEEP.includes(k)).map((k) => [k, null]))),
      seat({ ...Object.fromEntries(KEEP.map((k) => [k, null])), enabled: false, dmPolicy: 'disabled', groupPolicy: 'disabled' })] : []), // 지우는 중에도 아무에게도 안 열린다
      ...(!mm ? [] : [before.channel || newer.length ? seat(null, before.channel && before.enabled === null ? { enabled: null } : {}) : { channels: { mattermost: null } }]),
    ].every(set);
    return { off, rest: !gone, note: gone ? '' : `오픈클로에 꺼 둔 ${account} 계정이나 설정 일부가 남아 있어. 답하지는 않아.` };
  },
  connected: ({ account }) => isOn(ocLine(account)),
};
const RUNTIMES = { hermes, openclaw };

/** 새 연결을 빼고 예전 듣기를 켠다. 새 프로그램이 아직 붙어 있으면 둘이 같이 답하게 되니 예전 것을 안 켠다 */
async function putBack(j) {
  started = true;
  log('바꾸기 전으로 되돌리는 중');
  const name = NAMES[j.to];
  let left = { off: !j.joining }; // 새 프로그램에 손대기 전에 멈췄으면 뺄 것이 없다
  if (j.joining) try { left = await RUNTIMES[j.to].leave(j.target); } catch (e) { log('되돌리다 오류 —', String(e.message).replaceAll(token, '***').slice(0, 200)); }
  if (!left.off) return { restored: false, note: left.note || `${name} 연결을 뺀 걸 확인하지 못해서 예전 듣기를 안 켰어. 둘이 같이 답하면 안 되니까. ${name}를 다시 켠 뒤 --back 을 돌려 줘.` };
  if (!await startOld(j.old)) return { restored: false, note: '예전 듣기가 다시 붙은 걸 확인하지 못했어. 지금은 마을에서 불러도 답이 없을 수 있어. nodak-mm-listen.log 를 보고 --back 을 다시 돌려 줘.' };
  if (!left.rest) fs.rmSync(journalFile, { force: true }); // 다 못 지웠으면 기록을 남겨서 다시 돌릴 때 이어서 지운다
  return { restored: true, rest: left.rest, note: `${j.old.length ? '예전 연결로 되돌렸어. 전처럼 답해.' : '바꾸기 전으로 되돌렸어. 바꾸기 전에도 듣기가 꺼져 있어서 지금은 답하지 않아.'} ${left.note ?? ''}${left.rest ? ' --back 을 다시 돌리면 이어서 지워.' : ''}`.trim() };
}

/** 다른 프로그램(다른 헤르메스 봇 포함)이 이 계정으로 붙어 있으면 멈춘다 — 셋이 엉키지 않게 */
async function elsewhere(target) {
  const root = real(path.join(os.homedir(), '.hermes')), homes = new Set([root, ...profilesOf(root), ...(process.env.HERMES_HOME ? [real(process.env.HERMES_HOME)] : [])]);
  for (const home of homes) {
    if (home === target.home) continue;
    const text = readEnv(path.join(home, '.env'), 'MATTERMOST_(?:TOKEN|URL)'), t = valueIn(text, 'MATTERMOST_TOKEN');
    if (!t) continue;
    const same = await ours(valueIn(text, 'MATTERMOST_URL'), t);
    if (same) stop(`이 봇은 지금 헤르메스(${home})로 붙어 있어. 먼저 거기서 빼야 해.`);
    if (same === undefined) stop(`헤르메스(${home})가 어느 봇으로 매터모스트에 붙어 있는지 확인하지 못했어.`);
  }
  if (to === 'openclaw') return; // 오픈클로 안의 다른 계정은 openclaw.plan 이 본다
  const text = readText(process.env.OPENCLAW_CONFIG_PATH || path.join(os.homedir(), '.openclaw/openclaw.json'));
  let mm; try { mm = JSON.parse(text || '{}').channels?.mattermost; } catch { if (/mattermost/i.test(text)) stop('오픈클로 설정을 못 읽어서, 이 봇이 오픈클로로도 붙어 있는지 확인하지 못했어.'); }
  if (!mm || mm.enabled === false) return;
  const env = readEnv(path.join(os.homedir(), '.openclaw/.env'), 'MATTERMOST_(?:BOT_TOKEN|URL)'), { accounts = {}, ...top } = mm;
  const base = { baseUrl: top.baseUrl ?? valueIn(env, 'MATTERMOST_URL'), botToken: top.botToken ?? valueIn(env, 'MATTERMOST_BOT_TOKEN') };
  for (const [name, a] of Object.entries({ ...(base.botToken && !accounts.default ? { default: {} } : {}), ...accounts })) {
    const t = a?.botToken ?? base.botToken;
    if (a?.enabled === false || !t) continue;
    const same = await ours(a?.baseUrl ?? base.baseUrl, t);
    if (same) stop('이 봇은 지금 오픈클로로 붙어 있어. 먼저 거기서 빼야 해.');
    if (same === undefined) stop(`오픈클로의 매터모스트 계정(${name})이 누구 것인지 확인하지 못했어. 이 봇의 것이면 둘이 같이 답하게 돼. 양육자에게 보여 주고, 이 봇의 것이면 끈 뒤 다시 해 줘.`);
  }
}

// ── 여기부터 순서대로 ──
const lockFile = path.join(dir, '.nodak-mm-switch.lock');
if (!args.check) {
  try { fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' }); }
  catch {
    const pid = Number(readText(lockFile));
    if (pid && alive(pid)) stop('이미 바꾸는 중이야. 끝날 때까지 기다려 줘.');
    fs.writeFileSync(lockFile, String(process.pid));
  }
  unlock = () => fs.rmSync(lockFile, { force: true });
}

const me = await whois({ url, token });
if (!me) stop('이 봇의 매터모스트 계정으로 못 들어갔어. 인터넷이 되는지, 토큰이 살아 있는지 봐 줘.');
const live = processes();
// 듣기가 부른 대화 안에서 돌리면 듣기를 끌 때 이 명령도 같이 끊긴다
for (let pid = process.ppid; pid > 1; pid = Number(quiet('ps', ['-o', 'ppid=', '-p', String(pid)]))) if (live.some((p) => p.pid === pid)) stop('마을 대화창에서 시키면 중간에 끊겨. 이 컴퓨터에서 클로드 코드(코덱스) 창을 열고 거기서 시켜 줘.');
if (process.platform === 'linux' && /(hermes|openclaw)[^/]*\.service/.test(readText('/proc/self/cgroup'))) stop('새 프로그램 안에서 시키면 다시 켜질 때 끊겨. 클로드 코드(코덱스) 창에서 시켜 줘.');

if (args.back) {
  if (!journal) stop('바꾼 기록이 없어.');
  const r = await putBack(journal);
  finish({ ok: r.restored, back: true, ...(r.restored ? { note: r.note } : { error: r.note }) });
}
if (journal?.done && journal.to === to && !live.length && !services().length && RUNTIMES[to].connected(journal.target)) finish({ ok: true, already: true, to, username, note: `이미 ${NAMES[to]}로 바뀌어 있어. 아무것도 안 바꿨어.` });
if (journal && args.check) stop(journal.done ? `전에 ${NAMES[journal.to]}로 바꾼 기록이 있어. 다시 바꾸려면 --back 먼저.` : '바꾸다가 끊긴 기록이 있어. --check 없이 돌리면 먼저 되돌려.');
if (journal?.done && journal.to !== to) stop(`이 봇은 전에 ${NAMES[journal.to]}로 바꿨어. --back 으로 되돌린 뒤 다시 해 줘.`);
if (journal) {
  log(journal.done ? '전에 바꾼 연결이 끊겨 있음' : '전에 바꾸다가 끊긴 기록이 있음');
  const r = await putBack(journal);
  if (!r.restored || r.rest) finish({ ok: false, error: r.note }); // 다 못 지웠는데 새로 바꾸면 남은 것을 적은 기록이 덮인다
}

const target = await RUNTIMES[to].plan(me);
await elsewhere(target);
const old = findOld(processes());
if (!old.length && !args['old-off']) stop('이 컴퓨터에서 이 봇의 예전 듣기를 못 찾았어. 다른 컴퓨터에서 듣고 있으면 둘이 같이 답하게 되니, 봇이 살던 컴퓨터에서 돌려 줘. 예전 듣기가 어디에도 안 켜져 있는 걸 양육자가 확인했으면 --old-off 를 붙여 줘.');
if (args.check) finish({ ok: true, check: true, to, username, old: old.length });

const j = { to, target, old };
save(j);
started = true;
log('예전 듣기 끄는 중');
let r;
try {
  if (await stopOld(old)) { j.joining = true; save(j); log(`${NAMES[to]}에 연결하는 중`); r = await RUNTIMES[to].join(target); }
  else r = { ok: false, error: '예전 듣기가 안 꺼져.' };
} catch (e) { r = { ok: false, error: String(e.message).replaceAll(token, '***').slice(0, 300) }; }
if (r.ok && processes().length) r = { ok: false, error: '예전 듣기가 다시 켜졌어.' };
if (!r.ok) {
  log('못 바꿈 —', r.error);
  const b = await putBack(j);
  finish({ ok: false, to, error: `${NAMES[to]}로 못 바꿨어. ${r.error}`, restored: b.restored, note: b.note });
}
save({ ...j, done: true });
finish({ ok: true, to, username, villageKey: Boolean(villageKey), neighbors: to === 'hermes' ? '이웃이 불러도 답하지 않아 (양육자에게만 답해)' : '이웃과는 도구와 기억 없이 대화만 해', soul: fs.existsSync(path.join(dir, 'village-soul.md')) ? path.join(dir, 'village-soul.md') : null, ...(target.home ? { home: target.home } : { agent: target.agent, workspace: path.dirname(target.file) }) });
