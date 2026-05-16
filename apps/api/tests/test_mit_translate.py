from unittest.mock import AsyncMock, patch

from app.mit.config import Translator
from app.pipeline.mit_translate import MitTranslateProvider, to_mit_lang
from app.pipeline.types import TextRegion


def test_to_mit_lang():
    assert to_mit_lang("en") == "ENG"
    assert to_mit_lang("ja") == "JPN"


def test_mit_translate_provider_uses_dispatch(monkeypatch):
    regions = [TextRegion(text="こんにちは", bbox=(0, 0, 10, 10))]

    async def fake_dispatch(key, queries, from_lang="auto", to_lang="ENG", **kw):
        assert key == Translator.original
        assert queries == ["こんにちは"]
        return ["Hello"]

    with patch("app.pipeline.mit_translate.mit_dispatch", new=fake_dispatch):
        # bypass cache
        monkeypatch.setattr("app.pipeline.mit_translate.get_cached_translation", lambda *a, **k: None)
        monkeypatch.setattr("app.pipeline.mit_translate.set_cached_translation", lambda *a, **k: None)
        out = MitTranslateProvider("original").translate_regions(regions, target_lang="en")
    assert out[0].translation == "Hello"
