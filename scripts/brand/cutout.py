"""Cut Austin's raccoon marks out of their orange square (PWWA-15).
Orange that touches the image edge becomes transparent; enclosed orange (the cheek stripe) stays.
Edge pixels get a soft alpha from how far their colour is from the orange, then the orange is un-mixed out of them (no orange halo)."""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

def cutout(src, out, trim=True):
    im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
    h, w, _ = im.shape
    corners = np.concatenate([im[:8, :8].reshape(-1, 3), im[:8, -8:].reshape(-1, 3), im[-8:, :8].reshape(-1, 3), im[-8:, -8:].reshape(-1, 3)])
    bg = np.median(corners, 0)
    d = np.sqrt(((im - bg) ** 2).sum(-1))
    near = d < 60  # orange-ish, incl. jpeg noise
    lab, _ = ndimage.label(near)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    outside = np.isin(lab, edge[edge > 0])
    # soft edge: a 3 px band around the outside region
    band = ndimage.binary_dilation(outside, iterations=3) & ~outside
    a = np.ones((h, w), np.float32)
    a[outside] = 0
    lo, hi = 25.0, 140.0
    a[band] = np.clip((d[band] - lo) / (hi - lo), 0, 1)
    # un-mix the orange from partly transparent pixels: c = a*f + (1-a)*bg  =>  f = (c - (1-a)*bg)/a
    # The outer edge of both marks is always the black outline, so the soft band takes the outline colour
    # (un-mixing JPEG noise left a faint orange hairline on dark backgrounds)
    lum = im.mean(-1)
    ink = np.median(im[(lum < 70) & ~outside], 0)
    rgb = im.copy()
    rgb[band] = ink
    rgba = np.dstack([rgb, a * 255]).astype(np.uint8)
    img = Image.fromarray(rgba, 'RGBA')
    if trim:
        bb = img.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
        img = img.crop(bb)
    img.save(out)
    print(out, img.size, 'bg', bg.round())

if __name__ == '__main__':
    cutout(sys.argv[1], sys.argv[2])
