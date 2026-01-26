"""Online translators adapted from manga-image-translator (lazy imports)."""
from typing import List, Optional

from ..config import Translator, TranslatorConfig
from .common import CommonTranslator, OfflineTranslator, ISO_639_1_TO_VALID_LANGUAGES, VALID_LANGUAGES

# Import side-effect free stubs eagerly; heavy SDKs load on first get_translator.
from .none import NoneTranslator
from .original import OriginalTranslator

_LAZY = {
    Translator.deepl: (".deepl", "DeeplTranslator"),
    Translator.groq: (".groq", "GroqTranslator"),
    Translator.chatgpt: (".chatgpt", "OpenAITranslator"),
    Translator.custom_openai: (".custom_openai", "CustomOpenAiTranslator"),
    Translator.deepseek: (".deepseek", "DeepseekTranslator"),
    Translator.gemini: (".gemini", "GeminiTranslator"),
}

TRANSLATORS = {
    Translator.none: NoneTranslator,
    Translator.original: OriginalTranslator,
}
translator_cache = {}


def _resolve(key: Translator):
    if key in TRANSLATORS:
        return TRANSLATORS[key]
    if key not in _LAZY:
        raise ValueError(f'Could not find translator for: "{key}". Choose from: {list(_LAZY)+list(TRANSLATORS)}')
    mod_name, cls_name = _LAZY[key]
    import importlib
    mod = importlib.import_module(mod_name, __name__)
    TRANSLATORS[key] = getattr(mod, cls_name)
    return TRANSLATORS[key]


def get_translator(key: Translator, *args, **kwargs) -> CommonTranslator:
    if not translator_cache.get(key):
        translator_cache[key] = _resolve(key)(*args, **kwargs)
    return translator_cache[key]


async def dispatch(key: Translator, queries: List[str], from_lang: str = "auto", to_lang: str = "ENG",
                   translator_config: Optional[TranslatorConfig] = None, use_mtpe: bool = False) -> List[str]:
    if not queries:
        return queries
    translator = get_translator(key)
    if translator_config:
        translator.parse_args(translator_config)
    return await translator.translate(from_lang, to_lang, queries, use_mtpe)


async def unload(key: Translator):
    translator_cache.pop(key, None)


__all__ = [
    "TRANSLATORS", "get_translator", "dispatch", "unload",
    "CommonTranslator", "VALID_LANGUAGES", "ISO_639_1_TO_VALID_LANGUAGES",
]
