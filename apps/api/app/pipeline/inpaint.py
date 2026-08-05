from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from app.config import get_settings
from app.pipeline.inpaint_settings import mask_pad
from app.pipeline.mask_grow import dilate_mask
from app.pipeline.types import TextRegion
from app.pipeline.white_bubbles import build_bubble_ink_mask

logger = logging.getLogger(__name__)


class InpaintProvider(ABC):
    @abstractmethod
    def erase(self, image_path: Path, regions: list[TextRegion], output_path: Path) -> Path:
        raise NotImplementedError


def _build_rect_mask(h: int, w: int, regions: list[TextRegion], pad: int = 3) -> np.ndarray:
    """Legacy rectangular mask — only used by optional LaMa path as a last resort."""
    mask = np.zeros((h, w), dtype=np.uint8)
    for region in regions:
        x1, y1, x2, y2 = region.bbox
        x1 = max(0, min(w - 1, x1 - pad))
        y1 = max(0, min(h - 1, y1 - pad))
        x2 = max(0, min(w, x2 + pad))
        y2 = max(0, min(h, y2 + pad))
        if x2 <= x1 or y2 <= y1:
            continue
        cv2.rectangle(mask, (x1, y1), (x2, y2), 255, thickness=-1)
    return mask


def _paint_mask_white(image: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Turn erased lettering into clean white bubble paper (no black-out)."""
    cleaned = image.copy()
    cleaned[mask > 0] = (255, 255, 255)
    return cleaned


class Cv2InpaintProvider(InpaintProvider):  # default free path
    """Remove lettering inside bubble shapes by painting those pixels white."""

    def erase(self, image_path: Path, regions: list[TextRegion], output_path: Path) -> Path:
        image = cv2.imread(str(image_path))
        if image is None:
            raise ValueError(f"Unable to read image: {image_path}")

        mask = build_bubble_ink_mask(image, regions)
        if not np.any(mask):
            # Extremely weak fallback: tiny ellipse around OCR boxes, still not a hard square fill.
            h, w = image.shape[:2]
            soft = np.zeros((h, w), dtype=np.uint8)
            for region in regions:
                x1, y1, x2, y2 = region.bbox
                cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
                cv2.ellipse(
                    soft,
                    ((cx, cy), (max(10, x2 - x1 + mask_pad()), max(10, y2 - y1 + mask_pad())), 0),
                    255,
                    thickness=-1,
                )
            mask = soft

        mask = dilate_mask(mask, iterations=1)
        cleaned = _paint_mask_white(image, mask)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(output_path), cleaned)
        return output_path


class FillInpaintProvider(InpaintProvider):  # solid fill fallback
    """Median border fill — cheap fallback when cv2 inpaint is undesirable."""

    def erase(self, image_path: Path, regions: list[TextRegion], output_path: Path) -> Path:
        # Prefer the same bubble-ink path so fill mode does not paint squares either.
        return Cv2InpaintProvider().erase(image_path, regions, output_path)


class LamaInpaintProvider(InpaintProvider):
    def __init__(self) -> None:
        self._model = None
        try:
            from simple_lama_inpainting import SimpleLama  # type: ignore

            self._model = SimpleLama()
        except Exception:
            logger.warning("simple-lama-inpainting not available; using cv2 inpaint")
            self._fallback = Cv2InpaintProvider()

    def erase(self, image_path: Path, regions: list[TextRegion], output_path: Path) -> Path:
        if self._model is None:
            return self._fallback.erase(image_path, regions, output_path)

        image_bgr = cv2.imread(str(image_path))
        if image_bgr is None:
            raise ValueError(f"Unable to read image: {image_path}")
        mask_np = build_bubble_ink_mask(image_bgr, regions)
        if not np.any(mask_np):
            h, w = image_bgr.shape[:2]
            mask_np = _build_rect_mask(h, w, regions, pad=4)

        image = Image.open(image_path).convert("RGB")
        mask = Image.fromarray(mask_np)
        result = self._model(image, mask)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        result.save(output_path)
        return output_path


def get_inpaint_provider() -> InpaintProvider:
    settings = get_settings()
    provider = settings.inpaint_provider.lower()
    if provider in ("mit", "mit:aot", "aot") or provider.startswith("mit:"):
        from app.pipeline.mit_inpaint import MitInpaintProvider

        backend = "default"
        if "lama" in provider:
            backend = "lama_large"
        return MitInpaintProvider(backend, device=settings.mit_device, inpainting_size=settings.mit_inpainting_size)
    if provider == "lama":
        return LamaInpaintProvider()
    if provider == "fill":  # legacy solid fill
        return FillInpaintProvider()
    return Cv2InpaintProvider()