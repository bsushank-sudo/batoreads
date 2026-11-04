// Client-side CSV export: builds a standards-ish CSV (RFC 4180 quoting, UTF-8
// BOM so Excel guesses the encoding right) entirely from data the page
// already holds — no extra API calls, nothing leaves the device.

/** Quote one cell when needed (quote/comma/newline), doubling inner quotes. */
export function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Turn rows into CSV text (CRLF line ends, BOM-prefixed at download time). */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return [headers, ...rows]
    .map(r => r.map(csvCell).join(","))
    .join("\r\n");
}

/** Trigger a browser download of `rows` as a CSV file. */
export function downloadCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const blob = new Blob([`\uFEFF${toCsv(headers, rows)}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Filesystem-safe chip value ("Slice of Life" -> "slice-of-life"). */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
