import { AnnotationMode, GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, PDFName, clip, degrees, endPath, popGraphicsState, pushGraphicsState, rectangle, type PDFPage } from 'pdf-lib';
import { bookletFaces, fitPage, pagePlacement, rotateRect, twoUpFaces, type Binding, type PageRef, type PdfPageRef } from './layout.ts';

GlobalWorkerOptions.workerSrc = workerUrl;
const assets = new URL('./pdfjs/', window.location.href).href;

export interface Source {
  id: string;
  file: File;
  document: PDFDocumentProxy;
  dispose: () => Promise<void>;
  booklet?: BookletInfo;
}

export interface BookletInfo {
  binding: Binding;
  pages: number;
}

function readBookletInfo(document: PDFDocument): BookletInfo | undefined {
  try {
    const tag = /^PDF Sorter booklet v1: (left|right), ([1-9]\d*)$/.exec(document.getSubject() ?? '');
    if (!tag) return undefined;
    const pages = Number(tag[2]);
    if (Number.isSafeInteger(pages) && Math.ceil(pages / 4) * 2 === document.getPageCount()) {
      return { binding: tag[1] as Binding, pages };
    }
  } catch {
    // Optional metadata should not prevent opening the PDF.
  }
}

export function openPdfDocument(bytes: ArrayBuffer) {
  return getDocument({
    data: new Uint8Array(bytes),
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  });
}

export async function readSource(file: File): Promise<{ source: Source; pages: PdfPageRef[] }> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    throw new Error('PDFファイルを選んでください。');
  }
  const bytes = await file.arrayBuffer();
  const original = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true }).catch(() => {
    throw new Error('PDFを読み込めません。ファイルが壊れている可能性があります。');
  });
  if (original.isEncrypted) {
    throw new Error('保護されたPDFです。保護を解除したファイルを選んでください。');
  }

  const task = openPdfDocument(bytes);
  try {
    const document = await task.promise;
    if (document.numPages !== original.getPageCount() || document.numPages === 0) {
      throw new Error('ページを読み込めません。');
    }

    const id = crypto.randomUUID();
    const pages: PdfPageRef[] = [];
    for (let index = 0; index < document.numPages; index += 1) {
      const page = await document.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      if (![width, height].every((size) => Number.isFinite(size) && size > 0)) {
        throw new Error('有効なページ寸法を取得できません。');
      }
      pages.push({ id: `${id}:${index}`, kind: 'pdf', fileId: id, index, width, height });
    }
    return { source: { id, file, document, dispose: () => task.destroy(), booklet: readBookletInfo(original) }, pages };
  } catch (error) {
    await task.destroy().catch(() => {});
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new Error('パスワード付きPDFです。保護を解除したファイルを選んでください。');
    }
    throw new Error('ページを読み込めません。ファイルが壊れている可能性があります。');
  }
}

export function renderPageCanvas(page: PDFPageProxy, ref: PdfPageRef, scale: number, canvas: HTMLCanvasElement) {
  canvas.width = Math.max(1, Math.ceil(ref.width * scale));
  canvas.height = Math.max(1, Math.ceil(ref.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { region, rotation, offset, width, height } = pagePlacement(ref);
  if (!width || !height || offset.x >= ref.width || offset.y >= ref.height ||
    offset.x + width <= 0 || offset.y + height <= 0) return;

  const base = page.getViewport({ scale: 1 });
  const view = rotateRect(region, base.width, base.height, rotation);
  const viewport = page.getViewport({
    scale,
    rotation: (page.rotate + rotation) % 360,
    offsetX: (offset.x - view.x) * scale,
    offsetY: (offset.y - view.y) * scale,
  });
  ctx.save();
  ctx.beginPath();
  ctx.rect(offset.x * scale, offset.y * scale, width * scale, height * scale);
  ctx.clip();
  try {
    const task = page.render({ canvas, viewport, intent: 'print', annotationMode: AnnotationMode.ENABLE });
    return { promise: task.promise.finally(() => ctx.restore()), cancel: () => task.cancel() };
  } catch (error) {
    ctx.restore();
    throw error;
  }
}

async function printableImage(source: Source, ref: PdfPageRef, scale: number) {
  const page = await source.document.getPage(ref.index + 1);
  const resolution = Math.min(300 / 72 * scale, 8192 / Math.max(ref.width, ref.height));
  const canvas = document.createElement('canvas');
  try {
    await renderPageCanvas(page, ref, resolution, canvas)?.promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('ページを画像に変換できません。');
    return await blob.arrayBuffer();
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export type ExportMode = { type: 'normal' }
  | { type: 'booklet'; binding: Binding; width: number; height: number }
  | { type: 'two-up'; width: number; height: number };

export async function exportPdf(
  pages: PageRef[],
  sources: ReadonlyMap<string, Source>,
  mode: ExportMode,
  progress: (completed: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const destination = await PDFDocument.create();
  const originals = new Map<string, PDFDocument>();
  let completed = 0;

  async function withPage(
    ref: PdfPageRef,
    use: (source: Source, original: PDFDocument, annotations: boolean) => Promise<void>,
  ) {
    const source = sources.get(ref.fileId)!;
    try {
      let original = originals.get(source.id);
      if (!original) {
        original = await PDFDocument.load(await source.file.arrayBuffer(), { updateMetadata: false });
        originals.set(source.id, original);
      }
      const proxy = await source.document.getPage(ref.index + 1);
      const annotations = await proxy.getAnnotations({ intent: 'print' });
      await use(source, original, annotations.length > 0);
      progress(++completed);
    } catch (error) {
      console.error(error);
      throw new Error(`${source.file.name} の ${ref.index + 1} ページを書き出せませんでした。`);
    }
  }

  if (mode.type === 'normal') {
    for (const ref of pages) {
      if (ref.kind === 'blank') {
        destination.addPage([ref.width, ref.height]);
        progress(++completed);
        continue;
      }
      await withPage(ref, async (source, original, annotations) => {
        if (annotations) {
          const image = await destination.embedPng(await printableImage(source, ref, 1));
          destination.addPage([ref.width, ref.height]).drawImage(image, {
            x: 0, y: 0, width: ref.width, height: ref.height,
          });
          return;
        }
        if (ref.region || ref.rotation || ref.offset) {
          const sheet = destination.addPage([ref.width, ref.height]);
          await drawVectorPage(destination, sheet, original.getPage(ref.index), source, ref, 0, 0, 1);
          return;
        }
        const [page] = await destination.copyPages(original, [ref.index]);
        page.node.delete(PDFName.of('Annots'));
        page.node.delete(PDFName.of('AA'));
        destination.addPage(page);
      });
    }
  } else {
    const faces = mode.type === 'booklet' ? bookletFaces(pages, mode.binding) : twoUpFaces(pages);
    if (mode.type === 'booklet') destination.setSubject(`PDF Sorter booklet v1: ${mode.binding}, ${pages.length}`);
    const slotWidth = mode.width / 2;
    for (const face of faces) {
      const sheet = destination.addPage([mode.width, mode.height]);
      for (const [position, ref] of face.entries()) {
        if (!ref) continue;
        if (ref.kind === 'blank') {
          progress(++completed);
          continue;
        }
        const fit = fitPage(ref, slotWidth, mode.height);
        const x = position * slotWidth + fit.x;
        await withPage(ref, async (source, original, annotations) => {
          if (annotations) {
            const image = await destination.embedPng(await printableImage(source, ref, fit.scale));
            sheet.drawImage(image, { x, y: fit.y, width: fit.width, height: fit.height });
            return;
          }
          await drawVectorPage(destination, sheet, original.getPage(ref.index), source, ref, x, fit.y, fit.scale);
        });
      }
    }
  }

  return new Uint8Array(await destination.save());
}

async function drawVectorPage(
  destination: PDFDocument, sheet: PDFPage, original: PDFPage, source: Source, ref: PdfPageRef,
  x: number, y: number, scale: number,
) {
  if (!original.node.Contents()) return; // A blank PDF page may have no content stream.
  const { region, rotation: turn, offset, width, height } = pagePlacement(ref);
  if (!width || !height || offset.x >= ref.width || offset.y >= ref.height ||
    offset.x + width <= 0 || offset.y + height <= 0) return;
  const page = await source.document.getPage(ref.index + 1);
  let [left, bottom, right, top] = page.view;
  if (ref.region) {
    const viewport = page.getViewport({ scale: 1 });
    const [x0, y0] = viewport.convertToPdfPoint(region.x, region.y);
    const [x1, y1] = viewport.convertToPdfPoint(region.x + region.width, region.y + region.height);
    left = Math.min(x0, x1);
    bottom = Math.min(y0, y1);
    right = Math.max(x0, x1);
    top = Math.max(y0, y1);
  }
  const embedded = await destination.embedPage(original, { left, bottom, right, top });
  const rotation = (page.rotate + turn) % 360;
  const outputScale = scale * page.userUnit;

  // PDF rotation is clockwise. The offsets put the rotated bounding box back in its slot.
  if (ref.offset) {
    sheet.pushOperators(pushGraphicsState(), rectangle(x, y, ref.width * scale, ref.height * scale), clip(), endPath());
  }
  sheet.drawPage(embedded, {
    x: x + (offset.x + (rotation === 180 || rotation === 270 ? width : 0)) * scale,
    y: y + (ref.height - offset.y - height + (rotation === 90 || rotation === 180 ? height : 0)) * scale,
    xScale: outputScale,
    yScale: outputScale,
    rotate: degrees(-rotation),
  });
  if (ref.offset) sheet.pushOperators(popGraphicsState());
}
