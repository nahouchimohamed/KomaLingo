from __future__ import annotations

import logging
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from app.config import get_settings
from app.pipeline.fonts import candidates_for
from app.pipeline.types import TextRegion
from app.pipeline.typeset_align import line_x
from app.pipeline.typeset_style import outline_width

logger = logging.getLogger(__name__)

FONT_CANDIDATES = [
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    Path(__file__).resolve().parents[2] / "fonts" / "ComicNeue-Bold.ttf",
    Path(__file__).resolve().parents[2] / "fonts" / "NotoSans-Bold.ttf",
    Path(__file__).resolve().parents[2] / "fonts" / "NotoSans-Regular.ttf",
    Path("/app/fonts/NotoSans-Regular.ttf"),
    Path("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"),
    Path("C:/Windows/Fonts/arialbd.ttf"),
    Path("C:/Windows/Fonts/arial.ttf"),
]

_CJK_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")


def _load_font(size: int, font_name: str | None = None) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in candidates_for(font_name) + FONT_CANDIDATES:
        if candidate.exists():
            try:
                return ImageFont.truetype(str(candidate), size=size)
            except OSError:
                continue
    logger.warning("No TrueType font found — English typeset will look wrong")
    return ImageFont.load_default()


def _wrap_text(text: str, font: ImageFont.ImageFont, max_width: int, draw: ImageDraw.ImageDraw) -> list[str]:
    words = text.replace("\n", " ").split()
    if not words:
        return [text]
    lines: list[str] = []
    current = words[0]
    for word in words[1:]:
        trial = f"{current} {word}"
        if draw.textlength(trial, font=font) <= max_width:
            current = trial
        else:
            lines.append(current)
            current = word
    lines.append(current)
    return lines


def _fit_font(
    text: str,
    box_w: int,
    box_h: int,
    draw: ImageDraw.ImageDraw,
    font_name: str | None = None,
) -> tuple[ImageFont.ImageFont, list[str], int]:
    start = min(42, max(12, int(box_h * 0.42)))
    for size in range(start, 9, -1):
        font = _load_font(size, font_name=font_name)
        lines = _wrap_text(text, font, max(10, box_w - 10), draw)
        line_h = size + max(2, size // 6)
        total_h = line_h * len(lines)
        max_line_w = max((draw.textlength(line, font=font) for line in lines), default=0)
        if total_h <= box_h - 6 and max_line_w <= box_w - 6:
            return font, lines, line_h
    font = _load_font(10, font_name=font_name)
    lines = _wrap_text(text, font, max(10, box_w - 10), draw)
    return font, lines, 12


def _typeset_text(region: TextRegion) -> str:
    """Prefer English translation. Never draw raw JP/KR with a Latin font (becomes black squares)."""
    translated = (region.translation or "").strip()
    source = (region.text or "").strip()
    if translated:
        # If "translation" is still CJK-only, skip — missing glyphs render as black tofu squares.
        if _CJK_RE.search(translated) and not re.search(r"[A-Za-z0-9]", translated):
            logger.info("Skipping CJK-only translation that would render as tofu boxes: %r", translated[:40])
            return ""
        return translated
    if source and not _CJK_RE.search(source):
        return source
    return ""


def render_translations(
    image_path: Path,
    regions: list[TextRegion],
    output_path: Path,
    font_name: str | None = None,
) -> Path:
    image = Image.open(image_path).convert("RGB")
    draw = ImageDraw.Draw(image)

    for region in regions:
        text = _typeset_text(region)
        if not text:
            continue
        x1, y1, x2, y2 = region.bbox
        pad = get_settings().typeset_padding
        # Wipe the target square white first so leftover black flecks don't hide English.
        wipe = [
            max(0, x1 - 1),
            max(0, y1 - 1),
            min(image.width, x2 + 1),
            min(image.height, y2 + 1),
        ]
        draw.rectangle(wipe, fill=(255, 255, 255))

        x1, y1, x2, y2 = x1 + pad, y1 + pad, x2 - pad, y2 - pad
        box_w, box_h = max(12, x2 - x1), max(12, y2 - y1)
        font, lines, line_h = _fit_font(text, box_w, box_h, draw, font_name=font_name)
        total_h = line_h * len(lines)
        y = y1 + max(0, (box_h - total_h) // 2)
        stroke = outline_width(line_h, style="soft")
        for line in lines:
            line_w = draw.textlength(line, font=font)
            x = line_x("center", x1, box_w, line_w)
            if stroke > 0:
                for ox in range(-stroke, stroke + 1):
                    for oy in range(-stroke, stroke + 1):
                        if ox == 0 and oy == 0:
                            continue
                        if ox * ox + oy * oy > stroke * stroke:
                            continue
                        draw.text((x + ox, y + oy), line, font=font, fill=(255, 255, 255))
            draw.text((x, y), line, font=font, fill=(20, 20, 20))
            y += line_h

    output_path.parent.mkdir(parents=True, exist_ok=True)
    suffix = output_path.suffix.lower()
    if suffix in {".jpg", ".jpeg"}:
        image.save(output_path, quality=get_settings().output_jpeg_quality, optimize=True)
    else:
        image.save(output_path)
    return output_path
