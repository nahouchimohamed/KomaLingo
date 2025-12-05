"""Reading-order helpers.

The upstream panel detector (Kumiko) is AGPL and deliberately not vendored.
sort_regions therefore always uses the coordinate-based simple sort.
"""
from typing import List, Tuple
import cv2
import numpy as np
from .textblock import TextBlock


def sort_regions(
    regions: List[TextBlock],
    right_to_left: bool = True,
    img: np.ndarray = None,
    force_simple_sort: bool = False,
) -> List[TextBlock]:
    return _simple_sort(regions, right_to_left)


def _simple_sort(regions: List[TextBlock], right_to_left: bool) -> List[TextBlock]:
    sorted_regions = []
    for region in sorted(regions, key=lambda r: r.center[1]):
        for i, sorted_region in enumerate(sorted_regions):
            if region.center[1] > sorted_region.xyxy[3]:
                continue
            if region.center[1] < sorted_region.xyxy[1]:
                sorted_regions.insert(i, region)
                break
            if right_to_left and region.center[0] > sorted_region.center[0]:
                sorted_regions.insert(i, region)
                break
            if not right_to_left and region.center[0] < sorted_region.center[0]:
                sorted_regions.insert(i, region)
                break
        else:
            sorted_regions.append(region)
    return sorted_regions


def visualize_textblocks(canvas: np.ndarray, blk_list: List[TextBlock], show_panels: bool = False,
                         img_rgb: np.ndarray = None, right_to_left: bool = True):
    lw = max(round(sum(canvas.shape) / 2 * 0.003), 2)
    for i, blk in enumerate(blk_list):
        bx1, by1, bx2, by2 = blk.xyxy
        cv2.rectangle(canvas, (bx1, by1), (bx2, by2), (127, 255, 127), lw)
        for j, line in enumerate(blk.lines):
            cv2.putText(canvas, str(j), line[0], cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 127, 0), 1)
            cv2.polylines(canvas, [line], True, (255, 127, 0), 2)
        cv2.putText(canvas, str(i), (bx1, by1 + 20), cv2.FONT_HERSHEY_SIMPLEX, 1, (127, 127, 255), 2)
    return canvas
