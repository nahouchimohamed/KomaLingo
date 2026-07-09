"""MIT AOT / LaMa inpainting with cv2 white-fill fallback.

erase() signature matches KomaLingo InpaintProvider so the orchestrator does
not need to know which backend ran.
"""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path

import cv2
import numpy as np

from app.mit.config import Inpainter, InpainterConfig
from app.mit import inpainting as mit_inpaint
from app.pipeline.inpaint import Cv2InpaintProvider, InpaintProvider, _build_rect_mask, _paint_mask_white
from app.pipeline.types import TextRegion

logger = logging.getLogger(__name__)


def _regions_mask(h: int, w: int, regions: list[TextRegion], pad: int = 4) -> np.ndarray:
    return _build_rect_mask(h, w, regions, pad=pad)


class MitInpaintProvider(InpaintProvider):
    def __init__(self, backend: str = "default", *, device: str = "cpu", inpainting_size: int = 1024) -> None:
        self.backend = Inpainter(backend) if backend != "aot" else Inpainter.default
        self.device = device
        self.inpainting_size = inpainting_size
        self._fallback = Cv2InpaintProvider()

    def erase(self, image_path: Path, regions: list[TextRegion], output_path: Path) -> Path:
        try:
            return asyncio.run(self._erase_async(image_path, regions, output_path))
        except Exception:
            logger.exception("MIT inpaint failed; falling back to cv2 white fill")
            return self._fallback.erase(image_path, regions, output_path)

    async def _erase_async(self, image_path: Path, regions: list[TextRegion], output_path: Path) -> Path:
        bgr = cv2.imread(str(image_path))
        if bgr is None:
            raise ValueError(f"Unable to read image: {image_path}")
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        h, w = rgb.shape[:2]
        mask = _regions_mask(h, w, regions)
        if not np.any(mask):
            output_path.parent.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(output_path), bgr)
            return output_path

        await mit_inpaint.prepare(self.backend, device=self.device)
        cfg = InpainterConfig(inpainter=self.backend, inpainting_size=self.inpainting_size)
        out_rgb = await mit_inpaint.dispatch(
            self.backend, rgb, mask, cfg, inpainting_size=self.inpainting_size, device=self.device
        )
        out_bgr = cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(output_path), out_bgr)
        return output_path
