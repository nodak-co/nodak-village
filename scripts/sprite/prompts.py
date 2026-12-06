"""prompts.py — 동작 묶음(walk/basic/full), 동작 문구(두 발·네 발), codex 에 줄 문구 조립.
동작 문구는 11/26 뽀야·닿, 11/29 코몽이 때 쓴 것을 캐릭터 이름·부위 이름만 빼고 그대로 옮겼다. 네 발 문구는 새로 썼다(실제 생성 시험 전)."""

# (동작, 방향, 칸 수) — 묶음은 앞의 것을 품는다
WALK = [('walk', 'front', 4), ('walk', 'back', 4), ('walk', 'left', 4)]
BASIC = WALK + [('sit', 'front', 2), ('sit', 'left', 2), ('jump', 'front', 3), ('jump', 'left', 3),
                ('run', 'front', 4), ('run', 'left', 4), ('wave', 'front', 2)]
FULL = BASIC + [('water', 'left', 2), ('harvest', 'left', 2)]
PACKS = dict(walk=WALK, basic=BASIC, full=FULL)
ORDER = [f'{a}-{d}' for a, d, _ in FULL]
NFRAMES = {f'{a}-{d}': n for a, d, n in FULL}


def configure(cfg):
    """char.json "walk_frames": 8 → 걷기 8칸 + 대각(fdiag·bdiag) 2방향 추가 (광장 걷는 모습은 8칸 이상만 받는다).
    "walk_diag": false 면 대각 없이 앞·뒤·옆만. 기본(4칸·3방향)은 3D 광장 운영 캐릭터용 그대로."""
    n = int(cfg.get('walk_frames', 4))
    if n not in (4, 8): raise SystemExit('walk_frames 는 4 또는 8')
    if n == 8 and cfg.get('stance') == 'quadruped': raise SystemExit('네 발 캐릭터 8칸 걷기 문구는 아직 없다 — walk_frames 를 빼거나 motions 로 직접 써줘')
    diag = bool(cfg.get('walk_diag', n == 8))
    items = [('walk', d, n) for d in ('front', 'back', 'left')] + ([('walk', 'fdiag', n), ('walk', 'bdiag', n)] if diag else [])
    for L_ in (WALK, BASIC, FULL):
        L_[:] = items + [x for x in L_ if x[0] != 'walk']
    ORDER[:] = [f'{a}-{d}' for a, d, _ in FULL]
    NFRAMES.clear(); NFRAMES.update({f'{a}-{d}': k for a, d, k in FULL})
# standing: 프레임이 서 있는 키 그대로인 동작(키 기준 크기 교차 확인용) · air: 공중 프레임이 있는 동작(발끝 줄에서 뜸)
# measure_last: 숙인 프레임이 있어 크기를 마지막(선) 프레임으로 잼 · biped_only: 네 발 캐릭터는 건너뜀 · green_prop: 초록 소품 → 마젠타 바탕
ACT_INFO = dict(
    walk=dict(standing=True), run=dict(standing=True), sit=dict(), jump=dict(air=True),
    wave=dict(standing=True, attach=80),
    water=dict(standing=True, attach=140, prop=True, biped_only=True),
    harvest=dict(attach=80, prop=True, measure_last=True, green_prop=True, biped_only=True),
)


def pack_items(pack, stance):
    """묶음 → [(동작, 방향, 칸 수)] 와 건너뛴 것"""
    items, skipped = [], []
    for a, d, n in PACKS[pack]:
        (skipped if stance == 'quadruped' and ACT_INFO[a].get('biped_only') else items).append((a, d, n))
    return items, skipped


# ---------- 두 발 ----------
B = {
 'walk-left': "a calm, gentle 4-frame walk cycle. Frame 1: contact pose, front leg stepping forward with heel down, back leg behind, opposite arm swinging slightly forward. Frame 2: passing pose, the back leg passing under the body with knee slightly bent, arms near the body. Frame 3: contact pose with the OTHER leg forward and the other arm swinging forward (mirror of frame 1). Frame 4: passing pose with the other leg passing. Small relaxed steps, body upright, head at almost the same height in all frames.",
 'walk-front': "a calm, gentle 4-frame walk cycle walking toward the viewer. Frame 1: the character's right foot steps forward (slightly lower and closer), left heel lifted, left arm swings slightly forward. Frame 2: passing pose, both legs close together under the body, arms near the body. Frame 3: the left foot steps forward, right heel lifted, right arm swings slightly forward (mirror of frame 1). Frame 4: passing pose again. Small relaxed steps, body upright, head at almost the same height in all frames.",
 'walk-back': "a calm, gentle 4-frame walk cycle walking away from the viewer. Frame 1: the right foot steps forward (away), the left foot behind with its sole slightly visible, left arm swings slightly forward. Frame 2: passing pose, both legs close together under the body. Frame 3: the left foot steps forward, the right foot behind with its sole slightly visible (mirror of frame 1). Frame 4: passing pose again. Small relaxed steps, body upright, head at almost the same height in all frames.",
 'sit': "2 frames of sitting down, calm. Frame 1: transition, halfway down: knees bent, bottom lowering toward the ground, arms reaching slightly forward for balance, feet still flat on the ground. Frame 2: fully seated on the ground on its bottom, both legs stretched forward with the soles of the feet toward the front, hands resting on its lap/belly, relaxed gentle happy face.",
 'sit:cross': "2 frames of sitting down on the ground, calm. Frame 1: transition, halfway down: knees bent, hips lowering, one hand reaching down toward the ground. Frame 2: fully seated on the ground cross-legged (legs crossed in front), hands resting on the knees, back straight and relaxed, gentle smile. Everything the character wears or carries stays on.",
 'jump': "3 frames of one modest, cheerful jump (not wild). Frame 1: crouch / anticipation: knees bent, body lowered, arms swung back, feet flat on the ground line. Frame 2: in the air at the top of the jump: the whole body is drawn clearly HIGHER than the other frames, feet off the ground about one quarter of the body height above the ground line, legs slightly tucked, arms raised a little (hands stay below the top of the head), happy face. Frame 3: landing: feet back on the ground line, knees bent to absorb the landing, arms slightly out for balance.",
 'run-front': "a light 4-frame jog cycle toward the viewer (a bit faster than walking but still gentle, not wild). Frame 1: right leg forward with knee lifted, left arm forward, arms bent at the elbows. Frame 2: passing, legs under the body. Frame 3: left leg forward with knee lifted, right arm forward (mirror of frame 1). Frame 4: passing. Body leans very slightly forward, small happy face. Feet stay on or very near the ground line. Head the same size in every frame.",
 'run-left': "a light 4-frame jog cycle (a bit faster than walking but still gentle, not wild). Frame 1: long stride, front leg reaching forward, back leg pushing off behind, opposite arm forward, arms bent at the elbows. Frame 2: passing, the back knee coming forward under the body. Frame 3: long stride with the OTHER leg forward (mirror of frame 1). Frame 4: passing with the other leg. Body leans slightly forward. Feet stay on or very near the ground line. Head the same size in every frame.",
 'wave': "2 frames of waving hello at the viewer, calm and friendly (not hyper). Standing on both feet. Frame 1: the character's right hand (on the viewer's left) raised up to cheek height close beside the face, open palm facing the viewer, tilted slightly outward. Frame 2: the same hand tilted slightly inward (the other side of the wave). The other arm rests at the side. The raised hand stays small (same size as the other hand), close to the head, and does NOT reach above the top of the head or stick out far beyond the side of the head. Exactly two arms and two legs.",
 'water': "2 frames of watering plants with a small watering can, calm. The character holds a small metal watering can (silver-grey with a yellow handle; NOT green, NOT magenta, NOT pink) with both hands in front of its belly, the spout pointing forward and down to the left. Frame 1: can tilted, a few light-blue water drops falling from the spout. Frame 2: can tilted a bit more, a slightly longer stream of light-blue water drops. Standing on both feet, gentle face. No plants, no ground, no puddle — only the character, the can and the water drops.",
 'harvest': "2 frames of harvesting a lettuce from the ground, calm. Frame 1: bending forward at the waist and knees, both hands gripping a leafy head of LETTUCE that sits at ground level in front of it (to the left), pulling. Frame 2: standing upright, holding the pulled round leafy head of fresh green LETTUCE (frilly leaves, light and medium green, a few small roots at the bottom) with both hands in front of its chest, happy face. It is a lettuce, NOT a carrot, not a cabbage ball. No soil pile, no ground.",
}
# ---------- 네 발 ----------
Q_RULE = " The character is a four-legged animal: it stays on all four legs and NEVER stands up on two legs."
Q = {
 'walk-left': "a calm, gentle 4-frame walk cycle of a four-legged animal walking on all four legs. The legs move in diagonal pairs. Frame 1: contact pose: the near-side front leg and the far-side hind leg reach forward, the other diagonal pair is behind. Frame 2: passing pose: the legs pass under the body, paws close together, one front paw slightly lifted. Frame 3: contact pose with the OTHER diagonal pair forward (mirror of frame 1). Frame 4: passing pose with the other front paw slightly lifted. Small relaxed steps, the back stays level, head and back at the same height in all frames, tail relaxed in the same position in all frames.",
 'walk-front': "a calm, gentle 4-frame walk cycle of a four-legged animal walking on all four legs toward the viewer. Frame 1: the character's right front paw steps forward (slightly lower and closer), the left front paw is back. Frame 2: passing pose, both front paws side by side under the chest. Frame 3: the left front paw steps forward (mirror of frame 1). Frame 4: passing pose again. The hind legs are mostly hidden behind the body. Small relaxed steps, head at the same height in all frames.",
 'walk-back': "a calm, gentle 4-frame walk cycle of a four-legged animal walking on all four legs away from the viewer. Frame 1: the right hind paw steps forward (away), the left hind paw is behind with its sole slightly visible. Frame 2: passing pose, both hind paws side by side. Frame 3: the left hind paw steps forward (mirror of frame 1). Frame 4: passing pose again. The tail hangs relaxed in the same position. Small relaxed steps, head and rump at the same height in all frames.",
 'sit': "2 frames of sitting down the way a cat or dog sits, calm. Frame 1: transition: the hindquarters are lowering toward the ground, hind legs bending, front legs still straight. Frame 2: fully seated on its haunches: bottom on the ground, hind legs folded under the body, both front legs straight and upright with the front paws together on the ground, tail resting on the ground beside it, relaxed gentle face. It does NOT sit like a human (no legs stretched forward, no upright human torso).",
 'jump': "3 frames of one modest, cheerful hop on all four legs (not wild). Frame 1: crouch / anticipation: all four legs bent, body lowered close to the ground, all paws on the ground line. Frame 2: in the air at the top of the hop: the whole body is drawn clearly HIGHER than the other frames, all four paws off the ground about one quarter of the body height above the ground line, legs slightly tucked, happy face. Frame 3: landing: all four paws back on the ground line, legs bent to absorb the landing.",
 'run-front': "a light 4-frame trot cycle on all four legs toward the viewer (a bit faster than walking but still gentle, not wild). Frame 1: the character's right front paw reaches forward and is lifted higher than in a walk. Frame 2: passing, both front paws under the chest, body very slightly higher. Frame 3: the left front paw reaches forward (mirror of frame 1). Frame 4: passing. Small happy face. Paws stay on or very near the ground line. Head the same size in every frame.",
 'run-left': "a light 4-frame trot cycle on all four legs (a bit faster than walking but still gentle, not wild). The legs move in diagonal pairs with longer strides than a walk. Frame 1: one diagonal pair (near front leg and far hind leg) stretched forward, the other pair pushing off behind. Frame 2: passing, all four paws gathered under the body, body very slightly higher. Frame 3: the OTHER diagonal pair stretched forward (mirror of frame 1). Frame 4: passing again. Body leans very slightly forward, tail streaming slightly behind. Paws stay on or very near the ground line. Head the same size in every frame.",
 'wave': "2 frames of waving hello at the viewer while SITTING on its haunches like a beckoning cat (bottom on the ground, hind legs folded, calm and friendly, not hyper). Frame 1: one front paw raised up to cheek height close beside the face, paw pads facing the viewer, tilted slightly outward. Frame 2: the same paw tilted slightly inward (the other side of the wave). The other front paw stays straight on the ground. The raised paw stays small (same size as the other paw) and does NOT reach above the top of the head. Exactly four legs.",
}


# ---------- 두 발 8칸 걷기 (walk_frames: 8) — 은쌤 8칸(12/6)에서 쓴 문구 ----------
_C8 = ("Frame 1: contact, right leg forward heel down, left leg behind, left arm forward. Frame 2: down, weight on the right leg, knee slightly bent. "
       "Frame 3: passing, left leg passing under the body, knee lifted a little. Frame 4: up, body slightly higher, left leg reaching forward. "
       "Frame 5: contact with the LEFT leg forward, right leg behind, right arm forward (mirror of frame 1). Frame 6: down on the left leg. "
       "Frame 7: passing, right leg passing under the body. Frame 8: up, right leg reaching forward. Clear, even strides: the stepping foot moves visibly forward and back. "
       "Each frame changes only a little from the previous one. Same head size and same face in all 8 frames.")
B8 = {
    'walk-left': "a smooth 8-frame walk cycle facing left. " + _C8,
    'walk-fdiag': "a smooth 8-frame walk cycle in a front three-quarter view facing front-left. " + _C8,
    'walk-bdiag': "a smooth 8-frame walk cycle in a back three-quarter view facing back-left, face mostly hidden. " + _C8,
    'walk-front': ("a smooth 8-frame walk cycle walking toward the viewer, with clear visible steps (each stepping foot comes forward and lower, the other heel lifts; feet stay close to the ground, never kicked up). "
                   "Frame 1: right foot forward (lower, closer), left heel lifted, left arm slightly forward. Frame 2: weight settles on the right foot. Frame 3: left foot passing beside the right. "
                   "Frame 4: left foot starting to step forward. Frame 5: left foot forward, right heel lifted, right arm slightly forward (mirror of frame 1). Frame 6: weight settles on the left foot. "
                   "Frame 7: right foot passing. Frame 8: right foot starting to step forward. Each frame changes only a little. Same head size and same face in all 8 frames."),
    'walk-back': ("a smooth 8-frame walk cycle walking away from the viewer, with clear visible steps. Frame 1: right foot forward (away), left foot behind with sole slightly visible, left arm slightly forward. "
                  "Frame 2: weight settles on the right foot. Frame 3: left foot passing, legs together. Frame 4: left foot starting to step away. Frame 5: left foot forward, right foot behind with sole visible (mirror of frame 1). "
                  "Frame 6: weight on the left foot. Frame 7: right foot passing, legs together. Frame 8: right foot starting to step away. Same head size in all 8 frames."),
}


def motion(cfg, act, d):
    """char.json motions 에 '<동작>-<방향>' 또는 '<동작>' 이 있으면 그걸, 없으면 기본 문구. motion_note 는 끝에 덧붙인다."""
    ov = cfg.get('motions', {})
    if f'{act}-{d}' in ov: t = ov[f'{act}-{d}']
    elif act in ov: t = ov[act]
    elif act == 'walk' and NFRAMES.get(f'walk-{d}') == 8 and f'walk-{d}' in B8:
        t = B8[f'walk-{d}']
    else:
        T = Q if cfg['stance'] == 'quadruped' else B
        k = f'{act}-{d}' if f'{act}-{d}' in T else act
        if cfg['stance'] == 'biped' and act == 'sit' and cfg.get('sit_style') == 'cross': k = 'sit:cross'
        t = T[k] + (Q_RULE if cfg['stance'] == 'quadruped' else '')
    note = str(cfg.get('motion_note', '')).strip()
    return t + (' ' + note if note else '')


def _bg_rule(bg, who='the character or props'):
    if bg == 'magenta':
        return f"Background for THIS image: one perfectly flat solid pure MAGENTA (#FF00FF) everywhere, no gradient, no vignette (use magenta even if a reference image has another background color). Never a white, cream, paper or transparent-checkerboard background. Do not use magenta on {who}, and no magenta reflections or rim light."
    return f"Background for THIS image: one perfectly flat solid pure chroma green (#00FF00) everywhere, no gradient, no vignette (use green even if a reference image has another background color). Never a white, cream, paper or transparent-checkerboard background. Do not use any green color on {who}, and no green reflections or green rim light."


def _save(n_what):
    return f"Use your image_gen tool to draw ONE image, then save it exactly to __STAGE__ . Do not post-process it (no PIL, no editing), just save the generated image.\n{n_what}"


def turn_prompt(cfg, bg):
    q = cfg['stance'] == 'quadruped'; ns = len(cfg['sheet'])
    head = ("The attached image is" if ns == 1 else "The attached images are") + " the official character sheet of ONE character (it may show several poses and expressions; a standing pose may be missing)."
    if q:
        pose = "STANDING ON ALL FOUR LEGS like the real animal it is (not sitting, not lying, and NEVER standing upright on two legs)"
        figs = ("- LEFT figure: FRONT view, the character faces the viewer, standing on all four legs, both front paws flat on the ground.\n"
                "- MIDDLE figure: SIDE profile view, standing on all four legs, the character faces toward the LEFT edge of the image (its head and nose are on the LEFT, its rump and tail are on the RIGHT), all four legs visible.\n"
                "- RIGHT figure: BACK view, seen from directly behind, standing on all four legs (no face visible; we see the back of the head, the back, the rump and the tail).")
        size = "All three figures drawn at the same scale (same head size), paws on the same invisible ground line"
        extra = "- If the sheet already shows these standing views, reproduce them faithfully instead of inventing new ones.\n"
    else:
        pose = "STANDING UPRIGHT on its two legs (not sitting, not on all fours)"
        figs = ("- LEFT figure: FRONT view, facing the viewer, arms relaxed at the sides, both feet flat on the ground.\n"
                "- MIDDLE figure: SIDE profile view, the character faces toward the LEFT edge of the image (its face and nose point LEFT; the back of its head and body — tail, backpack or anything worn on the back — is on the RIGHT), arms relaxed, standing.\n"
                "- RIGHT figure: BACK view, seen from directly behind (no face visible; we see the back of the head, the back of the outfit and accessories, and the tail if it has one), standing.")
        size = "All three figures the same size (same head size), feet on the same invisible ground line"
        extra = "- Standing straight, neutral calm pose, gentle face. Keep the leg length and body proportions described above (do not shorten or lengthen the legs).\n"
    return _save(f"""{head}
{cfg['look']}
Draw a character turnaround for a game sprite: ONE wide landscape image with exactly 3 full-body figures of this same character {pose}, placed side by side in ONE horizontal row with wide empty gaps:
{figs}
Strict rules:
- Copy the character from the reference sheet exactly: same face, same eye shape and color, same colors, same markings, same outfit and accessories. Do not redesign anything, do not add or remove anything.
- Style: {cfg['style']}. Same drawing style as the reference sheet.
{extra}- {size}, full body visible from the top of the head (ears, hair, hat) to the feet, nothing cropped, figures never touch or overlap.
- No ground, no floor, no cast shadow under the feet, no contact shadow, no text, no labels, no borders.
- {_bg_rule(bg, 'the character')}""")


def strip_prompt(cfg, act, d, n, bg, gait_ref=False):
    q = cfg['stance'] == 'quadruped'; ns = len(cfg['sheet'])
    side_back = "its rump and tail are on the RIGHT side" if q else "the back of its head and body is on the RIGHT side"
    view = dict(
        front="viewed from the FRONT (the character faces the viewer, like the LEFT figure of the first reference image)",
        left=f"viewed from the SIDE in profile, the character faces and moves toward the LEFT edge of the image (its face and nose point LEFT, {side_back}, exactly like the MIDDLE figure of the first reference image). Every frame faces LEFT",
        back="viewed from BEHIND (we see the character's back, no face visible, moving away from the viewer, like the RIGHT figure of the first reference image)",
        fdiag="viewed from a FRONT THREE-QUARTER angle: the character is turned about 45 degrees, its face and chest visible but angled toward the LEFT edge of the image, walking diagonally toward the viewer and to the LEFT (halfway between the FRONT and the left-facing SIDE figures of the first reference image). Every frame faces this same front-left diagonal",
        bdiag="viewed from a BACK THREE-QUARTER angle: we see mostly the character's back, turned about 45 degrees, the face hidden (at most the edge of one cheek), walking diagonally away from the viewer toward the upper LEFT (halfway between the BACK and the left-facing SIDE figures of the first reference image). Every frame faces this same back-left diagonal")[d]
    refs = "One reference image is attached: the official turnaround of ONE character (front, left-facing side, back)." if ns == 0 else \
        (f"{ns + 1} reference images are attached. The FIRST is the official turnaround of ONE character (front, left-facing side, back) in its normal standing pose: this is the main reference for body, proportions and pose. "
         + ("The SECOND is" if ns == 1 else "The others are") + " the official character sheet of the same character: use it for the face, colors and details.")
    ground = "paws" if q else "feet"
    if gait_ref:
        refs += (" The LAST reference image is an already approved walk strip of this same character seen from ANOTHER direction: use it ONLY for the step rhythm —"
                 " the same number of frames, the same order of leg phases, the same small stride size and the same calm arm swing. Do NOT copy its facing; face the direction asked below.")
    asym = cfg.get('asym') or []
    asym_rule = ("\n- Side-specific features stay on the SAME physical side of the character's body in every frame (they must not swap sides between frames or flip when the body turns): "
                 + '; '.join(asym) + '.') if asym else ''
    return _save(f"""{refs}
{cfg['look']}
Draw a game sprite strip: ONE wide landscape image containing exactly {n} frames of this same character placed side by side in ONE horizontal row, left to right, evenly spaced, {view}.
Animation: {motion(cfg, act, d)}
Strict rules:
- Copy the character from the references exactly: same face, same eye shape and color, same colors, same markings, same proportions (same leg length — do not shorten the legs), same outfit and accessories. Do not redesign anything.
- Style: {cfg['style']}. Same drawing style as the references.
- Same character size in every frame (same head size). All frames share one invisible ground line: the {ground} (or the bottom, when sitting) rest on that same line, EXCEPT a frame that the animation says is in the air. Full body visible from the top of the head (ears, hair, hat) down, nothing cropped.
- Exactly one character per frame, exactly {n} frames, wide empty gaps between frames, frames never touch or overlap.
- Calm, gentle, natural motion. No exaggerated bouncing, no speed lines, no motion effects, no dust.{asym_rule}
- No ground, no floor, no cast shadow, no contact shadow under the {ground}, no grid, no frame borders, no text, no numbers.
- {_bg_rule(bg)}""")
