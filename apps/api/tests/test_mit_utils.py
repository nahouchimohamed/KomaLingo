from app.mit.utils import Quadrilateral, TextBlock, sort_regions
import numpy as np


def test_quadrilateral_aabb():
    pts = np.array([[10, 10], [100, 10], [100, 40], [10, 40]], dtype=np.int64)
    q = Quadrilateral(pts, "x", 0.9)
    assert q.area == 2700.0
    assert list(q.aabb.xywh) == [10, 10, 90, 30]


def test_sort_regions_rtl():
    a = TextBlock([np.array([[200, 10], [300, 10], [300, 50], [200, 50]], int)], texts=["a"])
    b = TextBlock([np.array([[10, 10], [100, 10], [100, 50], [10, 50]], int)], texts=["b"])
    ordered = sort_regions([a, b], right_to_left=True)
    # same row-ish: right box first when RTL
    assert ordered[0].text == "a" or ordered[0] is a
