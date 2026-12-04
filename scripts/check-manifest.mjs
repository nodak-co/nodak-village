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
console.log(`✓ manifest v${m.version} · 파일 ${Object.keys(m.files || {}).length}개 검사값 일치`);
