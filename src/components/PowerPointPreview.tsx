import { useEffect, useRef, useState } from "react";

type Presentation = import("@web-ppt/core").Presentation;
type RenderSlide = typeof import("@web-ppt/core").renderSlideToSvg;

/** Renders a local PowerPoint deck in the operator UI without uploading it. */
export function PowerPointPreview({ file }: { file: Blob }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [renderSlide, setRenderSlide] = useState<RenderSlide | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let parsed: Presentation | null = null;
    setPresentation(null);
    setRenderSlide(null);
    setSlideIndex(0);
    setError(null);
    void import("@web-ppt/core").then(async (api) => {
      const deck = await api.parse(file);
      if (cancelled) {
        deck.dispose?.();
        return;
      }
      parsed = deck;
      setPresentation(deck);
      setRenderSlide(() => api.renderSlideToSvg);
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "This presentation could not be opened.");
    });
    return () => {
      cancelled = true;
      parsed?.dispose?.();
    };
  }, [file]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        setSlideIndex((current) => Math.min(current + 1, (presentation?.slides.length ?? 1) - 1));
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setSlideIndex((current) => Math.max(0, current - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presentation]);

  const slide = presentation?.slides[slideIndex];
  const svg = presentation && slide && renderSlide
    ? renderSlide(presentation, slide, { idPrefix: `media-preview-${slideIndex}-` })
    : "";

  async function toggleFullscreen() {
    if (!stageRef.current) return;
    if (document.fullscreenElement === stageRef.current) await document.exitFullscreen();
    else await stageRef.current.requestFullscreen();
  }

  if (error) return <div className="media-preview__empty" role="alert">Could not preview this presentation: {error}</div>;
  if (!presentation || !renderSlide) return <div className="media-preview__empty" role="status">Opening presentation…</div>;
  if (!presentation.slides.length) return <div className="media-preview__empty">This presentation has no slides.</div>;

  return (
    <div className="pptx-preview">
      <div className="pptx-preview__toolbar">
        <button className="btn btn--secondary" type="button" disabled={slideIndex === 0} onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}>← Previous</button>
        <span>Slide {slideIndex + 1} of {presentation.slides.length}</span>
        <button className="btn btn--secondary" type="button" disabled={slideIndex === presentation.slides.length - 1} onClick={() => setSlideIndex((i) => Math.min(i + 1, presentation.slides.length - 1))}>Next →</button>
        <button className="btn btn--ghost" type="button" onClick={() => void toggleFullscreen().catch(() => undefined)}>Fullscreen</button>
      </div>
      <div
        ref={stageRef}
        className="pptx-preview__stage"
        style={{
          aspectRatio: `${presentation.width} / ${presentation.height}`,
          maxWidth: fullscreen ? "100vw" : `min(100%, ${(presentation.width / presentation.height) * 64}vh)`,
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
        aria-label={`Slide ${slideIndex + 1} of ${presentation.slides.length}`}
      />
      <p className="pptx-preview__hint">Use ← / → or Page Up / Page Down to change slides.</p>
    </div>
  );
}
