"""Cuts the menus' materials out of the ui-* pictures: output/targets -> src/assets/ui.

    python3 -I scripts/hyperreal/cut_ui.py [folder for a contact sheet]
    (needs numpy, opencv-python-headless and pillow)

Each object is outlined roughly by hand below; its true edge is found from the
colours (grabCut) and words on it are taken off along the grain of the wood.
plate-title and plate-lands are the same places with nothing on them.
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT = ROOT / 'output/targets', ROOT / 'src/assets/ui'
made: list[tuple[str, np.ndarray]] = []


def load(name: str) -> np.ndarray:
    return cv2.imread(str(SRC / f'{name}.png'))


def outline(shape: tuple[int, int], polys: list) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    for p in polys:
        cv2.fillPoly(m, [np.array(p, np.int32)], 255)
    return m


def ellipse(cx: float, cy: float, rx: float, ry: float, n: int = 80) -> list:
    return [(cx + rx * np.cos(a), cy + ry * np.sin(a)) for a in np.linspace(0, 2 * np.pi, n, endpoint=False)]


def edge(img: np.ndarray, rough: np.ndarray, slack: int, rounds: int = 4) -> np.ndarray:
    """The object inside `rough`, give or take `slack` pixels: soft alpha 0..1."""
    k = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    mask = np.where(cv2.dilate(rough, k(slack)) > 0, np.where(rough > 0, cv2.GC_PR_FGD, cv2.GC_PR_BGD), cv2.GC_BGD).astype(np.uint8)
    mask[cv2.erode(rough, k(slack)) > 0] = cv2.GC_FGD
    cv2.grabCut(img, mask, None, np.zeros((1, 65)), np.zeros((1, 65)), rounds, cv2.GC_INIT_WITH_MASK)
    a = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    a = cv2.morphologyEx(cv2.morphologyEx(a, cv2.MORPH_OPEN, k(1)), cv2.MORPH_CLOSE, k(2))
    # One piece only, a hair inside its edge, softened.
    n, lab, st, _ = cv2.connectedComponentsWithStats(a)
    big = st[1:, cv2.CC_STAT_AREA].max() if n > 1 else 0
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] < big * 0.04:
            a[lab == i] = 0
    return cv2.GaussianBlur(cv2.erode(a, k(1)).astype(np.float32) / 255, (0, 0), 0.8)


def unwrite(img: np.ndarray, box: tuple, lift: float, axis: int, grow: int = 4) -> np.ndarray:
    """Takes pale letters off wood inside `box` (x0, y0, x1, y1): each gap is bridged along the grain (axis 1 = lying, 0 = upright)."""
    x0, y0, x1, y1 = box
    part = img[y0:y1, x0:x1].astype(np.float32)
    light = part.max(2)
    # Letters stand out from the wood around them; their dark rim goes too.
    pale = (light - cv2.medianBlur(light.astype(np.uint8), 61).astype(np.float32) > lift).astype(np.uint8)
    pale = cv2.dilate(cv2.morphologyEx(pale, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)), np.ones((2 * grow + 1, 2 * grow + 1), np.uint8)) > 0
    work = part if axis == 1 else part.transpose(1, 0, 2)
    hole = pale if axis == 1 else pale.T
    out = work.copy()
    for y in range(work.shape[0]):
        good = np.flatnonzero(~hole[y])
        if len(good) < 2:
            continue
        bad = np.flatnonzero(hole[y])
        for c in range(3):
            smooth = cv2.blur(work[y, good, c].reshape(1, -1), (25, 1)).ravel()
            out[y, bad, c] = np.interp(bad, good, smooth)
        # Fine grain, borrowed from clean wood of the same board.
        far = good[(np.arange(len(bad)) * 7919 // 97 + bad) % len(good)]
        out[y, bad] += (work[y, far] - cv2.blur(work[y].reshape(1, -1, 3), (15, 1))[0, far]) * 0.6
    calm = cv2.GaussianBlur(out, (0, 0), sigmaX=0.1, sigmaY=1.6)
    broad = cv2.GaussianBlur(out, (0, 0), 9)
    out = np.where(hole[..., None], broad * 0.55 + calm * 0.45 + (out - calm) * 0.45, out)
    if axis == 0:
        out = out.transpose(1, 0, 2)
    seam = cv2.GaussianBlur(pale.astype(np.float32), (0, 0), 1.2)[..., None]
    res = img.copy()
    res[y0:y1, x0:x1] = np.clip(part * (1 - seam) + out * seam, 0, 255)
    return res


def keep(name: str, img: np.ndarray, alpha: np.ndarray, box: tuple | None = None, longest: int = 1200, trim: bool = True) -> None:
    if box:
        x0, y0, x1, y1 = box
        img, alpha = img[y0:y1, x0:x1], alpha[y0:y1, x0:x1]
    if trim:
        ys, xs = np.where(alpha > 0.03)
        img, alpha = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1], alpha[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    rgba = np.dstack([img[..., ::-1], (alpha * 255).round()]).clip(0, 255).astype(np.uint8)
    picture = Image.fromarray(rgba, 'RGBA')
    picture.thumbnail((longest, longest), Image.LANCZOS)
    path = OUT / f'{name}.webp'
    picture.save(path, quality=88, method=6)
    made.append((name, np.asarray(picture)))
    print(f'{name}: {picture.size[0]}x{picture.size[1]}, {path.stat().st_size // 1024} KB')


OUT.mkdir(parents=True, exist_ok=True)

# --- The places -------------------------------------------------------------
for plate, name in (('plate-title', 'forest'), ('plate-lands', 'stump')):
    path = OUT / f'{name}.webp'
    Image.open(SRC / f'{plate}.png').convert('RGB').save(path, quality=86, method=6)
    print(f'{name}: {path.stat().st_size // 1024} KB')

# --- The signpost and the word ----------------------------------------------
title, bare = load('ui-title'), load('plate-title')
P = lambda pts: [(30 + x / 2, 460 + y / 2) for x, y in pts]  # outlines were drawn on an enlarged crop
SIGNS = [
    ('sign-1', [[(203, 222), (420, 214), (720, 226), (968, 256), (925, 292), (1033, 322), (962, 352), (905, 410), (780, 412), (400, 396), (203, 396)],
                [(42, 232), (62, 226), (124, 258), (186, 214), (204, 236), (198, 262), (170, 290), (206, 390), (188, 396), (140, 312), (112, 366), (97, 352), (112, 290), (44, 262)]], (226, 240, 800, 366), 196),
    ('sign-2', [[(196, 440), (430, 434), (860, 450), (872, 492), (958, 530), (916, 566), (840, 600), (420, 604), (196, 598)],
                [(48, 452), (70, 442), (140, 456), (194, 430), (216, 446), (206, 480), (180, 500), (202, 594), (186, 602), (152, 510), (118, 590), (102, 580), (112, 520), (138, 486), (50, 472)]], (290, 456, 790, 566), 400),
    ('sign-3', [[(206, 640), (430, 634), (790, 642), (905, 676), (995, 732), (900, 772), (760, 818), (420, 812), (206, 808)],
                [(88, 690), (104, 652), (190, 634), (217, 650), (212, 678), (176, 696), (220, 812), (204, 822), (150, 712), (118, 798), (102, 784), (128, 716), (92, 712)]], (300, 660, 730, 790), 600),
]
for name, polys, words, top in SIGNS:
    # The post runs through all of them: the pieces stack into one signpost.
    post = [(116, top), (184, top), (184, top + 204), (118, top + 204)]
    rough = outline(title.shape[:2], [P(p) for p in polys] + [P(post)])
    a = edge(title, rough, 4)
    (wx0, wy0), (wx1, wy1) = P([words[:2], words[2:]])
    clean = unwrite(title, (int(wx0), int(wy0), int(wx1), int(wy1)), 26, 1)
    y0 = 460 + top // 2
    a[: y0], a[y0 + 102:] = 0, 0
    keep(name, clean, a, (48, y0, 550, y0 + 102), trim=False)

word = (30, 60, 960, 420)
x0, y0, x1, y1 = word
diff = np.abs(title.astype(np.int16) - bare).max(2).astype(np.float32)
part = cv2.GaussianBlur(diff[y0:y1, x0:x1], (0, 0), 0.7)
# Lit wood and moss stand out from the dark behind; what is dark in the word reads as its own shade.
solid = cv2.morphologyEx((part > 40).astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
n, lab, st, _ = cv2.connectedComponentsWithStats(solid)
for i in range(1, n):
    if st[i, cv2.CC_STAT_AREA] < 160:
        solid[lab == i] = 0
a = np.zeros(title.shape[:2], np.float32)
a[y0:y1, x0:x1] = np.maximum(np.clip((part - 22) / 30, 0, 1) * cv2.dilate(solid, np.ones((5, 5), np.uint8)), cv2.GaussianBlur(cv2.erode(solid, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1))
# The trunk behind the first letter changed a little between the pictures.
a[outline(title.shape[:2], [[(30, 60), (112, 60), (104, 150), (78, 196), (30, 236)], [(30, 262), (84, 262), (92, 320), (130, 356), (268, 372), (268, 420), (30, 420)]]) > 0] = 0
keep('logo', title, a, word)

# --- Tokens and the board on the stump --------------------------------------
lands = load('ui-lands')
TOKENS = [
    ('land-SKY_ISLANDS', (193, 435, 127, 118), [(196, 340), (194, 300), (232, 262), (262, 250), (276, 266), (268, 286), (222, 308), (214, 340)]),
    ('land-FROZEN', (459, 437, 123, 117), [(462, 342), (462, 300), (498, 272), (548, 258), (562, 276), (548, 296), (506, 300), (486, 318), (482, 342)]),
    ('land-DEFAULT', (762, 424, 172, 166), [(746, 290), (738, 240), (756, 210), (800, 218), (838, 212), (842, 232), (812, 246), (788, 252), (780, 292)]),
    ('land-LUSH', (1074, 436, 126, 121), [(1064, 340), (1056, 296), (1070, 278), (1036, 240), (1052, 226), (1078, 244), (1094, 284), (1098, 306), (1084, 342)]),
    ('land-CHAOS', (1345, 434, 128, 122), [(1328, 338), (1316, 300), (1322, 280), (1284, 242), (1300, 228), (1336, 246), (1352, 290), (1350, 340)]),
]
for name, disc, tie in TOKENS:
    rough = outline(lands.shape[:2], [ellipse(*disc), tie])
    cx, cy, rx, ry = disc
    box = (int(cx - rx - 14), int(cy - ry - 110), int(cx + rx + 14), int(cy + ry + 14))
    x0, y0, x1, y1 = max(box[0], 0), max(box[1], 0), box[2], box[3]
    a = np.zeros(lands.shape[:2], np.float32)
    a[y0:y1, x0:x1] = edge(lands[y0:y1, x0:x1].copy(), rough[y0:y1, x0:x1], 6)
    a = np.maximum(a, cv2.GaussianBlur(outline(lands.shape[:2], [ellipse(cx, cy, rx - 8, ry - 8)]).astype(np.float32) / 255, (0, 0), 1))
    keep(name, lands, a)

rough = outline(lands.shape[:2], [[(530, 868), (560, 853), (760, 856), (960, 853), (984, 868), (986, 900), (998, 922), (984, 942), (900, 950), (700, 948), (548, 944), (530, 918)]])
keep('board', unwrite(lands, (655, 868, 905, 926), 30, 1, 5), edge(lands, rough, 5))

# --- The plank and the sheet ------------------------------------------------
pause = load('ui-pause')
rough = outline(pause.shape[:2], [[(82, 10), (108, 0), (140, 2), (196, 24), (220, 34), (294, 38), (330, 60), (360, 80), (366, 130), (356, 300), (356, 600), (360, 670), (346, 880), (342, 968), (190, 1004), (74, 1018), (50, 980), (66, 900), (56, 800), (62, 600), (52, 480), (62, 330), (52, 160), (68, 100)]])
plank = unwrite(pause, (106, 180, 346, 330), 16, 0, 5)
plank = unwrite(plank, (106, 370, 340, 730), 16, 0, 5)
keep('plank', plank, edge(pause, rough, 7))

stone = pause[296:340, 1332:1378].copy()
keep('pebble', stone, edge(stone, outline(stone.shape[:2], [ellipse(23, 22, 15.5, 15)]), 4))

x0, y0, x1, y1 = 912, 90, 1504, 920
sheet = pause[y0:y1, x0:x1].copy()
a = edge(sheet, outline(sheet.shape[:2], [[(28, 26), (300, 34), (480, 12), (560, 18), (576, 150), (570, 420), (580, 640), (566, 800), (330, 812), (60, 812), (16, 780), (24, 560), (14, 330), (22, 160), (12, 60)]]), 14)
# All writing goes; the grain of the paper is borrowed from its clean lower part.
grey = cv2.cvtColor(sheet, cv2.COLOR_BGR2GRAY).astype(np.float32)
ink = ((cv2.GaussianBlur(grey, (0, 0), 24) - grey) > 14).astype(np.uint8)
area = np.zeros_like(ink)
area[100:690, 56:530] = 1
area[:190, 370:] = 0  # the fern stays
area[164:184, 370:530] = 1  # but not the line under it
ink = cv2.dilate(ink * area, np.ones((9, 9), np.uint8))
# Grooves and their stones go whole.
bars = np.zeros_like(ink)
for cy in (228, 290, 353, 538, 603, 667):
    bars[cy - 24:cy + 24, 240:530] = 1
ink = np.maximum(ink, bars)
soft = cv2.inpaint(sheet, ink, 9, cv2.INPAINT_TELEA).astype(np.float32)
soft = np.where(ink[..., None] > 0, cv2.GaussianBlur(soft, (0, 0), 6), soft)
clean = sheet[705:765, 100:470].astype(np.float32)
fine = clean - cv2.GaussianBlur(clean, (0, 0), 7)
tile = np.vstack([np.hstack([fine, fine[:, ::-1]]), np.hstack([fine[::-1], fine[::-1, ::-1]])])
tile = np.tile(tile, (9, 2, 1))[: sheet.shape[0], : sheet.shape[1]]
m = cv2.GaussianBlur(ink.astype(np.float32), (0, 0), 2)[..., None]
paper = np.clip(sheet * (1 - m) + (soft + tile) * m, 0, 255)
keep('paper', paper, a, trim=False)
# The same sheet without the fern, for small notes.
half = sheet.shape[1] // 2
keep('note', np.hstack([paper[:, :half], paper[:, :half][:, ::-1]]), np.hstack([a[:, :half], a[:, :half][:, ::-1]]), trim=False)

# --- The rack: one empty place, repeated; and its two ends ------------------
hud = load('ui-hud')
full = np.ones(hud.shape[:2], np.float32)
keep('rack', hud, full, (999, 906, 1091, 1000), trim=False)
keep('rack-left', hud, full, (338, 906, 354, 1000), trim=False)
keep('rack-right', hud, full, (1180, 906, 1196, 1000), trim=False)

if len(sys.argv) > 1:
    canvas = Image.new('RGB', (1800, 2000), (96, 116, 128))
    x = y = tall = 0
    for name, px in made:
        im = Image.fromarray(px, 'RGBA')
        im.thumbnail((590, 420))
        if x + im.width > 1800:
            x, y, tall = 0, y + tall + 10, 0
        canvas.paste(im, (x, y), im)
        x, tall = x + im.width + 10, max(tall, im.height)
    canvas.save(Path(sys.argv[1]) / 'cuts.png')
