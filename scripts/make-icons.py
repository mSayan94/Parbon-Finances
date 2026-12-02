#!/usr/bin/env python3
"""Regenerate every PWA icon from the single source logo.

Run:  python3 scripts/make-icons.py
Needs: Pillow  (pip install pillow)

The source (scripts/logo-source.jpg) is the artwork that used to be inlined as
base64 in the old Apps Script page. It is only 192x192, so the 512px icons are
upscaled with LANCZOS -- soft but acceptable for a logo. If a larger original
ever turns up, drop it in as scripts/logo-source.jpg and re-run this.

Two families of icon are produced, and the difference matters:
  * purpose "any"      -- full-bleed artwork, used as-is by the browser.
  * purpose "maskable" -- Android crops icons to a circle/squircle, so the
    artwork is inset to 70% of the canvas on the logo's own corner colour.
    Anything outside the inner 80%-diameter circle can be cropped away, and at
    70% inset the whole wordmark stays well inside it.
"""
import pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts" / "assets" / "logo-source.jpg"
OUT = ROOT / "public" / "icons"
OUT.mkdir(exist_ok=True)

# Sampled from the source logo's corners so the maskable padding is seamless.
PAD_BG = (247, 237, 221)
MASKABLE_INSET = 0.70


def load():
    return Image.open(SRC).convert("RGB")


def square(img, size):
    return img.resize((size, size), Image.LANCZOS)


def maskable(img, size):
    canvas = Image.new("RGB", (size, size), PAD_BG)
    inner = int(round(size * MASKABLE_INSET))
    art = img.resize((inner, inner), Image.LANCZOS)
    off = (size - inner) // 2
    canvas.paste(art, (off, off))
    return canvas


def main():
    logo = load()
    jobs = [
        ("icon-192.png", square(logo, 192)),
        ("icon-512.png", square(logo, 512)),
        ("icon-maskable-192.png", maskable(logo, 192)),
        ("icon-maskable-512.png", maskable(logo, 512)),
        # iOS does not mask, and ignores the manifest for the home-screen icon.
        ("apple-touch-icon.png", square(logo, 180)),
        ("favicon-32.png", square(logo, 32)),
        ("favicon-16.png", square(logo, 16)),
    ]
    for name, im in jobs:
        path = OUT / name
        im.save(path, "PNG", optimize=True)
        print(f"{path.relative_to(ROOT)}  {im.size[0]}x{im.size[1]}  {path.stat().st_size:,} bytes")

    # One .ico so a bare /favicon.ico request never 404s in the browser console.
    ico = OUT / "favicon.ico"
    square(logo, 48).save(ico, "ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    print(f"{ico.relative_to(ROOT)}  multi-size  {ico.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
