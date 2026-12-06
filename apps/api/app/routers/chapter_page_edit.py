from __future__ import annotations

import io
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ChapterJob
from app.services.storage import list_page_images, pack_result_zip

router = APIRouter(prefix="/api/chapters", tags=["chapters"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _to_rgb(image: Image.Image) -> Image.Image:
    if image.mode in {"RGBA", "LA"}:
        base = Image.new("RGB", image.size, (255, 255, 255))
        alpha = image.split()[-1]
        base.paste(image.convert("RGBA"), mask=alpha)
        return base
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def _save_matching_format(image: Image.Image, dest: Path) -> None:
    suffix = dest.suffix.lower()
    dest.parent.mkdir(parents=True, exist_ok=True)
    if suffix in {".jpg", ".jpeg"}:
        _to_rgb(image).save(dest, format="JPEG", quality=95, optimize=True)
    elif suffix == ".webp":
        _to_rgb(image).save(dest, format="WEBP", quality=95, method=4)
    elif image.mode == "RGBA":
        image.save(dest, format="PNG", optimize=True)
    else:
        image.convert("RGBA").save(dest, format="PNG", optimize=True)


@router.put("/{job_id}/pages/{page_index}/image")
async def save_page_image(
    job_id: str,
    page_index: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    """Overwrite a result page with a client-edited image (paint / text tools)."""
    job = db.get(ChapterJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    upload_pages = list_page_images(Path(job.upload_dir))
    if page_index < 0 or page_index >= len(upload_pages):
        raise HTTPException(status_code=404, detail="Page not found")

    page = upload_pages[page_index]
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image upload")
    if len(raw) > 40 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Edited image is too large")

    try:
        image = Image.open(io.BytesIO(raw))
        image.load()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid image file") from exc

    out = Path(job.result_dir) / page.name
    try:
        _save_matching_format(image, out)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to save page: {exc}") from exc

    job.updated_at = _utcnow()
    if job.completed_pages < page_index + 1 and job.status.value in {"completed", "processing"}:
        # Keep completed count coherent if someone saved a page early.
        job.completed_pages = max(job.completed_pages, page_index + 1)
    db.add(job)
    db.commit()

    if job.result_zip:
        pack_result_zip(Path(job.result_dir), Path(job.result_zip))

    bust = int(job.updated_at.timestamp()) if job.updated_at else 0
    return {
        "job_id": job_id,
        "page_index": page_index,
        "saved": True,
        "preview_url": f"/api/chapters/{job_id}/pages/{page_index}?t={bust}",
    }
