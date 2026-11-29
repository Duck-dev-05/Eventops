import { useEffect, useRef, useState } from "react";

/** Renders a local .docx in the operator UI; no document content is uploaded. */
export function WordPreview({ file }: { file: Blob }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    container.replaceChildren();
    setLoading(true);
    setError(null);

    void import("docx-preview").then(({ renderAsync }) => renderAsync(file, container, container, {
      useBase64URL: true,
      renderAltChunks: false,
    })).then(() => {
      if (cancelled) return;
      for (const link of container.querySelectorAll<HTMLAnchorElement>("a[href]")) {
        const href = link.getAttribute("href") ?? "";
        if (!/^(https?:|mailto:)/i.test(href)) link.removeAttribute("href");
        else {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
      }
      setLoading(false);
    }).catch((reason: unknown) => {
      if (!cancelled) {
        setError(reason instanceof Error ? reason.message : "This Word document could not be opened.");
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      container.replaceChildren();
    };
  }, [file]);

  return (
    <div className="office-preview">
      {loading && <div className="media-preview__empty" role="status">Opening Word document…</div>}
      {error && <div className="media-preview__empty" role="alert">Could not preview this Word document: {error}</div>}
      <div ref={containerRef} className="word-preview__document" />
    </div>
  );
}
