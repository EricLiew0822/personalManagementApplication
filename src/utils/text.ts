/** Escape text for safe insertion into generated HTML (PDF / print reports). */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "Siew Ling Tan" → "ST", "Ali" → "AL"; `fallback` when the name is empty. */
export function initialsFromName(name?: string | null, fallback = ""): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return fallback;
  const parts = trimmed.split(/\s+/);
  const letters =
    parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : trimmed.slice(0, 2);
  return letters.toUpperCase();
}
