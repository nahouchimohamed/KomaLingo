"""Where model weights live.

`MIT_MODEL_DIR` points at a persistent folder (a docker volume in compose).
Locally it falls back to apps/api/models, which is git-ignored.
"""
import os
from pathlib import Path

_DEFAULT = Path(__file__).resolve().parents[2] / "models"


def model_root() -> str:
    root = os.environ.get("MIT_MODEL_DIR") or str(_DEFAULT)
    os.makedirs(root, exist_ok=True)
    return root
