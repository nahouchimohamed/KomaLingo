"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChapterStatus, PageRegions, PageStatus, RegionStatus } from "@/lib/api";
import {
  cancelChapter,
  downloadUrl,
  getPageRegions,
  partialDownloadUrl,
  reprocessPage,
  retryChapter,
  savePageImage,
  savePageRegions,
} from "@/lib/api";
import { PageCompare } from "@/components/PageCompare";
import { useSnapshotHistory } from "@/lib/editHistory";
import { ProgressRing } from "@/components/ProgressRing";
import { ZoomControls } from "@/components/ZoomControls";
import { Toast } from "@/components/Toast";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ScrollReader } from "@/components/ScrollReader";
import { RegionEditor } from "@/components/RegionEditor";
import { RegionOverlay } from "@/components/RegionOverlay";
import { PageImageEditor } from "@/components/PageImageEditor";
import { downloadText, regionsToCsv, regionsToTxt } from "@/lib/exportScript";
import { suggestedFontSize } from "@/lib/bbox";
import { SOURCE_LABELS, TARGET_LABELS, langLabel } from "@/lib/langs";

type Props = {
  job: ChapterStatus;
  onReset: () => void;
};

type CompareMode = "off" | "sideBySide" | "slider";

function modeLabel(mode: string): string {
  if (mode === "strip") return "Strip text";
  if (mode === "translate_only") return "Translate only";
  if (mode === "ocr_only") return "OCR only";
  if (mode === "typeset_from_json") return "Typeset from JSON";
  return "Full redraw";
}

function doneLabel(mode: string): string {
  if (mode === "strip") return "Text cleared — open to edit / paste text";
  if (mode === "translate_only" || mode === "ocr_only") return "Ready — click for text";
  return "Translated — click to view or edit";
}

function stageLabel(page: PageStatus, job: ChapterStatus): string {
  if (page.status === "done") return doneLabel(job.processing_mode);
  if (page.status === "failed") return page.error || "Failed";
  if (page.status === "processing") {
    const stage = page.stage || job.current_stage || "working";
    if (stage.startsWith("ocr")) return "Reading text (OCR)…";
    if (stage.startsWith("translate")) return "Translating…";
    if (stage.startsWith("inpaint")) {
      return job.processing_mode === "strip" ? "Erasing text…" : "Cleaning bubbles…";
    }
    if (stage.startsWith("typeset")) return "Drawing text…";
    return stage;
  }
  return "Queued";
}

export function JobProgress({ job, onReset }: Props) {
  const pct = Math.round(job.progress * 100);
  const [viewer, setViewer] = useState<{ src: string; title: string; pageIndex: number } | null>(null);
  const [regions, setRegions] = useState<RegionStatus[] | null>(null);
  const [regionsLoading, setRegionsLoading] = useState(false);
  const [compareMode, setCompareMode] = useState<CompareMode>("off");
  const regionHistory = useSnapshotHistory<RegionStatus[]>();
  const pageUndo = useRef<{ regions: RegionStatus[]; blob: Blob }[]>([]);
  const pageRedo = useRef<{ regions: RegionStatus[]; blob: Blob }[]>([]);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const zoomAnchorRef = useRef<{ clientX: number; clientY: number; fracX: number; fracY: number } | null>(null);
  const [scrollMode, setScrollMode] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [previewOverrides, setPreviewOverrides] = useState<Record<number, string>>({});
  const [activeRegion, setActiveRegion] = useState<number | null>(null);
  const [showRegionBoxes, setShowRegionBoxes] = useState(true);
  const [fontDraft, setFontDraft] = useState("");

  useEffect(() => {
    if (activeRegion == null || !regions?.[activeRegion]) return;
    const region = regions[activeRegion];
    setFontDraft(String(region.font_size || suggestedFontSize(region.bbox)));
    // Only refresh the field when the selected box changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRegion, viewer?.pageIndex]);
  const imageStageRef = useRef<HTMLDivElement | null>(null);
  const viewerDialogRef = useRef<HTMLDivElement | null>(null);
  const viewerImageRef = useRef<HTMLDivElement | null>(null);

  const hint = useMemo(() => {
    if (job.status === "completed") return "All pages ready.";
    if (job.status === "cancelled") return "Job cancelled.";
    if (job.completed_pages === 0 && job.status === "processing") {
      return "First page may take a bit while OCR models load.";
    }
    return "Pages unlock one-by-one. Use arrow keys in the viewer.";
  }, [job]);

  useEffect(() => {
    pageUndo.current = [];
    pageRedo.current = [];
    regionHistory.reset();
    const content = imageStageRef.current?.firstElementChild as HTMLElement | null;
    if (content) {
      content.style.marginLeft = "0px";
      content.style.marginTop = "0px";
    }
  }, [viewer?.pageIndex, job.job_id]);

  useEffect(() => {
    if (!viewer) {
      setRegions(null);
      setActiveRegion(null);
      setShowRegionBoxes(true);
      setCompareMode("off");
      return;
    }
    setActiveRegion(null);
    const page = job.pages[viewer.pageIndex];
    if (!page?.regions_url) {
      setRegions([]);
      return;
    }
    let cancelled = false;
    setRegionsLoading(true);
    getPageRegions(job.job_id, viewer.pageIndex)
      .then((payload: PageRegions) => {
        if (!cancelled) setRegions(payload.regions);
      })
      .catch(() => {
        if (!cancelled) setRegions([]);
      })
      .finally(() => {
        if (!cancelled) setRegionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewer?.pageIndex, job.job_id]);

  useEffect(() => {
    if (!viewer) {
      document.body.style.overflow = "";
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      viewerDialogRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      viewerImageRef.current?.scrollTo({ top: 0, left: 0 });
    });
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [viewer?.pageIndex]);

  useEffect(() => {
    const el = imageStageRef.current;
    if (!el || !viewer || editing) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const prev = zoomRef.current;
      const next = Math.min(4, Math.max(0.35, Math.round(prev * (e.deltaY < 0 ? 1.1 : 0.9) * 100) / 100));
      if (next === prev) return;
      const target = el.querySelector("img");
      const before = target?.getBoundingClientRect();
      const fracX = before && before.width > 0 ? (e.clientX - before.left) / before.width : 0.5;
      const fracY = before && before.height > 0 ? (e.clientY - before.top) / before.height : 0.5;
      zoomAnchorRef.current = { clientX: e.clientX, clientY: e.clientY, fracX, fracY };
      zoomRef.current = next;
      setZoom(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewer?.pageIndex, editing, compareMode]);

  useEffect(() => {
    const anchor = zoomAnchorRef.current;
    const el = imageStageRef.current;
    if (!anchor || !el) return;
    zoomAnchorRef.current = null;
    const after = el.querySelector("img")?.getBoundingClientRect();
    if (!after || after.width <= 0) return;
    const desiredLeft = anchor.clientX - anchor.fracX * after.width;
    const desiredTop = anchor.clientY - anchor.fracY * after.height;
    const wantL = el.scrollLeft + (after.left - desiredLeft);
    const wantT = el.scrollTop + (after.top - desiredTop);
    el.scrollLeft = wantL;
    el.scrollTop = wantT;
    const remainX = wantL - el.scrollLeft;
    const remainY = wantT - el.scrollTop;
    const content = el.firstElementChild as HTMLElement | null;
    if (!content || (Math.abs(remainX) < 0.5 && Math.abs(remainY) < 0.5)) return;
    const marginLeft = parseFloat(content.style.marginLeft || "0") || 0;
    const marginTop = parseFloat(content.style.marginTop || "0") || 0;
    content.style.marginLeft = `${marginLeft - remainX}px`;
    content.style.marginTop = `${marginTop - remainY}px`;
  }, [zoom]);

  const restorePage = useCallback(
    async (direction: "undo" | "redo") => {
      if (!viewer) return;
      const src = viewer.src;
      const currentRegions = regions ? structuredClone(regions) : [];
      const stack = direction === "undo" ? pageUndo : pageRedo;
      const other = direction === "undo" ? pageRedo : pageUndo;
      const snap = stack.current.pop();
      if (!snap) {
        if (regions) {
          const next = direction === "undo" ? regionHistory.undo(regions) : regionHistory.redo(regions);
          if (next) setRegions(next);
        }
        return;
      }
      try {
        const blob = await fetch(src, { cache: "no-store" }).then((r) => r.blob());
        other.current.push({ regions: currentRegions, blob });
        const result = await savePageImage(job.job_id, viewer.pageIndex, snap.blob);
        setRegions(snap.regions);
        setPreviewOverrides((prev) => ({ ...prev, [viewer.pageIndex]: result.preview_url }));
        setViewer({ ...viewer, src: result.preview_url });
      } catch (err) {
        stack.current.push(snap);
        setActionError(err instanceof Error ? err.message : "Undo failed");
      }
    },
    [viewer, regions, job.job_id, regionHistory],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!viewer || editing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inField = tag === "TEXTAREA" || tag === "INPUT";
      const meta = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") setViewer(null);

      if (meta && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
        e.preventDefault();
        const redoPage = e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey);
        void restorePage(redoPage ? "redo" : "undo");
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && activeRegion != null && regions?.length) {
        if (inField) return;
        e.preventDefault();
        regionHistory.push(structuredClone(regions));
        const next = regions.filter((_, i) => i !== activeRegion);
        setRegions(next);
        setActiveRegion(next.length ? Math.min(activeRegion, next.length - 1) : null);
        return;
      }
      if (e.key === "ArrowRight") {
        const next = Math.min(job.pages.length - 1, viewer.pageIndex + 1);
        const page = job.pages[next];
        const src = previewOverrides[next] || page.preview_url || page.original_url;
        if (src) setViewer({ src, title: page.filename, pageIndex: next });
      }
      if (e.key === "ArrowLeft") {
        const next = Math.max(0, viewer.pageIndex - 1);
        const page = job.pages[next];
        const src = previewOverrides[next] || page.preview_url || page.original_url;
        if (src) setViewer({ src, title: page.filename, pageIndex: next });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewer, job.pages, job.job_id, editing, activeRegion, regions, previewOverrides, restorePage]);

  return (
    <section className="soft-panel space-y-6 rounded-3xl p-5 sm:p-6">
      <div className="sticky top-3 z-20 flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-[var(--paper)]/90 p-3 backdrop-blur">
        <div>
          <div className="flex items-center gap-3">
            <ProgressRing value={pct} />
            <p className="text-xs uppercase tracking-[0.18em] text-black/45">Job · {modeLabel(job.processing_mode)}</p>
          </div>
          <h2 className="text-2xl font-bold" style={{ fontFamily: "var(--font-display), sans-serif" }}>
            {job.title}
          </h2>
          <p className="mt-1 text-sm text-black/55">
            {job.completed_pages}/{job.total_pages} pages · {langLabel(job.source_lang, SOURCE_LABELS)} → {langLabel(job.target_lang, TARGET_LABELS)} · {job.current_stage}
            {job.failed_pages ? ` · ${job.failed_pages} failed` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {job.status === "processing" && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await cancelChapter(job.job_id);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : "Cancel failed");
                }
              }}
              className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
            >
              Cancel
            </button>
          )}
          {(job.status === "failed" || job.status === "cancelled" || job.status === "completed") && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await retryChapter(job.job_id);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : "Retry failed");
                }
              }}
              className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
            >
              Retry
            </button>
          )}
          {job.completed_pages > 0 && (
            <>
              <a
                href={partialDownloadUrl(job.job_id, "zip")}
                className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
              >
                Partial ZIP
              </a>
              <a
                href={partialDownloadUrl(job.job_id, "cbz")}
                className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
              >
                Partial CBZ
              </a>
            </>
          )}
          {job.download_ready && (
            <>
              <a
                href={downloadUrl(job.job_id)}
                className="rounded-xl bg-[var(--ink)] px-4 py-2.5 text-sm font-semibold text-[var(--paper)]"
              >
                Download ZIP
              </a>
              <a
                href={partialDownloadUrl(job.job_id, "cbz")}
                className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
              >
                Download CBZ
              </a>
            </>
          )}
          <button
            type="button"
            onClick={() => setScrollMode((v) => !v)}
            className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
          >
            {scrollMode ? "Grid view" : "Scroll view"}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-2.5 text-sm font-medium"
          >
            New chapter
          </button>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-black/50">
          <span>{pct}% complete</span>
          <span>
            {job.completed_pages} of {job.total_pages}
          </span>
        </div>
        <div className="overflow-hidden rounded-full bg-black/10">
          <div
            className={`h-2.5 rounded-full bg-[var(--accent)] transition-[width] duration-500 ${
              job.status === "processing" ? "progress-pulse" : ""
            }`}
            style={{ width: `${Math.max(pct, job.status === "pending" ? 3 : pct)}%` }}
          />
        </div>
        <p className="mt-2 text-sm text-black/55">{hint}</p>
      </div>

      {(job.error || actionError) && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-3 text-sm text-[var(--accent)]">
          {actionError || job.error}
        </div>
      )}

      {scrollMode ? (
        <ScrollReader
          images={job.pages
            .filter((p) => previewOverrides[p.index] || p.preview_url || p.original_url)
            .map((p) => ({
              src: (previewOverrides[p.index] || p.preview_url || p.original_url)!,
              title: p.filename,
            }))}
        />
      ) : (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {job.pages.map((page) => {
          const imageSrc = previewOverrides[page.index] || page.preview_url || page.original_url;
          const canOpen = Boolean(imageSrc);
          return (
            <article
              key={page.index}
              className={`page-card overflow-hidden rounded-2xl border bg-white/60 shadow-[0_10px_30px_rgba(18,16,14,0.06)] ${
                page.status === "done"
                  ? "border-[var(--ok)]/50"
                  : page.status === "processing"
                    ? "border-[var(--accent)]/40"
                    : "border-[var(--line)]"
              }`}
            >
              <button
                type="button"
                disabled={!canOpen}
                onClick={() => {
                  if (!imageSrc) return;
                  setViewer({
                    src: imageSrc,
                    title: `${page.filename} · ${page.status}`,
                    pageIndex: page.index,
                  });
                }}
                className="relative block aspect-[3/4] w-full bg-[var(--paper-deep)] text-left"
              >
                {imageSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imageSrc}
                    alt={page.filename}
                    className={`h-full w-full object-cover transition ${page.status === "done" ? "" : "opacity-70"}`}
                  />
                ) : page.status === "pending" ? (
                  <div className="p-2"><PageSkeleton /></div>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs uppercase tracking-wider text-black/35">
                    {page.status}
                  </div>
                )}
                <span
                  className={`absolute left-2 top-2 rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-white ${
                    page.status === "done"
                      ? "bg-[var(--ok)]"
                      : page.status === "processing"
                        ? "bg-[var(--accent)]"
                        : "bg-black/45"
                  }`}
                >
                  {page.status}
                </span>
              </button>
              <div className="space-y-1 px-3 py-3">
                <p className="truncate font-mono text-sm font-medium">{page.filename}</p>
                <p className="text-xs text-black/50">{stageLabel(page, job)}</p>
                {page.status === "failed" && (
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--accent)]"
                    onClick={() => reprocessPage(job.job_id, page.index)}
                  >
                    Reprocess page
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      )}

      <Toast message={actionError} onClose={() => setActionError(null)} />

      {viewer && !editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setViewer(null)}
          role="presentation"
        >
          <div
            ref={viewerDialogRef}
            className="lightbox-shell grid max-h-[92vh] w-full max-w-5xl gap-4 overflow-auto rounded-2xl bg-[var(--paper)] p-3 shadow-2xl lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.9fr)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div ref={viewerImageRef} className="flex max-h-[80vh] min-h-0 flex-col overflow-hidden">
              <div className="sticky top-0 z-10 mb-2 flex flex-wrap items-center justify-between gap-3 bg-[var(--paper)] pb-2">
                <p className="truncate text-sm font-medium">{viewer.title}</p>
                <div className="flex flex-wrap gap-2">
                  {job.pages[viewer.pageIndex]?.original_url &&
                    (previewOverrides[viewer.pageIndex] || job.pages[viewer.pageIndex]?.preview_url) && (
                      <button
                        type="button"
                        className="rounded-lg border border-[var(--line)] px-2 py-1 text-xs"
                        onClick={() =>
                          setCompareMode((m) =>
                            m === "off" ? "sideBySide" : m === "sideBySide" ? "slider" : "off",
                          )
                        }
                      >
                        {compareMode === "off"
                          ? "Compare"
                          : compareMode === "sideBySide"
                            ? "Slider"
                            : "Single"}
                      </button>
                    )}
                  <ZoomControls zoom={zoom} onChange={setZoom} />
                  {regions && regions.length > 0 && compareMode === "off" && (
                    <button
                      type="button"
                      className="rounded-lg border border-[var(--line)] px-2 py-1 text-xs"
                      onClick={() => setShowRegionBoxes((v) => !v)}
                    >
                      {showRegionBoxes ? "Hide boxes" : "Show boxes"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg border border-[var(--line)] px-2 py-1 text-xs"
                    onClick={() => void restorePage("undo")}
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-[var(--line)] px-2 py-1 text-xs"
                    onClick={() => void restorePage("redo")}
                  >
                    Redo
                  </button>
                  {activeRegion != null && regions?.[activeRegion] && (
                    <label className="flex items-center gap-1 rounded-lg border border-[var(--line)] bg-white/80 px-2 py-1 text-xs">
                      Font
                      <input
                        type="text"
                        inputMode="numeric"
                        className="w-12 rounded border border-[var(--line)] bg-white px-1 py-0.5 text-center tabular-nums"
                        value={fontDraft}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, "");
                          setFontDraft(raw);
                          const value = Number(raw);
                          if (!raw || value < 8 || value > 96) return;
                          setRegions(
                            regions.map((region, i) =>
                              i === activeRegion ? { ...region, font_size: value } : region,
                            ),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                      />
                      px
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="rounded-lg border border-[var(--line)] bg-white/80 px-2 py-1 text-xs font-semibold"
                  >
                    Edit image
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewer(null)}
                    className="rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold text-[var(--paper)]"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div ref={imageStageRef} className="min-h-0 flex-1 overflow-auto">
              {compareMode !== "off" &&
              job.pages[viewer.pageIndex]?.original_url &&
              (previewOverrides[viewer.pageIndex] || job.pages[viewer.pageIndex]?.preview_url) ? (
                <PageCompare
                  mode={compareMode === "slider" ? "slider" : "sideBySide"}
                  beforeSrc={job.pages[viewer.pageIndex].original_url!}
                  afterSrc={
                    previewOverrides[viewer.pageIndex] || job.pages[viewer.pageIndex].preview_url!
                  }
                  alt={viewer.title}
                  zoom={zoom}
                />
              ) : regions && regions.length > 0 ? (
                <RegionOverlay
                  src={viewer.src}
                  regions={regions}
                  activeIndex={activeRegion}
                  zoom={zoom}
                  showBoxes={showRegionBoxes}
                  alt={viewer.title}
                  onSelect={setActiveRegion}
                  onDragStart={(snap) => regionHistory.push(structuredClone(snap))}
                  onChange={setRegions}
                />
              ) : (
                <div className="flex justify-center overflow-auto">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={viewer.src}
                    alt={viewer.title}
                    className="block rounded-lg"
                    style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: "none", height: "auto" }}
                  />
                </div>
              )}
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-[var(--line)] bg-white/70 p-3">
              <div className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--paper-deep)]/40 px-3 py-2 text-xs text-black/60">
                Use <span className="font-semibold text-black/80">Hide boxes</span> to view the page clean.
                Select a box to set its font size · Ctrl+Z / Ctrl+Y undo image saves and box moves ·{" "}
                <span className="font-semibold text-black/80">Edit image</span> for brush, pick color, and text.
              </div>
              {regionsLoading ? (
                <p className="text-sm text-black/50">Loading…</p>
              ) : regions && regions.length > 0 ? (
                <>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="rounded-lg border border-[var(--line)] px-2 py-1 text-xs"
                      onClick={() => downloadText(`${viewer.title}.txt`, regionsToTxt(regions))}
                    >
                      Export TXT
                    </button>
                    <button
                      type="button"
                      className="rounded-lg border border-[var(--line)] px-2 py-1 text-xs"
                      onClick={() => downloadText(`${viewer.title}.csv`, regionsToCsv(regions), "text/csv")}
                    >
                      Export CSV
                    </button>
                  </div>
                  <RegionEditor
                    regions={regions}
                    activeIndex={activeRegion}
                    onActiveIndexChange={setActiveRegion}
                    onChange={setRegions}
                    onHistoryPush={() => {
                      if (regions) regionHistory.push(structuredClone(regions));
                    }}
                    onSave={async (next, options) => {
                      try {
                        const blob = await fetch(viewer.src, { cache: "no-store" }).then((r) => r.blob());
                        pageUndo.current.push({ regions: structuredClone(regions), blob });
                        pageRedo.current = [];
                      } catch (err) {
                        setActionError(
                          err instanceof Error
                            ? `Could not snapshot page for undo: ${err.message}`
                            : "Could not snapshot page for undo",
                        );
                      }
                      const result = await savePageRegions(job.job_id, viewer.pageIndex, next, {
                        rebuildFromOriginal: options?.rebuildFromOriginal,
                      });
                      setRegions(next);
                      setPreviewOverrides((prev) => ({
                        ...prev,
                        [viewer.pageIndex]: result.preview_url,
                      }));
                      setViewer({ ...viewer, src: result.preview_url });
                      setCompareMode("off");
                    }}
                  />
                </>
              ) : (
                <p className="text-sm text-black/50">
                  {job.processing_mode === "strip"
                    ? "Text was cleared from this page. Open Edit image to paint cleanup and place new text."
                    : "No region sidecar for this page."}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {editing &&
        viewer &&
        createPortal(
        <PageImageEditor
          jobId={job.job_id}
          pageIndex={viewer.pageIndex}
          src={viewer.src}
          title={viewer.title}
          onClose={() => setEditing(false)}
          onSaved={(previewUrl) => {
            setPreviewOverrides((prev) => ({ ...prev, [viewer.pageIndex]: previewUrl }));
            setViewer({ ...viewer, src: previewUrl });
            setEditing(false);
            setCompareMode("off");
          }}
          onBeforeSave={async () => {
            try {
              const blob = await fetch(viewer.src, { cache: "no-store" }).then((r) => r.blob());
              pageUndo.current.push({
                regions: regions ? structuredClone(regions) : [],
                blob,
              });
              pageRedo.current = [];
            } catch {
              // ignore
            }
          }}
        />,
        document.body,
      )}
    </section>
  );
}
