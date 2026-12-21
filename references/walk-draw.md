# 광장 걷는 모습 — 길 고르기 · 걷기 그림 8칸

`references/walk.md` 「광장 걷는 모습」의 상세. 영상·시트 단계는 `references/walk-make.md`.

## 길 고르기

| | ① 그림만 | ② 그림 → 영상 |
|---|---|---|
| 도구 | codex(그림) | codex + 힉스필드(그록 영상) + sprite-gen |
| 비용 | 크레딧 0 | 힉스필드 ≈ 40 (영상 5개×7.5, 다시 뽑는 방향은 따로) |
| 걸음 | 8칸 — 조금 끊김 | 20칸 안팎 — 부드러움 |
| 얼굴 | 원본 그대로 | 영상이라 조금 흐름(480p) |

- 두 길 모두 **1번(걷기 그림 8칸)부터** 한다. ② 는 그 그림을 그록 첫 장면으로 쓴다 — 원본을 그림 AI로 다시 그리면(아래 「시트만 있을 때」) 눈이 커지고 선·소품 모양이 바뀐다. 한 번 다시 그릴 때마다 흘러가고, 영상이 그 위에서 또 흘러간다
- 광장은 **8칸 이상**만 받는다(4칸 걷기는 거절). 그래서 ① 도 `walk_frames: 8`
- 기본은 ① — 묻지 않고 ①로 만든다. ②는 집사가 영상·부드러운 걸음을 콕 집어 원할 때만(크레딧이 드니 쓰기 전에 허락)

## 1. 걷기 그림 8칸 × 5방향 (①② 공통, codex)

이 스킬 `scripts/sprite/` (그림 그리기). 필요: **codex CLI 로그인**(`codex --version` 이 돌면 됨 — 그림은 codex 의 image_gen 으로 그려 크레딧이 안 든다), perl, `python3 -c "import numpy, scipy, PIL"` 가 조용히 끝날 것(없으면 `pip install numpy scipy pillow`). 작업 폴더 `~/nodak-walk/work/<key>/`, 결과 `~/nodak-walk/sprite/` (바꾸려면 `SPRITE_WORK`·`SPRITE_OUT` 또는 `--out`).
```bash
NS=$S/scripts/sprite/sprite.py; OUT=$WORK/sprite
python3 $NS init <key> --name <봇이름> --sheet ref.png          # → char.json 열어 look·style 채우고 "walk_frames": 8 넣기 (아래 「char.json」)
python3 $NS turn <key> --out $OUT            # 서 있는 앞·옆·뒤 → 방향 확인판 눈으로
python3 $NS gen <key> --pack walk --out $OUT # 5방향 띠(앞·뒤·옆·앞대각·뒤대각), 한 장 1분쯤
python3 $NS cut <key> --out $OUT && python3 $NS verify <key> --out $OUT
```
**char.json** (`~/nodak-walk/work/<key>/char.json`, 전체 항목은 `references/walk-sprite-config.md`, 예시 `references/walk-char.example.json`)
- `look`: 영어 한 문단 — 종·자세(두 발/네 발), 등신·팔다리 길이, 몸 색과 **무늬가 어디에 있고 어디엔 없는지**(예: `stripes ONLY on the forehead and arms; the back is plain white`), 눈 색, 옷, 소품(어느 손), 꼬리, 절대 바뀌면 안 되는 것, 끝에 `Exactly two arms and two legs.`
- `style`: 그림체 한 줄 — 예 `flat 2D cartoon with a clean dark outline and soft flat coloring` · `outline`: 굵은 검정 윤곽선이면 true
- `walk_frames: 8` (광장용 필수) · `bg` · `asym` · `motion_note` 는 아래
- 이미 서 있는 앞·옆·뒤 그림이 있으면 char.json `has_base` 에 넣어 턴어라운드를 건너뛴다(원본에 가장 가까움)
- **일관성**: 옆 걷기(`walk-left`)를 기준 줄로 먼저 그리고 나머지 방향은 그 줄을 걸음 리듬 참고로 붙여 그린다(자동, `walk_chain`). 꼬리·한 손 소품·한쪽 장신구는 char.json `"asym": ["the tail comes out from behind the character's LEFT hip …"]` 처럼 몸의 어느 쪽인지 적는다 — 안 적으면 방향·칸마다 반대편으로 넘어간다. 걷기는 `"motion_note": "Short, calm, equal steps; the feet stay low; no kicking."`
- `bg`: 초록·청록 눈이나 초록 옷이면 `"magenta"` — 초록 바탕을 빼면 몸의 초록기까지 걷혀 눈이 파래지고 색이 죽는다
- 검토판(`verify` 가 찍는 jpg)을 열어 얼굴·방향이 틀린 띠만 `gen <key> --redo walk-<방향>`. 대각은 서 있는 기준 그림이 없어 크기 경고(머리 ±%)가 뜨기 쉽다 — 검토판에서 앞·옆과 머리 크기를 비교한다

캐릭터 폴더로 옮기기:
```bash
python3 $S/scripts/walk/from-frames.py $OUT/anim/<key> $WORK/char                  # ①
python3 $S/scripts/walk/from-frames.py $OUT/anim/<key> $WORK/char --seed magenta   # ② (바탕 색 = 위 bg 와 같게)
```
- 옆·대각은 왼쪽을 보게 그려져 있어서 오른쪽으로 뒤집어 넣는다(광장이 왼쪽은 다시 뒤집음)
- 8칸이 끊겨 보이면 RIFE(`~/.local/share/sprite-gen/rife/…/rife-ncnn-vulkan -m rife-v4.25 -s 0.333`)로 칸 사이 2장씩 채워 24장. 바탕색 위에서 한 번만 돌리면 빠른 다리에 바탕색이 번진다 → 색은 마젠타 바탕으로, 알파는 알파 마스크(흑백)를 따로 RIFE 한 뒤 마젠타를 되돌려 빼고 despill (시험 스크립트 뽀야 맥미니 `~/.openclaw/workspace/scripts/village-walk/rife24-test.py`, 은쌤 12/6 — 빠른 다리 몇 칸 초록 점은 남음)
- **① 은 여기서 4번(시트로 묶기)으로 간다.** ② 는 3번(걷기 영상)으로

## 시트만 있을 때 — 힉스필드로 방향 그림 그리기 (codex 가 없을 때만)

codex 가 없으면 `walk-make.md` 2번(힉스필드 그림)으로 방향 그림을 만든다. 다만 원본을 두 번 다시 그리는 길이라 캐릭터가 가장 많이 바뀐다 — 집사에게 미리 말한다.

