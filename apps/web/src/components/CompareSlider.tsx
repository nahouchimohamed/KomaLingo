"use client";

import { useState } from "react";

type Props = {
  beforeSrc: string;
  afterSrc: string;
  alt: string;
};

export function CompareSlider({ beforeSrc, afterSrc, alt }: Props) {
  const [pct, setPct] = useState(50);
  return (
    <div className="relative overflow-hidden rounded-lg">
      <span className="pointer-events-none absolute left-2 top-2 z-10 rounded bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
        Original
      </span>
      <span className="pointer-events-none absolute right-2 top-2 z-10 rounded bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
        Translated
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={afterSrc} alt={`${alt} translated`} className="block w-full rounded-lg" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={beforeSrc}
        alt={`${alt} original`}
        className="pointer-events-none absolute inset-0 h-full w-full rounded-lg object-contain"
        style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}
        draggable={false}
      />
      <input
        aria-label="Compare original and translated"
        type="range"
        min={0}
        max={100}
        value={pct}
        onChange={(e) => setPct(Number(e.target.value))}
        className="absolute bottom-3 left-1/2 z-10 w-2/3 -translate-x-1/2"
      />
    </div>
  );
}
