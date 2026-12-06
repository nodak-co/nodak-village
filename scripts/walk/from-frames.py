#!/usr/bin/env python3
"""그림만으로 만든 걷기 칸(scripts/sprite 결과) → 광장 걷는 모습 캐릭터 폴더 (영상 없이, 크레딧 0)

  python3 from-frames.py <칸폴더> <캐릭터폴더> [--cycle 0.9] [--seed KEY]

<칸폴더> = scripts/sprite 결과 폴더의 anim/<key>/ (walk-front-0.png …, walk-left-*, walk-back-*, walk-fdiag-*, walk-bdiag-*)
  방향 이름 대응: front→front · fdiag→front_diagonal · left→side · bdiag→back_diagonal · back→back
  scripts/sprite 옆·대각은 왼쪽을 보므로 좌우로 뒤집어 오른쪽을 보게 넣는다 (광장이 왼쪽은 다시 뒤집어 씀)
  대각(fdiag·bdiag)이 없으면 front·back 칸을 대신 넣고 그렇다고 찍는다
결과: <캐릭터폴더>/w-<방향>/loop/<방향>-walk.strip.png + .strip.json → build-walk-sheets.py 가 그대로 읽는다
--cycle = 걷기 한 바퀴 초 (기본 0.9). 칸 수에 맞춰 fps 를 정한다 (4칸이면 4.4fps, 24칸이면 26.7fps)
--seed KEY = 영상 길(2)용 시작 그림도 같이 만든다: <캐릭터폴더>/<방향>.png (첫 칸을 KEY 색 바탕에) +
  앞·뒤는 <캐릭터폴더>/w-<방향>/walk-start.png (걸음 중간 칸) → walk.sh 가 다시 그리지 않고 이 그림으로 영상을 뽑는다
  KEY = green | magenta (초록·청록 눈이나 초록 옷이면 magenta — green 키는 빼면서 초록기를 걷어내 눈이 파래지고 색이 죽는다)
"""
import sys, json, pathlib
from PIL import Image, ImageOps

MAP = [('front', 'front', False), ('fdiag', 'front_diagonal', True), ('left', 'side', True),
       ('bdiag', 'back_diagonal', True), ('back', 'back', False)]
FALLBACK = {'fdiag': 'front', 'bdiag': 'back'}

def frames_of(src, d):
    fs = sorted(src.glob(f'walk-{d}-*.png'), key=lambda p: int(p.stem.rsplit('-', 1)[1]))
    return [Image.open(p).convert('RGBA') for p in fs]

def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    if len(a) < 2: sys.exit(__doc__)
    def opt(k, dv):
        return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else dv
    src, root = pathlib.Path(a[0]).expanduser(), pathlib.Path(a[1]).expanduser()
    cycle = float(opt('--cycle', 0.9)); seed = opt('--seed', None)
    key = {'green': (0, 255, 0, 255), 'magenta': (255, 0, 255, 255)}.get(seed) if seed else None
    if seed and not key: sys.exit('--seed 는 green 또는 magenta')
    for d, v, flip in MAP:
        fr = frames_of(src, d); used = d
        if not fr and d in FALLBACK:
            used = FALLBACK[d]; fr = frames_of(src, used); flip = False
            print(f'!! {d} 칸이 없어 {used} 칸으로 대신 넣음 — 대각에서 앞/뒷모습으로 보인다')
        if not fr: sys.exit(f'없음: {src}/walk-{d}-*.png')
        if flip: fr = [ImageOps.mirror(f) for f in fr]
        w = max(f.width for f in fr); h = max(f.height for f in fr)
        cells = []
        for f in fr:  # scripts/sprite 칸은 이미 같은 캔버스·같은 발끝 줄 — 크기가 다르면 아래 가운데에 맞춘다
            c = Image.new('RGBA', (w, h)); c.alpha_composite(f, ((w - f.width) // 2, h - f.height)); cells.append(c)
        loop = root / f'w-{v}' / 'loop'; loop.mkdir(parents=True, exist_ok=True)
        st = Image.new('RGBA', (w * len(cells), h))
        for i, c in enumerate(cells): st.paste(c, (i * w, 0))
        st.save(loop / f'{v}-walk.strip.png')
        boxes = [c.getbbox() for c in cells if c.getbbox()]
        body_h = max(b[3] for b in boxes) - min(b[1] for b in boxes)
        fps = round(len(cells) / cycle, 3)
        json.dump({'frames': len(cells), 'w': w, 'h': h, 'fps': fps, 'body_h': body_h, 'kind': 'periodic', 'loop': True,
                   'cycle_seconds': cycle, 'source': f'frames:{src}/walk-{used}-*'}, open(loop / f'{v}-walk.strip.json', 'w'), indent=1)
        msg = f'{v}: {len(cells)}칸 {w}x{h} {fps}fps' + (' (좌우 뒤집음)' if flip else '')
        if key:
            def on_key(im, out):
                bb = im.getbbox(); im = im.crop(bb); s = int(max(im.size) * 1.25)
                bg = Image.new('RGBA', (s, s), key); bg.alpha_composite(im, ((s - im.width) // 2, (s - im.height) // 2))
                bg.convert('RGB').resize((1024, 1024), Image.LANCZOS).save(out)
            on_key(cells[0], root / f'{v}.png')
            if v in ('front', 'back'):
                on_key(cells[0], root / f'w-{v}' / 'walk-start.png')  # 첫 칸 = 한 발 내민 자세(발을 높이 든 칸으로 시작하면 영상이 행진하듯 발을 찬다)
            msg += ' · 영상 시작 그림 만듦'
        print(msg)
    print(f'OK {root}. 그림만(1): build-walk-sheets.py {root} <출력> · 영상(2): walk.sh {root} <방향> (KEY={seed or "-"})')

main()
