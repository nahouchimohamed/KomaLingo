"use client";

import { useEffect, useRef, useState } from "react";
import type { RegionStatus } from "@/lib/api";
import { clampBox, suggestedFontSize } from "@/lib/bbox";

type Handle = "move" | "nw" | "ne" | "sw" | "se";

type Props = {
  src: string;
  regions: RegionStatus[];
  activeIndex: number | null;
  zoom?: number;
  showBoxes?: boolean;
  alt?: string;
  onSelect?: (index: number) => void;
  onDragStart?: (regions: RegionStatus[]) => void;
  onChange?: (regions: RegionStatus[]) => void;
};

function clientToImage(
  wrap: HTMLElement,
  clientX: number,
  clientY: number,
  natural: { w: number; h: number },
) {
  const rect = wrap.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * natural.w;
  const y = ((clientY - rect.top) / rect.height) * natural.h;
  return { x, y };
}

export function RegionOverlay({
  src,
  regions,
  activeIndex,
  zoom = 1,
  showBoxes = true,
  alt = "",
  onSelect,
  onDragStart,
  onChange,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{
    index: number;
    handle: Handle;
    startX: number;
    startY: number;
    box: number[];
  } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [display, setDisplay] = useState<{ w: number; h: number } | null>(null);
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setSize(null);
    setDisplay(null);
    setFit(null);
  }, [src]);

  useEffect(() => {
    if (!size) return;
    const maxH = Math.min(window.innerHeight * 0.72, 980);
    const maxW = Math.min(window.innerWidth * 0.52, 760);
    const ratio = size.w / Math.max(1, size.h);
    let height = maxH;
    let width = height * ratio;
    if (width > maxW) {
      width = maxW;
      height = width / ratio;
    }
    setFit({ w: width, h: height });
  }, [size]);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const sync = () => setDisplay({ w: img.clientWidth, h: img.clientHeight });
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(img);
    return () => ro.disconnect();
  }, [src, size]);

  useEffect(() => {
    function onMove(e: PointerEvent) {
      if (!drag.current || !size || !wrapRef.current || !onChange) return;
      const { index, handle, startX, startY, box } = drag.current;
      const pt = clientToImage(wrapRef.current, e.clientX, e.clientY, size);
      const dx = pt.x - startX;
      const dy = pt.y - startY;
      let [x1, y1, x2, y2] = box;
      if (handle === "move") {
        const w = x2 - x1;
        const h = y2 - y1;
        x1 = box[0] + dx;
        y1 = box[1] + dy;
        x2 = x1 + w;
        y2 = y1 + h;
      } else {
        if (handle.includes("w")) x1 = box[0] + dx;
        if (handle.includes("e")) x2 = box[2] + dx;
        if (handle.includes("n")) y1 = box[1] + dy;
        if (handle.includes("s")) y2 = box[3] + dy;
      }
      const nextBox = clampBox([x1, y1, x2, y2], size.w, size.h);
      const next = regions.map((region, i) =>
        i === index ? { ...region, bbox: nextBox } : region,
      );
      onChange(next);
    }

    function onUp() {
      drag.current = null;
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [regions, size, onChange]);

  function beginDrag(index: number, handle: Handle, e: React.PointerEvent) {
    if (!size || !wrapRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(index);
    onDragStart?.(regions);
    const pt = clientToImage(wrapRef.current, e.clientX, e.clientY, size);
    drag.current = {
      index,
      handle,
      startX: pt.x,
      startY: pt.y,
      box: [...regions[index].bbox],
    };
  }

  const scale = size && display ? display.w / Math.max(1, size.w) : 1;

  return (
    <div className="inline-block">
      <div
        className="relative inline-block"
      >
        <div ref={wrapRef} className="relative inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            className="block rounded-lg"
            style={
              fit
                ? { width: fit.w * zoom, height: fit.h * zoom, maxWidth: "none", maxHeight: "none" }
                : { maxHeight: "72vh", width: "auto", maxWidth: "100%" }
            }
            onLoad={(e) => {
              const img = e.currentTarget;
              setSize({ w: img.naturalWidth, h: img.naturalHeight });
              setDisplay({ w: img.clientWidth, h: img.clientHeight });
            }}
            draggable={false}
          />
          {size &&
            showBoxes &&
            regions.map((region, index) => {
              const [x1, y1, x2, y2] = region.bbox;
              const left = (x1 / size.w) * 100;
              const top = (y1 / size.h) * 100;
              const width = (Math.max(1, x2 - x1) / size.w) * 100;
              const height = (Math.max(1, y2 - y1) / size.h) * 100;
              const active = activeIndex === index;
              const label = region.translation ?? "";
              const boxDispH = Math.max(1, (y2 - y1) * scale);
              const boxDispW = Math.max(1, (x2 - x1) * scale);
              const fitted = Math.max(6, Math.min(20, boxDispH * 0.36, boxDispW * 0.28));
              const chosen = region.font_size ? region.font_size * scale : fitted;
              const previewFont = Math.max(6, Math.min(chosen, boxDispH * 0.8));
              return (
                <div
                  key={`box-${index}`}
                  className={`absolute rounded-sm border ${
                    active
                      ? "border-[var(--accent)] bg-white/35"
                      : "border-[var(--ok)]/55 bg-white/20 hover:bg-white/30"
                  }`}
                  style={{
                    left: `${left}%`,
                    top: `${top}%`,
                    width: `${width}%`,
                    height: `${height}%`,
                  }}
                  onClick={() => onSelect?.(index)}
                >
                  <button
                    type="button"
                    title="Drag to move"
                    aria-label="Move box"
                    onPointerDown={(e) => beginDrag(index, "move", e)}
                    className="absolute left-1/2 top-0 z-20 h-2 w-2 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border border-white bg-[var(--accent)]"
                  />
                  <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/45 px-1 text-[9px] font-semibold text-white">
                    #{index + 1}
                  </span>
                  <textarea
                    value={label}
                    placeholder="Type English…"
                    onFocus={() => onSelect?.(index)}
                    onChange={(e) => {
                      if (!onChange) return;
                      const value = e.target.value;
                      onChange(
                        regions.map((item, i) =>
                          i === index ? { ...item, translation: value } : item,
                        ),
                      );
                    }}
                    spellCheck={false}
                    className="absolute inset-0 z-10 h-full w-full resize-none overflow-hidden bg-transparent px-0.5 text-center font-bold leading-tight text-[#141414] outline-none"
                    style={{
                      fontSize: `${previewFont}px`,
                      textShadow:
                        "1px 1px 0 #fff, -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff",
                    }}
                  />
                  {active &&
                    (["nw", "ne", "sw", "se"] as Handle[]).map((handle) => (
                      <span
                        key={handle}
                        onPointerDown={(e) => beginDrag(index, handle, e)}
                        className={`absolute z-20 h-3 w-3 rounded-sm border border-white bg-[var(--accent)] ${
                          handle === "nw"
                            ? "-left-1.5 -top-1.5 cursor-nwse-resize"
                            : handle === "ne"
                              ? "-right-1.5 -top-1.5 cursor-nesw-resize"
                              : handle === "sw"
                                ? "-bottom-1.5 -left-1.5 cursor-nesw-resize"
                                : "-bottom-1.5 -right-1.5 cursor-nwse-resize"
                        }`}
                      />
                    ))}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
