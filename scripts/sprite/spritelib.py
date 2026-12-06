"""spritelib.py — nodak-sprite 공용 함수: 설정 읽기·경로, 배경 빼기(key), 구멍(holes), 덩어리 가르기(split),
크기 재기(머리폭·몸통 가운데·넓이), index.json 합치기. 캐릭터 이름은 어디에도 넣지 않는다(전부 char.json 에서)."""
import os, re, json, fcntl, types
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

WORK_ROOT = os.path.expanduser(os.environ.get('SPRITE_WORK', '~/nodak-walk/work'))
DEFAULT_OUT = os.path.expanduser(os.environ.get('SPRITE_OUT', '~/nodak-walk/sprite'))
DIRS = ['front', 'left', 'back']
PAD = 12   # 캔버스 여백 = 발끝 줄이 캔버스 아래에서 뜨는 높이


class SpriteError(Exception):
    pass


# ---------- 설정·경로 ----------
def cfg_path(arg):
    """<key> 또는 char.json 경로 → 설정 파일 경로"""
    if arg.endswith('.json') or os.sep in arg: return os.path.abspath(os.path.expanduser(arg))
    return os.path.join(WORK_ROOT, arg, 'char.json')


def load_cfg(arg, need_look=True):
    p = cfg_path(arg)
    if not os.path.exists(p): raise SpriteError(f'설정 파일 없음: {p}  (먼저 sprite.py init <key> --name … --sheet …)')
    c = json.load(open(p)); bad = []
    if not re.fullmatch(r'[a-z][a-z0-9_]*', str(c.get('key', ''))): bad.append('key: 영문 소문자·숫자·밑줄만(하이픈 금지 — 파일 이름을 하이픈으로 가른다)')
    if not str(c.get('name', '')).strip(): bad.append('name: 한글 이름')
    sh = c.get('sheet') or []; sh = [sh] if isinstance(sh, str) else list(sh)
    c['sheet'] = [os.path.expanduser(s) for s in sh]
    hb = c.get('has_base') or None
    if hb:
        if not (isinstance(hb, dict) and all(k in hb for k in DIRS)): bad.append('has_base: {"front": 경로, "left": 경로, "back": 경로} 또는 null')
        else:
            hb = {k: os.path.expanduser(hb[k]) for k in DIRS}
            bad += [f'has_base.{k} 파일 없음: {v}' for k, v in hb.items() if not os.path.exists(v)]
    c['has_base'] = hb
    if not hb and not (1 <= len(c['sheet']) <= 2): bad.append('sheet: 기준 그림 1~2장')
    if len(c['sheet']) > 2: bad.append('sheet: 2장까지')
    bad += [f'sheet 파일 없음: {s}' for s in c['sheet'] if not os.path.exists(s)]
    if c.get('stance', 'biped') not in ('biped', 'quadruped'): bad.append('stance: "biped"(두 발) 또는 "quadruped"(네 발)')
    c.setdefault('stance', 'biped')
    if not isinstance(c.get('outline'), bool): bad.append('outline: true(검정에 가까운 굵은 윤곽선이 몸을 두름) / false(연필 선·옅은 선·선 없음)')
    if c.get('bg', 'auto') not in ('auto', 'green', 'magenta'): bad.append('bg: auto / green / magenta')
    if need_look:
        look = str(c.get('look', ''))
        if len(look) < 120 or 'TODO' in look: bad.append('look: 시트를 직접 보고 영어 한 문단으로(120자 이상, TODO 지우기). 적을 것은 SKILL.md 「look 에 꼭 적을 것」')
        if not str(c.get('style', '')).strip() or 'TODO' in str(c.get('style', '')): bad.append('style: 그림체 한 줄(영어)')
    if bad: raise SpriteError(f'{p} 고칠 곳:\n  - ' + '\n  - '.join(bad))
    c['_path'] = p; c['_work'] = os.path.dirname(p) if os.path.basename(p) == 'char.json' else os.path.join(WORK_ROOT, c['key'])
    c.setdefault('height', 464 if c['stance'] == 'biped' else 320)
    for k in ('attach', 'scale', 'motions', 'tolerance', 'strip_bg'): c.setdefault(k, {})
    if any(v not in ('green', 'magenta') for v in c['strip_bg'].values()): raise SpriteError(f'{p}: strip_bg 값은 green / magenta')
    c.setdefault('fill', [])
    return c


def paths(cfg, out=None):
    out = os.path.abspath(os.path.expanduser(out or DEFAULT_OUT)); k = cfg['key']; w = cfg['_work']
    P = types.SimpleNamespace(out=out, anim=f'{out}/anim', raw=f'{out}/anim/_raw', ref=f'{out}/anim/_ref', frames=f'{out}/anim/{k}',
                              turn=f'{out}/anim/_ref/{k}-turn.png', index=f'{out}/anim/index.json',
                              work=w, gen=f'{w}/gen', cut=f'{w}/cut', prev=f'{w}/prev')
    P.base = lambda d: f'{out}/{k}-{d}.png'
    P.strip = lambda a, d: f'{out}/anim/_raw/{k}-{a}-{d}.png'
    for d in (P.raw, P.ref, P.frames, P.gen, P.cut, P.prev): os.makedirs(d, exist_ok=True)
    return P


# ---------- 배경색 ----------
def _keyness(rgb, mode):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return g - np.maximum(r, b) if mode == 'green' else np.minimum(r, b) - g


def border_color(rgb, w=8):
    return np.median(np.concatenate([rgb[:w].reshape(-1, 3), rgb[-w:].reshape(-1, 3), rgb[:, :w].reshape(-1, 3), rgb[:, -w:].reshape(-1, 3)]), axis=0)


def bg_mode(rgb):
    """불투명 그림의 바탕색 → 'green' | 'magenta'. 크로마색이 아니면(흰 바탕·종이색) 멈춘다."""
    c = border_color(rgb)
    if c[0] > 150 and c[2] > 150 and min(c[0], c[2]) - c[1] > 90: return 'magenta'
    if c[1] - max(c[0], c[2]) > 90: return 'green'
    raise SpriteError(f'바탕이 크로마색이 아님(테두리 색 {[int(x) for x in c]}). 흰·종이색 바탕은 지우면 흰 털·흰자가 투명해진다 → 그 장을 --redo 로 다시 그릴 것')


def sheet_colors(files):
    """기준 그림에서 바탕(테두리 색) 아닌 칸 중 진한 초록·진한 마젠타 비율(%) → 배경색 고르기용"""
    tot = gcnt = mcnt = 0
    for f in files:
        a = np.asarray(Image.open(f).convert('RGBA')).astype(float); rgb = a[..., :3]; al = a[..., 3]
        if (al > 250).mean() > 0.98: m = np.abs(rgb - border_color(rgb)).sum(axis=2) > 60     # 불투명 시트: 테두리 색과 다른 칸만
        else: m = al > 128
        tot += int(m.sum()); gcnt += int((m & (_keyness(rgb, 'green') > 50)).sum()); mcnt += int((m & (_keyness(rgb, 'magenta') > 50)).sum())
    tot = max(tot, 1); return 100.0 * gcnt / tot, 100.0 * mcnt / tot


def pick_bg(cfg, quiet=False):
    """캐릭터 배경색. bg 를 직접 적었으면 그대로, auto 면 시트에 진한 초록이 0.4% 넘게 있으면 마젠타, 아니면 초록."""
    if cfg.get('bg', 'auto') != 'auto': return cfg['bg']
    files = cfg['sheet'] or list(cfg['has_base'].values()); g, m = sheet_colors(files)
    bg = 'green' if g <= 0.4 else ('magenta' if m <= 0.4 or m < g else 'green')
    if not quiet:
        print(f'배경색 자동: 진한 초록 {g:.2f}% · 진한 마젠타 {m:.2f}% → {bg}' + (' (둘 다 있음 — 검토판에서 그 색 부분이 뚫리지 않았는지 꼭 볼 것)' if g > 0.4 and m > 0.4 else ''))
    return bg


def strip_bg(cfg, act, quiet=True):
    """띠 한 장의 배경색: 초록 소품(상추)이 나오는 동작은 캐릭터 배경이 초록이어도 마젠타"""
    from prompts import ACT_INFO
    if act in cfg.get('strip_bg', {}): return cfg['strip_bg'][act]      # 직접 정한 띠 배경색
    bg = pick_bg(cfg, quiet)
    return 'magenta' if ACT_INFO.get(act, {}).get('green_prop') else bg


# ---------- 배경 빼기 ----------
def greenish(rgb, al):
    """검사용(지우는 식과 다른 잣대): 보이는 칸 중 초록·청록기 도는 것"""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return int(((al > 0.3) & (g > r + 25) & (g > b - 15)).sum())


def spill_counts(rgb, al, band=6):
    """최종 프레임 검사용: 실루엣 가장자리 band px 띠에서 초록기·마젠타기 칸 수"""
    rgb = rgb.astype(float); edge = (al > 0.3) & ~ndi.binary_erosion(al > 0.5, iterations=band)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return int((edge & (g > r + 25) & (g > b - 15)).sum()), int((edge & (np.minimum(r, b) - g > 60)).sum())


def key(img, despill=True, band=7, near=14):
    """img(HxWx3|4 uint8) → (alpha 0~1, rgb float, 통계).
    ① 처음부터 투명으로 온 그림: 알파를 믿고 안개만 걷는다 ② 초록/마젠타 바탕: 가장자리 칸마다 가까운 속살의 '원래 배경색기'를
    빌려 섞인 비율을 풀고 원래 색을 되살린다(털끝·연필 선처럼 가장자리가 흐린 그림체용).
    despill=False: 캐릭터·소품에 초록이 있는 띠(초록 깎기 안 함)."""
    if img.shape[2] == 4 and (img[..., 3] > 250).mean() < 0.9:
        rgb = img[..., :3].astype(float); al = np.clip((img[..., 3].astype(float) - 16) / (235 - 16), 0, 1)
        before = greenish(rgb, al)
        edge = (al > 0) & ~ndi.binary_erosion(al > 0.5, iterations=band)
        gmax = np.maximum(rgb[..., 0], rgb[..., 2]); spill = edge & (rgb[..., 1] > gmax) & despill
        rgb[..., 1] = np.where(spill, gmax, rgb[..., 1])
        return al, rgb, dict(mode='native-alpha', bg=[0, 0, 0], green_before=before, green_after=greenish(rgb, al), spill_fixed=int(spill.sum()), raw_k=None)
    rgb = img[..., :3].astype(float); mode = bg_mode(rgb)
    k = _keyness(rgb, mode); kb = float(_keyness(border_color(rgb), mode))
    sure_bg = k > min(200.0, 0.85 * kb)
    bgcol = np.median(rgb[sure_bg], axis=0); kbg = float(np.median(k[sure_bg]))
    bgish = k > 0.5 * kbg
    if mode == 'green':
        a0 = 1 - np.clip(k / kbg, 0, 1)                       # 속살 초록기 0 가정한 1차 알파
        core = ndi.binary_erosion(a0 >= 0.999, iterations=3)   # 믿을 수 있는 속살
        dist, (iy, ix) = ndi.distance_transform_edt(~core, return_indices=True)
        k0 = np.minimum(k[iy, ix], 0); k0 = np.where(dist <= near, k0, 0)
        edge = ndi.binary_dilation(a0 < 0.5, iterations=band) & ~core
    else:
        # 마젠타 바탕: 분홍(볼·리본·발바닥)은 마젠타기가 20~40 있어 '0 가정'이면 속살이 반투명해진다
        # → 배경 같은 칸에서 5px 넘게 떨어진 곳은 무조건 불투명, 그 안쪽 띠만 가까운 속살의 마젠타기를 빌려 푼다
        core = ~ndi.binary_dilation(bgish, iterations=5)
        a0 = np.where(core, 1.0, 1 - np.clip(k / kbg, 0, 1))
        dist, (iy, ix) = ndi.distance_transform_edt(~core, return_indices=True)
        k0 = np.minimum(k[iy, ix], 0.3 * kbg); k0 = np.where(dist <= near, k0, 0)
        edge = ~core
    t = np.clip((k - k0) / (kbg - k0), 0, 1)
    al = np.where(edge, 1 - t, a0)
    # 배경 같은 칸에서 band px 넘게 떨어진 속살은 불투명(청록 눈·연두 무늬처럼 배경색기가 조금 도는 속살이 반투명해지는 것 막기)
    al = np.where(~ndi.binary_dilation(bgish, iterations=band), 1.0, al)
    al = np.clip((al - 0.08) / (0.92 - 0.08), 0, 1)
    tt = (1 - al)[..., None]
    fg = np.where(al[..., None] > 0.02, (rgb - tt * bgcol) / np.maximum(al[..., None], 0.02), rgb)
    fg = np.clip(fg, 0, 255)
    thin = edge & (al < 0.35) & (dist <= near)                # 아주 옅은 끝은 색 추정이 시끄러우니 가까운 속살 색
    fg[thin] = rgb[iy[thin], ix[thin]]
    st = dict(mode=mode, bg=[int(x) for x in bgcol], raw_k=k, green_before=0, green_after=0, spill_fixed=0)
    if mode == 'magenta':
        # 2차: 풀고도 마젠타기가 40 넘게 남은 가장자리(가는 뿌리·주름 틈)는 한 번 더 푼다. 분홍은 r≫b 라 마젠타기 40 이하 → 안 건드림
        kf = np.minimum(fg[..., 0], fg[..., 2]) - fg[..., 1]
        sel = edge & (al > 0) & (kf > 40)
        s2 = np.where(sel, np.clip((kf - 20) / (kbg - 20), 0, 0.97), 0)[..., None]
        fg = np.clip((fg - s2 * bgcol) / (1 - s2), 0, 255); al = al * (1 - s2[..., 0])
        al = np.where(al < 0.06, 0, al); st['spill_fixed'] = int(sel.sum())
    else:
        st['green_before'] = greenish(rgb, al)
        if despill:
            gmax = np.maximum(fg[..., 0], fg[..., 2]); sp = edge & (fg[..., 1] > gmax)
            fg[..., 1] = np.where(sp, gmax, fg[..., 1]); st['spill_fixed'] = int((sp & (al > 0)).sum())
            r, g, b = fg[..., 0], fg[..., 1], fg[..., 2]         # 그래도 청록으로 남은 가장자리 = 가까운 속살 색
            teal = edge & (al > 0) & (g > r + 25) & (g > b - 15) & (dist <= near)
            fg[teal] = rgb[iy[teal], ix[teal]]
        st['green_after'] = greenish(fg, al)
    return al, fg, st


# ---------- 구멍 ----------
def holes(al, wall_px=0):
    """바깥과 투명칸으로 이어지지 않은 투명칸(= 닫힌 투명칸)"""
    solid = al >= 0.5
    wall = ndi.binary_dilation(solid, iterations=wall_px) if wall_px else solid
    lab, n = ndi.label(~wall)
    border = set(np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])) - {0}
    outside = np.isin(lab, list(border))
    if wall_px: outside = ndi.binary_propagation(outside, mask=~solid)
    return ~outside & ~solid


def fix_holes(al_c, rgb_c, chroma, outline, fill_ids=()):
    """닫힌 투명칸을 '몸 속 구멍(메움)'과 '팔다리 사이 진짜 틈(그대로)'으로 가른다. al_c·rgb_c 를 제자리에서 고친다.
    - 크로마 바탕에서 뺀 띠: 닫힌 투명칸 = 원본에서 배경색이던 곳 = 진짜 틈(캐릭터에 배경색이 없으니까). 그대로 둔다
    - 처음부터 투명으로 온 띠: 색으로 못 가른다 → 16px 미만 바늘구멍은 메우고,
        outline=True  : 둘레가 밝으면(흰 털·흰자) 몸 속 구멍으로 메움, 둘레가 어두운 윤곽선이면 틈
        outline=False : 윤곽선이 없어 둘레 밝기로는 못 가름 → 틈으로 두고 자리·크기를 적어 눈으로 판정(char.json fill 로 메움)
    fill_ids: 눈으로 보고 '몸 속 구멍'이라 정한 구멍 번호들"""
    solid = al_c >= 0.5; hl, hn = ndi.label(holes(al_c, 0)); lum = rgb_c.mean(axis=2)
    filled, gaps = [], []
    for h in range(1, hn + 1):
        hm = hl == h; px = int(hm.sum()); ring = ndi.binary_dilation(hm, iterations=2) & ~hm & solid
        if h in fill_ids: body = True
        elif chroma: body = False
        elif px < 16: body = True
        elif outline: body = bool(ring.sum()) and float(np.median(lum[ring])) > 150
        else: body = False
        if body:
            filled.append(px); al_c[hm] = 1.0
            if ring.sum(): rgb_c[hm] = np.median(rgb_c[ring], axis=0)
        else:
            hy, hx = np.where(hm); gaps.append(dict(id=h, px=px, x=int(hx.mean()), y=int(hy.mean())))
    return filled, gaps


# ---------- 덩어리 가르기 ----------
def split(al, n, attach=40):
    """알파에서 큰 덩어리 n개(왼쪽→오른쪽)와 거기 딸린 작은 조각(물방울 등, attach px 안)을 묶어 마스크 n장으로.
    격자 등분은 하지 않는다(칸이 고르게 안 그려져 잘린다)."""
    fg = al > 0
    lab, cnt = ndi.label(ndi.binary_dilation(fg, iterations=5)); lab = lab * fg
    sizes = ndi.sum(fg, lab, range(1, cnt + 1)); order = np.argsort(sizes)[::-1]
    if cnt < n: raise SpriteError(f'덩어리가 {cnt}개뿐(칸 {n}개여야 함) — 칸끼리 붙었거나 덜 그려짐 → 그 장을 --redo')
    big = [int(i) + 1 for i in order[:n]]; boxes = ndi.find_objects(lab)
    big.sort(key=lambda i: boxes[i - 1][1].start + boxes[i - 1][1].stop)
    med = float(np.median([sizes[i - 1] for i in big]))
    info = dict(blobs=int(cnt), big=[int(sizes[i - 1]) for i in big], next=int(sizes[order[n]]) if cnt > n else 0, dropped=[])
    info['small_frame'] = bool(min(info['big']) < 0.35 * med)       # 큰 n개 중 유난히 작은 것 = 칸이 모자라 조각이 칸으로 뽑힘
    info['extra_big'] = bool(info['next'] > 0.35 * med)             # n+1번째도 큼 = 칸이 더 그려짐
    owner = {i: i for i in big}
    for j in range(1, cnt + 1):
        if j in owner or sizes[j - 1] < 30: continue
        sl = boxes[j - 1]; cy = (sl[0].start + sl[0].stop) / 2; cx = (sl[1].start + sl[1].stop) / 2
        def dist(i):
            s = boxes[i - 1]; dy = max(s[0].start - cy, 0, cy - s[0].stop); dx = max(s[1].start - cx, 0, cx - s[1].stop); return (dx * dx + dy * dy) ** .5
        k = min(big, key=dist)
        if dist(k) < attach: owner[j] = k
        else: info['dropped'].append((int(sizes[j - 1]), int(dist(k))))
    masks = [np.isin(lab, [j for j, o in owner.items() if o == i]) for i in big]
    ground = max(boxes[i - 1][0].stop for i in big)
    return masks, ground, info


# ---------- 크기·가운데 재기 ----------
def _main_blob(rgba):
    m = rgba[..., 3] > 128; lab, n = ndi.label(m)
    if n == 0: return None
    if n > 1: m = lab == (int(np.argmax(ndi.sum(m, lab, range(1, n + 1)))) + 1)
    return m


def _longest_runs(t):
    """줄마다 가장 긴 이어진 구간의 (시작, 끝). 머리 옆에 떨어져 있는 손·소품은 다른 구간이라 머리폭에 안 섞인다."""
    h, w = t.shape; x0 = np.zeros(h, int); x1 = np.zeros(h, int)
    d = np.diff(np.concatenate([np.zeros((h, 1), np.int8), t.astype(np.int8), np.zeros((h, 1), np.int8)], axis=1), axis=1)
    for y in range(h):
        st = np.where(d[y] == 1)[0]
        if len(st) == 0: continue
        en = np.where(d[y] == -1)[0]; i = int(np.argmax(en - st)); x0[y], x1[y] = st[i], en[i]
    return x0, x1


def head_sil(rgba, top=0.45, center=False, pct=85, sym=False):
    """실루엣으로 재는 머리(색을 안 쓰니 캐릭터마다 색 기준을 새로 잡을 필요가 없다).
    가장 큰 덩어리의 위쪽 top 비율 안에서 줄마다 가장 긴 구간을 재고, 그 길이의 pct 백분위 = 머리폭(귀·모자 끝에서 끝).
    머리 가운데 = 머리폭과 비슷한(±7%) 줄들의 구간 가운데의 가운데값.
    sym(앞·뒤 모습): 머리 가운데 세로줄에서 좌우 중 짧은 쪽의 2배를 폭으로 → 한쪽 뺨에 붙여 든 손·소품이 폭에 안 섞인다.
    pct 98 이상 = 11/29 코몽이 때 식(가장 넓은 줄, 평균, sym 없음) 그대로."""
    m = _main_blob(rgba)
    if m is None: return None
    rows = np.where(m.any(axis=1))[0]; y0, y1 = rows[0], rows[-1] + 1
    t = m[y0:y0 + max(4, int((y1 - y0) * top))]
    x0, x1 = _longest_runs(t); span = x1 - x0; has = span > 0; mid = (x0 + x1) / 2
    if pct >= 98:
        w = float(np.percentile(span[has], pct))
        return float(mid[has & (span >= 0.93 * w)].mean()) if center else w
    if sym:
        cx = float(np.median(mid[has & (span >= 0.5 * span.max())]))
        half = 2 * np.minimum(cx - x0, x1 - cx); w = float(np.percentile(half[has], pct))
        return cx if center else w
    w = float(np.percentile(span[has], pct))
    return float(np.median(mid[has & (span >= 0.93 * w) & (span <= 1.07 * w)])) if center else w


def core_center(rgba, front=False):
    """몸통 가운데(가로): 실루엣을 키의 10%만큼 깎아 꼬리·다리·귀 같은 가는 부분을 없앤 덩어리의 bbox 가운데.
    네 발 캐릭터는 옆모습이 가로로 길고 머리가 한쪽 끝에 있어 '머리 가운데' 정렬이 안 맞는다."""
    m = _main_blob(rgba)
    if m is None: return None
    rows = np.where(m.any(axis=1))[0]; r = max(2, int((rows[-1] + 1 - rows[0]) * 0.10))
    c = ndi.binary_erosion(m, iterations=r)
    if c.sum() < 50: xs = np.where(m)[1]; return float(xs.min() if front else xs.mean())
    lab, n = ndi.label(c)
    if n > 1: c = lab == (int(np.argmax(ndi.sum(c, lab, range(1, n + 1)))) + 1)
    cols = np.where(c.any(axis=0))[0]
    if front: return float(cols[0])      # 덩어리의 왼쪽 끝(왼쪽 보는 옆모습 = 머리 앞 끝). 꼬리 뿌리가 남고 안 남고에 안 흔들린다
    return float((cols[0] + cols[-1] + 1) / 2)


def sil_area(rgba):
    return float((rgba[..., 3] > 128).sum())


def char_height(rgba):
    return int((rgba[..., 3] > 128).any(axis=1).sum())


def guess_head_frac(front_rgba):
    """기본 앞모습에서 머리가 키의 몇 %인지 어림: 위쪽 절반에서 가장 넓은 줄(머리) 아래로 처음 잘록해지는 줄(목)까지.
    못 찾으면 0.45. char.json head_frac 로 덮어쓸 수 있다."""
    m = _main_blob(front_rgba)
    if m is None: return 0.45
    rows = np.where(m.any(axis=1))[0]; y0, y1 = rows[0], rows[-1] + 1; H = y1 - y0
    w = m[y0:y1].sum(axis=1).astype(float); k = max(3, H // 40); ws = np.convolve(w, np.ones(k) / k, mode='same')
    pk = int(np.argmax(ws[:int(H * 0.5)])); lo = pk + int(H * 0.05); hi = int(H * 0.75)
    if hi - lo < 5: return 0.45
    neck = lo + int(np.argmin(ws[lo:hi]))
    if ws[neck] > 0.88 * ws[pk] or neck >= hi - 2: return 0.45       # 잘록한 목이 안 보임(2등신 인형·네 발)
    return float(min(0.45, max(0.2, 0.9 * neck / H)))               # 목보다 조금 위까지만(자세가 바뀌어도 어깨가 안 섞이게)


# ---------- index.json ----------
def merge_index(index_path, key, entry):
    """index.json 을 읽어 key 항목만 바꾸고 나머지는 그대로 둔다(폴더 잠금 + 임시 파일 바꿔치기)."""
    d = os.path.dirname(index_path); fd = os.open(d, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        data = {}
        if os.path.exists(index_path):
            try: data = json.load(open(index_path))
            except Exception as e: raise SpriteError(f'{index_path} 를 못 읽음({e}) — 덮어쓰지 않고 멈춤. 파일을 고친 뒤 다시')
            if not isinstance(data, dict): raise SpriteError(f'{index_path} 가 객체가 아님 — 덮어쓰지 않고 멈춤')
        others = [k for k in data if k != key]; data[key] = entry
        tmp = index_path + f'.tmp{os.getpid()}'
        with open(tmp, 'w') as f:      # 캐릭터마다 한 줄(사람이 읽고 diff 보기 쉽게)
            f.write('{\n' + ',\n'.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}' for k, v in data.items()) + '\n}\n')
        os.replace(tmp, index_path)
        return others
    finally:
        fcntl.flock(fd, fcntl.LOCK_UN); os.close(fd)


def load_rgba(path):
    return np.asarray(Image.open(path).convert('RGBA'))


def font(size=22):
    from PIL import ImageFont
    for f in ('/System/Library/Fonts/AppleSDGothicNeo.ttc', '/System/Library/Fonts/Supplemental/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'):
        try: return ImageFont.truetype(f, size)
        except Exception: pass
    return ImageFont.load_default()
