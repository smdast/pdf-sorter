import { useMemo, useState } from 'react';
import { Button, Input, Modal } from 'glisse';
import { Move } from 'lucide-react';
import { shiftPage, type PdfPageRef } from './layout.ts';
import type { Source } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';

const pointsPerMillimeter = 72 / 25.4;

export function MarginModal({ pages, source, onClose, onApply }: {
  pages: PdfPageRef[];
  source: Source;
  onClose: () => void;
  onApply: (x: number, y: number) => void;
}) {
  const [horizontal, setHorizontal] = useState('0');
  const [vertical, setVertical] = useState('0');
  const x = Number(horizontal) * pointsPerMillimeter;
  const y = Number(vertical) * pointsPerMillimeter;
  const first = pages[0];
  const valid = Number.isFinite(x) && Number.isFinite(y) &&
    pages.every((page) => Math.abs(x) <= page.width && Math.abs(y) <= page.height);
  const preview = useMemo(() => valid ? shiftPage(first, x, y) : first, [first, valid, x, y]);

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title="余白を調整"
      className="split-dialog" footer={(
        <>
          <Button onClick={onClose}>閉じる</Button>
          <Button variant="filled" icon={<Move />} disabled={!valid || (!x && !y)} onClick={() => onApply(x, y)}>適用する</Button>
        </>
      )}>
      <div className="split-form">
        <p className="export-explanatory">{pages.length}ページの内容を移動します。横は＋で右へ、縦は＋で下へ移動します。</p>
        <div className="export-options margin-fields">
          <div className="option">
            <label htmlFor="margin-x">左右の移動量</label>
            <Input id="margin-x" type="number" step="0.1" value={horizontal}
              onValueChange={setHorizontal} trailing={<span>mm</span>} />
          </div>
          <div className="option">
            <label htmlFor="margin-y">上下の移動量</label>
            <Input id="margin-y" type="number" step="0.1" value={vertical}
              onValueChange={setVertical} trailing={<span>mm</span>} />
          </div>
        </div>
        {!valid && <p className="export-error" role="alert">移動量は用紙の幅・高さ以内で指定してください。</p>}
        <div className="split-proof">
          <div className="split-preview" aria-label="余白調整のプレビュー"
            style={{ aspectRatio: `${first.width} / ${first.height}`, width: `min(100%, ${230 * first.width / first.height}px)` }}>
            <Thumbnail source={source} page={preview} detail={460} />
          </div>
          <p className="split-size">用紙からはみ出した部分は、書き出し時に切れます。</p>
        </div>
      </div>
    </Modal>
  );
}
