interface PageGeometry {
  id: string;
  width: number;
  height: number;
}

export interface PdfPageRef extends PageGeometry {
  kind: 'pdf';
  fileId: string;
  index: number;
  region?: { x: number; y: number; part: '左' | '右' | '上' | '下' };
}

interface BlankPageRef extends PageGeometry {
  kind: 'blank';
}

export type PageRef = PdfPageRef | BlankPageRef;
export type Binding = 'left' | 'right';
export type Face = [PageRef | null, PageRef | null];
export type SplitDirection = 'auto' | 'left-right' | 'top-bottom';
export type BookletFormat = 'spreads' | 'single';

export function splitsLeftRight(page: PageRef, direction: SplitDirection): boolean {
  return direction === 'left-right' || (direction === 'auto' && page.width >= page.height);
}

export function splitPages(
  pages: PageRef[], ids: ReadonlySet<string>, direction: SplitDirection, reverse: boolean, createId: () => string,
) {
  const created = new Set<string>();
  const next = pages.flatMap((page): PageRef[] => {
    if (!ids.has(page.id)) return [page];
    const parts = splitPage(page, splitsLeftRight(page, direction), createId);
    for (const part of parts) created.add(part.id);
    return reverse ? parts.reverse() : parts;
  });
  return { pages: next, created };
}

function splitPage(page: PageRef, leftRight: boolean, createId: () => string): PageRef[] {
  const width = leftRight ? page.width / 2 : page.width;
  const height = leftRight ? page.height : page.height / 2;
  const labels = leftRight ? ['左', '右'] as const : ['上', '下'] as const;
  return ([0, 1] as const).map((half) => {
    const id = createId();
    if (page.kind === 'blank') return { ...page, id, width, height };
    return {
      ...page,
      id,
      width,
      height,
      region: {
        x: (page.region?.x ?? 0) + (leftRight ? half * width : 0),
        y: (page.region?.y ?? 0) + (leftRight ? 0 : half * height),
        part: labels[half],
      },
    };
  });
}

export function fileOrder(pages: readonly PageRef[]): string[] {
  return [...new Set(pages.flatMap((page) => page.kind === 'pdf' ? [page.fileId] : []))];
}

export function movePages(pages: PageRef[], ids: ReadonlySet<string>, targetId: string, after: boolean): PageRef[] {
  if (ids.has(targetId)) return pages;
  const moving = pages.filter((page) => ids.has(page.id));
  const remaining = pages.filter((page) => !ids.has(page.id));
  const target = remaining.findIndex((page) => page.id === targetId);
  if (!moving.length || target === -1) return pages;

  const position = target + Number(after);
  remaining.splice(position, 0, ...moving);
  return remaining.every((page, index) => page === pages[index]) ? pages : remaining;
}

export function insertBlankPage(pages: PageRef[], id: string, afterId?: string): PageRef[] {
  const anchor = pages.findIndex((page) => page.id === afterId);
  const position = anchor < 0 ? pages.length : anchor + 1;
  const { width, height } = pages[position - 1] ?? { width: 210 * 72 / 25.4, height: 297 * 72 / 25.4 };
  return [...pages.slice(0, position), { id, kind: 'blank', width, height }, ...pages.slice(position)];
}

export function moveFile(pages: PageRef[], id: string, targetId: string): PageRef[] {
  const order = fileOrder(pages);
  const from = order.indexOf(id);
  const to = order.indexOf(targetId);
  if (from === -1 || to === -1 || from === to) return pages;

  order.splice(to, 0, ...order.splice(from, 1));
  const nextFile = order[to + 1];
  const belongs = (page: PageRef) => page.kind === 'pdf' && page.fileId === id;
  const moving = pages.filter(belongs);
  const remaining = pages.filter((page) => !belongs(page));
  const position = nextFile
    ? remaining.findIndex((page) => page.kind === 'pdf' && page.fileId === nextFile)
    : remaining.length;
  return [...remaining.slice(0, position), ...moving, ...remaining.slice(position)];
}

function bookletSlots(paddedCount: number, binding: Binding): [number, number][] {
  const faces: [number, number][] = [];
  const pair = (left: number, right: number): [number, number] =>
    binding === 'right' ? [right, left] : [left, right];
  for (let sheet = 0; sheet < paddedCount / 4; sheet += 1) {
    const offset = 2 * sheet;
    faces.push(pair(paddedCount - 1 - offset, offset));
    faces.push(pair(offset + 1, paddedCount - 2 - offset));
  }
  return faces;
}

export function bookletFaces(pages: readonly PageRef[], binding: Binding): Face[] {
  const paddedCount = Math.ceil(pages.length / 4) * 4;
  return bookletSlots(paddedCount, binding).map(([left, right]) => [pages[left] ?? null, pages[right] ?? null]);
}

export function twoUpFaces(pages: readonly PageRef[]): Face[] {
  const faces: Face[] = [];
  for (let index = 0; index < pages.length; index += 2) {
    faces.push([pages[index], pages[index + 1] ?? null]);
  }
  return faces;
}

export function restoreBooklet(
  pages: readonly PageRef[], format: BookletFormat, binding: Binding, padding: number, createId: () => string,
): PageRef[] {
  const count = pages.length * (format === 'spreads' ? 2 : 1);
  if (!count || count % 4 !== 0 || !Number.isInteger(padding) || padding < 0 || padding > 3) return [];

  const printOrder = format === 'spreads' ? pages.flatMap((page) => splitPage(page, true, createId)) : pages;
  const readingOrder = new Array<PageRef>(count);
  bookletSlots(count, binding).flat().forEach((readingIndex, slotIndex) => {
    readingOrder[readingIndex] = printOrder[slotIndex];
  });
  return readingOrder.slice(0, count - padding);
}

export function fitPage(page: Pick<PageRef, 'width' | 'height'>, width: number, height: number) {
  const scale = Math.min(1, width / page.width, height / page.height);
  const fittedWidth = page.width * scale;
  const fittedHeight = page.height * scale;
  return {
    scale,
    width: fittedWidth,
    height: fittedHeight,
    x: (width - fittedWidth) / 2,
    y: (height - fittedHeight) / 2,
  };
}

export function sizeKey(page: Pick<PageRef, 'width' | 'height'>): string {
  return `${page.width.toFixed(3)}x${page.height.toFixed(3)}`;
}

export function sizeLabel(width: number, height: number): string {
  const mm = (points: number) => Number((points * 25.4 / 72).toFixed(1));
  return `${mm(width)} × ${mm(height)} mm`;
}
