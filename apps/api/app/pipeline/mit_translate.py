"""MIT-backed TranslateProvider for KomaLingo.

Creates a fresh translator instance per job (via the MIT registry), applies the
existing glossary + translation cache, and can sit behind FailoverTranslateProvider.
"""
from __future__ import annotations

import asyncio
import logging

from app.mit.config import Translator as MitTranslator
from app.mit.translators import dispatch as mit_dispatch, translator_cache
from app.pipeline.glossary import apply_glossary
from app.pipeline.translate import TranslateProvider
from app.pipeline.types import TextRegion
from app.services.translation_cache import get_cached_translation, set_cached_translation

logger = logging.getLogger(__name__)

_LANG = {
    "en": "ENG",
    "eng": "ENG",
    "ja": "JPN",
    "jp": "JPN",
    "jpn": "JPN",
    "ko": "KOR",
    "kor": "KOR",
    "zh": "CHS",
    "chs": "CHS",
}


def to_mit_lang(code: str) -> str:
    return _LANG.get((code or "en").lower(), (code or "ENG").upper())


class MitTranslateProvider(TranslateProvider):
    def __init__(
        self,
        backend: str = "deepl",
        *,
        glossary: dict[str, str] | None = None,
        from_lang: str = "auto",
        cache_name: str | None = None,
    ) -> None:
        self.backend = MitTranslator(backend)
        self.glossary = glossary or {}
        self.from_lang = from_lang
        self.cache_name = cache_name or f"mit:{backend}"

    def translate_regions(self, regions: list[TextRegion], target_lang: str = "en") -> list[TextRegion]:
        if not regions:
            return regions
        to_lang = to_mit_lang(target_lang)
        texts: list[str] = []
        cached: dict[int, str] = {}
        pending_idx: list[int] = []
        for i, r in enumerate(regions):
            src = apply_glossary(r.text, self.glossary)
            hit = get_cached_translation(src, target_lang, self.cache_name)
            if hit:
                cached[i] = hit
            else:
                pending_idx.append(i)
                texts.append(src)

        translated: list[str] = []
        if texts:
            # Clear cache so each job gets a clean client (API keys / proxy).
            translator_cache.pop(self.backend, None)
            translated = asyncio.run(
                mit_dispatch(self.backend, texts, from_lang=self.from_lang, to_lang=to_lang)
            )
            if len(translated) != len(texts):
                logger.warning(
                    "MIT translator returned %s results for %s queries; padding",
                    len(translated),
                    len(texts),
                )
                while len(translated) < len(texts):
                    translated.append(texts[len(translated)])

        t_iter = iter(translated)
        for i, r in enumerate(regions):
            if i in cached:
                r.translation = cached[i]
                continue
            out = next(t_iter)
            out = apply_glossary(out, self.glossary)
            set_cached_translation(apply_glossary(r.text, self.glossary), target_lang, self.cache_name, out)
            r.translation = out
        return regions
