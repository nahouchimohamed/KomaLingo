from app.mit import textline_merge
from app.mit.utils import Quadrilateral
import numpy as np
import asyncio


def test_merge_empty():
    assert asyncio.get_event_loop().run_until_complete(textline_merge.dispatch([], 100, 100)) == []


def test_merge_single_line():
    pts = np.array([[10, 10], [80, 10], [80, 40], [10, 40]], dtype=np.int64)
    q = Quadrilateral(pts, "hi", 0.9)
    blocks = asyncio.get_event_loop().run_until_complete(textline_merge.dispatch([q], 200, 200))
    assert len(blocks) == 1
    assert "hi" in blocks[0].text
