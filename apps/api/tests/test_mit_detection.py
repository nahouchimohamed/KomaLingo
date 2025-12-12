from app.mit.detection import DETECTORS, get_detector
from app.mit.config import Detector


def test_detector_registry():
    assert Detector.default in DETECTORS
    d = get_detector(Detector.none)
    assert d is get_detector(Detector.none)  # cached
