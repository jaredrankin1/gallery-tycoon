"""Slice the second style of character sheet (art/source/v2/) into game atlases.

    python3 tools/slice_sprites_v2.py

These sheets are free-form: a portrait, a turnaround, expressions, then rows
of poses with props, not in a fixed grid. So we find every figure as a
connected shape (same background removal as slice_sprites.py) and pick the
frames for each animation by pointing at them: each (x, y) below is a spot
inside the figure on the 1536x1024 sheet. Small detached bits (music notes,
sparkles) inside a figure's box come with it; props standing beside a
figure (statues, paintings) are separate shapes and are left out.

Writes src/assets/sprites/<name>.png and -portrait.png, and adds each
character to sprites.json.
"""
import json
import os

import numpy as np
from PIL import Image

import slice_dust
from slice_sprites import OUT, ROOT, SCALE, flood_background, label

SRC = os.path.join(ROOT, 'art', 'source', 'v2')
ORDER = ['idle', 'walk', 'look', 'think', 'impressed', 'disapprove', 'photo', 'notes', 'chat']

# Animation -> points inside each frame, in play order.
FRAMES = {
    'sunny': {
        'idle': [(50, 410), (140, 410), (228, 410), (316, 410)],
        'walk': [(430, 410), (523, 410), (610, 410), (698, 410), (785, 410), (885, 410)],
        'look': [(1175, 760), (1372, 760)],  # waving at a painting
        'think': [(1008, 580), (870, 580), (1180, 590)],  # meditating
        'impressed': [(527, 930)],  # peace signs
        'disapprove': [(740, 940)],  # lies down for a nap
        'photo': [(77, 750), (232, 750), (382, 750), (538, 750)],
        'notes': [(690, 750), (850, 760), (995, 760)],
        'chat': [(1330, 580), (1465, 580)],
    },
    'beatrix': {
        'idle': [(78, 440), (186, 440), (293, 440), (400, 440)],
        'walk': [(540, 440), (648, 440), (742, 440), (840, 440), (942, 440)],
        'look': [(420, 620), (560, 620)],
        'think': [(295, 800), (1085, 620)],
        'impressed': [(840, 620), (965, 620)],
        'disapprove': [(1325, 620), (1210, 620)],
        'photo': [(630, 800), (785, 800), (945, 800)],
        'notes': [(60, 620), (185, 620), (300, 620)],
        'chat': [(710, 620), (965, 620)],
    },
    'kofi': {
        'idle': [(58, 415), (150, 415), (243, 415), (337, 415)],
        'walk': [(452, 415), (547, 415), (645, 415), (752, 415), (855, 415), (955, 415)],
        'look': [(1063, 600), (1320, 600)],  # headphones on, taking it in
        'think': [(925, 600)],
        'impressed': [(700, 780)],  # pointing it out
        'disapprove': [(1195, 600)],  # arms crossed
        'photo': [(210, 780), (365, 780), (520, 780)],
        'notes': [(190, 600), (325, 600), (475, 600)],
        'chat': [(1465, 600)],
    },
    'hana': {
        'idle': [(60, 425), (143, 425), (225, 425), (317, 425)],
        'walk': [(425, 425), (533, 425), (636, 425), (737, 425), (840, 425), (943, 425)],
        'look': [(505, 790)],  # magnifying glass
        'think': [(1020, 610)],
        'impressed': [(1365, 610)],
        'disapprove': [(1265, 610)],
        'photo': [(75, 790), (215, 790), (355, 790)],
        'notes': [(237, 610), (337, 610), (450, 610), (575, 610)],
        'chat': [(1100, 790), (1240, 790)],
    },
    # The gallery assistant is staff, not a visitor: her own set of animations.
    'assistant': {
        'idle': [(52, 405), (125, 405), (200, 405), (275, 405)],
        'walk': [(385, 405), (495, 405), (605, 405), (715, 405), (825, 405), (935, 405)],
        'clipboard': [(68, 578), (205, 578), (343, 578), (480, 578), (620, 578)],
        'dust': [(615, 750)],
        'wave': [(1000, 575), (1250, 575)],
        'point': [(1420, 575)],
        'cheer': [(1450, 750)],
        'radio': [(740, 580)],
        'crossed': [(1130, 575)],
        'look': [(875, 575)],
    },
    # Grid sheets (one row per animation, labels down the left). Cleaned by CLEAN first.
    'ruben': {
        'idle': [(196, 103), (343, 102), (494, 101), (652, 103)],
        'walk': [(176, 303), (254, 303), (336, 303), (415, 303), (502, 303), (583, 303), (666, 304), (752, 303)],
        'look': [(186, 499), (291, 500), (397, 499), (508, 499), (616, 499), (727, 500)],
        'think': [(224, 687), (360, 687), (492, 687), (628, 687)],
        'impressed': [(229, 865), (360, 866), (524, 866), (683, 865)],
        'disapprove': [(229, 1039), (377, 1039), (530, 1039), (687, 1039)],
        'photo': [(228, 1219), (386, 1219), (532, 1219), (703, 1219)],  # slashes the air with an oil stick
        'notes': [(232, 1405), (380, 1405), (526, 1406), (697, 1405)],  # toasts with red wine
        'chat': [(230, 1597), (373, 1597), (530, 1597), (695, 1598)],
    },
    'della': {
        'idle': [(539, 100), (695, 100), (842, 100), (982, 100)],
        'walk': [(501, 253), (579, 253), (660, 252), (739, 252), (819, 253), (896, 253), (977, 253), (1059, 253)],
        'look': [(523, 393), (626, 393), (726, 393), (829, 394), (929, 394), (1032, 394)],
        'think': [(534, 539), (685, 540), (833, 540), (982, 540)],
        'impressed': [(533, 682), (684, 683), (830, 684), (980, 683)],
        'disapprove': [(536, 820), (687, 820), (834, 821), (985, 821)],
        'photo': [(542, 960), (692, 960), (837, 960), (986, 960)],  # camera
        'notes': [(542, 1102), (691, 1103), (840, 1104), (997, 1103)],  # a slice of pie
        'chat': [(535, 1268), (697, 1267), (848, 1268), (1001, 1268)],
    },
    'castellani': {  # the Castellani estate's visitor
        'idle': [(591, 76), (745, 77), (894, 77), (1047, 77)],
        'walk': [(549, 216), (637, 216), (722, 217), (805, 216), (891, 216), (978, 216), (1061, 216), (1143, 217)],
        'look': [(573, 346), (681, 347), (785, 346), (892, 345), (999, 346), (1105, 347)],
        'think': [(588, 478), (737, 478), (890, 478), (1040, 478)],
        'impressed': [(584, 610), (738, 610), (889, 611), (1042, 610)],
        'disapprove': [(586, 739), (739, 739), (891, 739), (1043, 739)],
        'photo': [(586, 875), (736, 874), (891, 875), (1051, 875)],  # opera glasses
        'notes': [(583, 1017), (739, 1016), (893, 1018), (1055, 1016)],  # clipboard
        'chat': [(586, 1172), (751, 1172), (905, 1171), (1062, 1172)],
    },
    'cornelia': {  # Cornelia Vell, The Vell River School's visitor (transparent sheet, see ALPHA)
        'idle': [(112, 125), (309, 125), (506, 123), (700, 125)],
        'walk': [(54, 340), (151, 339), (252, 340), (354, 341), (455, 341), (556, 340), (654, 340), (749, 341)],
        'look': [(75, 547), (202, 546), (336, 547), (468, 545), (598, 546), (730, 547)],
        'think': [(112, 759), (310, 759), (504, 759), (703, 760)],
        'impressed': [(109, 981), (304, 979), (491, 979), (694, 979)],  # hands clasped
        'disapprove': [(108, 1201), (301, 1201), (498, 1201), (698, 1199)],  # taps the umbrella
        'photo': [(109, 1417), (308, 1420), (505, 1420), (703, 1420)],  # frames the view with her fingers
        'notes': [(109, 1639), (305, 1640), (504, 1640), (695, 1638)],  # checks her pocket watch
        'chat': [(107, 1871), (312, 1871), (509, 1871), (703, 1871)],
    },
}
# Poses the sheets draw from the waist up. They get legs from the standing frame.
WAIST_UP = {
    # Signora Castellani's sheet crops most rows at the knee (and draws them closer up).
    'castellani': [p for a in ('look', 'think', 'impressed', 'disapprove', 'photo', 'notes', 'chat') for p in FRAMES['castellani'][a]],
    'sunny': [(1330, 580), (1465, 580)],
    'beatrix': [(420, 620), (560, 620), (1085, 620), (840, 620), (965, 620), (1325, 620), (1210, 620), (60, 620), (185, 620), (300, 620), (710, 620)],
    'kofi': [(1063, 600), (1320, 600), (925, 600), (1195, 600), (1465, 600)],
    'hana': [(1365, 610), (1265, 610), (1100, 790), (1240, 790)],
    'assistant': [(68, 578), (205, 578), (343, 578), (480, 578), (620, 578), (740, 580), (1000, 575), (1250, 575), (1420, 575), (1130, 575), (875, 575)],
}
# Rows trimmed off the bottom of waist-up frames, where a ruled line cut them.
WAIST_TRIM = {'castellani': 6}
# The sheets draw some poses bigger than the standing figure (a closer
# "camera" for sitting, crouching and lying down). Each is shrunk so the head
# is the size it is when standing. Animation -> scale, or a frame point -> scale
# for one frame. Measured by eye against the first idle frame.
POSE_SCALE = {
    'castellani': {'walk': 1.17, (891, 875): 0.84},
    'cornelia': {'walk': 1.2, 'look': 1.15},  # those rows are drawn in narrower cells  # walk is drawn smaller than idle; opera glasses hide the face
    'sunny': {'look': 0.88, 'think': 0.95, 'impressed': 0.77, 'disapprove': 0.78, 'photo': 0.81, 'notes': 0.82},
    'hana': {'look': 0.75, 'think': 0.75, 'photo': 0.75, 'notes': 0.78},
    'kofi': {'impressed': 0.8, 'photo': 0.8, 'notes': 0.8},
    'beatrix': {(295, 800): 0.88, 'photo': 0.88},
    'assistant': {'cheer': 0.72},
}
# Standing height relative to an average adult, from the sheets (Sunny is a
# short fellow, Kofi tall).
HEIGHT = {'cornelia': 0.95, 'ruben': 1.05, 'della': 0.92, 'castellani': 1.0, 'sunny': 0.9, 'hana': 0.97, 'kofi': 1.05, 'beatrix': 1.0, 'assistant': 0.92}

# (left, top, side) of the square portrait crop.
PORTRAIT = {'cornelia': (52, 6, 108), 'ruben': (70, 1720, 250), 'della': (34, 36, 284), 'castellani': (18, 6, 340), 'sunny': (12, 10, 300), 'beatrix': (12, 24, 300), 'kofi': (8, 10, 296), 'hana': (14, 14, 268), 'assistant': (10, 6, 300)}


# Animations that come from a sheet of their own: animation -> loader returning
# (full-size frames sharing one anchor, feet x). They're scaled to her standing height.
OWN_SHEETS = {'assistant': {'dust': slice_dust.frames}}


def own_frames(load, height):
    """Frames from a separate sheet, cropped together and scaled so she stands `height` tall."""
    fs, feet = load()
    alpha = np.stack([np.asarray(f)[:, :, 3] > 0 for f in fs]).any(0)
    ys, xs = np.nonzero(alpha)
    # Her own height: the last frame is her standing straight.
    last = np.nonzero(np.asarray(fs[-1])[:, :, 3].any(1))[0]
    k = height / (last[-1] - last[0] + 1)
    box = (xs.min(), ys.min(), xs.max() + 1, last[-1] + 1)
    w, h = round((box[2] - box[0]) * k), round((box[3] - box[1]) * k)
    return [f.crop(box).resize((w, h), Image.LANCZOS) for f in fs], round((feet - box[0]) * k)


# The first sheets (slice_sprites.py) stand an average adult about 93% of the
# cell's height, and the renderer draws a cell's height at a fixed size.
STAND = 0.93


def ref_height(stand, height):
    """The atlas height the renderer should treat as one cell, so this
    character stands as tall as the first sheets' people, times `height`.
    Without it, a tall pose (arms up) would shrink the whole character."""
    return round(stand / STAND / height)


# Grid sheets: name -> (x where the frames start, background tolerance). Their
# backgrounds are noisy and boxed in by ruled lines, which would stop the flood
# fill. So: blank the label column, rub out the ruled lines, and snap every
# near-background pixel to one colour before finding figures.
CLEAN = {'ruben': (0, 40), 'della': (462, 40), 'castellani': (506, 40)}
# Sparks and swipes drawn a little to the side of the figure, within this many
# pixels, come with it (only sideways: above and below are the next rows).
NEAR = {'ruben': 40, 'della': 30, 'castellani': 30, 'cornelia': 30}
# Sheets that come with real transparency (no background to flood): name ->
# alpha that joins a figure's pieces (an umbrella drawn just apart from her
# hand), and alpha that counts as drawn. The faint haze and ruled lines are
# below both. Colours are composited onto the portraits' cream.
ALPHA = {'cornelia': (32, 128)}
PAPER = (253, 242, 223)


def clean(rgb, x0, tol):
    rgb = rgb.astype(np.int16)
    bg = np.median(rgb[:, x0:].reshape(-1, 3), axis=0).astype(np.int16)
    out = rgb.copy()
    out[:, :x0] = bg
    dark = np.abs(out - bg).sum(2) > 60
    # The lines and their soft edges, a few pixels either side, except where a
    # figure crosses the line (a pixel just past the line on both sides isn't background).
    near_bg = np.abs(out - bg).sum(2) < 60
    h, w = near_bg.shape
    for k in np.nonzero(dark[:, x0:].mean(1) > 0.8)[0]:
        keep = ~near_bg[max(0, k - 5)] & ~near_bg[min(h - 1, k + 5)]
        out[max(0, k - 3):k + 4][:, ~keep] = bg
    for k in np.nonzero(dark.mean(0) > 0.9)[0]:
        keep = ~near_bg[:, max(0, k - 5)] & ~near_bg[:, min(w - 1, k + 5)]
        out[:, max(0, k - 3):k + 4][~keep] = bg
    out[np.abs(out - bg).sum(2) < tol] = bg
    return out


def figures(name):
    img = Image.open(os.path.join(SRC, f'{name}.png'))
    if name in ALPHA:
        join, drawn = ALPHA[name]
        a = np.asarray(img.convert('RGBA'))
        lab, sizes = label(a[:, :, 3] >= join)
        lab[a[:, :, 3] < drawn] = 0  # keep the pieces joined, but only the solid pixels
        sizes = np.bincount(lab.ravel(), minlength=len(sizes))
        sizes[0] = 0
        paper = Image.new('RGBA', img.size, PAPER + (255,))
        paper.alpha_composite(img.convert('RGBA'))
        # solid pixels keep their own colour; the rest (only seen in the portrait) sit on paper
        rgb = np.where((a[:, :, 3] >= drawn)[:, :, None], a[:, :, :3], np.asarray(paper)[:, :, :3])
    else:
        rgb = np.asarray(img.convert('RGB'))
        fg = ~flood_background(clean(rgb, *CLEAN[name]) if name in CLEAN else rgb.astype(np.int16))
        lab, sizes = label(fg)
    boxes = {}
    ys, xs = np.nonzero(lab)
    ids = lab[ys, xs]
    for i in np.unique(ids):
        sel = ids == i
        boxes[int(i)] = (xs[sel].min(), ys[sel].min(), xs[sel].max(), ys[sel].max())
    return rgb, lab, sizes, boxes


def frame_at(rgb, lab, sizes, boxes, pt, near=0):
    x, y = pt
    # the biggest shape whose box holds the point
    hits = [i for i, (x0, y0, x1, y1) in boxes.items() if x0 <= x <= x1 and y0 <= y <= y1 and sizes[i] >= 800]
    if not hits:
        raise SystemExit(f'nothing at {pt}')
    i = max(hits, key=lambda k: sizes[k])
    x0, y0, x1, y1 = boxes[i]
    mask = lab == i
    # bring along small detached bits that sit inside this figure's box (or
    # within `near` of it), but not specks
    grow = []
    for j, (a, b, c, d) in boxes.items():
        if j == i or sizes[j] >= 800 or (near and sizes[j] < 25):
            continue
        if a >= x0 - near and c <= x1 + near and b >= y0 - min(near, 6) and d <= y1 + min(near, 6):
            mask |= lab == j
            grow.append((a, b, c, d))
    for a, b, c, d in grow:
        x0, y0, x1, y1 = min(x0, a), min(y0, b), max(x1, c), max(y1, d)
    m = mask[y0:y1 + 1, x0:x1 + 1]
    rgba = np.dstack([rgb[y0:y1 + 1, x0:x1 + 1], (m * 255).astype(np.uint8)])
    return Image.fromarray(rgba, 'RGBA')


def add_legs(frame, idle, scale=None):
    """A waist-up pose, drawn a little larger, on top of the legs of a standing frame.

    Finds the scale and offset where the head and shoulders best overlap the
    standing frame's, then draws the standing frame's lower body underneath.
    `scale` fixes the scale when a prop hides the face and the search goes wrong.
    """
    ia = np.asarray(idle)[:, :, 3] > 0
    best = None
    for s in [scale] if scale else np.linspace(0.6, 1.1, 26):
        w, h = max(1, round(frame.width * s)), max(1, round(frame.height * s))
        if h >= idle.height:
            continue
        fa = np.asarray(frame.resize((w, h), Image.NEAREST))[:, :, 3] > 0
        top = max(8, int(h * 0.38))  # head and shoulders: arms move, these don't
        for dx in range(-w, idle.width):
            a = fa[:top]
            x0, x1 = max(0, dx), min(idle.width, dx + w)
            if x1 - x0 < w * 0.4:
                continue
            fa_c = a[:, x0 - dx:x1 - dx]
            ia_c = ia[:top, x0:x1]
            inter = (fa_c & ia_c).sum()
            union = a.sum() + ia[:top].sum() - inter
            score = inter / max(1, union)
            if best is None or score > best[0]:
                best = (score, s, dx, w, h)
    _, s, dx, w, h = best
    scaled = frame.resize((w, h), Image.LANCZOS)
    left = min(0, dx)
    W = max(idle.width, dx + w) - left
    out = Image.new('RGBA', (W, idle.height), (0, 0, 0, 0))
    cut = h - 3  # overlap a few rows so there's no seam
    legs = idle.crop((0, cut, idle.width, idle.height))
    out.paste(legs, (-left, cut), legs)
    out.paste(scaled, (dx - left, 0), scaled)
    return out


def build(name):
    rgb, lab, sizes, boxes = figures(name)
    idle = frame_at(rgb, lab, sizes, boxes, FRAMES[name]['idle'][0], NEAR.get(name, 0))
    waist = set(WAIST_UP.get(name, []))

    fix = POSE_SCALE.get(name, {})

    def get(anim, p):
        f = frame_at(rgb, lab, sizes, boxes, p, NEAR.get(name, 0))
        if p in waist:  # matched to the standing head; a POSE_SCALE entry for the point fixes the scale
            trim = WAIST_TRIM.get(name, 0)
            return add_legs(f.crop((0, 0, f.width, f.height - trim)), idle, fix.get(p))
        k = fix.get(p, fix.get(anim, 1.0))
        if k != 1.0:
            f = f.resize((max(1, round(f.width * k)), max(1, round(f.height * k))), Image.LANCZOS)
        return f

    frames = {a: [get(a, p) for p in pts] for a, pts in FRAMES[name].items()}
    # Feet x for frames that bring their own anchor; the rest are centred on their legs.
    anchor = {}
    if name in OWN_SHEETS:
        for anim, load in OWN_SHEETS[name].items():
            frames[anim], feet = own_frames(load, idle.height)
            for f in frames[anim]:
                anchor[id(f)] = feet
    order = ORDER if set(frames) == set(ORDER) else list(frames)

    def feet_x(f):
        if id(f) in anchor:
            return anchor[id(f)]
        a = np.asarray(f)[:, :, 3] > 0
        lower = a[int(f.height * 0.66):]
        xs = np.where(lower.any(0))[0]
        return int((xs[0] + xs[-1]) / 2) if len(xs) else f.width // 2

    all_f = [f for fs in frames.values() for f in fs]
    cw = max(2 * max(feet_x(f), f.width - feet_x(f)) for f in all_f)
    ch = max(f.height for f in all_f)
    cols = max(len(frames[k]) for k in order)
    sheet = Image.new('RGBA', (cw * cols, ch * len(order)), (0, 0, 0, 0))
    for r, anim in enumerate(order):
        for c, f in enumerate(frames[anim]):
            sheet.paste(f, (c * cw + cw // 2 - feet_x(f), r * ch + ch - f.height), f)
    out_w, out_h = int(cw * SCALE), int(ch * SCALE)
    sheet = sheet.resize((out_w * cols, out_h * len(order)), Image.LANCZOS)
    arr = np.asarray(sheet).copy()
    arr[:, :, 3] = np.where(arr[:, :, 3] > 110, 255, 0)
    Image.fromarray(arr, 'RGBA').quantize(128, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, f'{name}.png'), optimize=True)
    l, t, side = PORTRAIT[name]
    Image.fromarray(rgb).crop((l, t, l + side, t + side)).resize((96, 96), Image.LANCZOS).quantize(128).save(
        os.path.join(OUT, f'{name}-portrait.png'), optimize=True
    )
    return {'cell': [out_w, out_h], 'ref': ref_height(idle.height * SCALE, HEIGHT.get(name, 1.0)), 'anims': {k: [r, len(frames[k])] for r, k in enumerate(order)}}


if __name__ == '__main__':
    import sys
    path = os.path.join(OUT, 'sprites.json')
    with open(path) as fh:
        meta = json.load(fh)
    for n in sys.argv[1:] or FRAMES:
        meta[n] = build(n)
        print(n, meta[n]['cell'])
    with open(path, 'w') as fh:
        json.dump(meta, fh, indent=1)
