#!/usr/bin/env node
// 이미 매터모스트에 붙은 오픈클로 봇에 이웃 보호를 켜고 끈다 — 양육자가 아닌 사람·봇이 부르면 도구·기억 없이 대화만.
//   nohup node guard.mjs --env ./.env --agent <agentId> > nodak-mm-guard.log 2>&1 &          켜기 (여러 번 돌려도 같다)
//   node guard.mjs --env ./.env --agent <agentId> --check                                    켜져 있는지 확인 (아무것도 안 바꾼다)
//   nohup node guard.mjs --env ./.env --agent <agentId> --off > nodak-mm-guard.log 2>&1 &    켜기 전으로 되돌리기
// 문에 관한 칸(허용 명단·정책)과 우리 플러그인 칸만 바꾼다. 다른 설정은 안 건드린다.
// 켜짐·닫힘은 설정 파일이 아니라 돌고 있는 게이트웨이에게 물어서 말한다. 게이트웨이를 스스로 다시 띄우지 않는다.
// 설정이 적용되면서 내 턴이 끊길 수 있어서 백그라운드로 돌린다. 결과는 마지막 줄 RESULT {...} 한 줄.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PLUGIN, lockFor, isLock, othersIn, saveDoor, dropDoor, firstDoor, installGuest, guestPlugins, nameIn, guestReady, lookGuard, MAYBE_OPEN, ONLY_SHUT, RECHECK, patchConfig, readConfig, readVillage, tooOld, twins } from './guest-guard.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] === undefined || process.argv[i + 1].startsWith('--') ? true : process.argv[++i];
}
const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);
const finish = (o) => { console.log('RESULT ' + JSON.stringify(o)); process.exit(o.ok ? 0 : 1); };
const oc = (argv, opts = {}) => execFileSync('openclaw', argv, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 300000, shell: process.platform === 'win32', ...opts });
const getJson = (p) => { try { return JSON.parse(oc(['config', 'get', p, '--json'])); } catch { return undefined; } };

const envPath = args.env || './.env';
const ownerId = fs.existsSync(envPath) ? (fs.readFileSync(envPath, 'utf8').match(/^NODAK_MM_OWNER_ID=(.*)$/m) || [])[1]?.trim() : '';
if (!args.agent || args.agent === true) finish({ ok: false, error: '--agent <내 agentId>를 꼭 넣어 줘 (openclaw agents list).' });
const wanted = args.account && args.account !== true ? String(args.account) : `village-${args.agent}`;
let ACCOUNT = wanted, village;
let cells = {}; // 끌 때 보는 지금 계정 칸들
if (args.off) {
  try { cells = readConfig(oc, 'channels.mattermost.accounts') ?? {}; } catch { finish({ ok: false, account: wanted, error: '오픈클로 설정을 못 읽어서 아무것도 안 바꿨어. openclaw config validate 로 확인하고 다시 해 줘.' }); }
  ACCOUNT = nameIn(cells, wanted);
} else {
  village = readVillage(oc, wanted);
  const no = (error, more) => finish({ ok: false, account: ACCOUNT, guard: false, error, ...more });
  if (village.error) no(`${village.error} ${MAYBE_OPEN}${args.check ? ` ${RECHECK}` : ''}`);
  ACCOUNT = village.account;
  const old = tooOld(oc);
  if (old) no(`${old} ${MAYBE_OPEN}`);
  const { mine, own } = village;
  if (!own && !mine) no(`${ACCOUNT} 계정이 없어. 아직 안 붙었으면 connect.mjs, 옛 이름이면 --account <계정 이름>.`);
  // 여기서 안 붙는 계정은 플러그인도 못 붙는다 — 문만 잠기고 이웃에게 답을 못 하게 되니 바꾸기 전에 멈춘다
  if (!mine?.on) no(`${ACCOUNT} 계정이 꺼져 있거나 오픈클로가 주소·토큰을 못 읽어서 안 바꿨어. openclaw channels status --probe 로 확인하고 다시 해 줘. ${MAYBE_OPEN}`);
  if (!mine.probe?.ok) no(`오픈클로가 ${ACCOUNT} 계정으로 매터모스트에 못 들어가고 있어서 안 바꿨어. openclaw channels status --probe 로 확인하고 다시 해 줘. ${MAYBE_OPEN}`, { detail: String(mine.probe?.error ?? '').slice(0, 200) });
  const twin = twins(village, { agent: args.agent });
  if (twin) no(twin.error, { accounts: twin.accounts, unknown: twin.unknown });
  if (args.check) {
    const { ok, error, state } = lookGuard(oc, ACCOUNT, ownerId);
    finish({ ok, account: ACCOUNT, guard: ok, error, state });
  }
}

const cfgPath = oc(['config', 'file']).trim().split('\n').pop();
const backup = `${cfgPath}.bak-nodak-mm-guard-${Date.now()}`;
fs.copyFileSync(cfgPath, backup);
const write = (patch) => {
  const bad = patchConfig(oc, patch);
  if (bad) finish({ ok: false, error: bad.error, detail: bad.detail.slice(0, 400), backup });
};

if (args.off) {
  let mine; try { mine = readConfig(oc, `plugins.entries.${PLUGIN}.config.accounts`) ?? {}; } catch { finish({ ok: false, account: ACCOUNT, error: '켜기 전 값의 기록을 못 읽어서 아무것도 안 바꿨어. openclaw config validate 로 확인하고 다시 해 줘.', backup }); }
  const cell = cells[ACCOUNT], kept = mine[ACCOUNT]?.before;
  const before = kept && !isLock(kept) ? kept : isLock(cell) ? firstDoor(cfgPath, [ACCOUNT], cell) : undefined;
  if (!before && isLock(cell)) finish({ ok: false, account: ACCOUNT, error: `${ACCOUNT} 의 켜기 전 값이 기록에 없어서 안 되돌렸어. 설정에는 문이 잠긴 그대로야. 켤 때 남긴 백업 파일(openclaw.json.bak-nodak-mm-…)에 처음 값이 있을 수 있어. 양육자에게 보여 주고 어떤 값으로 열지 정해 줘.`, backup });
  if (!before) finish({ ok: false, error: `${ACCOUNT} 의 켜기 전 값이 없어서 안 바꿨어. 켤 때 남긴 백업 파일(openclaw.json.bak-nodak-mm-…)을 봐 줘.`, backup });
  const keys = Object.keys(lockFor('')), now = Object.keys(cell ?? {});
  // 계정 칸이 원래 없었으면 우리가 만든 칸을 통째로 뺀다 — 빈 칸으로 두면 오픈클로가 기본값을 채워서 바로 적은 값을 안 물려받는다. 그사이 다른 값이 들어왔으면 문만 뺀다
  const door = before.none && now.every((k) => keys.includes(k)) ? null : Object.fromEntries(keys.map((k) => [k, before[k] ?? null]));
  const last = Object.keys(mine).length === 1;
  write({ channels: { mattermost: { accounts: { [ACCOUNT]: door } } }, ...(mine[ACCOUNT] ? { plugins: { entries: { [PLUGIN]: { ...(last ? { enabled: false } : {}), config: { accounts: { [ACCOUNT]: null } } } } } } : {}) });
  let left; try { left = (readConfig(oc, 'channels.mattermost.accounts') ?? {})[ACCOUNT]; } catch { left = cell; }
  const look = (c) => JSON.stringify(keys.map((k) => c?.[k] ?? null));
  if (look(left) === look(cell) && look(cell) !== look(door)) finish({ ok: false, account: ACCOUNT, error: '설정을 넣었는데 문이 바뀐 걸 확인하지 못해서 안 되돌린 것으로 봐 줘. 켜기 전 값은 그대로 남아 있어. openclaw config validate 로 확인하고 다시 해 줘.', backup });
  dropDoor(cfgPath, ACCOUNT);
  finish({ ok: true, account: ACCOUNT, guard: false, restored: before, warning: '이웃이 부르면 켜기 전 설정대로 움직여 (이웃도 도구를 쓰게 할 수 있어). 게이트웨이에서 도는 일이 있으면 그 일이 끝난 뒤에 바뀔 수 있어', backup });
}

if (!ownerId) finish({ ok: false, error: `${envPath}에 NODAK_MM_OWNER_ID가 없어서 안 바꿨어. node join.mjs --owner <양육자 아이디>로 양육자를 먼저 걸어 줘.`, backup });
const others = othersIn(village.door, ownerId);
if (others.length) finish({ ok: false, error: `${ACCOUNT} 허용 명단에 양육자 말고 다른 사람이 있어서 안 바꿨어. 그 사람도 도구를 쓸 수 있는 상태야. 양육자에게 보여 주고 명단에서 뺀 뒤 다시 해 줘.`, others, backup });
const before = firstDoor(cfgPath, [ACCOUNT], village.own);
if (before) saveDoor(cfgPath, ACCOUNT, before);
// 문을 먼저 따로 닫는다. 플러그인 설정과 같이 넣으면, 플러그인이 다른 봇의 이웃 답을 만드는 동안 문까지 안 닫힌다
log('문 닫는 중. 게이트웨이에서 다른 일이 돌고 있으면 5분 넘게 걸릴 수 있어');
write({ channels: { mattermost: { accounts: { [ACCOUNT]: lockFor(ownerId) } } } });
log('문 설정 저장함. 돌고 있는 게이트웨이에 적용됐는지 확인하는 중');
const door = await guestReady(oc, ACCOUNT, ownerId, false, 60e3);
const installed = installGuest(oc, log);
write({ plugins: guestPlugins(getJson, ACCOUNT, before) });
log('이웃 대화 설정 저장함. 켜졌는지 확인하는 중');
const ready = await guestReady(oc, ACCOUNT, ownerId, installed);
// 문이 적용된 뒤에 플러그인 설정만 밀려 있으면 문은 닫힌 그대로다
finish(ready.ok ? { ok: true, account: ACCOUNT, guard: true, backup }
  : { ok: false, account: ACCOUNT, guard: false, error: door.shut && ready.late ? ONLY_SHUT : ready.error, state: ready.state, backup });
