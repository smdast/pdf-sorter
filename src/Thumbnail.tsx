import { useEffect, useRef, useState } from 'react';
import { AnnotationMode, type RenderTask } from 'pdfjs-dist';
import { FileText } from 'lucide-react';
import type { PdfPageRef } from './layout.ts';
import { preparePageCanvas, type Source } from './pdf.ts';

export function Thumbnail({ source, page, detail = 260 }: { source: Pick<Source, 'document'>; page: PdfPageRef; detail?: number }) {
  const { document } = source;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let disposed = false;
    let task: RenderTask | undefined;

    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      try {
        const pdfPage = await document.getPage(page.index + 1);
        if (disposed) return;
        const scale = detail * Math.min(window.devicePixelRatio, 2) / Math.max(page.width, page.height);
        const viewport = preparePageCanvas(pdfPage, page, scale, canvas);
        task = pdfPage.render({ canvas, viewport, intent: 'print', annotationMode: AnnotationMode.ENABLE });
        await task.promise;
      } catch {
        if (!disposed) setFailed(true);
      }
    }, { rootMargin: '240px' });
    observer.observe(canvas);

    return () => {
      disposed = true;
      observer.disconnect();
      task?.cancel();
    };
  }, [document, page, detail]);

  return (
    <>
      <canvas className="thumbnail" ref={canvasRef} aria-hidden="true" />
      {failed && <span className="thumb-error"><FileText size={18} /> 表示できません</span>}
    </>
  );
}
