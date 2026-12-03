from __future__ import annotations
from app.pipeline.types import TextRegion

def large_enough(region: TextRegion, *, min_w: int = 22, min_h: int = 22) -> bool:
    """Reject tiny leftover OCR flecks that look like small black squares."""
    x1, y1, x2, y2 = region.bbox
    return (x2 - x1) >= min_w and (y2 - y1) >= min_h
