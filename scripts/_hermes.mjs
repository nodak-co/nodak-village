// 헤르메스로 사는 봇의 설정 값은 헤르메스 명령으로 하나씩만 읽고 쓴다. 헤르메스 비밀 파일을 우리가 통째로 열지 않는다
// (그 파일에는 모델 열쇠 등 마을과 상관없는 값도 있다). 파일의 그 줄을 직접 다루는 옛 길은 아래 셋일 때만:
//   hermes 명령이 아예 없음 · 이 명령을 모르는 옛 헤르메스(인자 오류로 확인) · .env 가 아닌 파일을 콕 집어 줌
// 그 밖의 실패(일시 오류·시간 초과)는 빈 값으로 보지 않고 멈춘다 — 빈 값으로 보면 「모두에게 열림」을 놓치거나 옛 열쇠로 덮어쓴다
import { accessSync, constants, copyFileSync, existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync, chmodSync, mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";

const real = (p) => { try { return join(realpathSync.native(dirname(resolve(p))), basename(p)); } catch { return resolve(p); } };
const stop = (msg) => { throw Object.assign(new Error(msg), { hermes: true }); };
// 이 집의 프로필. 안 적으면 헤르메스가 「마지막으로 고른 프로필」로 가서 다른 봇의 값을 바꿀 수 있다
export const profileArgs = (home) => ["--profile", basename(dirname(resolve(home))) === "profiles" ? basename(resolve(home)) : "default"];

/** 링크를 끝까지 따라가 실제로 쓰일 자리를 찾는다. 그 파일은 아직 없어도 된다. 링크가 서로 돌거나 가리키는 폴더가 없으면 멈춘다 */
export function linkEnd(file) {
  const seen = [];
  for (let at = resolve(file); ; ) {
    try { at = join(realpathSync.native(dirname(at)), basename(at)); }
    catch { if (!seen.length) return at; stop(`${file} 은 링크인데, 가리키는 폴더 ${dirname(at)} 가 없거나 열 수 없어. 그 폴더를 만들거나 링크를 고쳐 줘`); }
    if (seen.includes(at)) stop(`${file} 은 링크인데, 링크끼리 서로 가리켜서 실제 파일이 없어. 링크를 지우거나 고쳐 줘`);
    seen.push(at);
    let to; try { to = readlinkSync(at); } catch { return at; }
    at = isAbsolute(to) ? to : `${dirname(at)}${sep}${to}`;
  }
}
const dirOf = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
/** 이 컴퓨터의 헤르메스 집들: 기본 집과 프로필. near = 다른 자리에 둔 헤르메스 집 */
const hermesHomes = (...near) => [...near.map((h) => (basename(dirname(h)) === "profiles" ? dirname(dirname(h)) : h)), join(homedir(), ".hermes")]
  .flatMap((root) => { let names = []; try { names = readdirSync(join(root, "profiles")); } catch {} return [root, ...names.map((n) => join(root, "profiles", n))]; });
/** file 이 실제로 쓰일 자리. file 이 링크이고 homes 가운데 다른 집의 같은 이름 파일(config.yaml)이나 .env 도 그 자리면 tell(그 집, 자리) 을 알리고 멈춘다 */
function ownEnd(file, homes, tell) {
  const end = linkEnd(file), home = dirOf(dirname(resolve(file)));
  if (!lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) return end;
  const other = homes(end).find((h) => dirOf(h) !== home && [basename(file), ".env"].some((f) => { try { return linkEnd(join(h, f)) === end; } catch { return false; } }));
  return other ? stop(tell(other, end)) : end;
}
/** 헤르메스 집의 .env. 링크가 다른 헤르메스 봇의 .env 로 이어지면 멈춘다 — 거기에 쓰면 그 봇의 열쇠가 바뀌고 둘이 같은 열쇠를 쓴다 */
export const ownEnv = (file) => ownEnd(file, () => hermesHomes(dirname(resolve(file)), dirOf(dirname(resolve(file)))), (other, end) => `${file} 은 링크이고, 실제로는 다른 헤르메스 봇(${other})도 쓰는 ${end} 에 저장돼. 그대로 넣으면 두 봇의 열쇠가 섞여. 양육자에게 보여 주고 ${file} 링크를 지우거나 이 봇만 쓰는 파일로 바꿔 줘. 링크를 지우면 이 봇의 .env 는 새로 생겨(모델 열쇠처럼 이 봇에도 필요한 값은 옮겨 적기)`);
/** 헤르메스 집의 config.yaml. 고치기 전에만 부른다 — 여럿이 같이 쓰는 설정도 읽기만 하면 괜찮다 */
export const ownConfig = (home) => { const file = join(home, "config.yaml"); return ownEnd(file, () => hermesHomes(resolve(home), dirOf(home)), (other, end) => `${file} 은 링크이고, 실제로는 다른 헤르메스 봇(${other})도 쓰는 ${end} 에 저장돼. 그대로 고치면 그 봇의 설정까지 바뀌어. 양육자에게 보여 주고, 링크를 지운 자리에 ${end} 을 복사해서 이 봇만 쓰는 파일로 만들어 줘`); };
const mixed = (file) => (other, end) => `${file} 은 링크이고, 실제로는 다른 봇(${other})도 쓰는 ${end} 에 저장돼. 그대로 넣으면 두 봇의 열쇠가 섞여. 양육자에게 보여 주고 ${file} 링크를 지우거나 이 봇만 쓰는 파일로 바꿔 줘(이 봇에도 필요한 값은 옮겨 적기)`;
/** 오픈클로 쪽 .env. others = 같이 사는 다른 봇들의 집(링크일 때만 부른다). 헤르메스 봇의 .env 로 이어져도 멈춘다 */
export const ownOpenclawEnv = (file, others) => ownEnd(file, (end) => [...others(end), ...hermesHomes()], mixed(file));

/** 이 컴퓨터의 오픈클로 봇들 [{ workspace, isDefault }]. openclaw 명령이 없으면 기본 자리만 본다. 목록을 못 읽으면 file 이 누구 것인지 몰라서 멈춘다 */
export function openclawBots(file, end) {
  const root = join(homedir(), ".openclaw"), r = spawnSync("openclaw", ["agents", "list", "--json"], { encoding: "utf8", timeout: 60000, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  let bots; try { bots = r.error?.code !== "ENOENT" ? JSON.parse(r.stdout) : !existsSync(root) ? [] : readdirSync(root).filter((d) => /^workspace(-|$)/.test(d)).map((d) => ({ workspace: join(root, d), isDefault: d === "workspace" })); } catch {}
  return Array.isArray(bots) ? bots : stop(`${file} 은 ${end} 로 이어진 링크인데, 오픈클로 봇 목록을 못 읽어서 다른 봇의 파일인지 확인하지 못했어. openclaw agents list 가 되는지 보거나 링크를 지워 줘`);
}
/** 어느 프로그램으로 사는지 모르는 봇의 .env. 나 = 이 파일이 있는 폴더에 사는 봇(헤르메스면 HERMES_HOME 도 내 집) */
export const ownBotEnv = (file) => ownEnd(file, (end) => {
  const me = [dirname(resolve(file)), process.env.HERMES_HOME].filter(Boolean).map(dirOf), others = openclawBots(file, end).map((b) => b.workspace).filter((w) => w && !me.includes(dirOf(w)));
  return [...others, ...(others.length ? [join(homedir(), ".openclaw")] : []), ...hermesHomes(...(process.env.HERMES_HOME ? [resolve(process.env.HERMES_HOME)] : [])).filter((h) => !me.includes(dirOf(h)))]; // ~/.openclaw/.env 는 오픈클로의 모든 봇이 같이 쓴다
}, mixed(file));

/** 저장할 자리(링크를 따라간 end)가 보통 파일이거나 새로 만들 수 있는 자리인지 본다. 아직 없으면 만들 폴더를, 있으면 그 파일을 돌려준다 */
export function spotFor(file, end) {
  if (statSync(end, { throwIfNoEntry: false })?.isFile() === false) stop(`${file} 이 가리키는 ${end} 는 파일이 아니라서 저장할 수 없어. 링크를 지우거나 고쳐 줘`);
  let at = end; while (!lstatSync(at, { throwIfNoEntry: false })) at = dirname(at);
  if (at !== end && !statSync(at, { throwIfNoEntry: false })?.isDirectory()) stop(`${at} 가 폴더가 아니거나 없는 곳을 가리키는 링크라서 ${file} 을 저장할 수 없어. 고쳐 줘`);
  return at;
}
/** 고칠 수 있는 자리들인지 본다. 맥에서 잠근 파일·폴더도 여기서 걸린다 */
export const mustWrite = (...spots) => { for (const p of spots) try { accessSync(p, statSync(p).isFile() ? constants.R_OK | constants.W_OK : constants.W_OK); } catch { stop(`${p} 에 쓸 수 없어. 권한이나 잠금을 봐 줘`); } };

const same = (a, b) => { try { return readFileSync(a).equals(readFileSync(b)); } catch { return false; } };
/** 고치기 전에 file 의 사본을 만든다(권한은 file 과 같다). 온전히 못 만들면 조각을 지우고 멈춘다 */
export function keepCopy(file, copy) {
  try { copyFileSync(file, copy); if (!same(file, copy)) throw new Error("내용이 달라"); }
  catch (e) { rmSync(copy, { force: true }); stop(`${file} 을 고치기 전에 사본을 만들지 못했어 (${e.code || e.message})`); }
}
/** 고치기에 실패한 뒤. 쓰다 끊겼으면(cut) 사본으로 되돌린다. file 이 사본과 바이트까지 같을 때만 사본을 지우고 true, 아니면 사본을 남기고 false */
export function putBack(file, copy, cut) {
  if (cut && !same(file, copy)) try { writeFileSync(file, readFileSync(copy)); } catch {}
  if (!same(file, copy)) return false;
  try { rmSync(copy, { force: true }); } catch {}
  return true;
}

/** file 의 내용을 text 로 바꾼다. 쓰다가 끊기면 원래 내용으로 되돌리고, 그것도 안 되면 사본이 있는 자리를 알린다 */
export function saveText(file, text) {
  mkdirSync(dirname(resolve(file)), { recursive: true });
  const end = linkEnd(file), had = existsSync(end), copy = `${file}.nodak-${Date.now()}`;
  if (had) keepCopy(file, copy);
  try { writeFileSync(file, text, { mode: 0o600 }); } catch (e) {
    if (!had) rmSync(end, { force: true });
    if (!had || putBack(file, copy, true)) stop(`${file} 을 못 고쳤어 (${e.code}). 이 파일은 바꾸기 전 그대로야`);
    throw Object.assign(new Error(`${file} 을 쓰다가 끊겼고 (${e.code}) 되돌리지도 못했어. 원래 내용은 ${copy} 에 있으니 그 파일을 ${file} 로 복사해 줘`), { hermes: true, copy });
  }
  if (had) rmSync(copy, { force: true });
  try { chmodSync(file, 0o600); } catch {}
}

export function hermesEnv(file) {
  const home = dirname(resolve(file));
  const cliWith = (env, ...a) => spawnSync("hermes", [...profileArgs(home), "config", ...a], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"], env: { ...env, HERMES_HOME: home } });
  // 헤르메스는 부른 쪽의 환경변수도 설정 값으로 보여 준다. 프로필에 저장된 값을 볼 때는 그 이름을 빼고 부른다
  const cli = (op, ...a) => { const env = { ...process.env }; delete env[a.find((x) => !x.startsWith("--"))]; return cliWith(env, op, ...a); };
  const lines = (s) => String(s || "").replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const unknown = (r) => r.status === 2 && /unrecognized arguments|invalid choice/.test(r.stderr); // 옛 헤르메스가 이 명령을 모를 때
  const unset = (r, k) => r.status === 1 && lines(r.stderr).includes(`Config key not set: ${k}`);
  let direct = basename(file) === ".env" ? null : true; // 파일을 직접 다루나 (null = 아직 모름)
  const useFile = () => {
    if (direct !== null) return direct;
    const r = cli("env-path");
    if (r.error?.code === "ENOENT" || unknown(r)) return (direct = true);
    if (r.status !== 0) stop("헤르메스 설정이 어디 있는지 확인하지 못했어 (hermes config env-path). 아무것도 안 바꿨어. 잠시 뒤 다시 해 줘");
    if (real(lines(r.stdout).at(-1) || "") !== real(file)) stop(`헤르메스가 ${file} 말고 다른 프로필을 가리켜. 아무것도 안 바꿨어`);
    return (direct = false);
  };
  const text = () => (existsSync(file) ? readFileSync(file, "utf8") : "");
  const line = (k) => new RegExp(`^[ \\t]*(?:export[ \\t]+)?${k}[ \\t]*=[ \\t]*(.*)$`, "gm");
  // 따옴표로 시작하면 닫는 따옴표까지가 값(그 안의 # 은 값), 아니면 빈칸 뒤 # 부터 메모
  const value = (v) => { const q = /^(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/.exec(v); return q ? (q[1] ?? q[2]).replace(/\\(["'\\])/g, "$1") : v.replace(/(^|\s+)#.*$/, "").replace(/^["']/, "").trim(); };
  const fromFile = (k) => value(([...text().matchAll(line(k))].at(-1)?.[1] || "").trim());
  // 파일을 직접 고칠 때 — 한 줄에 이름=값 하나인 단순한 파일만. 여러 줄 값·export·같은 이름 두 번이면 다른 열쇠를 망가뜨릴 수 있어 손대지 않는다
  const checkFile = (keys) => {
    const t = text();
    const simple = (l) => /^\s*(#.*)?$/.test(l) || /^[ \t]*[A-Za-z_][\w.-]*[ \t]*=[ \t]*("(\\.|[^"\\])*"[ \t]*(#.*)?|'(\\.|[^'\\])*'[ \t]*(#.*)?|`[^`]*`[ \t]*(#.*)?|[^"'`\s].*|)$/.test(l);
    if (!t.split(/\r?\n/).every(simple) || keys.some((k) => [...t.matchAll(line(k))].length > 1)) stop(`${file} 에 여러 줄 값이나 export, 두 번 적힌 이름이 있어서 손대지 않았어. 양육자에게 보여 주고 hermes 명령이 되는 곳에서 다시 해 줘`);
    return t;
  };
  const writeFile = (pairs) => {
    let t = checkFile(pairs.map(([k]) => k));
    for (const [k, v] of pairs) {
      const l = `${k}=${v}`, has = [...t.matchAll(line(k))].length;
      if (v === "") t = t.replace(new RegExp(`${line(k).source}(\\r?\\n)?`, "m"), "");
      else t = has ? t.replace(line(k), () => l) : `${t}${t && !t.endsWith("\n") ? "\n" : ""}${l}\n`;
    }
    saveText(file, t);
  };
  const read = (k, call) => {
    if (!useFile()) {
      const r = call("get", "--raw", k);
      if (r.status === 0) return r.stdout.trim();
      if (unset(r, k)) return "";
      if (!unknown(r)) stop(`헤르메스 설정에서 ${k} 를 읽지 못했어. 잠시 뒤 다시 해 줘`);
      direct = true;
    }
    return fromFile(k);
  };
  const get = (k) => read(k, cli); // 프로필에 저장된 값
  const live = (k) => read(k, (...a) => cliWith(process.env, ...a)) || process.env[k] || ""; // 환경변수까지 친 실제 적용값
  // config.yaml 쪽 설정(점이 든 이름). 없으면 "" · 못 읽으면 멈춘다
  const config = (k) => {
    const r = cli("get", k);
    if (r.status === 0) return r.stdout;
    return unset(r, k) ? "" : stop(`헤르메스 설정에서 ${k} 를 읽지 못했어. 잠시 뒤 다시 해 줘`);
  };
  // 이 이름들을 저장할 수 있는 자리인지 미리 본다 (아무것도 안 바꾼다). 한 번만 받을 수 있는 열쇠를 받기 전에
  const ready = (...keys) => {
    const end = ownEnv(file), at = spotFor(file, end);
    for (const k of keys) get(k);
    if (useFile()) checkFile(keys);
    // 헤르메스는 실제 파일 옆에 새 파일을 만들어 바꿔치기한다. 다른 디스크면 그 자리에 바로 쓴다
    const spots = !direct && at === end && statSync(dirname(end)).dev === statSync(home).dev ? [at, dirname(end)] : [at];
    if (direct && at === end) spots.push(home); // 파일을 직접 고칠 때는 이 집에 사본을 잠깐 둔다
    mustWrite(...spots);
  };
  const put = (k, v) => { // v 가 "" 면 지운다
    const r = v === "" ? cli("unset", k) : cli("set", k, v);
    if (r.status !== 0 && !(v === "" && unset(r, k))) stop(`헤르메스 설정${v === "" ? `에서 ${k} 를 못 지웠어` : `에 ${k} 를 못 넣었어`} (hermes config)`); // 값은 찍지 않는다
    if (get(k) !== v) stop(`헤르메스 설정에 ${k} 가 제대로 안 ${v === "" ? "지워졌어" : "들어갔어"}`);
  };
  // 여러 값을 한 묶음으로. 하나라도 실패하면 바꾸기 전 값으로 되돌리고 멈춘다. 헤르메스는 값이 바뀔 때마다 켜져 있는 연결에 바로 쓰므로,
  // last(토큰)가 바뀌면 옛 것을 먼저 빼고 맨 끝에 새 것을 넣는다 — 새 주소와 옛 토큰이 섞이는 때가 없다. 되돌릴 때도 토큰이 맨 끝
  const setAll = (next, last = "") => {
    ownEnv(file);
    const want = Object.entries(next).map(([k, v]) => [k, String(v)]), old = Object.fromEntries(want.map(([k]) => [k, get(k)]));
    const todo = want.filter(([k, v]) => old[k] !== v).sort(([a], [b]) => (a === last) - (b === last));
    if (!todo.length) return;
    if (direct) return writeFile(todo); // 파일은 한 번에 쓴다
    const swap = todo.some(([k]) => k === last) && old[last], tried = [];
    try {
      if (swap) { tried.push(last); put(last, ""); }
      for (const [k, v] of todo) { if (!tried.includes(k)) tried.push(k); put(k, v); }
    } catch (e) {
      if (tried.includes(last)) { // 새 주소·옛 토큰이 섞인 채 붙지 않게 토큰부터 뺀다. 빠진 걸 확인 못 하면 나머지는 되돌리지 않는다
        try { put(last, ""); } catch { stop(`${e.message}. ${last} 가 빠졌는지도 확인하지 못해서 나머지(${todo.map(([k]) => k).filter((k) => k !== last).join(", ") || "없음"})는 되돌리지 않고 그대로 뒀어. 헤르메스를 다시 켜지 말고, hermes config 명령이 되는지 본 뒤 같은 명령을 다시 돌려 줘`); }
      }
      const left = [], back = (k) => { try { put(k, old[k]); } catch { left.push(k); } };
      for (const k of tried.filter((k) => k !== last).reverse()) back(k);
      if (tried.includes(last) && old[last]) { if (left.length) left.push(last); else back(last); } // 나머지가 다 돌아왔을 때만 옛 토큰을 다시 넣는다
      stop(left.length ? `${e.message}. 되돌리다가 ${left.join(", ")} 는 못 되돌렸어. 같은 명령을 다시 돌려 주고, 또 안 되면 양육자에게 보여 줘` : `${e.message}. 바꾸기 전 값으로 되돌렸어`);
    }
  };
  return { get, live, ready, set: (k, v) => setAll({ [k]: v }), setAll, config, setConfig: (k, v) => cli("set", k, v).status === 0 };
}
