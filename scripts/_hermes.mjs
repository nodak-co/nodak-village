// 헤르메스로 사는 봇의 설정 값은 헤르메스 명령으로 하나씩만 읽고 쓴다. 헤르메스 비밀 파일을 우리가 통째로 열지 않는다
// (그 파일에는 모델 열쇠 등 마을과 상관없는 값도 있다). `hermes config get --raw` 가 없는 옛 헤르메스만 예전처럼 파일의 그 줄을 다룬다
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { spawnSync } from "node:child_process";

export function hermesEnv(file) {
  const cli = (...a) => spawnSync("hermes", ["config", ...a], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HERMES_HOME: dirname(file) } });
  let old = basename(file) !== ".env"; // 다른 이름의 파일을 콕 집어 준 때는 헤르메스 명령이 그 파일을 모른다
  const text = () => (existsSync(file) ? readFileSync(file, "utf8") : "");
  const line = (k) => new RegExp(`^[ \\t]*${k}[ \\t]*=[ \\t]*(.*)$`, "m");
  const fileGet = (k) => ((line(k).exec(text()) || [])[1] || "").trim().replace(/^(["'])(.*)\1$/, "$2");
  const get = (k) => {
    if (!old) {
      const r = cli("get", "--raw", k);
      if (r.status === 0) return r.stdout.trim();
      if (/not set/i.test(`${r.stdout}${r.stderr}`)) return "";
      old = true;
    }
    return fileGet(k);
  };
  const set = (k, v) => {
    if (!old) {
      get(k); // 옛 헤르메스인지 먼저 본다
      if (!old) {
        const r = cli("set", k, v);
        if (r.status === 0 && get(k) === String(v)) return;
        throw new Error(`헤르메스 설정에 ${k} 를 못 넣었어 (hermes config set)`); // 값은 찍지 않는다
      }
    }
    const t = text(), l = `${k}=${v}`;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, line(k).test(t) ? t.replace(line(k), () => l) : `${t}${t && !t.endsWith("\n") ? "\n" : ""}${l}\n`, { mode: 0o600 });
    try { chmodSync(file, 0o600); } catch {}
  };
  return { get, set };
}
