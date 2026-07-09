from pathlib import Path
from unittest.mock import AsyncMock, patch

import numpy as np
from PIL import Image

from app.pipeline.mit_inpaint import MitInpaintProvider
from app.pipeline.types import TextRegion


def test_mit_inpaint_falls_back_on_failure(tmp_path: Path):
    img = tmp_path / "p.png"
    Image.new("RGB", (80, 80), "white").save(img)
    out = tmp_path / "out.png"
    regions = [TextRegion(text="x", bbox=(10, 10, 40, 40))]

    async def boom(*a, **k):
        raise RuntimeError("no weights")

    with patch("app.pipeline.mit_inpaint.mit_inpaint.prepare", new=boom):
        path = MitInpaintProvider().erase(img, regions, out)
    assert path == out and out.is_file()


def test_mask_refinement_dispatch_without_densecrf():
    from app.mit import mask_refinement
    import asyncio
    from app.mit.utils import TextBlock

    img = np.zeros((100, 100, 3), np.uint8)
    mask = np.zeros((100, 100), np.uint8)
    mask[20:40, 20:50] = 255
    pts = np.array([[20, 20], [50, 20], [50, 40], [20, 40]], int)
    blk = TextBlock([pts], texts=["a"])
    out = asyncio.run(mask_refinement.dispatch([blk], img, mask, method="fill"))
    assert out.shape == (100, 100)
