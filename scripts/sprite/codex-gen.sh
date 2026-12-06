#!/bin/bash
# codex-gen.sh <out.png> <log> <prompt.txt> [ref.png ...]
# codex 내장 image_gen 으로 그림 한 장. prompt.txt 안의 __STAGE__ 를 임시 저장 경로로 바꿔 넘긴다.
# - stdin 이 열려 있으면 codex 가 세션도 안 열고 무한 대기 → 반드시 < /dev/null
# - 멈춤 대비 시간 제한: perl alarm (기본 720초, SPRITE_TIMEOUT)
# - -i 가 프롬프트를 삼키지 않게 `--` 뒤에 프롬프트
# - codex 가 지정 경로에 저장을 안 했으면 ~/.codex/generated_images/<세션>/ 의 최신 png 를 회수
# - cwd 는 /tmp (workspace 안에서 돌리면 codex 가 그 폴더의 AGENTS.md 를 읽어 버린다). 저장할 폴더는 --add-dir 로 연다
set -u
OUT="$1"; LOG="$2"; PF="$3"; shift 3
TIMEOUT="${SPRITE_TIMEOUT:-720}"
STAGE="$(dirname "$OUT")/.stage-$$-$(basename "$OUT")"
ARGS=(); for r in "$@"; do ARGS+=(-i "$r"); done
PROMPT="$(cat "$PF")"; PROMPT="${PROMPT//__STAGE__/$STAGE}"
rm -f "$STAGE" "$OUT"
cd /tmp && perl -e 'alarm shift; exec @ARGV' "$TIMEOUT" codex exec ${ARGS[@]+"${ARGS[@]}"} --skip-git-repo-check -s workspace-write --add-dir "$(dirname "$STAGE")" -- "$PROMPT" < /dev/null > "$LOG" 2>&1
RC=$?
HOW="지정 경로"
if [ ! -s "$STAGE" ]; then
  SID=$(grep -m1 -o 'session id: [0-9a-f-]*' "$LOG" | awk '{print $3}')
  if [ -n "$SID" ]; then
    F=$(ls -t "${CODEX_HOME:-$HOME/.codex}/generated_images/$SID"/*.png 2>/dev/null | head -1)
    [ -n "$F" ] && cp "$F" "$STAGE" && HOW="generated_images 회수"
  fi
fi
if [ -s "$STAGE" ]; then mv "$STAGE" "$OUT"; echo "ok $OUT ($HOW, codex rc=$RC)"; exit 0; fi
if [ "$RC" = 142 ]; then echo "FAIL $(basename "$OUT") — ${TIMEOUT}초 시간 제한(로그 $LOG)"; else echo "FAIL $(basename "$OUT") — codex rc=$RC (로그 $LOG)"; fi
tail -5 "$LOG"
exit 1
