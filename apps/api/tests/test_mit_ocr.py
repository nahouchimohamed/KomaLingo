from app.mit.ocr import OCRS, get_ocr
from app.mit.config import Ocr


def test_ocr_registry():
    assert Ocr.ocr48px in OCRS
    assert get_ocr(Ocr.ocr48px) is get_ocr(Ocr.ocr48px)
