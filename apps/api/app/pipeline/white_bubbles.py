"""Find white speech bubbles and keep only dialogue that lives inside them.

Important: we do NOT paint rectangular white squares. Bubble geometry is used
as a shaped mask; text removal happens only on lettering inside that shape.
"""

from __future__ import annotations

import logging
from pathlib import Path

import cv2
import numpy as np

from app.pipeline.bubble_score import dialogue_score
from app.pipeline.types import TextRegion

logger = logging.getLogger(__name__)

_WHITE_MEAN = 205
_WHITE_P20 = 175
_GRAY_BUBBLE_MEAN = 170
_GRAY_BUBBLE_P20 = 145
_INK_THRESH = 175  # catch light gray leftover lettering too


def _to_gray(image_bgr: np.ndarray) -> np.ndarray:
    if image_bgr.ndim == 2:
        return image_bgr
    return cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)


def page_is_grayscale(image_bgr: np.ndarray) -> bool:
    if image_bgr.ndim == 2:
        return True
    b, g, r = cv2.split(image_bgr)
    spread = np.mean(np.abs(r.astype(np.int16) - g.astype(np.int16))) + np.mean(
        np.abs(g.astype(np.int16) - b.astype(np.int16))
    )
    return float(spread) < 8.0


def _clamp_box(bbox: tuple[int, int, int, int], w: int, h: int) -> tuple[int, int, int, int]:
    x1, y1, x2, y2 = bbox
    x1 = max(0, min(w - 1, int(x1)))
    y1 = max(0, min(h - 1, int(y1)))
    x2 = max(x1 + 1, min(w, int(x2)))
    y2 = max(y1 + 1, min(h, int(y2)))
    return x1, y1, x2, y2


def _fill_stats(gray: np.ndarray, bbox: tuple[int, int, int, int]) -> tuple[float, float]:
    h, w = gray.shape[:2]
    x1, y1, x2, y2 = _clamp_box(bbox, w, h)
    pad = max(2, int(0.08 * max(x2 - x1, y2 - y1)))
    sx1, sy1 = max(0, x1 - pad), max(0, y1 - pad)
    sx2, sy2 = min(w, x2 + pad), min(h, y2 + pad)
    crop = gray[sy1:sy2, sx1:sx2]
    if crop.size == 0:
        return 0.0, 0.0
    bright = crop[crop >= 140]
    sample = bright if bright.size >= max(20, crop.size // 10) else crop.ravel()
    return float(np.mean(sample)), float(np.percentile(sample, 20))


def looks_like_white_bubble(
    gray: np.ndarray,
    bbox: tuple[int, int, int, int],
    *,
    grayscale_page: bool,
) -> bool:
    mean, p20 = _fill_stats(gray, bbox)
    if mean >= _WHITE_MEAN and p20 >= _WHITE_P20:
        return True
    if grayscale_page and mean >= _GRAY_BUBBLE_MEAN and p20 >= _GRAY_BUBBLE_P20:
        return True
    return False


def bubble_fill_mask(
    gray: np.ndarray,
    bbox: tuple[int, int, int, int],
    *,
    threshold: int = 198,
) -> np.ndarray:
    """Shaped mask of the white bubble interior seeded from an OCR text box."""
    h, w = gray.shape[:2]
    out = np.zeros((h, w), dtype=np.uint8)
    x1, y1, x2, y2 = _clamp_box(bbox, w, h)
    cx = (x1 + x2) // 2
    cy = (y1 + y2) // 2
    if gray[cy, cx] < threshold - 30:
        crop = gray[y1:y2, x1:x2]
        ys, xs = np.where(crop >= threshold)
        if len(xs) == 0:
            # Fallback: soft ellipse over the text box only (still not a harsh square fill later).
            cv2.ellipse(
                out,
                ((cx, cy), (max(8, x2 - x1), max(8, y2 - y1)), 0),
                255,
                thickness=-1,
            )
            return out
        cy = y1 + int(ys[len(ys) // 2])
        cx = x1 + int(xs[len(xs) // 2])

    bw, bh = max(1, x2 - x1), max(1, y2 - y1)
    margin = int(max(bw, bh) * 3.0) + 32
    rx1, ry1 = max(0, x1 - margin), max(0, y1 - margin)
    rx2, ry2 = min(w, x2 + margin), min(h, y2 + margin)
    roi = gray[ry1:ry2, rx1:rx2]
    mask = np.zeros((roi.shape[0] + 2, roi.shape[1] + 2), dtype=np.uint8)
    seed = (int(cx - rx1), int(cy - ry1))
    flood = roi.copy()
    cv2.floodFill(
        flood,
        mask,
        seedPoint=seed,
        newVal=0,
        loDiff=max(8, threshold // 5),
        upDiff=45,
        flags=cv2.FLOODFILL_MASK_ONLY | (255 << 8) | cv2.FLOODFILL_FIXED_RANGE,
    )
    filled = mask[1:-1, 1:-1]
    area = int(np.count_nonzero(filled))
    max_area = max(bw * bh * 12, 40_000)
    if area < 40 or area > max_area:
        cv2.ellipse(
            out,
            ((cx, cy), (max(8, int(bw * 1.15)), max(8, int(bh * 1.15))), 0),
            255,
            thickness=-1,
        )
        return out
    out[ry1:ry2, rx1:rx2][filled > 0] = 255
    return out


def build_bubble_ink_mask(image_bgr: np.ndarray, regions: list[TextRegion]) -> np.ndarray:
    """Mask of lettering inside bubble shapes — not rectangular patches."""
    h, w = image_bgr.shape[:2]
    gray = _to_gray(image_bgr)
    ink_mask = np.zeros((h, w), dtype=np.uint8)
    grayscale_page = page_is_grayscale(image_bgr)
    thr = 185 if grayscale_page else 198
    ink_cut = _INK_THRESH + (8 if grayscale_page else 0)

    for region in regions:
        bubble = bubble_fill_mask(gray, region.bbox, threshold=thr)
        if not np.any(bubble):
            continue
        # Dark + mid-gray ink on bubble paper (leftovers from thin strokes).
        dark = (gray < ink_cut).astype(np.uint8) * 255
        local = cv2.bitwise_and(dark, bubble)
        # Cover OCR text area with a soft ellipse clipped to the bubble.
        x1, y1, x2, y2 = _clamp_box(region.bbox, w, h)
        pad = 6
        box = np.zeros_like(ink_mask)
        cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
        cv2.ellipse(
            box,
            (
                (cx, cy),
                (max(12, x2 - x1 + pad * 2), max(12, y2 - y1 + pad * 2)),
                0,
            ),
            255,
            thickness=-1,
        )
        local = cv2.bitwise_or(local, cv2.bitwise_and(box, bubble))
        ink_mask = cv2.bitwise_or(ink_mask, local)

    if np.any(ink_mask):
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        ink_mask = cv2.morphologyEx(ink_mask, cv2.MORPH_CLOSE, kernel, iterations=2)
        ink_mask = cv2.dilate(ink_mask, kernel, iterations=2)
    return ink_mask


def find_bubble_boxes_by_contour(gray: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Local free detector: bright closed regions that look like speech bubbles."""
    h, w = gray.shape[:2]
    page_area = float(h * w)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, binary = cv2.threshold(blur, 200, 255, cv2.THRESH_BINARY)
    binary = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes: list[tuple[int, int, int, int]] = []
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < page_area * 0.002 or area > page_area * 0.35:
            continue
        x, y, bw, bh = cv2.boundingRect(contour)
        if bw < 28 or bh < 28:
            continue
        aspect = bw / max(bh, 1)
        if aspect > 4.5 or aspect < 0.2:
            continue
        hull = cv2.convexHull(contour)
        hull_area = cv2.contourArea(hull) or 1.0
        solidity = area / hull_area
        if solidity < 0.72:
            continue
        peri = cv2.arcLength(contour, True) or 1.0
        circularity = 4.0 * np.pi * area / (peri * peri)
        if circularity < 0.18:
            continue
        boxes.append((x, y, x + bw, y + bh))
    return boxes


def _box_center(bbox: tuple[int, int, int, int]) -> tuple[float, float]:
    x1, y1, x2, y2 = bbox
    return (x1 + x2) / 2.0, (y1 + y2) / 2.0


def _center_in_box(cx: float, cy: float, box: tuple[int, int, int, int], pad: int = 4) -> bool:
    x1, y1, x2, y2 = box
    return (x1 - pad) <= cx <= (x2 + pad) and (y1 - pad) <= cy <= (y2 + pad)


def filter_white_bubble_regions(
    image_path: Path,
    regions: list[TextRegion],
) -> list[TextRegion]:
    """Keep OCR dialogue that sits in white bubbles. Bboxes stay as OCR text boxes."""
    if not regions:
        return []
    image = cv2.imread(str(image_path))
    if image is None:
        return regions
    gray = _to_gray(image)
    grayscale_page = page_is_grayscale(image)
    contour_bubbles = find_bubble_boxes_by_contour(gray)

    kept: list[TextRegion] = []
    for region in regions:
        if dialogue_score(region) < 0.18:
            continue
        cx, cy = _box_center(region.bbox)
        in_contour = any(_center_in_box(cx, cy, b) for b in contour_bubbles)
        in_white = looks_like_white_bubble(gray, region.bbox, grayscale_page=grayscale_page)
        if not (in_contour or in_white):
            continue
        kept.append(region)

    if not kept and grayscale_page:
        for region in regions:
            mean, p20 = _fill_stats(gray, region.bbox)
            if mean < _GRAY_BUBBLE_MEAN - 15 or p20 < _GRAY_BUBBLE_P20 - 25:
                continue
            if dialogue_score(region) < 0.2:
                continue
            kept.append(region)
        logger.info(
            "Bubble filter empty on B&W %s — kept %d softer candidates",
            image_path.name,
            len(kept),
        )
    else:
        logger.info(
            "Bubble filter kept %d/%d on %s (contour_bubbles=%d, grayscale=%s)",
            len(kept),
            len(regions),
            image_path.name,
            len(contour_bubbles),
            grayscale_page,
        )
    return kept


def regions_from_bubble_boxes(
    boxes: list[tuple[int, int, int, int]],
    *,
    confidence: float = 0.55,
) -> list[TextRegion]:
    """Create erase-only regions from bubble boxes (used by AI / contour fallback)."""
    out: list[TextRegion] = []
    for box in boxes:
        x1, y1, x2, y2 = box
        if x2 - x1 < 12 or y2 - y1 < 12:
            continue
        out.append(
            TextRegion(
                text="",
                bbox=(int(x1), int(y1), int(x2), int(y2)),
                confidence=confidence,
                translation="",
                language="unknown",
            )
        )
    return out
