"""Free-AI speech-bubble finder (Gemini Flash) used only when local detect fails."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path

from PIL import Image

logger = logging.getLogger(__name__)


def detect_bubbles_with_gemini(image_path: Path, api_key: str) -> list[tuple[int, int, int, int]]:
    """Ask Gemini for white speech-bubble boxes. Returns pixel bboxes or []."""
    if not api_key:
        return []
    try:
        import google.generativeai as genai
    except Exception:
        logger.warning("google-generativeai not available for bubble AI fallback")
        return []

    try:
        image = Image.open(image_path).convert("RGB")
    except Exception:
        logger.exception("Failed to open image for bubble AI: %s", image_path)
        return []

    w, h = image.size
    # Downscale for cheaper/faster free-tier calls.
    max_side = 1280
    scale = min(1.0, max_side / max(w, h))
    if scale < 1.0:
        image = image.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BILINEAR)
    sw, sh = image.size

    prompt = (
        "This is a manga/comic page, usually black and white.\n"
        "Find every WHITE speech / chat bubble that contains dialogue text.\n"
        "Ignore sound effects drawn into the artwork and ignore text outside bubbles.\n"
        "Return ONLY a JSON array of objects: "
        '[{"x1":0,"y1":0,"x2":10,"y2":10}, ...]\n'
        "Coordinates are integers in the image pixel space of the attached image "
        f"({sw}x{sh}). No markdown, no commentary."
    )

    try:
        genai.configure(api_key=api_key)
        model = genai.GenerativeModel("gemini-2.0-flash")
        response = model.generate_content([prompt, image])
        text = (response.text or "").strip()
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
        data = json.loads(text)
        if not isinstance(data, list):
            return []
        inv = 1.0 / scale if scale > 0 else 1.0
        boxes: list[tuple[int, int, int, int]] = []
        for item in data:
            if not isinstance(item, dict):
                continue
            x1 = int(float(item.get("x1", 0)) * inv)
            y1 = int(float(item.get("y1", 0)) * inv)
            x2 = int(float(item.get("x2", 0)) * inv)
            y2 = int(float(item.get("y2", 0)) * inv)
            x1 = max(0, min(w - 1, x1))
            y1 = max(0, min(h - 1, y1))
            x2 = max(x1 + 1, min(w, x2))
            y2 = max(y1 + 1, min(h, y2))
            if (x2 - x1) >= 16 and (y2 - y1) >= 16:
                boxes.append((x1, y1, x2, y2))
        logger.info("Gemini bubble AI found %d bubbles on %s", len(boxes), image_path.name)
        return boxes
    except Exception:
        logger.exception("Gemini bubble detection failed for %s", image_path.name)
        return []
