import { useEffect, useState } from "react";

type Workbook = import("@e965/xlsx").WorkBook;
type SpreadsheetApi = typeof import("@e965/xlsx");

const MAX_PREVIEW_ROWS = 200;
const MAX_PREVIEW_COLUMNS = 40;

function columnLabel(index: number) {
  let label = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    label = String.fromCharCode(65 + ((value - 1) % 26)) + label;
  }
  return label;
}

/** Displays a bounded, read-only worksheet preview from a local Excel file. */
export function SpreadsheetPreview({ file }: { file: Blob }) {
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const [api, setApi] = useState<SpreadsheetApi | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setWorkbook(null);
    setApi(null);
    setSheetName("");
    setError(null);
    void import("@e965/xlsx").then(async (xlsx) => {
      const parsed = xlsx.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      if (cancelled) return;
      setWorkbook(parsed);
      setApi(xlsx);
      setSheetName(parsed.SheetNames[0] ?? "");
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "This spreadsheet could not be opened.");
    });
    return () => { cancelled = true; };
  }, [file]);

  if (error) return <div className="media-preview__empty" role="alert">Could not preview this spreadsheet: {error}</div>;
  if (!workbook || !api) return <div className="media-preview__empty" role="status">Opening spreadsheet…</div>;
  if (!workbook.SheetNames.length) return <div className="media-preview__empty">This workbook has no worksheets.</div>;

  const sheet = workbook.Sheets[sheetName];
  const reference = sheet?.["!ref"];
  if (!sheet || !reference) return (
    <div className="spreadsheet-preview">
      <div className="spreadsheet-preview__tabs" role="tablist" aria-label="Worksheets">
        {workbook.SheetNames.map((name) => <button key={name} type="button" role="tab" aria-selected={sheetName === name} className={sheetName === name ? "spreadsheet-preview__tab spreadsheet-preview__tab--active" : "spreadsheet-preview__tab"} onClick={() => setSheetName(name)}>{name}</button>)}
      </div>
      <div className="media-preview__empty">This worksheet has no cell data.</div>
    </div>
  );

  const decoded = api.utils.decode_range(reference);
  const rowEnd = Math.min(decoded.e.r, decoded.s.r + MAX_PREVIEW_ROWS - 1);
  const columnEnd = Math.min(decoded.e.c, decoded.s.c + MAX_PREVIEW_COLUMNS - 1);
  const visibleRange = { s: decoded.s, e: { r: rowEnd, c: columnEnd } };
  const rows = api.utils.sheet_to_json(sheet, {
    header: 1,
    range: visibleRange,
    raw: false,
    defval: "",
    blankrows: true,
  }) as unknown[][];
  const columnCount = columnEnd - decoded.s.c + 1;
  const truncatedRows = decoded.e.r > rowEnd;
  const truncatedColumns = decoded.e.c > columnEnd;

  return (
    <div className="spreadsheet-preview">
      <div className="spreadsheet-preview__tabs" role="tablist" aria-label="Worksheets">
        {workbook.SheetNames.map((name) => <button key={name} type="button" role="tab" aria-selected={sheetName === name} className={sheetName === name ? "spreadsheet-preview__tab spreadsheet-preview__tab--active" : "spreadsheet-preview__tab"} onClick={() => setSheetName(name)}>{name}</button>)}
      </div>
      {(truncatedRows || truncatedColumns) && <p className="spreadsheet-preview__notice">Preview limited to the first {MAX_PREVIEW_ROWS} rows and {MAX_PREVIEW_COLUMNS} columns. Download the file to see the full worksheet.</p>}
      <div className="spreadsheet-preview__table-wrap">
        <table className="spreadsheet-preview__table">
          <thead><tr><th aria-label="Row number" />{Array.from({ length: columnCount }, (_, index) => <th key={index} scope="col">{columnLabel(decoded.s.c + index)}</th>)}</tr></thead>
          <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}><th scope="row">{decoded.s.r + rowIndex + 1}</th>{Array.from({ length: columnCount }, (_, columnIndex) => {
            const value = row[columnIndex];
            const text = value == null ? "" : typeof value === "string" || typeof value === "number" ? value : String(value);
            return <td key={columnIndex}>{text}</td>;
          })}</tr>)}</tbody>
        </table>
      </div>
      <p className="pptx-preview__hint">Read-only preview. Formulas are not recalculated.</p>
    </div>
  );
}
