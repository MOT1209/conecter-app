#!/usr/bin/env python3
"""Draws the package's logos (Assets/) from ../icons/icon.png. Needs Pillow.
Only run it again when the app's icon changes."""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
ICON = Image.open(HERE.parent / "icons/icon.png").convert("RGBA")
OUT = HERE / "Assets"


def save(name, width, height, mark):
    """`mark` is the icon's side, centred on a transparent tile."""
    tile = Image.new("RGBA", (width, height))
    tile.alpha_composite(ICON.resize((mark, mark), Image.LANCZOS), ((width - mark) // 2, (height - mark) // 2))
    tile.save(OUT / name, optimize=True)


OUT.mkdir(exist_ok=True)
for scale in (100, 200):
    px = lambda n: n * scale // 100
    save(f"StoreLogo.scale-{scale}.png", px(50), px(50), px(50))
    save(f"Square44x44Logo.scale-{scale}.png", px(44), px(44), px(44))
    save(f"Square71x71Logo.scale-{scale}.png", px(71), px(71), px(48))
    save(f"Square150x150Logo.scale-{scale}.png", px(150), px(150), px(80))
    save(f"Wide310x150Logo.scale-{scale}.png", px(310), px(150), px(80))
    save(f"Square310x310Logo.scale-{scale}.png", px(310), px(310), px(160))
# Taskbar, Start list and Alt+Tab; "unplated" keeps Windows from adding a backplate.
for size in (16, 24, 32, 48, 256):
    for form in ("", "_altform-unplated", "_altform-lightunplated"):
        save(f"Square44x44Logo.targetsize-{size}{form}.png", size, size, size)
