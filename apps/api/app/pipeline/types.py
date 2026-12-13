from dataclasses import dataclass, field


@dataclass
class TextRegion:
    text: str
    bbox: tuple[int, int, int, int]  # x1, y1, x2, y2
    confidence: float = 1.0
    translation: str = ""
    language: str = "unknown"
    polygon: list[list[int]] | None = None  # optional MIT quad, editor still uses bbox
    font_size: int | None = None  # per-bubble typeset size in px; None = auto-fit


@dataclass
class PageResult:
    regions: list[TextRegion] = field(default_factory=list)
    output_path: str = ""
