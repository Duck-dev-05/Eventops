/** Convert display text to a portable filename segment while preserving Unicode letters. */
export function sanitizeFilenameSegment(value: string, fallback = "event"): string {
  const segment = Array.from(value.normalize("NFC").trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, ""))
    .slice(0, 100)
    .join("")
    .replace(/-+$/g, "");
  return segment || fallback;
}

/** Build a CSV document from rows. Values containing commas, quotes or line breaks are quoted. */
export function toCsv(headers: string[], rows: (string | number)[][]): string {
  const escape = (value: string | number) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
}

/** Download text as a file through a temporary object URL. */
export function downloadFile(filename: string, content: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
