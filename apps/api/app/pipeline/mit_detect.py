"""MIT-backed text detection (DBNet + 48px OCR + merge)."""
from __future__ import annotations

import logging
from pathlib import Path

from app.config import get_settings
from app.pipeline.filters import filter_regions
from app.pipeline.mit_engine import detect_and_ocr
from app.pipeline.reading_order import sort_regions
from app.pipeline.types import TextRegion

logger = logging.getLogger(__name__)


def detect_text_regions_mit(
    image_path: Path,
    source_lang: str = "auto",
) -> list[TextRegion]:
    settings = get_settings()
    lang = "ja" if source_lang in ("auto", "ja", "jpn", "") else source_lang
    regions = detect_and_ocr(
        image_path,
        device=settings.mit_device,
        language=lang,
        min_area=settings.ocr_min_area,
    )
    regions = [r for r in regions if r.confidence >= settings.ocr_min_confidence]
    return sort_regions(filter_regions(regions), source_lang=source_lang)
