"""Create tests/fixtures/jp_page.png.

Needs a Japanese font (MS Gothic on Windows, Noto Sans CJK on Linux).
The generated PNG is committed, so tests never need the font.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\msgothic.ttc",
    r"C:\Windows\Fonts\YuGothB.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
]

BUBBLES = [
    # (cx, cy, rx, ry, columns of text, right to left)
    (610, 250, 150, 210, ["お前はもう", "死んでいる"]),
    (230, 560, 140, 200, ["何だと！？", "ありえない"]),
    (600, 900, 160, 200, ["今日から", "俺が相手だ"]),
]


def _font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).is_file():
            return ImageFont.truetype(path, size)
    raise SystemExit("no Japanese font found")


def build() -> Image.Image:
    page = Image.new("RGB", (800, 1200), "white")
    d = ImageDraw.Draw(page)
    d.rectangle((20, 20, 780, 1180), outline="black", width=4)
    font = _font(34)
    for cx, cy, rx, ry, cols in BUBBLES:
        d.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill="white", outline="black", width=4)
        step = 46
        x0 = cx + (len(cols) - 1) * step / 2
        for ci, col in enumerate(cols):
            x = x0 - ci * step
            y = cy - len(col) * step / 2
            for ch in col:
                d.text((x - 17, y), ch, font=font, fill="black")
                y += step
    return page


if __name__ == "__main__":
    out = Path(__file__).with_name("jp_page.png")
    build().save(out, optimize=True)
    print("wrote", out)
