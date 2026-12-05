export interface PageRef {
  id: string;
  fileId: string;
  index: number;
  width: number;
  height: number;
}

export type Binding = 'left' | 'right';
export type Face = [PageRef | null, PageRef | null];

export function fileOrder(pages: readonly PageRef[]): string[] {
  return [...new Set(pages.map((page) => page.fileId))];
}

export function movePage(pages: PageRef[], id: string, targetId: string): PageRef[] {
  const from = pages.findIndex((page) => page.id === id);
  const to = pages.findIndex((page) => page.id === targetId);
  if (from === -1 || to === -1 || from === to) return pages;

  const next = [...pages];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function moveFile(pages: PageRef[], id: string, targetId: string): PageRef[] {
  const order = fileOrder(pages);
  const from = order.indexOf(id);
  const to = order.indexOf(targetId);
  if (from === -1 || to === -1 || from === to) return pages;

  order.splice(to, 0, ...order.splice(from, 1));
  const nextFile = order[to + 1];
  const moving = pages.filter((page) => page.fileId === id);
  const remaining = pages.filter((page) => page.fileId !== id);
  const position = nextFile ? remaining.findIndex((page) => page.fileId === nextFile) : remaining.length;
  return [...remaining.slice(0, position), ...moving, ...remaining.slice(position)];
}

export function bookletFaces(pages: readonly PageRef[], binding: Binding): Face[] {
  const paddedCount = Math.ceil(pages.length / 4) * 4;
  const faces: Face[] = [];
  const pair = (left: number, right: number): Face => {
    const slots: Face = [pages[left] ?? null, pages[right] ?? null];
    return binding === 'right' ? [slots[1], slots[0]] : slots;
  };

  for (let sheet = 0; sheet < paddedCount / 4; sheet += 1) {
    const offset = 2 * sheet;
    faces.push(pair(paddedCount - 1 - offset, offset));
    faces.push(pair(offset + 1, paddedCount - 2 - offset));
  }
  return faces;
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
