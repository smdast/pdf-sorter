import { useMemo, useState, type CSSProperties } from 'react';
import { Button, Modal, Progress, SegmentedControl, Select } from 'glisse';
import { ChevronLeft, ChevronRight, Download, Eye, Printer } from 'lucide-react';
import { bookletFaces, fitPage, sizeKey, sizeLabel, twoUpFaces, type Binding, type PageRef } from './layout.ts';
import { exportPdf, type ExportMode, type Source } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';
import { PdfPreview } from './PdfPreview.tsx';

interface Props {
  pages: PageRef[];
  sources: ReadonlyMap<string, Source>;
  onClose: () => void;
  onSaved: (filename: string) => void;
}

const paperSizes = [
  { value: 'a4', label: 'A4横（297 × 210 mm）', width: 297, height: 210 },
  { value: 'a3', label: 'A3横（420 × 297 mm）', width: 420, height: 297 },
  { value: 'a5', label: 'A5横（210 × 148 mm）', width: 210, height: 148 },
];
const pointsPerMillimeter = 72 / 25.4;

function download(bytes: Uint8Array<ArrayBuffer>, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ExportModal({ pages, sources, onClose, onSaved }: Props) {
  const [mode, setMode] = useState<ExportMode['type']>('normal');
  const [binding, setBinding] = useState<Binding>('left');
  const [baseKey, setBaseKey] = useState(sizeKey(pages[0]));
  const [faceIndex, setFaceIndex] = useState(0);
  const [paperKey, setPaperKey] = useState('a4');
  const [completed, setCompleted] = useState(0);
  const [action, setAction] = useState<'save' | 'open' | null>(null);
  const [preview, setPreview] = useState<{ bytes: Uint8Array<ArrayBuffer>; filename: string } | null>(null);
  const [error, setError] = useState('');
  const sizes = useMemo(() => {
    const unique = new Map<string, PageRef>();
    for (const page of pages) {
      const key = sizeKey(page);
      if (!unique.has(key)) unique.set(key, page);
    }
    return unique;
  }, [pages]);
  const base = sizes.get(baseKey) ?? pages[0];
  const faces = useMemo(() => mode === 'two-up' ? twoUpFaces(pages) : bookletFaces(pages, binding), [pages, mode, binding]);
  const face = faces[faceIndex];
  const paper = paperSizes.find((size) => size.value === paperKey) ?? paperSizes[0];
  const sheetWidth = mode === 'two-up' ? paper.width * pointsPerMillimeter : 2 * base.width;
  const sheetHeight = mode === 'two-up' ? paper.height * pointsPerMillimeter : base.height;
  const slotWidth = sheetWidth / 2;
  const landscape = sheetWidth >= sheetHeight;
  const isBooklet = mode === 'booklet';
  const busy = action !== null;

  async function generate(target: 'save' | 'open') {
    setCompleted(0);
    setAction(target);
    setError('');
    const settings: ExportMode = mode === 'normal' ? { type: 'normal' } : mode === 'booklet'
      ? { type: 'booklet', binding, width: sheetWidth, height: sheetHeight }
      : { type: 'two-up', width: sheetWidth, height: sheetHeight };
    const filename = isBooklet ? '冊子印刷用.pdf' : mode === 'two-up' ? '2ページ配置.pdf' : '並べ替え済み.pdf';

    try {
      const bytes = await exportPdf(pages, sources, settings, setCompleted);
      if (target === 'open') setPreview({ bytes, filename });
      else {
        download(bytes, filename);
        onSaved(filename);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'PDFを書き出せませんでした。');
    } finally {
      setAction(null);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}
      dismissible={!busy}
      closeButton={!busy}
      title={preview ? preview.filename : 'PDFを書き出す'}
      className={preview ? 'pdf-preview-dialog' : 'export-dialog'}
      footer={preview ? (
        <>
          <Button onClick={() => setPreview(null)}>書き出し設定に戻る</Button>
          <Button variant="filled" icon={<Download />} onClick={() => {
            download(preview.bytes, preview.filename);
            onSaved(preview.filename);
          }}>PDFを保存</Button>
        </>
      ) : (
        <>
          <Button onClick={onClose} disabled={busy}>閉じる</Button>
          <Button icon={<Eye />} disabled={busy} loading={action === 'open'}
            onClick={() => void generate('open')}>ブラウザーで開く</Button>
          <Button variant="filled" icon={<Download />} disabled={busy} loading={action === 'save'}
            onClick={() => void generate('save')}>PDFを保存</Button>
        </>
      )}
    >
      {preview ? <PdfPreview bytes={preview.bytes} /> : <div className="export-form">
        <fieldset disabled={busy} className="export-fieldset">
        <SegmentedControl
          aria-label="出力形式"
          value={mode}
          onValueChange={(value) => { setMode(value as ExportMode['type']); setFaceIndex(0); setError(''); }}
          items={[
            { value: 'normal', label: '通常PDF' },
            { value: 'two-up', label: '2ページ配置' },
            { value: 'booklet', label: '冊子印刷用' },
          ]}
        />
        {mode !== 'normal' ? (
          <>
            {isBooklet ? <div className="export-options">
              <div className="option">
                <span id="binding-label">とじ方向</span>
                <SegmentedControl aria-labelledby="binding-label" value={binding}
                  onValueChange={(value) => setBinding(value as Binding)}
                  items={[{ value: 'left', label: '左とじ' }, { value: 'right', label: '右とじ' }]}
                />
              </div>
              <div className="option">
                <label htmlFor="booklet-base">基準ページの寸法</label>
                <Select id="booklet-base" value={baseKey} disabled={busy} onValueChange={setBaseKey}
                  items={[...sizes].map(([value, page]) => ({ value, label: sizeLabel(page.width, page.height) }))}
                />
              </div>
            </div> : <div className="option">
              <label htmlFor="two-up-paper">用紙サイズ</label>
              <Select id="two-up-paper" value={paperKey} disabled={busy} onValueChange={setPaperKey} items={paperSizes} />
            </div>}
            <div className="proof" aria-label="面付けプレビュー">
              <div className="proof-toolbar">
                {isBooklet
                  ? <span><strong>{Math.floor(faceIndex / 2) + 1}枚目</strong> / {faces.length / 2}枚 · {faceIndex % 2 ? '裏' : '表'}</span>
                  : <span><strong>{faceIndex + 1}枚目</strong> / {faces.length}枚</span>}
                <div className="proof-navigation">
                  <Button icon={<ChevronLeft />} size="sm" aria-label="前の面"
                    onClick={() => setFaceIndex(faceIndex - 1)} disabled={faceIndex === 0} />
                  <Button icon={<ChevronRight />} size="sm" aria-label="次の面"
                    onClick={() => setFaceIndex(faceIndex + 1)} disabled={faceIndex === faces.length - 1} />
                </div>
              </div>
              <div className="sheet-container" style={{
                '--proof-width': `min(100%, ${250 * sheetWidth / sheetHeight}px)`,
              } as CSSProperties}>
                <div className="sheet" style={{
                  aspectRatio: `${sheetWidth} / ${sheetHeight}`,
                }}>
                  {face.map((page, index) => {
                    const fit = page?.kind === 'pdf' && fitPage(page, slotWidth, sheetHeight);
                    return (
                      <div className="sheet-slot" key={index}>
                        {page?.kind === 'pdf' && fit ? (
                          <div className="sheet-page" style={{
                            width: `${100 * fit.width / slotWidth}%`,
                            height: `${100 * fit.height / sheetHeight}%`,
                          }}><Thumbnail key={page.id} source={sources.get(page.fileId)!} page={page} detail={460} /></div>
                        ) : <span className="blank-slot">白紙</span>}
                      </div>
                    );
                  })}
                </div>
                <div className="proof-labels">
                  {face.map((page, index) => (
                    <span key={index} title={page?.kind === 'pdf' ? sources.get(page.fileId)!.file.name : undefined}>
                      {page ? `${pages.indexOf(page) + 1} ページ目${page.kind === 'blank' ? '（白紙）' : ''}` : '白紙'}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {isBooklet && <p className="print-note"><Printer size={17} />
              <span>用紙 {sizeLabel(sheetWidth, sheetHeight)}。印刷設定で両面・{landscape ? '短辺' : '長辺'}とじを選び、1面ずつ印刷して中央で折ります。</span>
            </p>}
          </>
        ) : <p className="export-explanatory">{pages.length}ページを、画面に並んでいる順番で1つのPDFにまとめます。</p>}
        </fieldset>
        {busy && <div className="export-progress">
          <Progress value={completed} max={pages.length} aria-label="PDFの書き出し進捗" />
          <span>{completed === pages.length ? 'PDFを準備しています…' : `${completed} / ${pages.length} ページ`}</span>
        </div>}
        {error && <p className="export-error" role="alert">{error}</p>}
      </div>}
    </Modal>
  );
}
