# char.json 전체 항목과 고치는 손잡이

위치: `~/nodak-walk/work/<key>/char.json` (`SPRITE_WORK` 로 바꿈) (`sprite.py init` 이 만든다). 명령에 `<key>` 대신 다른 경로의 json 을 줘도 된다.
고친 뒤에는 해당 단계만 다시 돌린다 — 그림 문구에 들어가는 것(look·style·stance·motions·bg)은 `gen --redo`/`turn --redo turn`, 나머지는 `cut`(몇 초).

## 꼭 적는 것

- `key` 영문 소문자·숫자·밑줄(파일 이름 `<key>-<동작>-<방향>` 을 하이픈으로 가르므로 하이픈 금지)
- `name` 한글 이름(index.json 에 들어간다)
- `stance` `"biped"` | `"quadruped"`
- `sheet` 기준 그림 경로 1~2장(codex 에 `-i` 로 물린다). has_base 가 있으면 비워도 된다
- `look` 영어 한 문단(120자 이상) · `style` 그림체 한 줄 · `outline` true/false — 아래 「look 쓰는 법」
- `has_base` `null` 또는 `{"front": …, "left": …, "back": …}`. 세 장은 투명 또는 크로마(초록·마젠타) 배경이어야 한다. left 는 왼쪽을 보는 그림. 크기는 그대로 쓴다

## 골라 적는 것

- `bg` `"auto"`(기본) | `"green"` | `"magenta"` — 턴어라운드와 동작 띠의 배경색. auto 는 시트에서 테두리 색(바탕)이 아닌 칸 중 진한 초록이 0.4%를 넘으면 마젠타
- `strip_bg` `{"harvest": "green"}` — 그 동작 띠만 배경색을 직접 정한다. 수확은 상추가 초록이라 기본이 마젠타
- `height` 기본 스프라이트 앞모습 키(px). 기본 464(두 발)·320(네 발). 광장에서 다른 캐릭터와 나란히 설 때의 키다(뽀야 464, 닿 533)
- `pack` `gen` 에 `--pack` 을 안 줬을 때 쓸 묶음(기본 walk)
- `walk_frames` `4`(기본) | `8` — 8이면 걷기 8칸 + 대각 `walk-fdiag`·`walk-bdiag` 띠가 묶음에 들어간다(`walk_diag: false` 로 대각 빼기). 두 발만(네 발 8칸 문구 없음). 대각은 서 있는 기준 그림이 없어 앞모습 키로 크기를 맞춘다
- `walk_chain` (walk_frames 8 이면 기본 true) — 걷기 옆(walk-left)을 먼저 그리고 나머지 방향 걷기에 그 띠를 걸음 리듬 참고로 붙인다(sprite-gen 방향 연쇄)
- `asym` `["…", …]` — 칸·방향이 바뀌어도 몸의 같은 쪽에 있어야 하는 것(꼬리가 나오는 쪽, 한 손 소품, 한쪽 장신구). 영어로, 몸 기준 LEFT/RIGHT + 앞·뒷모습에서 화면 어느 쪽인지. 모든 띠 문구에 규칙으로 들어간다
- `motions` `{"sit": "…", "walk-left": "…"}` — 동작(또는 동작-방향) 문구를 통째로 바꾼다. 영어로, 「N frames of … Frame 1: … Frame 2: …」 꼴
- `motion_note` 모든 동작 문구 끝에 붙일 한 줄(예: `This is a plush toddler-like character: tiny steps, no bouncing, the head stays at the same height in every frame.`)
- `sit_style` `"cross"` — 두 발 캐릭터를 책상다리로 앉힌다(기본은 다리를 앞으로 뻗고 앉기)
- `tolerance` `{"spill": 30, "foot": 1, "height": 3.0}` — verify 허용치. spill = 프레임당 가장자리 초록기·마젠타기 px(손그림은 200쯤에서 시작), foot = 발끝 줄 px, height = 걷기 키와 기본 키 차이 %

## 그림을 보고 고치는 손잡이(고친 뒤 `cut`)

- `fill` `["run-front-1#2", "base-front#1"]` — 닫힌 투명칸 중 「몸 속 구멍」이라 눈으로 판정한 것. `띠-프레임#번호`, 번호는 `cut`(기본 그림은 `turn`) 출력의 `#번호`. 메울 때 둘레 색으로 칠한다
- `attach` `{"water-left": 200}` — 큰 덩어리에서 이 거리(px, 원본 띠 기준) 안의 작은 조각을 그 프레임에 붙인다. 기본 40, 손 흔들기·수확 80, 물 주기 140
- `scale` `{"wave-front": 1.1}` — 그 띠의 배율에 곱한다. `cut` 의 `!!` 줄이 권하는 값을 그대로 넣으면 키 기준 배율이 된다
- `head_frac` 머리가 키에서 차지하는 비율(0.2~0.5). 기본은 기본 앞모습에서 목(잘록한 줄)을 찾아 자동, 못 찾으면 0.45. 머리폭이 어깨까지 재지는 것 같으면 줄인다
- `head_pct` 기본 85. 98 로 두면 11/29 코몽이 때 식(가장 넓은 줄)과 똑같이 잰다

## 구멍 판정

닫힌 투명칸 = 바깥과 투명칸으로 이어지지 않은 투명칸.

- 크로마 배경에서 뺀 띠: 닫힌 투명칸은 원본에서 배경색이던 곳이다 → 팔다리 사이 진짜 틈. 그대로 둔다
- codex 가 처음부터 투명으로 준 띠(대부분 이쪽): 색으로는 못 가른다. 16px 미만 바늘구멍은 메운다. 그보다 크면
  - `outline: true` — 둘레가 밝으면(흰 털·흰자) 몸 속 구멍으로 보고 메운다. 둘레가 어두운 윤곽선이면 틈
  - `outline: false` — 둘레 밝기로 가르면 다리 사이 틈까지 메워진다 → 전부 틈으로 두고 자리·크기를 출력한다. 검토판 노란 네모를 보고 `fill`
- 흰·종이색 배경은 받지 않는다. 지우면 흰 털·흰자가 투명해지고 흰 바탕에서는 안 보이다가 땅 위에서만 드러난다

## 크기 재는 법

색을 쓰지 않고 실루엣으로 잰다(캐릭터마다 색 기준을 새로 잡지 않으려고).

- 머리폭: 가장 큰 덩어리의 위쪽 `head_frac` 안에서 줄마다 가장 긴 이어진 구간을 재고 그 85 백분위. 앞·뒤 모습은 머리 가운데 세로줄에서 좌우 중 짧은 쪽의 2배(한쪽 뺨에 든 손이 안 섞인다)
- 걷기: 프레임 키의 가운데값 = 같은 방향 기본 스프라이트 키
- 그 밖: 같은 방향 걷기와 머리폭이 같게. 수확은 숙인 프레임 말고 마지막(선) 프레임으로 잰다
- 네 발 옆모습: 머리폭 대신 실루엣 넓이의 제곱근
- `cut` 출력의 「키 기준이면 …(+N%)」는 교차 확인용이다. 8% 넘게 다르면 `!!` 로 알린다. 따로, 걷기 키를 맞췄을 때 머리(몸)폭이 기본 그림과 6% 넘게 다르면 「다리가 짧게/길게 그려진 듯」 `!!` 가 뜬다

## 출력·작업 폴더

- `<out>/anim/index.json` 항목: `{"name", "stance", "base"(기본 앞모습 그림 높이 px), "cw", "ch"(캔버스), "foot"(발끝 줄이 캔버스 아래에서 몇 px 위 = 12), "acts": {"walk": {"dirs": ["front","back","left"], "n": 4}, …}}`. 실제로 만든 동작만 들어간다. 폴더 잠금 뒤 임시 파일로 바꿔치기해서 쓴다. 파일이 깨져 있으면 덮어쓰지 않고 멈춘다
- 작업 폴더 `<key>/`: `char.json` · `gen/`(프롬프트 `*.prompt.txt`, codex 로그 `*.log`, 버린 그림 `*.rejected.png`) · `cut/`(자른 프레임·meta) · `prev/`(다시 그리거나 뒤집기 전 원본) · `review-<key>.jpg` · `direction-<key>.jpg` · `verify.txt`
- 환경변수: `SPRITE_WORK`(작업 폴더 뿌리), `SPRITE_OUT`(기본 출력 폴더), `SPRITE_TIMEOUT`(codex 한 번 제한 초, 기본 720), `SPRITE_RETRY`(실패 뒤 다시 시도 횟수, 기본 1)
- `<out>/anim/<key>/` 에 이번에 안 만든 옛 프레임이 있으면 지우지 않고 `!!` 로만 알린다(캔버스가 다를 수 있다)

## 스크립트

- `sprite.py` 명령 입구 · `prompts.py` 묶음·동작 문구·프롬프트 · `codex-gen.sh` codex 한 번 부르기(`< /dev/null`, perl alarm, generated_images 회수)
- `base.py` 턴어라운드 → 기본 스프라이트, 뒤집기 · `cut.py` 띠 자르기 · `place.py` 크기·정렬·index.json · `verify.py` 검사·검토판·방향 확인판 · `spritelib.py` 배경 빼기·구멍·재기
