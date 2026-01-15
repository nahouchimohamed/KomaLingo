"""Real-weight smoke tests. Skip unless MIT_MODEL_DIR has detection+ocr files."""
import asyncio
import os
from pathlib import Path

import cv2
import pytest

from app.mit.config import Detector, Ocr, OcrConfig, DetectorConfig
from app.mit import detection as det
from app.mit import ocr as ocr_mod
from app.mit import textline_merge

MODELS = Path(os.environ.get("MIT_MODEL_DIR", Path(__file__).resolve().parents[1] / "models"))
HAS_WEIGHTS = (MODELS / "detection" / "detect-20241225.ckpt").is_file() and (
    MODELS / "ocr" / "ocr_ar_48px.ckpt"
).is_file()

pytestmark = pytest.mark.skipif(not HAS_WEIGHTS, reason="MIT model weights not downloaded")


@pytest.mark.slow
def test_detect_ocr_fixture(jp_page):
    async def run():
        await det.prepare(Detector.default)
        await ocr_mod.prepare(Ocr.ocr48px, device="cpu")
        img = cv2.cvtColor(cv2.imread(str(jp_page)), cv2.COLOR_BGR2RGB)
        cfg = DetectorConfig()
        lines, _, _ = await det.dispatch(
            Detector.default, img, cfg.detection_size, cfg.text_threshold,
            cfg.box_threshold, cfg.unclip_ratio, False, False, False, False, "cpu",
        )
        assert len(lines) >= 3
        lines = await ocr_mod.dispatch(Ocr.ocr48px, img, lines, OcrConfig(), "cpu")
        text = "".join(t.text for t in lines)
        assert "お前" in text or "死んでいる" in text
        blocks = await textline_merge.dispatch(lines, img.shape[1], img.shape[0])
        assert len(blocks) >= 2

    asyncio.run(run())
