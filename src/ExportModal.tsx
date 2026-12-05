import { useMemo, useState, type CSSProperties } from 'react';
import { Button, Modal, Progress, SegmentedControl, Select } from 'glisse';
import { ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import { bookletFaces, fitPage, sizeKey, sizeLabel, type Binding, type PageRef } from './layout.ts';
import { exportPdf, type ExportMode, type Source } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';

interface Props {
  pages: PageRef[];
  sources: ReadonlyMap<string, Source>;
  onClose: () => void;
  onSaved: (filename: string) => void;
}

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
  const [mode, setMode] = useState('normal');
  const [binding, setBinding] = useState<Binding>('left');
  const [baseKey, setBaseKey] = useState(sizeKey(pages[0]));
  const [faceIndex, setFaceIndex] = useState(0);
  const [completed, setCompleted] = useState<number | null>(null);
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
  const faces = useMemo(() => bookletFaces(pages, binding), [pages, binding]);
  const face = faces[faceIndex];
  const landscape = 2 * base.width >= base.height;
  const isBooklet = mode === 'booklet';
  const busy = completed !== null;

  async function save() {
    setCompleted(0);
    setError('');
    const settings: ExportMode = isBooklet
      ? { type: 'booklet', binding, width: base.width, height: base.height }
      : { type: 'normal' };
    const filename = isBooklet ? '冊子印刷用.pdf' : '並べ替え済み.pdf';

    try {
      const bytes = await exportPdf(pages, sources, settings, setCompleted);
      download(bytes, filename);
      onSaved(filename);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'PDFを書き出せませんでした。');
      setCompleted(null);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}
      dismissible={!busy}
      closeButton={!busy}
      title="PDFを書き出す"
      className="export-dialog"
      footer={(
        <>
          <Button onClick={onClose} disabled={busy}>閉じる</Button>
          <Button variant="filled" icon={<Download />} loading={busy} onClick={save}>PDFを保存</Button>
        </>
      )}
    >
      <div className="export-form">
        <fieldset disabled={busy} className="export-fieldset">
        <SegmentedControl
          aria-label="出力形式"
          value={mode}
          onValueChange={(value) => { setMode(value); setError(''); }}
          items={[{ value: 'normal', label: '通常PDF' }, { value: 'booklet', label: '冊子印刷用' }]}
        />
        {isBooklet ? (
          <>
            <div className="export-options">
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
            </div>
            <div className="proof" aria-label="面付けプレビュー">
              <div className="proof-toolbar">
                <span><strong>{Math.floor(faceIndex / 2) + 1}枚目</strong> / {faces.length / 2}枚 · {faceIndex % 2 ? '裏' : '表'}</span>
                <div className="proof-navigation">
                  <Button icon={<ChevronLeft />} size="sm" aria-label="前の面"
                    onClick={() => setFaceIndex(faceIndex - 1)} disabled={faceIndex === 0} />
                  <Button icon={<ChevronRight />} size="sm" aria-label="次の面"
                    onClick={() => setFaceIndex(faceIndex + 1)} disabled={faceIndex === faces.length - 1} />
                </div>
              </div>
              <div className="sheet-container" style={{
                '--proof-width': `min(100%, ${250 * base.width * 2 / base.height}px)`,
              } as CSSProperties}>
                <div className="sheet" style={{
                  aspectRatio: `${base.width * 2} / ${base.height}`,
                }}>
                  {face.map((page, index) => {
                    const fit = page?.kind === 'pdf' && fitPage(page, base.width, base.height);
                    return (
                      <div className="sheet-slot" key={index}>
                        {page?.kind === 'pdf' && fit ? (
                          <div className="sheet-page" style={{
                            width: `${100 * fit.width / base.width}%`,
                            height: `${100 * fit.height / base.height}%`,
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
            <p className="print-note"><Printer size={17} />
              <span>用紙 {sizeLabel(base.width * 2, base.height)}。印刷設定で両面・{landscape ? '短辺' : '長辺'}とじを選び、1面ずつ印刷して中央で折ります。</span>
            </p>
          </>
        ) : <p className="export-explanatory">{pages.length}ページを、画面に並んでいる順番で1つのPDFにまとめます。</p>}
        </fieldset>
        {busy && <div className="export-progress">
          <Progress value={completed} max={pages.length} aria-label="PDFの書き出し進捗" />
          <span>{completed === pages.length ? 'PDFを保存しています…' : `${completed} / ${pages.length} ページ`}</span>
        </div>}
        {error && <p className="export-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
