"""Map MIT TextBlock / Quadrilateral geometry onto KomaLingo TextRegion (AABB).

The page editor and typesetter only understand axis-aligned boxes, so polygons
are reduced to their bounding rectangle. Original polygon points can be kept
separately when we start persisting them (see orchestrator sidecar).
"""
from __future__ import annotations

from typing import Iterable, Sequence

import numpy as np

from app.pipeline.types import TextRegion


def aabb_from_pts(pts) -> tuple[int, int, int, int]:
    arr = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
    x1 = int(np.floor(arr[:, 0].min()))
    y1 = int(np.floor(arr[:, 1].min()))
    x2 = int(np.ceil(arr[:, 0].max()))
    y2 = int(np.ceil(arr[:, 1].max()))
    return x1, y1, x2, y2


def textblock_to_region(block, *, language: str = "ja") -> TextRegion:
    # TextBlock.xyxy is [x1,y1,x2,y2]; .text concatenates lines.
    if hasattr(block, "xyxy"):
        x1, y1, x2, y2 = [int(v) for v in block.xyxy]
    else:
        x1, y1, x2, y2 = aabb_from_pts(block.pts)
    text = (getattr(block, "text", None) or "").strip()
    conf = float(getattr(block, "prob", None) or getattr(block, "confidence", 1.0) or 1.0)
    poly = region_polygon(block)
    return TextRegion(text=text, bbox=(x1, y1, x2, y2), confidence=conf, language=language, polygon=poly)


def blocks_to_regions(blocks: Sequence, *, language: str = "ja", min_area: int = 0) -> list[TextRegion]:
    out: list[TextRegion] = []
    for b in blocks:
        r = textblock_to_region(b, language=language)
        x1, y1, x2, y2 = r.bbox
        if min_area and (x2 - x1) * (y2 - y1) < min_area:
            continue
        if not r.text:
            continue
        out.append(r)
    return out


def region_polygon(block) -> list[list[int]] | None:
    """Optional 4-point polygon for future sidecar persistence."""
    lines = getattr(block, "lines", None)
    if lines is not None and len(lines) > 0:
        pts = np.asarray(lines[0], dtype=np.int32).reshape(-1, 2)
        return [[int(x), int(y)] for x, y in pts.tolist()]
    pts = getattr(block, "pts", None)
    if pts is None:
        return None
    arr = np.asarray(pts, dtype=np.int32).reshape(-1, 2)
    return [[int(x), int(y)] for x, y in arr.tolist()]
