"""Enums and small option objects shared by the vendored modules."""
from enum import Enum

from pydantic import BaseModel


class Detector(str, Enum):
    default = "default"
    none = "none"


class Ocr(str, Enum):
    ocr48px = "48px"


class Inpainter(str, Enum):
    default = "default"  # AOT
    lama_large = "lama_large"
    none = "none"


class DetectorConfig(BaseModel):
    detector: Detector = Detector.default
    detection_size: int = 2048
    text_threshold: float = 0.5
    box_threshold: float = 0.7
    unclip_ratio: float = 2.3
    det_rotate: bool = False
    det_auto_rotate: bool = False
    det_invert: bool = False
    det_gamma_correct: bool = False


class OcrConfig(BaseModel):
    ocr: Ocr = Ocr.ocr48px
    min_text_length: int = 0
    ignore_bubble: int = 0
    prob: float | None = None

class Translator(str, Enum):
    deepl = "deepl"
    groq = "groq"
    chatgpt = "chatgpt"
    custom_openai = "custom_openai"
    deepseek = "deepseek"
    gemini = "gemini"
    none = "none"
    original = "original"


class TranslatorConfig(BaseModel):
    translator: Translator = Translator.deepl
    target_lang: str = "ENG"
    no_text_lang_skip: bool = False
    gpt_config: str | None = None

class InpaintPrecision(str, Enum):
    fp32 = "fp32"
    fp16 = "fp16"
    bf16 = "bf16"


class InpainterConfig(BaseModel):
    inpainter: Inpainter = Inpainter.default
    inpainting_size: int = 2048
    inpainting_precision: InpaintPrecision = InpaintPrecision.fp32