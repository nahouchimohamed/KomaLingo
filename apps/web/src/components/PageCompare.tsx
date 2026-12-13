"use client";

import { CompareSlider } from "@/components/CompareSlider";

type Mode = "slider" | "sideBySide";

type Props = {
  mode: Mode;
  beforeSrc: string;
  afterSrc: string;
  alt: string;
  zoom?: number;
};

function ScaledImg({ src, alt, zoom }: { src: string; alt: string; zoom: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className="block max-h-[75vh] w-full rounded-lg object-contain origin-top"
      style={{ transform: `scale(${zoom})` }}
      draggable={false}
    />
  );
}

export function PageCompare({ mode, beforeSrc, afterSrc, alt, zoom = 1 }: Props) {
  if (mode === "slider") {
    return <CompareSlider beforeSrc={beforeSrc} afterSrc={afterSrc} alt={alt} />;
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <figure className="overflow-auto rounded-lg border border-[var(--line)] bg-white/50 p-2">
        <figcaption className="mb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-black/50">
          Original
        </figcaption>
        <ScaledImg src={beforeSrc} alt={`${alt} original`} zoom={zoom} />
      </figure>
      <figure className="overflow-auto rounded-lg border border-[var(--line)] bg-white/50 p-2">
        <figcaption className="mb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-black/50">
          Translated
        </figcaption>
        <ScaledImg src={afterSrc} alt={`${alt} translated`} zoom={zoom} />
      </figure>
    </div>
  );
}