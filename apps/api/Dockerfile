# syntax=docker/dockerfile:1.6
FROM python:3.12-slim-bookworm AS pydensecrf-builder
RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ git python3-dev \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir Cython numpy \
 && pip install --no-cache-dir --no-binary=:all: \
    "git+https://github.com/lucasb-eyer/pydensecrf.git" \
 || pip install --no-cache-dir pydensecrf || true

FROM python:3.12-slim-bookworm

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    fonts-noto-core \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt requirements-ocr.txt requirements-mit.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && (pip install --no-cache-dir -r requirements-ocr.txt || echo "PaddleOCR install failed; stub OCR will be used") \
    && pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirements-mit.txt \
    && (pip install --no-cache-dir google-genai rich openai "deepl==1.22.0" groq tiktoken kornia || true)

# Optional densecrf wheel from builder (best-effort)
COPY --from=pydensecrf-builder /usr/local/lib/python3.12/site-packages /tmp/densecrf-site
RUN python -c "import shutil,sys,glob,os; src='/tmp/densecrf-site';\
  [shutil.copytree(os.path.join(src,p), os.path.join(sys.prefix,'lib','python3.12','site-packages',p), dirs_exist_ok=True) \
   for p in os.listdir(src) if p.startswith('pydensecrf')]" || true

COPY . .

# runtime storage + bundled fallback fonts for typesetting
RUN mkdir -p /app/data/uploads /app/data/results /app/fonts /app/models \
    && (cp /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf /app/fonts/NotoSans-Regular.ttf || true) \
    && (cp /usr/share/fonts/truetype/noto/NotoSans-Regular.ttf /app/fonts/NotoSans-Regular.ttf || true)

ENV PYTHONPATH=/app
ENV DATA_DIR=/app/data
ENV MIT_MODEL_DIR=/app/models
ENV HOME=/tmp

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
