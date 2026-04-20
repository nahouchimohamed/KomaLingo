import numpy as np

from app.mit.utils import TextBlock, Quadrilateral
from app.pipeline.mit_map import aabb_from_pts, blocks_to_regions, textblock_to_region


def test_aabb_from_pts():
    pts = np.array([[10.2, 5.8], [40.7, 5.1], [40.1, 20.9], [10.0, 20.2]])
    assert aabb_from_pts(pts) == (10, 5, 41, 21)


def test_textblock_to_region():
    pts = np.array([[10, 10], [100, 10], [100, 40], [10, 40]], dtype=np.int64)
    q = Quadrilateral(pts, "hello", 0.8)
    # TextBlock from one line
    blk = TextBlock([pts], texts=["お前はもう"])
    r = textblock_to_region(blk)
    assert r.text == "お前はもう"
    assert r.bbox == (10, 10, 100, 40)


def test_blocks_to_regions_skips_empty():
    pts = np.array([[0, 0], [10, 0], [10, 10], [0, 10]], int)
    empty = TextBlock([pts], texts=[""])
    filled = TextBlock([pts + 20], texts=["x"])
    out = blocks_to_regions([empty, filled])
    assert len(out) == 1 and out[0].text == "x"
