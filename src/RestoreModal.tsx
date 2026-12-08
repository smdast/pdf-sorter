import { useMemo, useState } from 'react';
import { Button, Modal, SegmentedControl, Select } from 'glisse';
import { BookOpen } from 'lucide-react';
import { restoreBooklet, type Binding, type BookletFormat, type PageRef } from './layout.ts';
import type { BookletInfo, Source } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';

export function RestoreModal({ pages, sources, book, onClose, onRestore }: {
  pages: PageRef[];
  sources: ReadonlyMap<string, Source>;
  book?: BookletInfo;
  onClose: () => void;
  onRestore: (format: BookletFormat, binding: Binding, padding: number) => void;
}) {
  const [format, setFormat] = useState<BookletFormat>(
    () => pages.every((page) => page.kind === 'pdf' && page.region) ? 'single' : 'spreads',
  );
  const [binding, setBinding] = useState<Binding>(book?.binding ?? 'left');
  const [padding, setPadding] = useState(book ? pages.length * 2 - book.pages : 0);
  const spreads = format === 'spreads';
  const restored = useMemo(() => {
    let id = 0;
    return restoreBooklet(pages, format, binding, padding, () => `restore-preview-${id++}`);
  }, [pages, format, binding, padding]);

  function changeFormat(value: string) {
    setFormat(value as BookletFormat);
    setPadding(book && value === 'spreads' ? pages.length * 2 - book.pages : 0);
  }

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title="冊子順を戻す"
      className="restore-dialog" footer={(
        <>
          <Button onClick={onClose}>閉じる</Button>
          <Button variant="filled" icon={<BookOpen />} disabled={!restored.length}
            onClick={() => onRestore(format, binding, padding)}>読む順番に戻す</Button>
        </>
      )}>
      <div className="split-form">
        <p className="export-explanatory">外側の用紙から、用紙ごとに表・裏が交互に並んだ冊子を戻します。</p>
        <div className="option">
          <span id="restore-format">入力の形式</span>
          <SegmentedControl aria-labelledby="restore-format" value={format} onValueChange={changeFormat} items={[
            { value: 'spreads', label: '見開き' },
            { value: 'single', label: '分割済み' },
          ]} />
        </div>
        {!spreads && <p className="restore-hint">各面の左側、右側の順に並んだPDFを使います。</p>}
        <div className="export-options">
          <div className="option">
            <span id="restore-binding">とじ方向</span>
            <SegmentedControl aria-labelledby="restore-binding" value={binding}
              onValueChange={(value) => setBinding(value as Binding)} items={[
                { value: 'left', label: '左とじ' },
                { value: 'right', label: '右とじ' },
              ]} />
          </div>
          <div className="option">
            <label htmlFor="restore-padding">末尾の調整用白紙</label>
            <Select id="restore-padding" value={String(padding)} onValueChange={(value) => setPadding(Number(value))}
              items={[
                { value: '0', label: 'すべて残す' },
                { value: '1', label: '1ページ除く' },
                { value: '2', label: '2ページ除く' },
                { value: '3', label: '3ページ除く' },
              ]} />
          </div>
        </div>
        {restored.length ? (
          <div className="restore-proof" aria-label="読む順番のプレビュー">
            <p>復元後 {restored.length}ページ</p>
            <ol className="restore-pages">
              {restored.slice(0, 4).map((page, i) => (
                <li key={page.id}>
                  <div className="restore-thumbnail" style={{
                    aspectRatio: `${page.width} / ${page.height}`,
                    width: `min(100%, ${98 * page.width / page.height}px)`,
                  }}>
                    {page.kind === 'pdf'
                      ? <Thumbnail source={sources.get(page.fileId)!} page={page} />
                      : <span className="blank-paper">白紙</span>}
                  </div>
                  <span>{i + 1}ページ目</span>
                </li>
              ))}
            </ol>
          </div>
        ) : <p className="restore-hint" role="status">
          {spreads ? '見開きは、表・裏を含む偶数ページを選んでください。' : '分割済みの場合は4の倍数のページを選んでください。'}
        </p>}
      </div>
    </Modal>
  );
}
