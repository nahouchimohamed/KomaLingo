"""Text / speech-bubble detection.

1) OCR dialogue boxes
2) Keep only white chat bubbles (local contour + fill heuristics)
3) If local find fails, use free Gemini vision when an API key is available
"""

from __future__ import annotations

import logging
from pathlib import Path

from app.config import get_settings
from app.pipeline.bubble_ai import detect_bubbles_with_gemini
from app.pipeline.filters import filter_regions
from app.pipeline.ocr import get_ocr_provider
from app.pipeline.reading_order import sort_regions
from app.pipeline.types import TextRegion
from app.pipeline.white_bubbles import filter_white_bubble_regions, regions_from_bubble_boxes

logger = logging.getLogger(__name__)


def detect_text_regions(
    image_path: Path,
    source_lang: str = "auto",
    api_key: str | None = None,
) -> list[TextRegion]:
    if get_settings().ocr_provider.lower() == "mit":
        from app.pipeline.mit_detect import detect_text_regions_mit

        return detect_text_regions_mit(image_path, source_lang=source_lang)

    ocr = get_ocr_provider()
    raw = filter_regions(ocr.extract(image_path, source_lang=source_lang))
    regions = filter_white_bubble_regions(image_path, raw)

    if regions:
        return sort_regions(regions, source_lang=source_lang)

    # Local OCR found text but not inside bubbles, or found nothing useful.
    key = (api_key or "").strip() or get_settings().gemini_api_key
    if key:
        logger.info("Local bubble find empty for %s — trying free Gemini vision", image_path.name)
        ai_boxes = detect_bubbles_with_gemini(image_path, key)
        if ai_boxes:
            # Prefer OCR text that lands in AI bubbles; otherwise erase-only bubble regions.
            matched: list[TextRegion] = []
            for region in raw:
                cx = (region.bbox[0] + region.bbox[2]) / 2
                cy = (region.bbox[1] + region.bbox[3]) / 2
                for x1, y1, x2, y2 in ai_boxes:
                    if x1 <= cx <= x2 and y1 <= cy <= y2:
                        matched.append(region)
                        break
            if matched:
                return sort_regions(matched, source_lang=source_lang)
            return sort_regions(regions_from_bubble_boxes(ai_boxes), source_lang=source_lang)

    logger.info("No white chat bubbles found on %s", image_path.name)
    return []
