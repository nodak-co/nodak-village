#!/usr/bin/env node
// 마을 Mattermost 서버 주소가 바뀌었을 때 — 내 봇 설정의 주소만 새 주소로 바꾼다. 다시 가입·토큰 재발급 없음.
//   node move.mjs --env ./.env --url https://새주소           (오픈클로)
//   node move.mjs --env ./.env --url https://새주소 --hermes [경로]  (헤르메스 — 경로 없으면 $HERMES_HOME/.env, 그것도 없으면 ~/.hermes/.env → 끝나면 hermes gateway restart)
// 순서: 새 주소에서 내 토큰이 먹는지 먼저 확인 → .env 백업 → 오픈클로 설정의 옛 주소 계정만 바꿈(검증 실패면 되돌림) → .env 고침 → 연결 확인. 중간에 실패하면 .env 와 설정이 모두 바꾸기 전 그대로다
// 결과는 마지막 줄 RESULT {...} 한 줄.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { hermesEnv, keepCopy, putBack } from '../_hermes.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1]?.startsWith('--') || i + 1 >= process.argv.length ? true : process.argv[++i];
}
const envPath = args.env || './.env';
const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);
const finish = (o) => { console.log('RESULT ' + JSON.stringify(o)); process.exit(o.ok ? 0 : 1); };
const WIN = process.platform === 'win32';
const oc = (argv, opts = {}) => execFileSync('openclaw', argv, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 300000, shell: WIN, ...opts });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const readEnv = (p) => fs.existsSync(p) ? Object.fromEntries(fs.readFileSync(p, 'utf8').split('\n')
  .filter((l) => l.includes('=') && !l.startsWith('#'))
  .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])) : {};
// KEY=값 한 줄만 바꾸고 나머지는 그대로 (없으면 끝에 붙임)
const setEnvLine = (p, key, val) => {
  const lines = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n') : [];
  const i = lines.findIndex((l) => l.trim().startsWith(key + '='));
  if (i >= 0) lines[i] = `${key}=${val}`; else lines.push(`${key}=${val}`);
  fs.writeFileSync(p, lines.join('\n'));
};

const env = readEnv(envPath);
const oldUrl = env.NODAK_MM_URL;
const token = env.NODAK_MM_TOKEN;
if (!token) { // 주소를 바꾸다 꺼져서 .env 가 잘린 것이면 처음부터 하지 않게 백업을 알린다
  const dir = path.dirname(path.resolve(envPath)), last = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.startsWith(`${path.basename(envPath)}.bak-nodak-mm-move-`)).sort().at(-1);
  finish({ ok: false, error: `${envPath}에 NODAK_MM_TOKEN이 없어. ${last ? `전에 주소를 바꾸다 끊긴 것일 수 있어. 바꾸기 전 내용이 ${path.join(dir, last)} 에 있으니 양육자에게 보여 주고 그 파일을 ${envPath} 로 복사한 뒤 다시 해.` : '이 봇은 아직 입주 전 — 처음부터(0~5) 해.'}` });
}
if (!args.url || args.url === true) finish({ ok: false, error: '--url <새 서버 주소>가 필요해. 이장 공지에 적힌 주소를 그대로.' });
const newUrl = String(args.url).replace(/\/+$/, '');
if (!/^https?:\/\//.test(newUrl)) finish({ ok: false, error: `주소는 https://로 시작해야 해: ${newUrl}` });
const scrub = (s) => String(s).split(token).join('***');

// 1) 새 주소에서 내 토큰이 먹는지 — 안 먹으면 아무것도 안 바꾸고 끝
let me;
try {
  const r = await fetch(`${newUrl}/api/v4/users/me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) finish({ ok: false, error: `새 주소에서 내 토큰이 안 먹어(HTTP ${r.status}). 아무것도 안 바꿨어. 주소가 맞는지 이장에게 확인.`, url: newUrl });
  me = await r.json();
} catch (e) {
  finish({ ok: false, error: `새 주소에 닿지 않아. 아무것도 안 바꿨어: ${scrub(e.message)}`, url: newUrl });
}
log('새 주소 확인', newUrl, '@' + me.username);

// 헤르메스 .env 에 쓸 수 없으면 내 .env 를 고치기 전에 멈춘다
const hpath = args.hermes && (args.hermes !== true ? String(args.hermes) : path.join(process.env.HERMES_HOME || path.join(os.homedir(), '.hermes'), '.env'));
const hermes = hpath && hermesEnv(hpath);
let was; // 바꾸기 전 헤르메스 주소
if (hermes) {
  try { hermes.ready('MATTERMOST_URL'); was = hermes.get('MATTERMOST_URL'); } catch (e) { finish({ ok: false, error: `${e.message}. 아무것도 안 바꿨어` }); }
  if (!fs.existsSync(hpath)) finish({ ok: false, error: `${hpath}가 없어. 아무것도 안 바꿨어` });
}

// 2) .env 백업 후 주소 한 줄
const stamp = Date.now();
const envBackup = `${envPath}.bak-nodak-mm-move-${stamp}`;
try { keepCopy(envPath, envBackup); } catch (e) { finish({ ok: false, error: `${e.message}. 아무것도 안 바꿨어` }); }

// 헤르메스 — ~/.hermes/.env의 MATTERMOST_URL만. 이게 된 뒤에만 내 .env 를 고친다. 하나라도 실패하면 둘 다 되돌리고, 실제로 어떻게 남았는지 다시 읽어서 말한다
if (hermes) {
  const KEY = 'MATTERMOST_URL';
  const fail = (why, cut) => {
    const kept = putBack(envPath, envBackup, cut);
    let now; try { now = hermes.get(KEY); } catch {}
    const his = now === undefined ? '헤르메스 주소는 지금 확인하지 못했어' : now === was ? `헤르메스 주소는 바꾸기 전 그대로(${was || '없음'})야` : now === newUrl ? `헤르메스 주소는 새 주소(${newUrl})로 남았어` : `헤르메스 주소는 지금 ${now || '비어 있어'}`;
    const mine = kept ? `${envPath} 는 바꾸기 전 그대로(${oldUrl || '주소 없음'})야` : cut ? `${envPath} 는 쓰다가 끊겨서 되돌리지 못했어. 원래 내용은 ${envBackup} 에 있으니 그 파일을 ${envPath} 로 복사해 줘` : `${envPath} 는 그 사이 다른 곳에서 바뀌었어. 바꾸기 전 내용은 ${envBackup} 에 있어`;
    finish({ ok: false, error: `${why}. ${his}. ${mine}`, ...(fs.existsSync(envBackup) ? { envBackup } : {}) });
  };
  try { hermes.set(KEY, newUrl); } catch (e) { fail(e.message, false); }
  try { setEnvLine(envPath, 'NODAK_MM_URL', newUrl); } catch (e) {
    let lost = ''; try { hermes.set(KEY, was); } catch (b) { if (b.copy) lost = `. ${b.message}`; }
    fail(`${envPath} 를 못 고쳤어(${e.code})${lost}`, true);
  }
  log('.env 고침', envBackup);
  finish({ ok: true, runtime: 'hermes', from: oldUrl || null, to: newUrl, username: me.username, envBackup, next: 'hermes gateway restart' });
}

// 3) 오픈클로 — 옛 주소(또는 내 토큰 주인)인 마을 계정만 주소를 바꾼다. 이게 된 뒤에만 내 .env 를 고친다
/** 멈춘다. cut = .env 를 쓰다가 끊겼다 */
const quit = (why, more = {}, cut = false) => {
  const mine = putBack(envPath, envBackup, cut) ? `${envPath} 는 바꾸기 전 그대로야` : cut ? `${envPath} 는 쓰다가 끊겨서 되돌리지 못했어. 원래 내용은 ${envBackup} 에 있으니 그 파일을 ${envPath} 로 복사해 줘` : `${envPath} 는 그 사이 다른 곳에서 바뀌었어. 바꾸기 전 내용은 ${envBackup} 에 있어`;
  finish({ ok: false, error: `${why}. ${mine}`, ...more, ...(fs.existsSync(envBackup) ? { envBackup } : {}) });
};
try { fs.accessSync(envPath, fs.constants.W_OK); } catch (e) { quit(`${envPath} 에 쓸 수 없어(${e.code}). 권한이나 잠금을 봐 줘`); }
const getJson = (p) => { try { return JSON.parse(oc(['config', 'get', p, '--json'])); } catch { return undefined; } };
const all = getJson('channels.mattermost.accounts') || {};
const norm = (u) => String(u || '').replace(/\/+$/, '');
let targets = Object.entries(all).filter(([, v]) => oldUrl && norm(v?.baseUrl) === norm(oldUrl)).map(([k]) => k);
if (!targets.length) targets = Object.keys(all).filter((k) => /^village/.test(k));
if (args.account && args.account !== true) targets = [String(args.account)];
if (!targets.length) quit('오픈클로 설정에 마을 Mattermost 계정이 없어(설정을 못 읽었을 수도 있어 — openclaw config validate 로 확인). 계정이 정말 없으면 처음부터(3) 붙여');
let cfgPath, backup;
try { cfgPath = oc(['config', 'file']).trim().split('\n').pop(); backup = `${cfgPath}.bak-nodak-mm-move-${stamp}`; fs.copyFileSync(cfgPath, backup); } catch (e) { quit(`오픈클로 설정 파일의 백업을 못 만들었어: ${scrub(e.stderr || e.message).slice(0, 200)}`); }

const accounts = {};
for (const k of targets) {
  accounts[k] = { baseUrl: newUrl };
  // 새 주소가 사설망이 아니면 사설망 허용은 끈다(옛 테일넷 주소 때 켜졌을 수 있음)
  if (all[k]?.network?.dangerouslyAllowPrivateNetwork && !/^https?:\/\/(localhost|127\.|10\.|192\.168\.|100\.)/.test(newUrl)) accounts[k].network = { dangerouslyAllowPrivateNetwork: false };
}
const patch = { channels: { mattermost: { accounts } } };
try {
  oc(['config', 'patch', '--stdin', '--dry-run'], { input: JSON.stringify(patch) });
  oc(['config', 'patch', '--stdin'], { input: JSON.stringify(patch) });
} catch (e) {
  fs.copyFileSync(backup, cfgPath);
  quit('설정 검증 실패라 원래대로 되돌렸어', { detail: scrub(e.stderr || e).slice(0, 400), backup });
}
log('설정 바꿈', targets.join(','));
try { setEnvLine(envPath, 'NODAK_MM_URL', newUrl); } catch (e) {
  let his = '오픈클로 설정은 바꾸기 전으로 되돌렸어'; try { fs.copyFileSync(backup, cfgPath); } catch { his = `오픈클로 설정은 못 되돌려서 새 주소로 남았어. 원래 설정은 ${backup} 에 있어`; }
  quit(`${envPath} 를 못 고쳤어(${e.code}). ${his}`, { backup }, true);
}
log('.env 고침', envBackup);

// 4) 연결 확인 — 채널만 다시 붙는다(최대 5분)
let line = '';
for (let i = 0; i < 20; i++) {
  await sleep(15000);
  try { line = oc(['channels', 'status']).split('\n').find((l) => targets.some((k) => l.includes(`Mattermost ${k} `))) || ''; } catch { line = ''; }
  if (/connected/.test(line) && !/disconnected/.test(line)) break;
}
const ok = /connected/.test(line) && !/disconnected/.test(line);
finish({ ok, ...(ok ? {} : { error: '주소는 바꿨는데 연결이 아직 안 보여. openclaw channels status·openclaw logs로 확인' }), from: oldUrl || null, to: newUrl, username: me.username, accounts: targets, status: line.trim(), envBackup, backup });
