"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      <h1
        className="text-2xl font-bold text-[var(--ink)]"
        style={{ fontFamily: "var(--font-display), sans-serif" }}
      >
        Something went wrong
      </h1>
      <p className="text-sm text-black/60">{error.message || "An unexpected error occurred."}</p>
      <button
        type="button"
        onClick={() => reset()}
        className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white"
      >
        Try again
      </button>
    </main>
  );
}