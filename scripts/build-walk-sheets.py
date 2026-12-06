#!/usr/bin/env python3
"""sprite-gen 걷기 결과(5방향) → 광장 걷는 모습 폴더 (manifest.json + sprites/*.webp). `village-api.mjs walk <폴더>` 가 이걸 올린다.

  python3 build-walk-sheets.py <캐릭터폴더> <출력폴더> [--name 봇이름]

<캐릭터폴더> 안에 방향마다 w-<방향>/loop/<방향>-walk.strip.png + <방향>-walk.strip.json (sprite-gen video-loop 결과) 이 있어야 한다.
방향 = front · front_diagonal · side · back_diagonal · back. diagonal·side 는 오른쪽을 보게 뽑은 것 (광장이 왼쪽은 뒤집어 씀).
Pillow 필요 (sprite-gen 가상환경에 이미 있음: <sprite-gen>/.venv/bin/python).
큰 시트(칸 높이 220) + 작은 시트(128)를 둘 다 만들고, 칸 사이 투명 여백 4px·가로 2048px 안 격자로 묶는다 (모바일 사파리 메모리).
"""
import sys, json, pathlib, hashlib
from PIL import Image

VIEWS = ['front', 'front_diagonal', 'side', 'back_diagonal', 'back']
G = 4  # 칸 사이 투명 여백

def strip(frames, dst):
    w, h = frames[0].size[0] + 2 * G, frames[0].size[1]
    cols = max(1, min(len(frames), 2048 // w))
    rows = -(-len(frames) // cols)
    out = Image.new('RGBA', (w * cols, h * rows))
    for i, f in enumerate(frames):
        out.paste(f, ((i % cols) * w + G, (i // cols) * h))
    out.save(dst, 'WEBP', quality=88, method=4)
    return w, h, len(frames), cols

def tier(root, out, cell_h, tag):
    dirs = {}
    for v in VIEWS:
        loop = root / f'w-{v}' / 'loop'
        sj, sp = loop / f'{v}-walk.strip.json', loop / f'{v}-walk.strip.png'
        if not sj.exists() or not sp.exists():
            sys.exit(f'없음: {sj} — {v} 걷기 영상을 sprite-gen video-loop 까지 돌려줘')
        d = json.load(open(sj)); im = Image.open(sp).convert('RGBA')
        s = min(1.0, cell_h / d['h'])
        w, h = round(d['w'] * s), round(d['h'] * s)
        frames = [im.crop((i * d['w'], 0, (i + 1) * d['w'], d['h'])).resize((w, h), Image.LANCZOS) for i in range(d['frames'])]
        name = f'{tag}-{v}.webp'
        W, H, n, cols = strip(frames, out / 'sprites' / name)
        h8 = hashlib.md5((out / 'sprites' / name).read_bytes()).hexdigest()[:8]
        dirs[v] = {'src': f'sprites/{name}?v={h8}', 'w': W, 'h': H, 'frames': n, 'cols': cols, 'fps': d.get('fps', 24), 'idle': n // 4, 'body_h': d.get('body_h', d['h']) * s}
    return {'dirs': dirs}

def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    if len(a) < 2: sys.exit(__doc__)
    root, out = pathlib.Path(a[0]), pathlib.Path(a[1])
    name = sys.argv[sys.argv.index('--name') + 1] if '--name' in sys.argv else root.name
    (out / 'sprites').mkdir(parents=True, exist_ok=True)
    m = tier(root, out, 220, 'L')
    m['name'] = name
    m['small'] = tier(root, out, 128, 'S')
    json.dump(m, open(out / 'manifest.json', 'w'), ensure_ascii=False, indent=1)
    kb = sum(p.stat().st_size for p in (out / 'sprites').glob('*')) // 1024
    print(f'OK {out} — 시트 10장 {kb}KB. 다음: node village-api.mjs walk {out} --check')

main()
