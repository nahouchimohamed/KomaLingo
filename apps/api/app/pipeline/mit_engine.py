"""Thin async facade over vendored MIT detection + OCR + textline merge.

Kept free of FastAPI / RQ imports so unit tests can call it directly.
Torch is only imported inside the MIT package when a model loads.
"""
from __future__ import annotations

import asyncio
from pathlib import Path

import cv2
import numpy as np

from app.mit.config import Detector, DetectorConfig, Ocr, OcrConfig
from app.mit import detection as mit_det
from app.mit import ocr as mit_ocr
from app.mit import textline_merge
from app.pipeline.mit_map import blocks_to_regions
from app.pipeline.types import TextRegion


def _read_rgb(image_path: Path) -> np.ndarray:
    img = cv2.imread(str(image_path))
    if img is None:
        raise FileNotFoundError(image_path)
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)


async def detect_and_ocr_async(
    image_path: Path,
    *,
    device: str = "cpu",
    detector_cfg: DetectorConfig | None = None,
    ocr_cfg: OcrConfig | None = None,
    language: str = "ja",
    min_area: int = 0,
) -> list[TextRegion]:
    detector_cfg = detector_cfg or DetectorConfig()
    ocr_cfg = ocr_cfg or OcrConfig()
    img = _read_rgb(image_path)
    await mit_det.prepare(Detector.default)
    await mit_ocr.prepare(Ocr.ocr48px, device=device)
    textlines, _raw_mask, _ = await mit_det.dispatch(
        Detector.default,
        img,
        detector_cfg.detection_size,
        detector_cfg.text_threshold,
        detector_cfg.box_threshold,
        detector_cfg.unclip_ratio,
        detector_cfg.det_invert,
        detector_cfg.det_gamma_correct,
        detector_cfg.det_rotate,
        detector_cfg.det_auto_rotate,
        device=device,
        verbose=False,
    )
    textlines = await mit_ocr.dispatch(Ocr.ocr48px, img, textlines, ocr_cfg, device=device)
    blocks = await textline_merge.dispatch(textlines, img.shape[1], img.shape[0])
    return blocks_to_regions(blocks, language=language, min_area=min_area)


def detect_and_ocr(image_path: Path, **kwargs) -> list[TextRegion]:
    """Sync wrapper used by RQ jobs (SimpleWorker, one job at a time)."""
    return asyncio.run(detect_and_ocr_async(image_path, **kwargs))
