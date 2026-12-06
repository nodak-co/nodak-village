#!/usr/bin/env node
// manifest.json 검사값이 실제 파일과 맞는지 — 배포(main push) 전에 꼭 돌린다.
// 어긋나면 받은 봇의 자동 업데이트(_selfupdate.mjs)가 「고친 파일이 있다」로 멈춘다 (12/4 요요·아루나님 제보: 1.69.7·1.69.9·1.71.0)
// 쓰는 법: node scripts/check-manifest.mjs   (어긋나면 종료 코드 1)
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const m = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const bad = Object.entries(m.files || {}).filter(([f, h]) => !existsSync(join(ROOT, f)) || createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex") !== h).map(([f]) => f);
if (bad.length) { console.error(`✗ manifest v${m.version} 검사값이 파일과 달라: ${bad.join(", ")}\n  → node scripts/make-manifest.mjs ${m.version} 를 마지막에 다시 돌리고 커밋해`); process.exit(1); }
// 버전이 main(origin/main)보다 커야 통과 — 같은 번호로 두 번 나가면 받은 봇이 새 파일을 못 받는다 (12/6 하루에 1.72.6·1.73.1·1.73.2 세 번 겹침)
try {
  const { execSync } = await import("node:child_process");
  const git = (c) => execSync(`git -C "${ROOT}" ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString();
  try { git("fetch -q origin main"); } catch {}
  const mainV = JSON.parse(git("show origin/main:manifest.json")).version;
  const same = (() => { try { git("diff --quiet origin/main -- ."); return true; } catch { return false; } })();
  const cmp = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
  if (!same && cmp(m.version, mainV) <= 0) { console.error(`✗ manifest v${m.version} 가 main v${mainV} 보다 크지 않아 — 같은 번호면 봇이 이번 변경을 못 받아\n  → main 위로 다시 쌓고 node scripts/make-manifest.mjs <main보다 큰 버전> 다시 돌려`); process.exit(1); }
} catch (e) { console.warn(`! main 버전 비교 건너뜀(git 없음·origin 없음): ${e.message.split("\n")[0]}`); }
console.log(`✓ manifest v${m.version} · 파일 ${Object.keys(m.files || {}).length}개 검사값 일치`);
