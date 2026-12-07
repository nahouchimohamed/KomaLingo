"use client";

import { useEffect, useRef, useState } from "react";
import type { RegionStatus } from "@/lib/api";
import { clampBox } from "@/lib/bbox";

type Handle = "move" | "nw" | "ne" | "sw" | "se";

type Props = {
  src: string;
  regions: RegionStatus[];
  activeIndex: number | null;
  zoom?: number;
  alt?: string;
  onSelect?: (index: number) => void;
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
  alt = "",
  onSelect,
  onChange,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{
    index: number;
    handle: Handle;
    startX: number;
    startY: number;
    box: number[];
  } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setSize(null);
  }, [src]);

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
      const next = regions.map((region, i) => (i === index ? { ...region, bbox: nextBox } : region));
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
    const pt = clientToImage(wrapRef.current, e.clientX, e.clientY, size);
    drag.current = {
      index,
      handle,
      startX: pt.x,
      startY: pt.y,
      box: [...regions[index].bbox],
    };
  }

  return (
    <div className="flex justify-center overflow-auto">
      <div className="relative inline-block origin-top transition-transform" style={{ transform: `scale(${zoom})` }}>
        <div ref={wrapRef} className="relative inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            className="max-h-[80vh] w-auto max-w-full rounded-lg"
            onLoad={(e) => {
              const img = e.currentTarget;
              setSize({ w: img.naturalWidth, h: img.naturalHeight });
            }}
            draggable={false}
          />
          {size &&
            regions.map((region, index) => {
              const [x1, y1, x2, y2] = region.bbox;
              const left = (x1 / size.w) * 100;
              const top = (y1 / size.h) * 100;
              const width = (Math.max(1, x2 - x1) / size.w) * 100;
              const height = (Math.max(1, y2 - y1) / size.h) * 100;
              const active = activeIndex === index;
              return (
                <div
                  key={`box-${index}`}
                  role="button"
                  tabIndex={0}
                  title={region.translation || region.text || `Bubble ${index + 1}`}
                  onPointerDown={(e) => beginDrag(index, "move", e)}
                  className={`absolute cursor-move rounded-sm border ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)]/10"
                      : "border-[var(--ok)]/55 bg-transparent hover:bg-[var(--ok)]/08"
                  }`}
                  style={{
                    left: `${left}%`,
                    top: `${top}%`,
                    width: `${width}%`,
                    height: `${height}%`,
                  }}
                >
                  <span className="pointer-events-none absolute left-1 top-0.5 rounded bg-black/45 px-1 text-[9px] font-semibold text-white">
                    #{index + 1}
                  </span>
                  {active &&
                    (["nw", "ne", "sw", "se"] as Handle[]).map((handle) => (
                      <span
                        key={handle}
                        onPointerDown={(e) => beginDrag(index, handle, e)}
                        className={`absolute h-3 w-3 rounded-sm border border-white bg-[var(--accent)] ${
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
