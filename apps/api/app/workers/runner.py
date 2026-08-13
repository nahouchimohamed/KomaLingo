"""RQ worker entrypoint: python -m app.workers.runner"""

from __future__ import annotations

import logging
import os

from redis import Redis
from rq import SimpleWorker

from app.config import get_settings
from app.db import init_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


def _warm_models() -> None:
    """Load OCR / MIT weights at boot so the first page is not a multi-minute cold start."""
    settings = get_settings()
    if settings.mit_model_dir:
        os.environ.setdefault("MIT_MODEL_DIR", settings.mit_model_dir)

    if settings.ocr_provider.lower() == "mit":
        try:
            from app.mit.config import Detector, Ocr
            from app.mit import detection as mit_det
            from app.mit import ocr as mit_ocr
            import asyncio

            logger.info("Warming MIT detection + OCR...")
            asyncio.run(mit_det.prepare(Detector.default))
            asyncio.run(mit_ocr.prepare(Ocr.ocr48px, device=settings.mit_device))
            logger.info("MIT vision models ready")
        except Exception:
            logger.exception("MIT warm-up failed; first job may download models")
        return

    try:
        from app.pipeline.ocr import PaddleOcrProvider, get_ocr_provider

        provider = get_ocr_provider()
        if isinstance(provider, PaddleOcrProvider):
            logger.info("Warming OCR engines...")  # avoid first-job stall
            provider.warm(["ja", "ko"])
            logger.info("OCR engines ready")
    except Exception:
        logger.exception("OCR warm-up failed; first job may download models")


def main() -> None:
    init_db()
    _warm_models()
    settings = get_settings()
    redis_conn = Redis.from_url(settings.redis_url)
    # SimpleWorker keeps the process (and loaded torch models) alive between jobs.
    worker = SimpleWorker([settings.queue_name], connection=redis_conn)
    worker.work(with_scheduler=False)


if __name__ == "__main__":
    main()

# Vision engines stay warm for the life of the worker process.
