import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, useDroppable,
  useSensor, useSensors, type CollisionDetection, type DragEndEvent,
} from '@dnd-kit/core';
import {
  rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button, Menu, Progress, Toolbar } from 'glisse';
import {
  ArrowDown, ArrowUp, BookOpen, Columns2, Download, FilePlus, Files, FileText, FolderOpen,
  GripVertical, Layers3, ListChecks, ListX, Move, Redo2, RotateCcw, RotateCw, Trash2, Undo2, Upload, X,
} from 'lucide-react';
import {
  fileOrder, insertBlankPage, moveFile, movePages, restoreBooklet, rotatePage, shiftPage, splitPages,
  type Binding, type BookletFormat, type PageRef, type PdfPageRef, type SplitDirection,
} from './layout.ts';
import { readSource, type BookletInfo, type Source } from './pdf.ts';
import { Thumbnail } from './Thumbnail.tsx';
import { ExportModal } from './ExportModal.tsx';
import { SplitModal } from './SplitModal.tsx';
import { RestoreModal } from './RestoreModal.tsx';
import { MarginModal } from './MarginModal.tsx';
import { useMarquee } from './useMarquee.ts';
import './style.css';

type ItemKind = 'file' | 'page';
type DragItem = { id: string; kind: ItemKind };
type History = { past: PageRef[][]; current: PageRef[]; future: PageRef[][] };
type Operation = {
  previous?: () => void;
  next?: () => void;
  split?: () => void;
  rotate?: (angle: 90 | -90) => void;
  margin?: () => void;
  remove: () => void;
};
const trashId = 'trash';
const colorCount = 6;

function useItem(id: string, kind: ItemKind, disabled: boolean) {
  const item = useSortable({ id, data: { kind }, disabled });
  const style = {
    transform: CSS.Transform.toString(item.transform),
    transition: item.transition,
  };
  return { ...item, style };
}

function Actions({ name, operation }: { name: string; operation: Operation }) {
  return <Menu aria-label={`${name} の操作`} items={[
    { label: '前へ移動', icon: <ArrowUp />, onSelect: operation.previous, disabled: !operation.previous },
    { label: '後ろへ移動', icon: <ArrowDown />, onSelect: operation.next, disabled: !operation.next },
    ...(operation.split ? [{ label: '2分割', icon: <Columns2 />, onSelect: operation.split }] : []),
    ...(operation.rotate ? [
      { label: '左に回転', icon: <RotateCcw />, onSelect: () => operation.rotate?.(-90) },
      { label: '右に回転', icon: <RotateCw />, onSelect: () => operation.rotate?.(90) },
    ] : []),
    ...(operation.margin ? [{ label: '余白調整', icon: <Move />, onSelect: operation.margin }] : []),
    'separator',
    { label: '削除', icon: <Trash2 />, onSelect: operation.remove, destructive: true },
  ]} />;
}

function ToolButton({ label, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return <Button size="sm" aria-label={label} title={label} {...props} />;
}

function FileRow({ source, count, order, operation, disabled, mark }: {
  source: Source; count: number; order: number; operation: Operation; disabled: boolean; mark?: string;
}) {
  const item = useItem(source.id, 'file', disabled);
  return (
    <li ref={item.setNodeRef} style={item.style}
      className={`file-row ${item.isDragging ? 'drag-source' : ''} ${mark ?? ''}`}>
      <button type="button" className="grip file-grip" ref={item.setActivatorNodeRef}
        {...item.attributes} {...item.listeners} disabled={disabled}
        aria-label={`ファイルを移動 ${source.file.name}`}><GripVertical size={17} /></button>
      <span className={`file-icon hue-${order}`}><FileText size={17} /></span>
      <span className="file-details">
        <strong title={source.file.name}>{source.file.name}</strong>
        <small>{count}ページ</small>
      </span>
      <Actions name={source.file.name} operation={operation} />
    </li>
  );
}

function PageCard({ page, position, source, order, operation, disabled, mark, selected, groupDragging, onSelect }: {
  page: PageRef; position: number; source?: Source; order?: number; operation: Operation;
  disabled: boolean; mark?: string; selected: boolean; groupDragging: boolean;
  onSelect: (range: boolean, toggle?: boolean) => void;
}) {
  const item = useItem(page.id, 'page', disabled);
  const pageShape: CSSProperties = {
    aspectRatio: `${page.width} / ${page.height}`,
    width: `min(100%, ${174 * page.width / page.height}px)`,
  };
  return (
    <li ref={item.setNodeRef} data-page-id={page.id} style={groupDragging ? undefined : item.style}
      className={`page-card ${selected ? 'page-selected' : ''} ${item.isDragging || (groupDragging && selected) ? 'drag-source' : ''} ${mark ?? ''}`}>
      <div className="card-head">
        <div className="card-selection">
          <label className="page-check" title="Shiftキーで範囲を選択">
            <input type="checkbox" aria-label={`${position}ページ目を選択`} checked={selected} disabled={disabled}
              onChange={(event) => onSelect(event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey)} />
          </label>
          <span className="page-position" aria-label={`出力順 ${position}`}>{position}</span>
        </div>
        <Actions name={`ページ ${position}`} operation={operation} />
      </div>
      <button type="button" className="page-grip" ref={item.setActivatorNodeRef}
        {...item.attributes} {...item.listeners} disabled={disabled}
        onClick={(event) => {
          if (event.detail > 0) onSelect(event.shiftKey, event.ctrlKey || event.metaKey);
        }}
        aria-label={`ページを移動 ${position}、${page.kind === 'pdf' && source ? `${source.file.name}の${page.index + 1}ページ${page.region ? `、${page.region.part}半分` : ''}` : '白紙'}`}>
        <span className="page-paper" style={pageShape}>
          {page.kind === 'pdf' && source ? <Thumbnail source={source} page={page} /> : <span className="blank-paper">白紙</span>}
        </span>
      </button>
      <div className="card-meta">
        <span className={`color-dot ${order === undefined ? 'blank-dot' : `hue-${order}`}`} />
        <span className="card-file" title={source?.file.name}>{source?.file.name ?? '白紙'}</span>
        {page.kind === 'pdf' && <span className="original-page">p. {page.index + 1}{page.region && ` ${page.region.part}`}</span>}
      </div>
    </li>
  );
}

function Trash({ dragging }: { dragging: boolean }) {
  const { isOver, setNodeRef } = useDroppable({ id: trashId });
  return <div ref={setNodeRef} aria-hidden="true"
    className={`trash-target ${dragging ? 'trash-active' : ''} ${isOver ? 'trash-over' : ''}`}>
    <Trash2 size={24} />
  </div>;
}

function EmptyState() {
  return (
    <div className="empty">
      <div className="paper-illustration" aria-hidden="true">
        <span className="paper-back" />
        <span className="paper-mid" />
        <span className="paper-front"><FileText size={39} strokeWidth={1.55} /></span>
        <span className="paper-upload"><Upload size={19} strokeWidth={2.2} /></span>
      </div>
      <h2>PDFをここにドロップ</h2>
    </div>
  );
}

function detectCollision(args: Parameters<CollisionDetection>[0], selected: ReadonlySet<string>) {
  const kind = args.active.data.current?.kind;
  const group = kind === 'page' && selected.size > 1 && selected.has(String(args.active.id));
  const sortable = args.droppableContainers.filter((container) =>
    container.data.current?.kind === kind && (!group || !selected.has(String(container.id))));
  if (args.pointerCoordinates) {
    const trash = args.droppableContainers.filter((container) => container.id === trashId);
    const hits = pointerWithin({ ...args, droppableContainers: trash });
    if (hits.length) return hits;
    return pointerWithin({ ...args, droppableContainers: sortable });
  }
  return closestCenter({ ...args, droppableContainers: sortable });
}

function App() {
  const [history, setHistory] = useState<History>({ past: [], current: [], future: [] });
  const [importing, setImporting] = useState<{ completed: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [dragItem, setDragItem] = useState<DragItem | null>(null);
  const [over, setOver] = useState('');
  const [dropping, setDropping] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [splitTargets, setSplitTargets] = useState<PageRef[] | null>(null);
  const [restoreRequest, setRestoreRequest] = useState<{ pages: PageRef[]; book?: BookletInfo } | null>(null);
  const [marginTargets, setMarginTargets] = useState<PdfPageRef[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectionAnchor = useRef<string | null>(null);
  const sources = useRef(new Map<string, Source>()).current;
  const palette = useRef(new Map<string, number>()).current;
  const input = useRef<HTMLInputElement>(null);
  const editorTop = useRef<HTMLDivElement>(null);
  const dragDepth = useRef(0);
  const importLock = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const pages = history.current;
  const files = fileOrder(pages);
  const pageIds = pages.map((page) => page.id);
  const disabled = Boolean(importing || exportOpen || splitTargets || restoreRequest || marginTargets);
  const marquee = useMarquee(selected, replaceSelection, disabled || Boolean(dragItem));
  const visibleSelection = marquee.frame?.ids ?? selected;
  const groupDragging = dragItem?.kind === 'page' && selected.size > 1 && selected.has(dragItem.id);
  const firstSelected = pageIds.findIndex((id) => selected.has(id));
  const lastSelected = pageIds.findLastIndex((id) => selected.has(id));
  const previousPage = firstSelected > 0 ? pageIds[firstSelected - 1] : undefined;
  const nextPage = lastSelected >= 0 ? pageIds[lastSelected + 1] : undefined;
  const hasSelectedPdf = pages.some((page) => page.kind === 'pdf' && selected.has(page.id));
  const selectedAll = pages.length > 0 && selected.size === pages.length;
  const counts = new Map<string, number>();
  for (const page of pages) {
    if (page.kind === 'pdf') counts.set(page.fileId, (counts.get(page.fileId) ?? 0) + 1);
  }

  useEffect(() => {
    const keep = new Set([...history.past, history.current, ...history.future].flatMap(fileOrder));
    if (importing || exportOpen) return;
    for (const [id, source] of sources) {
      if (!keep.has(id)) {
        sources.delete(id);
        palette.delete(id);
        void source.dispose().catch(() => {});
      }
    }
  }, [history, importing, exportOpen, sources, palette]);

  useEffect(() => {
    const header = editorTop.current!;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--editor-top-height', `${header.offsetHeight}px`));
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--editor-top-height');
    };
  }, []);

  function commit(edit: (previous: PageRef[]) => PageRef[]) {
    setHistory((previous) => {
      const current = edit(previous.current);
      if (current === previous.current) return previous;
      return { current, past: [...previous.past.slice(-29), previous.current], future: [] };
    });
  }

  function undo() {
    if (disabled) return;
    clearSelection();
    setHistory((previous) => {
      const current = previous.past.at(-1);
      if (!current) return previous;
      return { current, past: previous.past.slice(0, -1), future: [previous.current, ...previous.future] };
    });
    setNotice('直前の操作を取り消しました');
  }

  function redo() {
    if (disabled) return;
    clearSelection();
    setHistory((previous) => {
      const [current, ...future] = previous.future;
      if (!current) return previous;
      return { current, past: [...previous.past, previous.current], future };
    });
    setNotice('操作をやり直しました');
  }

  function replaceSelection(ids: Set<string>) {
    selectionAnchor.current = null;
    setSelected(ids);
  }

  function clearSelection() {
    replaceSelection(new Set());
  }

  function selectPage(id: string, range: boolean, toggle = true) {
    const from = range ? pageIds.indexOf(selectionAnchor.current ?? '') : -1;
    const to = pageIds.indexOf(id);
    if (from === -1) selectionAnchor.current = id;
    setSelected((previous) => {
      if (!toggle && from === -1) return new Set([id]);
      const next = new Set(previous);
      if (from !== -1) {
        for (const selectedId of pageIds.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(selectedId);
      } else if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === pageIds.length) clearSelection();
    else {
      selectionAnchor.current = null;
      setSelected(new Set(pageIds));
    }
  }

  function addBlank() {
    if (disabled) return;
    const id = crypto.randomUUID();
    commit((current) => insertBlankPage(current, id, pageIds[lastSelected]));
    selectionAnchor.current = id;
    setSelected(new Set([id]));
    setNotice('白紙を挿入しました');
  }

  function openSplit(id?: string) {
    if (disabled || !pages.length) return;
    const targets = id ? pages.filter((page) => page.id === id)
      : selected.size ? pages.filter((page) => selected.has(page.id))
      : pages;
    if (targets.length) setSplitTargets(targets);
  }

  function openRestore() {
    if (disabled || !pages.length) return;
    const targets = selected.size ? pages.filter((page) => selected.has(page.id)) : pages;
    const first = targets[0];
    const source = first?.kind === 'pdf' ? sources.get(first.fileId) : undefined;
    const completeSource = source?.document.numPages === targets.length && targets.every((page, index) =>
      page.kind === 'pdf' && page.fileId === source.id && page.index === index &&
      !page.region && !page.rotation && !page.offset);
    setRestoreRequest({ pages: targets, book: completeSource ? source?.booklet : undefined });
  }

  function applyRestore(format: BookletFormat, binding: Binding, padding: number) {
    if (!restoreRequest) return;
    const restored = restoreBooklet(restoreRequest.pages, format, binding, padding, () => crypto.randomUUID());
    if (!restored.length) return;

    const targets = new Set(restoreRequest.pages.map((page) => page.id));
    const first = pages.findIndex((page) => targets.has(page.id));
    commit((current) => [
      ...current.slice(0, first), ...restored, ...current.slice(first).filter((page) => !targets.has(page.id)),
    ]);
    replaceSelection(new Set(restored.map((page) => page.id)));
    setRestoreRequest(null);
    setNotice(`${restored.length}ページを読む順番に戻しました`);
  }

  function applySplit(direction: SplitDirection, reverse: boolean) {
    if (!splitTargets) return;
    const ids = new Set(splitTargets.map((page) => page.id));
    const split = splitPages(pages, ids, direction, reverse, () => crypto.randomUUID());
    commit(() => split.pages);
    replaceSelection(split.created);
    setSplitTargets(null);
    setNotice(`${ids.size}ページを${split.created.size}ページに分割しました`);
  }

  function rotatePages(ids: ReadonlySet<string>, angle: 90 | -90) {
    if (disabled || !ids.size) return;
    commit((current) => current.map((page) => ids.has(page.id) ? rotatePage(page, angle) : page));
    setNotice(`${ids.size}ページを${angle === 90 ? '右' : '左'}に90°回転しました`);
  }

  function openMargins(ids: ReadonlySet<string>) {
    if (disabled) return;
    const targets = pages.filter((page): page is PdfPageRef => page.kind === 'pdf' && ids.has(page.id));
    if (targets.length) setMarginTargets(targets);
  }

  function applyMargins(x: number, y: number) {
    if (!marginTargets) return;
    const ids = new Set(marginTargets.map((page) => page.id));
    commit((current) => current.map((page) => page.kind === 'pdf' && ids.has(page.id) ? shiftPage(page, x, y) : page));
    setMarginTargets(null);
    setNotice(`${ids.size}ページの余白を調整しました`);
  }

  function removePages(ids: ReadonlySet<string>) {
    if (disabled || !ids.size) return;
    commit((current) => current.filter((page) => !ids.has(page.id)));
    setSelected((previous) => new Set([...previous].filter((id) => !ids.has(id))));
    setNotice(`${ids.size}ページを削除しました`);
  }

  function remove(item: DragItem, group = false) {
    if (disabled) return;
    const ids = item.kind === 'file'
      ? new Set(pages.filter((page) => page.kind === 'pdf' && page.fileId === item.id).map((page) => page.id))
      : group ? selected : new Set([item.id]);
    removePages(ids);
    if (item.kind === 'file') setNotice('ファイルを削除しました');
  }

  function moveGroup(ids: ReadonlySet<string>, target: string, after: boolean) {
    if (disabled || ids.has(target)) return;
    commit((current) => movePages(current, ids, target, after));
    setNotice(`${ids.size}ページを移動しました`);
  }

  function move(item: DragItem, target: string, group = false) {
    if (disabled || item.id === target) return;
    if (item.kind === 'file') {
      commit((current) => moveFile(current, item.id, target));
      setNotice('ファイルを移動しました');
    } else {
      moveGroup(group ? selected : new Set([item.id]), target, pageIds.indexOf(item.id) < pageIds.indexOf(target));
    }
  }

  function operations(id: string, kind: ItemKind, order: string[], canShift = false): Operation {
    const index = order.indexOf(id);
    const item = { id, kind };
    return {
      previous: index > 0 ? () => move(item, order[index - 1]) : undefined,
      next: index < order.length - 1 ? () => move(item, order[index + 1]) : undefined,
      split: kind === 'page' ? () => openSplit(id) : undefined,
      rotate: kind === 'page' ? (angle) => rotatePages(new Set([id]), angle) : undefined,
      margin: canShift ? () => openMargins(new Set([id])) : undefined,
      remove: () => remove(item),
    };
  }

  async function addFiles(incoming: File[]) {
    if (!incoming.length || importLock.current || disabled) return;
    importLock.current = true;
    setErrors([]);
    setNotice('');
    setImporting({ completed: 0, total: incoming.length });
    const added: PageRef[] = [];
    const failures: string[] = [];
    let count = 0;
    for (const [index, file] of incoming.entries()) {
      try {
        const { source, pages: imported } = await readSource(file);
        palette.set(source.id, sources.size % colorCount);
        sources.set(source.id, source);
        added.push(...imported);
        count += 1;
      } catch (error) {
        failures.push(`${file.name} — ${error instanceof Error ? error.message : '読み込めません。'}`);
      }
      setImporting({ completed: index + 1, total: incoming.length });
    }
    if (added.length) {
      commit((current) => [...current, ...added]);
      setNotice(`${count}ファイル、${added.length}ページを追加しました`);
    }
    setErrors(failures);
    importLock.current = false;
    setImporting(null);
  }

  function resetDrag() {
    setDragItem(null);
    setOver('');
  }

  function endDrag(event: DragEndEvent) {
    const { active, over: destination } = event;
    resetDrag();
    if (!destination) return;
    const item = { id: String(active.id), kind: active.data.current?.kind as ItemKind };
    const group = item.kind === 'page' && selected.has(item.id);
    if (destination.id === trashId) remove(item, group);
    else if (destination.data.current?.kind === item.kind) move(item, String(destination.id), group);
  }

  function mark(id: string, kind: ItemKind, order: string[]) {
    if (dragItem?.kind !== kind || over !== id || dragItem.id === id) return;
    const after = order.indexOf(dragItem.id) < order.indexOf(id);
    return `drop-${after ? 'after' : 'before'}`;
  }

  function handleFileDrop(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDropping(false);
    void addFiles(Array.from(event.dataTransfer.files));
  }

  const chooseFiles = () => input.current?.click();
  const openExport = () => { if (pages.length && !disabled) setExportOpen(true); };
  let overlay: ReactNode;
  if (dragItem) {
    overlay = dragItem.kind === 'file'
      ? <><FileText size={19} /><span>{sources.get(dragItem.id)?.file.name}</span></>
      : <><GripVertical size={19} /><span>{groupDragging ? `${selected.size}ページ` : `${pageIds.indexOf(dragItem.id) + 1} ページ目`}</span></>;
  }

  return (
    <div className="app"
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        dragDepth.current += 1;
        if (!disabled) setDropping(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDropping(false);
      }}
      onDrop={handleFileDrop}
      onKeyDown={(event) => {
        if (disabled || dragItem || marquee.frame) return;
        if (event.key === 'Delete' && selected.size) {
          event.preventDefault();
          removePages(selected);
          return;
        }
        if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'z') return;
        if (event.shiftKey && history.future.length) {
          event.preventDefault();
          redo();
        } else if (!event.shiftKey && history.past.length) {
          event.preventDefault();
          undo();
        }
      }}>
      <input ref={input} data-testid="file-input" className="visually-hidden" type="file" accept=".pdf,application/pdf" multiple
        tabIndex={-1} aria-label="PDFファイルを選択"
        onChange={(event) => {
          const selected = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          void addFiles(selected);
        }} />

      <div className="editor-top" ref={editorTop}>
        <header className="app-header">
          <div className="header-content">
            <div className="identity"><span className="brand-mark"><Layers3 size={22} strokeWidth={1.9} /></span>
              <h1>PDF並べ替え</h1>
            </div>
            <Button variant="filled" icon={<Download />} onClick={openExport} disabled={disabled || !pages.length}>書き出し</Button>
          </div>
        </header>
        <div className="tool-strip" data-glisse-backdrop>
          <Toolbar className="editing-toolbar" aria-label="編集ツール" items={[
            <div className="toolbar-group" role="group" aria-label="履歴とファイル" key="history">
              <ToolButton label="元に戻す" icon={<Undo2 />} onClick={undo} disabled={disabled || !history.past.length} />
              <ToolButton label="やり直す" icon={<Redo2 />} onClick={redo} disabled={disabled || !history.future.length} />
              <ToolButton label="PDFを追加" icon={<FolderOpen />} onClick={chooseFiles} disabled={disabled} />
            </div>,
            <div className="toolbar-group" role="group" aria-label="ページの一括操作" key="selection">
              <ToolButton label={selectedAll ? '選択解除' : 'すべて選択'} icon={selectedAll ? <ListX /> : <ListChecks />}
                onClick={toggleAll} disabled={disabled || !pages.length} />
              <span className="selection-count" aria-live="polite">{visibleSelection.size}ページ選択</span>
              <ToolButton label="選択したページを前へ" icon={<ArrowUp />}
                disabled={disabled || !previousPage} onClick={() => previousPage && moveGroup(selected, previousPage, false)} />
              <ToolButton label="選択したページを後ろへ" icon={<ArrowDown />}
                disabled={disabled || !nextPage} onClick={() => nextPage && moveGroup(selected, nextPage, true)} />
              <ToolButton label="選択したページを削除" icon={<Trash2 />} destructive
                disabled={disabled || !selected.size} onClick={() => removePages(selected)} />
            </div>,
            <div className="toolbar-group" role="group" aria-label="ページ編集" key="pages">
              <ToolButton label="白紙を挿入" icon={<FilePlus />} onClick={addBlank} disabled={disabled} />
              <ToolButton label="2分割" icon={<Columns2 />} onClick={() => openSplit()} disabled={disabled || !pages.length} />
              <ToolButton label="冊子順を戻す" icon={<BookOpen />} onClick={openRestore} disabled={disabled || !pages.length} />
            </div>,
            <div className="toolbar-group" role="group" aria-label="回転と余白" key="transforms">
              <ToolButton label="左に回転" icon={<RotateCcw />} onClick={() => rotatePages(selected, -90)} disabled={disabled || !selected.size} />
              <ToolButton label="右に回転" icon={<RotateCw />} onClick={() => rotatePages(selected, 90)} disabled={disabled || !selected.size} />
              <ToolButton label="余白調整" icon={<Move />} onClick={() => openMargins(selected)} disabled={disabled || !hasSelectedPdf} />
            </div>,
          ]} />
        </div>
      </div>

      <DndContext sensors={sensors} collisionDetection={(args) => detectCollision(args, selected)}
        onDragStart={({ active }) => setDragItem({ id: String(active.id), kind: active.data.current?.kind as ItemKind })}
        onDragOver={({ over: destination }) => setOver(String(destination?.id ?? ''))}
        onDragEnd={endDrag} onDragCancel={resetDrag}
        accessibility={{
          screenReaderInstructions: {
            draggable: 'スペースキーで移動を開始し、矢印キーで位置を選びます。スペースキーで確定、Escapeキーで中止します。',
          },
          announcements: {
            onDragStart: () => '移動を開始しました。',
            onDragOver: ({ over: destination }) => destination ? '移動先を選びました。' : undefined,
            onDragEnd: ({ over: destination }) => destination ? '移動を確定しました。' : '移動を中止しました。',
            onDragCancel: () => '移動を中止しました。',
          },
        }}>
        <div className="workspace">
          <aside className="file-panel" aria-label="ファイル一覧">
            <div className="panel-title"><Files size={18} /><h2>ファイル</h2><span>{files.length}</span></div>
            {files.length ? (
              <SortableContext items={files} strategy={verticalListSortingStrategy}>
                <ul className="file-list">
                  {files.map((id) => <FileRow key={id} source={sources.get(id)!} count={counts.get(id)!}
                    order={palette.get(id)!} disabled={disabled} operation={operations(id, 'file', files)}
                    mark={mark(id, 'file', files)} />)}
                </ul>
              </SortableContext>
            ) : <p className="file-placeholder">追加したPDFがここに表示されます。</p>}
            {files.length > 0 && <p className="file-hint">ファイルを移動すると、そのファイルのページがまとまります。</p>}
          </aside>

          <main className={`page-panel ${dropping ? 'drop-files' : ''}`}>
            <div className="panel-title page-panel-title">
              <Layers3 size={18} /><h2>ページ順</h2><span>{pages.length}ページ</span>
            </div>
            {errors.length > 0 && <div className="import-errors" role="alert">
              <div><strong>読み込めなかったファイル</strong>
                <ul>{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>
              <Button icon={<X />} aria-label="エラー表示を閉じる" size="sm" onClick={() => setErrors([])} />
            </div>}
            {importing && <div className="import-progress" role="status">
              <Progress value={importing.completed} max={importing.total} aria-label="読み込み進捗" />
              <span>PDFを読み込み中… {importing.completed} / {importing.total}</span>
            </div>}
            {pages.length ? (
              <div className="page-selection-area" {...marquee.handlers}>
                <SortableContext items={pageIds} strategy={rectSortingStrategy}>
                  <ol className="page-grid">
                    {pages.map((page, index) => <PageCard key={page.id} page={page} position={index + 1}
                      source={page.kind === 'pdf' ? sources.get(page.fileId) : undefined}
                      order={page.kind === 'pdf' ? palette.get(page.fileId) : undefined} disabled={disabled}
                      selected={visibleSelection.has(page.id)} groupDragging={groupDragging}
                      onSelect={(range, toggle) => selectPage(page.id, range, toggle)}
                      operation={operations(page.id, 'page', pageIds, page.kind === 'pdf')} mark={mark(page.id, 'page', pageIds)} />)}
                  </ol>
                </SortableContext>
                {marquee.frame && <div className="page-marquee" style={marquee.frame.box} aria-hidden="true" />}
              </div>
            ) : <EmptyState />}
          </main>
        </div>

        <span className="visually-hidden" role="status">{notice}</span>
        <Trash dragging={Boolean(dragItem)} />

        <DragOverlay dropAnimation={null}>
          {overlay && <div className="drag-preview">{overlay}</div>}
        </DragOverlay>
      </DndContext>

      {exportOpen && <ExportModal pages={pages} sources={sources} onClose={() => setExportOpen(false)}
        onSaved={(filename) => { setNotice(`${filename} のダウンロードを開始しました`); setExportOpen(false); }} />}
      {splitTargets && <SplitModal pages={splitTargets}
        source={splitTargets[0].kind === 'pdf' ? sources.get(splitTargets[0].fileId) : undefined}
        onClose={() => setSplitTargets(null)} onSplit={applySplit} />}
      {restoreRequest && <RestoreModal pages={restoreRequest.pages} sources={sources} book={restoreRequest.book}
        onClose={() => setRestoreRequest(null)} onRestore={applyRestore} />}
      {marginTargets && <MarginModal pages={marginTargets} source={sources.get(marginTargets[0].fileId)!}
        onClose={() => setMarginTargets(null)} onApply={applyMargins} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
