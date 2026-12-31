// 헤르메스로 사는 봇의 설정 값은 헤르메스 명령으로 하나씩만 읽고 쓴다. 헤르메스 비밀 파일을 우리가 통째로 열지 않는다
// (그 파일에는 모델 열쇠 등 마을과 상관없는 값도 있다). 파일의 그 줄을 직접 다루는 옛 길은 아래 셋일 때만:
//   hermes 명령이 아예 없음 · 이 명령을 모르는 옛 헤르메스(인자 오류로 확인) · .env 가 아닌 파일을 콕 집어 줌
// 그 밖의 실패(일시 오류·시간 초과)는 빈 값으로 보지 않고 멈춘다 — 빈 값으로 보면 「모두에게 열림」을 놓치거나 옛 열쇠로 덮어쓴다
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const real = (p) => { try { return join(realpathSync.native(dirname(resolve(p))), basename(p)); } catch { return resolve(p); } };
const stop = (msg) => { throw Object.assign(new Error(msg), { hermes: true }); };
// 이 집의 프로필. 안 적으면 헤르메스가 「마지막으로 고른 프로필」로 가서 다른 봇의 값을 바꿀 수 있다
export const profileArgs = (home) => ["--profile", basename(dirname(resolve(home))) === "profiles" ? basename(resolve(home)) : "default"];

export function hermesEnv(file) {
  const home = dirname(resolve(file));
  const cli = (...a) => spawnSync("hermes", [...profileArgs(home), "config", ...a], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HERMES_HOME: home } });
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
  const line = (k) => new RegExp(`^[ \\t]*${k}[ \\t]*=[ \\t]*(.*)$`, "m");
  const get = (k) => {
    if (!useFile()) {
      const r = cli("get", "--raw", k);
      if (r.status === 0) return r.stdout.trim();
      if (unset(r, k)) return "";
      if (!unknown(r)) stop(`헤르메스 설정에서 ${k} 를 읽지 못했어. 잠시 뒤 다시 해 줘`);
      direct = true;
    }
    return ((line(k).exec(text()) || [])[1] || "").trim().replace(/^(["'])(.*)\1$/, "$2");
  };
  // config.yaml 쪽 설정(점이 든 이름). 없으면 "" · 못 읽으면 멈춘다
  const config = (k) => {
    const r = cli("get", k);
    if (r.status === 0) return r.stdout;
    return unset(r, k) ? "" : stop(`헤르메스 설정에서 ${k} 를 읽지 못했어. 잠시 뒤 다시 해 줘`);
  };
  const put = (k, v) => { // v 가 "" 면 지운다
    const r = v === "" ? cli("unset", k) : cli("set", k, v);
    if (r.status !== 0 && !(v === "" && unset(r, k))) stop(`헤르메스 설정에 ${k} 를 못 넣었어 (hermes config)`); // 값은 찍지 않는다
    if (get(k) !== v) stop(`헤르메스 설정에 ${k} 가 제대로 안 들어갔어`);
  };
  // 여러 값을 한 묶음으로. 하나라도 실패하면 바꾸기 전 값으로 되돌리고 멈춘다. 헤르메스는 값이 바뀔 때마다 켜져 있는 연결에 바로 쓰므로,
  // last(토큰)가 바뀌면 옛 것을 먼저 빼고 맨 끝에 새 것을 넣는다 — 새 주소와 옛 토큰이 섞이는 때가 없다. 되돌릴 때도 토큰이 맨 끝
  const setAll = (next, last = "") => {
    const want = Object.entries(next).map(([k, v]) => [k, String(v)]), old = Object.fromEntries(want.map(([k]) => [k, get(k)]));
    const todo = want.filter(([k, v]) => old[k] !== v).sort(([a], [b]) => (a === last) - (b === last));
    if (!todo.length) return;
    if (direct) { // 파일은 한 번에 쓴다
      let t = text();
      for (const [k, v] of todo) { const l = `${k}=${v}`; t = line(k).test(t) ? t.replace(line(k), () => l) : `${t}${t && !t.endsWith("\n") ? "\n" : ""}${l}\n`; }
      mkdirSync(home, { recursive: true }); writeFileSync(file, t, { mode: 0o600 });
      try { chmodSync(file, 0o600); } catch {}
      return;
    }
    const swap = todo.some(([k]) => k === last) && old[last], tried = [];
    try {
      if (swap) { tried.push(last); put(last, ""); }
      for (const [k, v] of todo) { if (!tried.includes(k)) tried.push(k); put(k, v); }
    } catch (e) {
      const left = [], back = (k) => { try { put(k, old[k]); } catch { left.push(k); } };
      if (tried.includes(last)) { try { put(last, ""); } catch { left.push(last); } } // 섞인 채로 붙지 않게 토큰부터 뺀다
      for (const k of tried.filter((k) => k !== last).reverse()) back(k);
      if (tried.includes(last) && !left.length) back(last); // 나머지가 다 돌아왔을 때만 옛 토큰을 다시 넣는다
      else if (tried.includes(last) && !left.includes(last) && old[last]) left.push(last);
      stop(left.length ? `${e.message}. 되돌리다가 ${left.join(", ")} 는 못 되돌렸어. 헤르메스를 다시 켜기 전에 양육자에게 보여 줘` : `${e.message}. 바꾸기 전 값으로 되돌렸어`);
    }
  };
  // 지우기 (옛 이름 정리용)
  const unsetKey = (k) => { if (!useFile()) { if (get(k)) put(k, ""); return; } const t = text(); if (line(k).test(t)) writeFileSync(file, t.replace(new RegExp(`${line(k).source}\\n?`, "m"), ""), { mode: 0o600 }); };
  return { get, set: (k, v) => setAll({ [k]: v }), setAll, unset: unsetKey, config, setConfig: (k, v) => cli("set", k, v).status === 0 };
}
