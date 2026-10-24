# Pipeline

KomaLingo runs page jobs through five modes: `full`, `strip`, `translate_only`,
`ocr_only`, and `typeset_from_json`. The web editor can move translation boxes
after a run; those AABB boxes are what typesetting uses.

## Providers

| Stage | Setting | Options |
| --- | --- | --- |
| Detect / OCR | `OCR_PROVIDER` | `paddle` (legacy), `mit` (DBNet + 48px OCR) |
| Translate | `TRANSLATE_PROVIDER` | `google`, `mymemory`, `gemini`, `libre`, or `mit:<backend>` |
| Inpaint | `INPAINT_PROVIDER` | `cv2`, `fill`, `lama`, `mit` / `mit:aot` / `mit:lama_large` |

MIT backends live under `apps/api/app/mit/` (GPL-3.0, see `NOTICE.md`). Model
weights download into `MIT_MODEL_DIR` (compose volume `mit_models`).

MIT translator backends: `original`, `deepl`, `groq`, `chatgpt`, `gemini`,
`deepseek`, `custom_openai`.

The API process stays torch-free at import time; the worker loads MIT lazily
and keeps models warm via RQ `SimpleWorker`.
