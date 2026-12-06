#!/bin/bash
# 광장 걷는 모습 ② 한 방향 걷기 영상 → 투명 반복 프레임 (sprite-gen video-* + 힉스필드 grok_video_v15 480p)
#   walk.sh <캐릭터폴더> <방향>     <캐릭터폴더>/<방향>.png (still.sh 결과) 가 있어야 한다 → <캐릭터폴더>/w-<방향>/loop/ 에 결과
# 환경변수: SG(필수, sprite-gen venv bin) · KEY(green|magenta, still.sh 와 같게) · BODY(기본 biped, 네발이면 quadruped)
#   CHARARG  그록에 줄 지시 — 첫 장면과 같은 얼굴·무늬를 지키게 (그록은 첫 장면만 보고 뒤로 가며 얼굴이 흘러간다). 없던 소품·무늬 붙이면 여기에 "no new stripes/leaves" 식으로
#   PAD(기본 0.2 권장)  VMODEL(기본 grok_video_v15)  HF_PROJECT(힉스필드 프로젝트 id, 있으면 결과를 거기에 모음)
# 방향별로 따로 돌려도 되고 5개를 & 로 동시에 돌려도 된다 (영상 1개 = 힉스필드 7.5크레딧쯤)
set -e
: "${SG:?SG(sprite-gen venv bin 폴더)를 줘}"; KEY=${KEY:-green}; BODY=${BODY:-biped}
ch=$1; v=$2; D=$ch/w-$v; mkdir -p "$D"
S=$SG/sprite-gen; PY=$SG/python
FA=(); case $v in side|front_diagonal|back_diagonal) FA=(--facing right);; esac
PA=(); case $v in front_diagonal|back_diagonal) PA=(--unpinned);; esac
$S video-prompt --direction "$v" --state walk "${FA[@]}" --body-plan "$BODY" ${CHARARG:+--character "$CHARARG"} --no-last-frame "${PA[@]}" --json > "$D/prompt.json"
still=$ch/$v.png
hfid() { python3 -c "import sys,json;d=json.load(sys.stdin);d=d[0] if isinstance(d,list) else d;print(d if isinstance(d,str) else d.get('id'))"; }
rurl() { python3 -c "import json,sys;d=json.load(open(sys.argv[1]));d=d[0] if isinstance(d,list) else d;print(d['result_url'])" "$1"; }
# 앞·뒤 방향은 걸음 중간 그림을 먼저 그려서 시작 장면으로 쓴다 (서 있는 그림으로 시작하면 다리가 안 움직인다)
if [ "$v" = front ] || [ "$v" = back ]; then
  if [ ! -s "$D/walk-start.png" ]; then
    SP=$($PY -c "import json,sys;d=json.load(open('$D/prompt.json'));p=d['start_still']['prompt'];print(p if sys.argv[1]=='green' else p.replace('pure green chroma-key fill (#00FF00)','pure magenta chroma-key fill (#FF00FF)'))" "$KEY")
    id=$(higgsfield generate create gpt_image_2_6 --prompt "$SP" --image "$still" --quality high --aspect_ratio 1:1 --background transparent --json | hfid)
    higgsfield generate wait "$id" --json > "$D/ws.json"
    curl -sL "$(rurl "$D/ws.json")" -o "$D/walk-start-t.png"
    $PY -c "
import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); c=(0,255,0,255) if sys.argv[3]=='green' else (255,0,255,255)
bg=Image.new('RGBA',im.size,c); bg.alpha_composite(im); bg.convert('RGB').save(sys.argv[2])" "$D/walk-start-t.png" "$D/walk-start.png" "$KEY"
  fi
  still=$D/walk-start.png
fi
PADV=${PAD:-0.2}
$PY -c "
import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGB'); p=float(sys.argv[3]); W,H=im.size; c=im.getpixel((2,2))
out=Image.new('RGB',(int(W*(1+2*p)),int(H*(1+p))),c); out.paste(im,(int(W*p),int(H*p))); out.save(sys.argv[2])" "$still" "$D/padded.png" "$PADV"; still=$D/padded.png
$S video-canvas --still "$still" --state walk --view "$v" "${FA[@]}" --out "$D/canvas.png" --report "$D/canvas.report.json" > "$D/canvas.log" 2>&1
P=$(python3 -c "import json;print(json.load(open('$D/prompt.json'))['prompt'])")
DUR=$(python3 -c "import json;print(json.load(open('$D/prompt.json'))['duration'])")
if [ ! -s "$D/clip.mp4" ]; then
  VM=${VMODEL:-grok_video_v15}; case $VM in grok*) VA=(--resolution 480p);; *) VA=();; esac
  id=$(higgsfield generate create "$VM" --prompt "$P" --start-image "$D/canvas.png" "${VA[@]}" --duration "$DUR" --json | hfid)
  echo "$id" > "$D/job.id"
  higgsfield generate wait "$id" --json > "$D/wv.json"
  curl -sL "$(rurl "$D/wv.json")" -o "$D/clip.mp4"
  [ -n "$HF_PROJECT" ] && higgsfield project assets add "$HF_PROJECT" --type job --source "$id" >/dev/null 2>&1 || true
fi
$S video-frames --clip "$D/clip.mp4" --out-dir "$D/frames" --spill auto --reference "$D/canvas.png" > "$D/frames.log" 2>&1 || { echo "FRAMES-FAIL $ch $v"; tail -5 "$D/frames.log"; exit 1; }
FPS=$(python3 -c "import json,glob;d=json.load(open(glob.glob('$D/frames/*.report.json')[0]));print(d.get('fps'))")
$S video-loop --frames-dir "$D/frames/keyed" --out-dir "$D/loop" --fps "$FPS" --state walk --cycle auto --anchor motion-auto --view "$v" "${FA[@]}" --name "$v-walk" > "$D/loop.log" 2>&1 || { echo "LOOP-FAIL $ch $v"; tail -8 "$D/loop.log"; exit 1; }
echo "OK $ch $v"; tail -3 "$D/loop.log"
