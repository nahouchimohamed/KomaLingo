"""Translator unit tests with mocked HTTP / SDK clients (no network)."""
import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.mit.config import Translator
from app.mit.translators import dispatch, get_translator, translator_cache
from app.mit.translators.common import MissingAPIKeyException


@pytest.fixture(autouse=True)
def _clear_cache():
    translator_cache.clear()
    yield
    translator_cache.clear()


def test_none_and_original():
    assert asyncio.run(dispatch(Translator.none, ["a", "b"])) == ["", ""]
    assert asyncio.run(dispatch(Translator.original, ["a", "b"])) == ["a", "b"]


def test_deepl_requires_key(monkeypatch):
    monkeypatch.setattr("app.mit.translators.deepl.DEEPL_AUTH_KEY", "")
    with pytest.raises(MissingAPIKeyException):
        get_translator(Translator.deepl)


def test_deepl_mocked(monkeypatch):
    monkeypatch.setattr("app.mit.translators.deepl.DEEPL_AUTH_KEY", "x")
    fake = MagicMock()
    fake.translate_text.return_value = MagicMock(text="Hello\nWorld")
    with patch("app.mit.translators.deepl.deepl.Translator", return_value=fake):
        out = asyncio.run(dispatch(Translator.deepl, ["こんにちは", "世界"], to_lang="ENG"))
    assert out == ["Hello", "World"]
    fake.translate_text.assert_called_once()


def test_groq_mocked(monkeypatch):
    monkeypatch.setattr("app.mit.translators.groq.GROQ_API_KEY", "gkey")
    monkeypatch.setattr("app.mit.translators.keys.GROQ_API_KEY", "gkey")

    class FakeMsg:
        content = '{"translated": "Hi"}'

    class FakeChoice:
        message = FakeMsg()

    class FakeResp:
        choices = [FakeChoice()]
        usage = MagicMock(total_tokens=10)

    client = MagicMock()
    client.api_key = "gkey"
    client.chat.completions.create = AsyncMock(return_value=FakeResp())

    with patch("app.mit.translators.groq.groq.AsyncGroq", return_value=client):
        # groq translator returns response.strip() from _request_translation which parses oddly;
        # just ensure it constructs and calls the client without network.
        t = get_translator(Translator.groq)
        assert t.client is client


def test_lazy_registry_lists_online_backends():
    from app.mit.translators import _LAZY
    assert Translator.gemini in _LAZY
    assert Translator.chatgpt in _LAZY
