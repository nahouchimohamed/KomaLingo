"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { savePageImage } from "@/lib/api";

type Tool = "brush" | "cover" | "eraser" | "eyedropper" | "select" | "text";

type Props = {
  jobId: string;
  pageIndex: number;
  src: string;
  title: string;
  onClose: () => void;
  onSaved: (previewUrl: string) => void;
};

type TextLayer = {
  id: string;
  x: number;
  y: number;
  value: string;
  fontSize: number;
  fill: string;
  stroke: string;
};

type Selection = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

type FloatingCut = {
  x: number;
  y: number;
  w: number;
  h: number;
  image: ImageData;
};

const MAX_HISTORY = 30;

function canvasPoint(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) * canvas.width) / rect.width,
    y: ((clientY - rect.top) * canvas.height) / rect.height,
  };
}

function normRect(sel: Selection): { x: number; y: number; w: number; h: number } {
  const x = Math.min(sel.x1, sel.x2);
  const y = Math.min(sel.y1, sel.y2);
  const w = Math.abs(sel.x2 - sel.x1);
  const h = Math.abs(sel.y2 - sel.y1);
  return { x, y, w, h };
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fill: string,
  stroke: string,
) {
  const lines = text.split("\n").filter((line, i, arr) => line.length > 0 || i < arr.length - 1);
  if (!lines.length) return;
  ctx.save();
  ctx.font = `700 ${fontSize}px "Trebuchet MS", "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, Math.round(fontSize * 0.14));
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fill;
  const lineHeight = fontSize * 1.2;
  const startY = y - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => {
    const ly = startY + i * lineHeight;
    ctx.strokeText(line, x, ly);
    ctx.fillText(line, x, ly);
  });
  ctx.restore();
}

function hitText(layer: TextLayer, x: number, y: number): boolean {
  const lines = layer.value.split("\n");
  const lineHeight = layer.fontSize * 1.2;
  const width = Math.max(40, ...lines.map((l) => l.length * layer.fontSize * 0.55), layer.fontSize * 4);
  const height = Math.max(lineHeight, lines.length * lineHeight);
  return (
    x >= layer.x - width / 2 &&
    x <= layer.x + width / 2 &&
    y >= layer.y - height / 2 &&
    y <= layer.y + height / 2
  );
}

export function PageImageEditor({ jobId, pageIndex, src, title, onClose, onSaved }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const undoStack = useRef<ImageData[]>([]);
  const redoStack = useRef<ImageData[]>([]);
  const selectStart = useRef<{ x: number; y: number } | null>(null);
  const dragText = useRef<{ id: string; ox: number; oy: number } | null>(null);
  const dragCut = useRef<{ ox: number; oy: number } | null>(null);
  const clipboard = useRef<ImageData | null>(null);

  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState<Tool>("cover");
  const [color, setColor] = useState("#ffffff");
  const [brushSize, setBrushSize] = useState(28);
  const [fontSize, setFontSize] = useState(28);
  const [textColor, setTextColor] = useState("#111111");
  const [textStroke, setTextStroke] = useState("#ffffff");
  const [texts, setTexts] = useState<TextLayer[]>([]);
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [floating, setFloating] = useState<FloatingCut | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [displayScale, setDisplayScale] = useState(1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const syncOverlaySize = useCallback(() => {
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!canvas || !overlay) return;
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    overlay.style.width = `${canvas.clientWidth}px`;
    overlay.style.height = `${canvas.clientHeight}px`;
    setDisplayScale(canvas.clientWidth / Math.max(1, canvas.width));
  }, []);

  const pushHistory = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    undoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.current.length > MAX_HISTORY) undoStack.current.shift();
    redoStack.current = [];
    setCanUndo(true);
    setCanRedo(false);
  }, []);

  const undo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    ctx.putImageData(prev, 0, 0);
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(true);
    setDirty(true);
  }, []);

  const redo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    ctx.putImageData(next, 0, 0);
    setCanUndo(true);
    setCanRedo(redoStack.current.length > 0);
    setDirty(true);
  }, []);

  const paintOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!canvas || !overlay) return;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    for (const layer of texts) {
      drawOutlinedText(ctx, layer.value || " ", layer.x, layer.y, layer.fontSize, layer.fill, layer.stroke);
      if (layer.id === activeTextId) {
        const lines = (layer.value || " ").split("\n");
        const lineHeight = layer.fontSize * 1.2;
        const width = Math.max(40, ...lines.map((l) => l.length * layer.fontSize * 0.55), layer.fontSize * 4);
        const height = Math.max(lineHeight, lines.length * lineHeight);
        ctx.save();
        ctx.strokeStyle = "rgba(196,60,40,0.9)";
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(layer.x - width / 2, layer.y - height / 2, width, height);
        ctx.restore();
      }
    }

    if (selection) {
      const { x, y, w, h } = normRect(selection);
      ctx.save();
      ctx.strokeStyle = "rgba(40,120,255,0.95)";
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = "rgba(40,120,255,0.12)";
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }

    if (floating) {
      const tmp = document.createElement("canvas");
      tmp.width = floating.w;
      tmp.height = floating.h;
      tmp.getContext("2d")!.putImageData(floating.image, 0, 0);
      ctx.drawImage(tmp, floating.x, floating.y);
      ctx.save();
      ctx.strokeStyle = "rgba(40,120,255,0.95)";
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(floating.x, floating.y, floating.w, floating.h);
      ctx.restore();
    }
  }, [texts, activeTextId, selection, floating]);

  useEffect(() => {
    paintOverlay();
  }, [paintOverlay, displayScale]);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      undoStack.current = [];
      redoStack.current = [];
      setCanUndo(false);
      setCanRedo(false);
      setReady(true);
      setDirty(false);
      requestAnimationFrame(syncOverlaySize);
    };
    img.onerror = () => {
      if (!cancelled) setError("Could not load page image for editing.");
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, syncOverlaySize]);

  useEffect(() => {
    function onResize() {
      syncOverlaySize();
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncOverlaySize]);

  const flattenTexts = useCallback(() => {
    if (!texts.length) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    pushHistory();
    for (const layer of texts) {
      if (!layer.value.trim()) continue;
      drawOutlinedText(ctx, layer.value.trim(), layer.x, layer.y, layer.fontSize, layer.fill, layer.stroke);
    }
    setTexts([]);
    setActiveTextId(null);
    setDirty(true);
  }, [texts, pushHistory]);

  const cutSelection = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selection) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y, w, h } = normRect(selection);
    if (w < 2 || h < 2) return;
    pushHistory();
    const image = ctx.getImageData(Math.floor(x), Math.floor(y), Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)));
    clipboard.current = image;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, w, h);
    setFloating({ x, y, w: image.width, h: image.height, image });
    setSelection(null);
    setDirty(true);
  }, [selection, pushHistory]);

  const copySelection = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selection) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y, w, h } = normRect(selection);
    if (w < 2 || h < 2) return;
    clipboard.current = ctx.getImageData(Math.floor(x), Math.floor(y), Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)));
  }, [selection]);

  const pasteClipboard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !clipboard.current) return;
    const image = clipboard.current;
    setFloating({
      x: Math.max(0, canvas.width / 2 - image.width / 2),
      y: Math.max(0, canvas.height / 2 - image.height / 2),
      w: image.width,
      h: image.height,
      image,
    });
    setTool("select");
    setDirty(true);
  }, []);

  const dropFloating = useCallback(() => {
    if (!floating) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    pushHistory();
    const tmp = document.createElement("canvas");
    tmp.width = floating.w;
    tmp.height = floating.h;
    tmp.getContext("2d")!.putImageData(floating.image, 0, 0);
    ctx.drawImage(tmp, floating.x, floating.y);
    setFloating(null);
    setDirty(true);
  }, [floating, pushHistory]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const meta = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        if (floating) {
          setFloating(null);
          return;
        }
        if (selection) {
          setSelection(null);
          return;
        }
        if (activeTextId) {
          setActiveTextId(null);
          return;
        }
        onClose();
        return;
      }
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (meta && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (meta && e.key.toLowerCase() === "x") {
        e.preventDefault();
        cutSelection();
        return;
      }
      if (meta && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copySelection();
        return;
      }
      if (meta && e.key.toLowerCase() === "v") {
        e.preventDefault();
        pasteClipboard();
        return;
      }
      if (e.key === "Enter" && floating) {
        e.preventDefault();
        dropFloating();
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selection && !activeTextId) {
        e.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const { x, y, w, h } = normRect(selection);
        pushHistory();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x, y, w, h);
        setSelection(null);
        setDirty(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    onClose,
    undo,
    redo,
    cutSelection,
    copySelection,
    pasteClipboard,
    dropFloating,
    floating,
    selection,
    activeTextId,
    pushHistory,
  ]);

  function paintSegment(x0: number, y0: number, x1: number, y1: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = brushSize;
    if (tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = tool === "cover" ? "#ffffff" : color;
    }
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
  }

  function sampleColor(x: number, y: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pixel = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    const hex =
      "#" +
      [pixel[0], pixel[1], pixel[2]].map((v) => v.toString(16).padStart(2, "0")).join("");
    setColor(hex);
    setTool("brush");
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!ready || saving) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pt = canvasPoint(canvas, e.clientX, e.clientY);

    if (floating) {
      if (
        pt.x >= floating.x &&
        pt.x <= floating.x + floating.w &&
        pt.y >= floating.y &&
        pt.y <= floating.y + floating.h
      ) {
        dragCut.current = { ox: pt.x - floating.x, oy: pt.y - floating.y };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      dropFloating();
    }

    if (tool === "eyedropper") {
      sampleColor(pt.x, pt.y);
      return;
    }

    if (tool === "text" || texts.length) {
      const hit = [...texts].reverse().find((layer) => hitText(layer, pt.x, pt.y));
      if (hit) {
        setActiveTextId(hit.id);
        dragText.current = { id: hit.id, ox: pt.x - hit.x, oy: pt.y - hit.y };
        canvas.setPointerCapture(e.pointerId);
        setDirty(true);
        return;
      }
    }

    if (tool === "text") {
      const id = `t-${Date.now()}`;
      const layer: TextLayer = {
        id,
        x: pt.x,
        y: pt.y,
        value: "",
        fontSize,
        fill: textColor,
        stroke: textStroke,
      };
      setTexts((prev) => [...prev, layer]);
      setActiveTextId(id);
      setDirty(true);
      return;
    }

    if (tool === "select") {
      selectStart.current = pt;
      setSelection({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    pushHistory();
    drawing.current = true;
    lastPoint.current = pt;
    paintSegment(pt.x, pt.y, pt.x + 0.01, pt.y + 0.01);
    setDirty(true);
    canvas.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pt = canvasPoint(canvas, e.clientX, e.clientY);

    if (dragCut.current && floating) {
      setFloating({
        ...floating,
        x: pt.x - dragCut.current.ox,
        y: pt.y - dragCut.current.oy,
      });
      return;
    }

    if (dragText.current) {
      const { id, ox, oy } = dragText.current;
      setTexts((prev) => prev.map((layer) => (layer.id === id ? { ...layer, x: pt.x - ox, y: pt.y - oy } : layer)));
      return;
    }

    if (selectStart.current && tool === "select") {
      setSelection({
        x1: selectStart.current.x,
        y1: selectStart.current.y,
        x2: pt.x,
        y2: pt.y,
      });
      return;
    }

    if (!drawing.current || !lastPoint.current) return;
    paintSegment(lastPoint.current.x, lastPoint.current.y, pt.x, pt.y);
    lastPoint.current = pt;
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    drawing.current = false;
    lastPoint.current = null;
    selectStart.current = null;
    dragText.current = null;
    dragCut.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  async function handleSave() {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Bake floating cut + text layers synchronously so Save never drops them.
    if (floating) {
      pushHistory();
      const tmp = document.createElement("canvas");
      tmp.width = floating.w;
      tmp.height = floating.h;
      tmp.getContext("2d")!.putImageData(floating.image, 0, 0);
      ctx.drawImage(tmp, floating.x, floating.y);
      setFloating(null);
    }
    if (texts.length) {
      pushHistory();
      for (const layer of texts) {
        if (!layer.value.trim()) continue;
        drawOutlinedText(ctx, layer.value.trim(), layer.x, layer.y, layer.fontSize, layer.fill, layer.stroke);
      }
      setTexts([]);
      setActiveTextId(null);
    }

    setSaving(true);
    setError(null);
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
      if (!blob) throw new Error("Could not export canvas");
      const result = await savePageImage(jobId, pageIndex, blob, `page-${pageIndex}.png`);
      setDirty(false);
      onSaved(result.preview_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const activeText = texts.find((t) => t.id === activeTextId) || null;
  const toolBtn = (id: Tool, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setTool(id)}
      className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
        tool === id
          ? "bg-[var(--ink)] text-[var(--paper)]"
          : "border border-[var(--line)] bg-white/70 text-black/70 hover:bg-white"
      }`}
    >
      {label}
    </button>
  );

  const chromeBtn =
    "rounded-xl border border-[var(--line)] bg-white/70 px-3 py-1.5 text-xs font-medium text-[var(--ink)] disabled:opacity-35";

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col text-[var(--ink)]"
      style={{
        background:
          "radial-gradient(circle at 12% 8%, rgba(196, 60, 40, 0.12), transparent 32%), radial-gradient(circle at 88% 0%, rgba(28, 24, 20, 0.08), transparent 28%), linear-gradient(180deg, #f7f1e8 0%, var(--paper) 45%, #efe4d4 100%)",
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--paper)]/90 px-4 py-3 backdrop-blur">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.18em] text-black/45">Online page editor</p>
          <h2 className="truncate text-lg font-semibold" style={{ fontFamily: "var(--font-display), sans-serif" }}>
            {title}
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!canUndo} onClick={undo} className={chromeBtn} title="Ctrl+Z">
            Undo
          </button>
          <button type="button" disabled={!canRedo} onClick={redo} className={chromeBtn} title="Ctrl+Y">
            Redo
          </button>
          <button type="button" onClick={onClose} className={chromeBtn}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!ready || saving || (!dirty && !texts.length && !floating)}
            onClick={handleSave}
            className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save page"}
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--paper-deep)]/35 px-4 py-2">
        {toolBtn("cover", "White")}
        {toolBtn("brush", "Brush")}
        {toolBtn("eraser", "Erase")}
        {toolBtn("select", "Select/Cut")}
        {toolBtn("eyedropper", "Sample")}
        {toolBtn("text", "Text")}
        <label className="ml-2 flex items-center gap-2 text-xs text-black/55">
          Size
          <input
            type="range"
            min={4}
            max={120}
            value={tool === "text" ? fontSize : brushSize}
            onChange={(e) => {
              const value = Number(e.target.value);
              if (tool === "text") {
                setFontSize(value);
                if (activeTextId) {
                  setTexts((prev) => prev.map((t) => (t.id === activeTextId ? { ...t, fontSize: value } : t)));
                }
              } else setBrushSize(value);
            }}
            className="w-28"
          />
        </label>
        {(tool === "brush" || tool === "cover") && (
          <label className="flex items-center gap-2 text-xs text-black/55">
            Color
            <input
              type="color"
              value={tool === "cover" ? "#ffffff" : color}
              onChange={(e) => {
                setColor(e.target.value);
                if (tool === "cover") setTool("brush");
              }}
            />
          </label>
        )}
        {(tool === "text" || activeText) && (
          <>
            <label className="flex items-center gap-2 text-xs text-black/55">
              Fill
              <input
                type="color"
                value={activeText?.fill || textColor}
                onChange={(e) => {
                  setTextColor(e.target.value);
                  if (activeTextId) {
                    setTexts((prev) => prev.map((t) => (t.id === activeTextId ? { ...t, fill: e.target.value } : t)));
                  }
                }}
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-black/55">
              Outline
              <input
                type="color"
                value={activeText?.stroke || textStroke}
                onChange={(e) => {
                  setTextStroke(e.target.value);
                  if (activeTextId) {
                    setTexts((prev) => prev.map((t) => (t.id === activeTextId ? { ...t, stroke: e.target.value } : t)));
                  }
                }}
              />
            </label>
            <button type="button" onClick={flattenTexts} className={chromeBtn}>
              Bake text
            </button>
          </>
        )}
        {selection && (
          <>
            <button type="button" onClick={cutSelection} className={chromeBtn}>
              Cut
            </button>
            <button type="button" onClick={copySelection} className={chromeBtn}>
              Copy
            </button>
          </>
        )}
        {floating && (
          <button type="button" onClick={dropFloating} className={chromeBtn}>
            Place cut
          </button>
        )}
        <button type="button" onClick={pasteClipboard} className={chromeBtn}>
          Paste
        </button>
      </div>

      <p className="px-4 py-2 text-xs text-black/50">
        Ctrl+Z / Ctrl+Y undo redo · Select then Ctrl+X cut, drag to move, Enter to place · Text stays movable until Bake/Save
      </p>

      {error && (
        <div className="mx-4 mb-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[var(--accent)]">
          {error}
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-auto p-4">
        <div className="flex min-h-full items-center justify-center">
          <div className="rounded-2xl border border-[var(--line)] bg-white/60 p-3 shadow-[0_18px_50px_rgba(18,16,14,0.12)]">
            <div className="relative inline-block max-w-full">
              <canvas
                ref={canvasRef}
                className={`block max-h-[calc(100vh-12rem)] max-w-full touch-none rounded-lg ${
                  tool === "text" ? "cursor-text" : "cursor-crosshair"
                } ${ready ? "" : "opacity-40"}`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={onPointerUp}
              />
              <canvas ref={overlayRef} className="pointer-events-none absolute left-0 top-0" />
              {activeText && (
                <textarea
                  autoFocus
                  value={activeText.value}
                  onChange={(e) => {
                    const value = e.target.value;
                    setTexts((prev) => prev.map((t) => (t.id === activeText.id ? { ...t, value } : t)));
                    setDirty(true);
                  }}
                  spellCheck={false}
                  className="absolute z-10 -translate-x-1/2 -translate-y-1/2 resize-none overflow-hidden bg-transparent text-center font-bold outline-none"
                  style={{
                    left: activeText.x * displayScale,
                    top: activeText.y * displayScale,
                    width: Math.max(140, activeText.fontSize * displayScale * 8),
                    minHeight: activeText.fontSize * displayScale * 1.4,
                    fontSize: Math.max(10, activeText.fontSize * displayScale),
                    lineHeight: 1.2,
                    color: "transparent",
                    caretColor: activeText.fill,
                    border: "1px dashed rgba(196, 60, 40, 0.45)",
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
