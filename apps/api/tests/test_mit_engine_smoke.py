"""Engine facade smoke — needs MIT weights (same gate as vision smoke)."""
import os
from pathlib import Path

import pytest

from app.pipeline.mit_engine import detect_and_ocr

MODELS = Path(os.environ.get("MIT_MODEL_DIR", Path(__file__).resolve().parents[1] / "models"))
HAS_WEIGHTS = (MODELS / "detection" / "detect-20241225.ckpt").is_file() and (
    MODELS / "ocr" / "ocr_ar_48px.ckpt"
).is_file()

pytestmark = [
    pytest.mark.skipif(not HAS_WEIGHTS, reason="MIT model weights not downloaded"),
    pytest.mark.slow,
]


def test_engine_facade_on_fixture(jp_page):
    regions = detect_and_ocr(jp_page, language="ja")
    assert len(regions) >= 2
    blob = "".join(r.text for r in regions)
    assert "お前" in blob or "死んでいる" in blob
    for r in regions:
        x1, y1, x2, y2 = r.bbox
        assert x2 > x1 and y2 > y1
