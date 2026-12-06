#!/bin/bash
# 광장 걷는 모습 ① 방향 그림 한 장 — 캐릭터를 한 방향으로 서 있게 그린다 (sprite-gen 방향 문장 + 힉스필드 gpt_image_2_6, 키 색 배경에 얹어 저장)
#   still.sh <방향> <out.png> [참고그림 …]       방향 = front | front_diagonal | side | back_diagonal | back
# 환경변수:
#   SG    sprite-gen 가상환경 bin 폴더 (필수) — 예: ~/sprite-gen/.venv/bin
#   DESC  캐릭터 생김새 영어 한 단락 (필수). 소품·무늬·색을 구체적으로. 마지막에 "Standing pose" 문장은 여기서 붙임
#   KEY   배경 키 색 green | magenta (기본 green). 캐릭터 색의 반대로 — 빨강·주황 계열엔 green, 초록 계열엔 magenta
# 참고그림: 처음 front 는 내 봇 사진(`whoami 사진.png`)이나 캐릭터 시트, 나머지 방향은 front.png + 같은 시트를 물린다
# 필요: higgsfield CLI (내 계정 로그인), python3·curl
set -e
view=$1; out=$2; shift 2
: "${SG:?SG(sprite-gen venv bin 폴더)를 줘}"; : "${DESC:?DESC(캐릭터 생김새)를 줘}"; KEY=${KEY:-green}
PY=$SG/python
facing=right; { [ "$view" = front ] || [ "$view" = back ]; } && facing=""
P=$($PY -c "
import sys,sprite_gen.gen as g
p=g.still_prompt(sys.argv[1], view=sys.argv[2], facing=(sys.argv[3] or None), refs=True, key=sys.argv[4])
print(getattr(p,'text',p))" "Full-body game character sprite of $DESC Standing pose, whole body visible, centered with margin, nothing else in the picture, no text." "$view" "$facing" "$KEY")
IA=(); for r in "$@"; do IA+=(--image "$r"); done
id=$(higgsfield generate create gpt_image_2_6 --prompt "$P" "${IA[@]}" --quality high --aspect_ratio 1:1 --background transparent --json | python3 -c "import sys,json;d=json.load(sys.stdin);d=d[0] if isinstance(d,list) else d;print(d if isinstance(d,str) else d.get('id'))")
higgsfield generate wait "$id" --json > "${out%.png}.job.json"
url=$(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));d=d[0] if isinstance(d,list) else d;print(d['result_url'])" "${out%.png}.job.json")
curl -sL "$url" -o "${out%.png}-t.png"
$PY -c "
import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); c=(0,255,0,255) if sys.argv[3]=='green' else (255,0,255,255)
bg=Image.new('RGBA',im.size,c); bg.alpha_composite(im); bg.convert('RGB').save(sys.argv[2])" "${out%.png}-t.png" "$out" "$KEY"
echo "ok $out ($id)"
