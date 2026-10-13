export function ProviderHint({ provider }: { provider?: string | null }) {
  const label = provider || "google";
  const mit = label.startsWith("mit");
  return (
    <span className="text-xs text-black/45">
      Translator: {label}
      {mit ? " · MIT backend" : ""}
    </span>
  );
}
