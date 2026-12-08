import { useEffect, useState } from 'react';
import { Button } from 'glisse';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PdfPageRef } from './layout.ts';
import { openPdfDocument } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';

export function PdfPreview({ bytes }: { bytes: Uint8Array<ArrayBuffer> }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState<PdfPageRef | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    // PDF.js takes ownership of its input. Keep the exported bytes available for saving.
    const task = openPdfDocument(bytes.slice().buffer);
    task.promise.then((pdf) => {
      if (active) setDocument(pdf);
    }).catch(() => {
      if (active) setError('書き出したPDFを表示できませんでした。');
    });
    return () => {
      active = false;
      void task.destroy().catch(() => {});
    };
  }, [bytes]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    document.getPage(index + 1).then((pdfPage) => {
      const { width, height } = pdfPage.getViewport({ scale: 1 });
      if (active) setPage({ id: String(index), kind: 'pdf', fileId: 'preview', index, width, height });
    }).catch(() => {
      if (active) setError('このページを表示できませんでした。');
    });
    return () => { active = false; };
  }, [document, index]);

  return (
    <div className="output-preview">
      {document && <div className="proof-toolbar">
        <span aria-live="polite"><strong>{index + 1}</strong> / {document.numPages} ページ</span>
        <div className="proof-navigation">
          <Button icon={<ChevronLeft />} size="sm" aria-label="前のページ"
            onClick={() => { setError(''); setIndex(index - 1); }} disabled={index === 0} />
          <Button icon={<ChevronRight />} size="sm" aria-label="次のページ"
            onClick={() => { setError(''); setIndex(index + 1); }} disabled={index === document.numPages - 1} />
        </div>
      </div>}
      {error ? <p className="export-error" role="alert">{error}</p>
        : document && page?.index === index ? (
          <div className="output-preview-paper" style={{
            aspectRatio: `${page.width} / ${page.height}`,
            width: `min(100%, ${620 * page.width / page.height}px)`,
          }}><Thumbnail key={page.id} source={{ document }} page={page} detail={1100} /></div>
        ) : <p className="export-explanatory" role="status">PDFを表示しています…</p>}
    </div>
  );
}
