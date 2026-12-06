import { useState } from 'react';
import { Button, Checkbox, Modal, SegmentedControl } from 'glisse';
import { Columns2 } from 'lucide-react';
import { sizeKey, sizeLabel, splitsLeftRight, type PageRef, type SplitDirection } from './layout.ts';
import type { Source } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';

export function SplitModal({ pages, source, onClose, onSplit }: {
  pages: PageRef[];
  source?: Source;
  onClose: () => void;
  onSplit: (direction: SplitDirection, reverse: boolean) => void;
}) {
  const [direction, setDirection] = useState<SplitDirection>('auto');
  const [reverse, setReverse] = useState(false);
  const first = pages[0];
  const leftRight = splitsLeftRight(first, direction);
  const width = leftRight ? first.width / 2 : first.width;
  const height = leftRight ? first.height : first.height / 2;
  const mixed = pages.some((page) => sizeKey(page) !== sizeKey(first));
  const order = reverse ? [2, 1] : [1, 2];

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title="ページを2分割"
      className="split-dialog" footer={(
        <>
          <Button onClick={onClose}>閉じる</Button>
          <Button variant="filled" icon={<Columns2 />} onClick={() => onSplit(direction, reverse)}>2分割する</Button>
        </>
      )}>
      <div className="split-form">
        <p className="export-explanatory">対象の{pages.length}ページを中央で分けて、{2 * pages.length}ページにします。</p>
        <SegmentedControl aria-label="分割方向" value={direction}
          onValueChange={(value) => setDirection(value as SplitDirection)}
          items={[
            { value: 'auto', label: '自動（長辺）' },
            { value: 'left-right', label: '左右' },
            { value: 'top-bottom', label: '上下' },
          ]} />
        <label className="split-reverse"><Checkbox checked={reverse} onCheckedChange={setReverse} />順序を逆にする</label>
        <div className="split-proof">
          <div className="split-preview" aria-label={leftRight ? '左右に分けるプレビュー' : '上下に分けるプレビュー'}
            style={{ aspectRatio: `${first.width} / ${first.height}`, width: `min(100%, ${200 * first.width / first.height}px)` }}>
            {first.kind === 'pdf' && source && <Thumbnail source={source} page={first} detail={460} />}
            <div className={`split-guide ${leftRight ? 'split-guide-columns' : 'split-guide-rows'}`} aria-hidden="true">
              {order.map((number) => <div key={number}><span>{number}</span></div>)}
            </div>
          </div>
          <p className="split-size">
            {mixed ? 'プレビューの寸法 ' : ''}{sizeLabel(first.width, first.height)} → {sizeLabel(width, height)} の2ページ
          </p>
        </div>
      </div>
    </Modal>
  );
}
