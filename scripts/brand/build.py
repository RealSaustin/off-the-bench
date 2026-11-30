"""PWWA-15 brand assets from Austin's raccoon art in /workspace/propedge-brand (run from the repo root):
   python3 scripts/brand/build.py
Writes public/brand/* (marks, app icons, favicons) and public/intro/* (the app-open intro, its poster and end still).
Supersedes scripts/icon-build.mjs (the old wordmark icons): do not run that one any more."""
import os, subprocess, sys
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
from cutout import cutout

SRC = '/workspace/propedge-brand'
B, V, TMP = 'public/brand', 'public/intro', '/tmp/otb-brand'
os.makedirs(B, exist_ok=True); os.makedirs(V, exist_ok=True); os.makedirs(TMP, exist_ok=True)
ORANGE = (251, 90, 0)  # the intro video's background as browsers decode it (#FB5A00); the art's own square is the same orange

cutout(f'{SRC}/logo2-head.jpg', f'{TMP}/head.png')
cutout(f'{SRC}/logo1.jpg', f'{TMP}/mark.png')
head, mark = Image.open(f'{TMP}/head.png'), Image.open(f'{TMP}/mark.png')

def square(img, pad=0.0):
    s = int(max(img.size) * (1 + 2 * pad)); out = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    out.paste(img, ((s - img.width) // 2, (s - img.height) // 2), img); return out

def save(img, path):
    # 256-colour palette PNG (flat art: no visible loss, a fraction of the bytes)
    q = img.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    q.save(path, optimize=True); print(path, img.size, os.path.getsize(path), 'B')

def tile(size, frac, radius=0.0, nudge=0.0):
    """The head on an orange square: frac = head size / tile, radius = corner radius / size (0 = full bleed, for OS masks)"""
    big = size * 4
    t = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(t).rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * radius), fill=ORANGE + (255,))
    h = square(head); n = int(big * frac); h = h.resize((n, n), Image.LANCZOS)
    t.alpha_composite(h, ((big - n) // 2, (big - n) // 2 + int(big * nudge)))
    return t.resize((size, size), Image.LANCZOS)

# App icons (head mark). "any": full orange square, OS rounds it. Maskable: head inside the 80% safe circle.
for name, size in [('icon-192', 192), ('icon-512', 512), ('apple-touch-icon-180', 180), ('favicon-180', 180), ('favicon-512', 512)]:
    save(tile(size, 0.80), f'{B}/{name}.png')
save(tile(512, 0.56), f'{B}/icon-maskable-512.png')
save(tile(192, 0.56), f'{B}/icon-maskable-192.png')
# Browser tab: rounded tile, head as large as it can be
for size in (32, 64):
    save(tile(size, 0.92, radius=0.22), f'{B}/favicon-{size}.png')
ico = [tile(s, 0.92, radius=0.22) for s in (16, 32, 48)]
ico[2].save('public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=ico[:2]); print('public/favicon.ico', os.path.getsize('public/favicon.ico'), 'B')

# In-app marks: the head as a rounded orange tile (header, small spots) and logo1 cut out (About, empty states)
for size in (96, 144):
    save(tile(size, 0.86, radius=0.24), f'{B}/otb-head-tile-{size}.png')
for w in (320, 640):
    m = mark.copy(); m.thumbnail((w, w), Image.LANCZOS); save(m, f'{B}/otb-mark-{w}.png')

# Intro (intro1.mp4): 720 px wide H.264, 60 fps, no audio, faststart; poster = first frame, still = last frame (the logo1 pose)
ff = ['ffmpeg', '-v', 'error', '-y']
subprocess.run(ff + ['-i', f'{SRC}/intro1.mp4', '-vf', 'scale=720:-2:flags=lanczos', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-preset', 'veryslow', '-crf', '22',
                     '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-an', f'{V}/otb-intro-720.mp4'], check=True)
# Stills as PNG first (ffmpeg's own JPEG path shifts the orange), then the flat orange snapped to the page's #FB5A00 so the still,
# the poster and the splash background are one colour
import numpy as np
def frame(args, out):
    subprocess.run(ff + args + ['-frames:v', '1', '-pix_fmt', 'rgb24', '-update', '1', f'{TMP}/f.png'], check=True)
    a = np.asarray(Image.open(f'{TMP}/f.png').convert('RGB')).astype(np.int16)
    near = (np.abs(a - np.array(ORANGE)).sum(-1) < 24)
    a[near] = ORANGE
    Image.fromarray(a.astype(np.uint8)).save(out, quality=82, optimize=True, progressive=True)
frame(['-i', f'{V}/otb-intro-720.mp4'], f'{V}/otb-intro-poster.jpg')
frame(['-sseof', '-0.05', '-i', f'{V}/otb-intro-720.mp4'], f'{V}/otb-intro-end.jpg')
# The same animation as an animated WebP (540 px, 30 fps, plays once): the fallback when the clip cannot autoplay (iOS Low Power Mode).
# Images animate even when video autoplay is blocked.
subprocess.run(ff + ['-i', f'{SRC}/intro1.mp4', '-vf', 'fps=30,scale=540:-2:flags=lanczos,format=bgra', '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', '65',
                     '-compression_level', '6', '-loop', '1', '-an', f'{V}/otb-intro-anim.webp'], check=True)
for f in sorted(os.listdir(V)): print(f'{V}/{f}', os.path.getsize(f'{V}/{f}'), 'B')
