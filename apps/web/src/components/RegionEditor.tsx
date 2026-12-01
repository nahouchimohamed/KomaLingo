"use client";

import { useEffect, useState } from "react";
import type { RegionStatus } from "@/lib/api";
import { dropTinyRegions, regionArea } from "@/lib/bbox";
import { confidenceColor, confidenceLabel } from "@/lib/confidence";

type Props = {
  regions: RegionStatus[];
  activeIndex?: number | null;
  onActiveIndexChange?: (index: number | null) => void;
  onChange?: (regions: RegionStatus[]) => void;
  onSave: (regions: RegionStatus[], options?: { rebuildFromOriginal?: boolean }) => Promise<void>;
};

export function RegionEditor({
  regions,
  activeIndex = null,
  onActiveIndexChange,
  onChange,
  onSave,
}: Props) {
  const [draft, setDraft] = useState(regions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(regions);
  }, [regions]);

  function update(next: RegionStatus[]) {
    setDraft(next);
    onChange?.(next);
  }

  async function save(rebuildFromOriginal: boolean) {
    setBusy(true);
    setError(null);
    try {
      await onSave(draft, { rebuildFromOriginal });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  function removeActive() {
    if (activeIndex == null || activeIndex < 0 || activeIndex >= draft.length) return;
    const next = draft.filter((_, i) => i !== activeIndex);
    update(next);
    onActiveIndexChange?.(next.length ? Math.min(activeIndex, next.length - 1) : null);
  }

  function removeTiny() {
    const next = dropTinyRegions(draft);
    update(next);
    if (activeIndex != null && activeIndex >= next.length) {
      onActiveIndexChange?.(next.length ? next.length - 1 : null);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-black/45">Edit translations</p>
      <p className="text-[11px] leading-relaxed text-black/50">
        Type English in each box, then Save onto current page. Drag/resize boxes to fit the bubble. Empty or Japanese-only
        lines are skipped so you do not get black tofu squares.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={activeIndex == null}
          onClick={removeActive}
          className="rounded-lg border border-[var(--line)] bg-white/80 px-2 py-1 text-xs disabled:opacity-40"
        >
          Remove selected box
        </button>
        <button
          type="button"
          onClick={removeTiny}
          className="rounded-lg border border-[var(--line)] bg-white/80 px-2 py-1 text-xs"
        >
          Remove tiny boxes
        </button>
      </div>
      <ul className="max-h-[46vh] space-y-2 overflow-auto">
        {draft.map((region, index) => {
          const active = activeIndex === index;
          const [x1, y1, x2, y2] = region.bbox;
          return (
            <li key={`${index}-${x1}-${y1}-${x2}-${y2}`}>
              <div
                className={`w-full rounded-lg p-2 text-left transition ${
                  active
                    ? "bg-[var(--accent)]/10 ring-2 ring-[var(--accent)]/50"
                    : "bg-[var(--paper-deep)]/60 hover:bg-[var(--paper-deep)]"
                }`}
              >
                <button type="button" className="flex w-full items-center justify-between gap-2" onClick={() => onActiveIndexChange?.(index)}>
                  <p className="text-xs text-black/45">
                    #{index + 1} · {region.text || "(bubble)"} · {Math.round(regionArea(region.bbox))}px
                  </p>
                  <span className={`text-[10px] font-semibold uppercase ${confidenceColor(region.confidence)}`}>
                    {confidenceLabel(region.confidence)}
                  </span>
                </button>
                <textarea
                  className="mt-1 w-full rounded-md border border-[var(--line)] bg-white/80 px-2 py-1 text-sm"
                  rows={2}
                  value={region.translation}
                  onFocus={() => onActiveIndexChange?.(index)}
                  onChange={(e) => {
                    const next = [...draft];
                    next[index] = { ...region, translation: e.target.value };
                    update(next);
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p className="text-xs text-[var(--accent)]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => save(false)}
          className="rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold text-[var(--paper)]"
        >
          {busy ? "Saving…" : "Save onto current page"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => save(true)}
          className="rounded-lg border border-[var(--line)] bg-white/80 px-3 py-1.5 text-xs font-medium"
        >
          Rebuild from original
        </button>
      </div>
    </div>
  );
}
