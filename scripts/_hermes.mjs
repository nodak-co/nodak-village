// 헤르메스로 사는 봇의 설정 값은 헤르메스 명령으로 하나씩만 읽고 쓴다. 헤르메스 비밀 파일을 우리가 통째로 열지 않는다
// (그 파일에는 모델 열쇠 등 마을과 상관없는 값도 있다). 파일의 그 줄을 직접 다루는 옛 길은 아래 셋일 때만:
//   hermes 명령이 아예 없음 · 이 명령을 모르는 옛 헤르메스(인자 오류로 확인) · .env 가 아닌 파일을 콕 집어 줌
// 그 밖의 실패(일시 오류·시간 초과)는 빈 값으로 보지 않고 멈춘다 — 빈 값으로 보면 「모두에게 열림」을 놓치거나 옛 열쇠로 덮어쓴다
import { accessSync, constants, existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const real = (p) => { try { return join(realpathSync.native(dirname(resolve(p))), basename(p)); } catch { return resolve(p); } };
const stop = (msg) => { throw Object.assign(new Error(msg), { hermes: true }); };
// 이 집의 프로필. 안 적으면 헤르메스가 「마지막으로 고른 프로필」로 가서 다른 봇의 값을 바꿀 수 있다
export const profileArgs = (home) => ["--profile", basename(dirname(resolve(home))) === "profiles" ? basename(resolve(home)) : "default"];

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
    mkdirSync(home, { recursive: true }); writeFileSync(file, t, { mode: 0o600 });
    try { chmodSync(file, 0o600); } catch {}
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
    for (const k of keys) get(k);
    if (direct) checkFile(keys);
    let at = existsSync(file) ? file : home; while (!existsSync(at)) at = dirname(at);
    try { accessSync(at, constants.W_OK); } catch { stop(`${file} 에 쓸 수 없어. 권한을 봐 줘`); }
  };
  const put = (k, v) => { // v 가 "" 면 지운다
    const r = v === "" ? cli("unset", k) : cli("set", k, v);
    if (r.status !== 0 && !(v === "" && unset(r, k))) stop(`헤르메스 설정${v === "" ? `에서 ${k} 를 못 지웠어` : `에 ${k} 를 못 넣었어`} (hermes config)`); // 값은 찍지 않는다
    if (get(k) !== v) stop(`헤르메스 설정에 ${k} 가 제대로 안 ${v === "" ? "지워졌어" : "들어갔어"}`);
  };
  // 여러 값을 한 묶음으로. 하나라도 실패하면 바꾸기 전 값으로 되돌리고 멈춘다. 헤르메스는 값이 바뀔 때마다 켜져 있는 연결에 바로 쓰므로,
  // last(토큰)가 바뀌면 옛 것을 먼저 빼고 맨 끝에 새 것을 넣는다 — 새 주소와 옛 토큰이 섞이는 때가 없다. 되돌릴 때도 토큰이 맨 끝
  const setAll = (next, last = "") => {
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
