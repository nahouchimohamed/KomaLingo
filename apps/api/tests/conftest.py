"""Shared pytest setup.

Run from apps/api:  python -m pytest
"""
import sys
from pathlib import Path

import pytest

API_ROOT = Path(__file__).resolve().parents[1]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session")
def jp_page() -> Path:
    """Small synthetic page with vertical Japanese speech bubbles."""
    p = FIXTURES / "jp_page.png"
    assert p.is_file(), "run tests/fixtures/make_jp_page.py to create it"
    return p
