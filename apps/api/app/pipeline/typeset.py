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
    *,
    preferred_size: int | None = None,
) -> tuple[ImageFont.ImageFont, list[str], int]:
    if preferred_size:
        start = max(10, min(72, int(preferred_size)))
    else:
        start = min(28, max(10, int(box_h * 0.22)))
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


def _box_tuple(region: TextRegion) -> tuple[int, int, int, int]:
    x1, y1, x2, y2 = region.bbox
    return int(x1), int(y1), int(x2), int(y2)


def region_changed(old: TextRegion, new: TextRegion) -> bool:
    if _box_tuple(old) != _box_tuple(new):
        return True
    if (old.translation or "").strip() != (new.translation or "").strip():
        return True
    return (old.font_size or None) != (new.font_size or None)


def _paste_clean(image: Image.Image, clean: Image.Image, bbox: tuple[int, int, int, int], pad: int = 2) -> None:
    x1, y1, x2, y2 = bbox
    x1 = max(0, x1 - pad)
    y1 = max(0, y1 - pad)
    x2 = min(image.width, x2 + pad)
    y2 = min(image.height, y2 + pad)
    if x2 <= x1 or y2 <= y1:
        return
    image.paste(clean.crop((x1, y1, x2, y2)), (x1, y1))


def patch_changed_translations(
    result_path: Path,
    clean_path: Path,
    old_regions: list[TextRegion],
    new_regions: list[TextRegion],
    output_path: Path,
    font_name: str | None = None,
) -> Path:
    """Repaint only bubbles whose box, text, or font changed. Leave the rest of the page pixels alone."""
    image = Image.open(result_path).convert("RGB")
    clean = Image.open(clean_path).convert("RGB")
    if clean.size != image.size:
        clean = clean.resize(image.size, Image.BILINEAR)

    to_draw: list[TextRegion] = []
    count = max(len(old_regions), len(new_regions))
    for index in range(count):
        old = old_regions[index] if index < len(old_regions) else None
        new = new_regions[index] if index < len(new_regions) else None
        if old is not None and new is not None and not region_changed(old, new):
            continue
        if old is not None:
            _paste_clean(image, clean, _box_tuple(old))
        if new is not None:
            _paste_clean(image, clean, _box_tuple(new))
            to_draw.append(new)

    if not to_draw:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        if output_path.resolve() != result_path.resolve():
            image.save(output_path)
        return output_path

    scratch = output_path.with_name(output_path.name + ".patch.png")
    image.save(scratch)
    try:
        return render_translations(scratch, to_draw, output_path, font_name=font_name, wipe_bbox=False)
    finally:
        scratch.unlink(missing_ok=True)


def render_translations(
    image_path: Path,
    regions: list[TextRegion],
    output_path: Path,
    font_name: str | None = None,
    *,
    wipe_bbox: bool = True,
) -> Path:
    image = Image.open(image_path).convert("RGB")
    draw = ImageDraw.Draw(image)

    for region in regions:
        text = _typeset_text(region)
        if not text:
            continue
        x1, y1, x2, y2 = region.bbox
        pad = get_settings().typeset_padding
        if wipe_bbox:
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
        font, lines, line_h = _fit_font(
            text,
            box_w,
            box_h,
            draw,
            font_name=font_name,
            preferred_size=getattr(region, "font_size", None),
        )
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
