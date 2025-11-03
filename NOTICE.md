# Third-party notices

## manga-image-translator

Parts of the backend under `apps/api/app/mit/` are adapted from
[manga-image-translator](https://github.com/zyddnys/manga-image-translator)
by zyddnys and contributors, which is distributed under the
GNU General Public License v3.0 (see `LICENSE`).

What is taken from it:

- text detection (DBNet), 48px OCR and text line merging
- machine translation backends (DeepL, Groq, OpenAI-compatible, DeepSeek, Gemini)
- text mask refinement and inpainting (AOT, LaMa)

Files keep their original structure where practical so upstream fixes stay easy
to port. Changes made here: relative imports, a headless model downloader,
lazily loaded translators and removal of the parts KomaLingo does not use
(GUI, web server, colorizer, upscaler, rendering).

Because that code is GPL-3.0, the combined work is distributed under the same
license.

The panel detector (Kumiko, AGPL) bundled with upstream is deliberately not
included.
