import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bookletFaces, fileOrder, fitPage, insertBlankPage, moveFile, movePages,
  pagePlacement, restoreBooklet, rotatePage, shiftPage, splitPages, twoUpFaces,
} from '../src/layout.ts';

function makePage(fileId, index) {
  return { id: `${fileId}:${index}`, kind: 'pdf', fileId, index, width: 210, height: 297 };
}

test('long-edge splits keep the other dimension and replace only selected pages in order', () => {
  const a3 = { ...makePage('A', 0), width: 420, height: 297 };
  const tall = { ...makePage('A', 1), width: 250, height: 390 };
  const untouched = makePage('B', 0);
  let counter = 0;
  const split = splitPages([a3, untouched, tall], new Set([a3.id, tall.id]), 'auto', false, () => `half-${++counter}`);
  assert.equal(split.pages[2], untouched);
  assert.deepEqual([...split.created], ['half-1', 'half-2', 'half-3', 'half-4']);
  assert.deepEqual(split.pages.filter((page) => page.region).map((page) => [page.width, page.height, page.region]), [
    [210, 297, { x: 0, y: 0, width: 210, height: 297, part: '左' }],
    [210, 297, { x: 210, y: 0, width: 210, height: 297, part: '右' }],
    [250, 195, { x: 0, y: 0, width: 250, height: 195, part: '上' }],
    [250, 195, { x: 0, y: 195, width: 250, height: 195, part: '下' }],
  ]);
});

test('a repeated split uses the existing origin and can reverse the output order', () => {
  const piece = { ...makePage('A', 0), region: { x: 210, y: 30, width: 210, height: 297, part: '右' } };
  const blank = insertBlankPage([], 'blank')[0];
  let counter = 0;
  const split = splitPages([piece, blank], new Set([piece.id, blank.id]), 'top-bottom', true, () => `half-${++counter}`);
  assert.deepEqual(split.pages.slice(0, 2).map((page) => page.region), [
    { x: 210, y: 178.5, width: 210, height: 148.5, part: '下' },
    { x: 210, y: 30, width: 210, height: 148.5, part: '上' },
  ]);
  assert.deepEqual(split.pages.slice(2).map((page) => [page.kind, page.width, page.height]), [
    ['blank', blank.width, blank.height / 2], ['blank', blank.width, blank.height / 2],
  ]);
});

test('rotation swaps the sheet sides and rotates an existing content offset', () => {
  const page = shiftPage(makePage('A', 0), 12, -8);
  const turned = rotatePage(page, 90);
  assert.deepEqual([turned.width, turned.height, turned.rotation, turned.offset],
    [297, 210, 90, { x: 8, y: 12 }]);
  assert.deepEqual(pagePlacement(turned).region, { x: 0, y: 0, width: 210, height: 297 });
  assert.deepEqual(rotatePage(turned, -90).offset, page.offset);
});

test('splitting a rotated shifted sheet retains the visible content of each half', () => {
  const source = { ...makePage('A', 0), width: 420, height: 297 };
  const transformed = shiftPage(rotatePage(source, 90), 11, 20);
  let id = 0;
  const result = splitPages([transformed], new Set([source.id]), 'top-bottom', false, () => `half-${++id}`);
  assert.deepEqual(result.pages.map((part) => [part.region, part.offset]), [
    [{ x: 0, y: 11, width: 190, height: 286, part: '上' }, { x: 11, y: 20 }],
    [{ x: 190, y: 11, width: 210, height: 286, part: '下' }, { x: 11, y: 0 }],
  ]);
});

test('pages move across source files in either direction', () => {
  const a = makePage('A', 0);
  const b = makePage('B', 0);
  const c = makePage('C', 0);
  assert.deepEqual(movePages([a, b, c], new Set([a.id]), c.id, true), [b, c, a]);
  assert.deepEqual(movePages([a, b, c], new Set([c.id]), a.id, false), [c, a, b]);
});

test('nonconsecutive selected pages move together in document order', () => {
  const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map((fileId) => makePage(fileId, 0));
  const pages = [a, b, c, d, e];
  const selected = new Set([d.id, b.id]);
  assert.deepEqual(movePages(pages, selected, a.id, false), [b, d, a, c, e]);
  assert.deepEqual(movePages(pages, selected, e.id, true), [a, c, e, b, d]);
  assert.equal(movePages(pages, selected, b.id, true), pages);
  assert.equal(movePages(pages, new Set([a.id]), b.id, false), pages);
});

test('an inserted blank borrows its preceding size and occupies a real booklet position', () => {
  const a = makePage('A', 0);
  const b = makePage('B', 0);
  const solo = insertBlankPage([], 'first');
  assert.equal(solo[0].width, 210 * 72 / 25.4);
  const pages = insertBlankPage([a, b], 'blank', a.id);
  const blank = { kind: 'blank', id: 'blank', width: a.width, height: a.height };
  assert.deepEqual(pages, [a, blank, b]);
  assert.deepEqual(fileOrder(pages), ['A', 'B']);
  assert.deepEqual(bookletFaces(pages, 'left'), [[null, a], [blank, b]]);
  assert.deepEqual(insertBlankPage([a, b], 'blank'), [a, b, blank]);
});

test('only the file that moves becomes contiguous', () => {
  const [a, aa, b, bb, c, cc] = ['A', 'A', 'B', 'B', 'C', 'C'].map((file, index) => makePage(file, index));
  const mixed = [aa, b, c, a, bb, cc];
  assert.deepEqual(fileOrder(mixed), ['A', 'B', 'C']);
  assert.deepEqual(moveFile(mixed, 'A', 'B'), [b, aa, a, c, bb, cc]);
  assert.deepEqual(moveFile(mixed, 'A', 'C'), [b, c, bb, cc, aa, a]);
  assert.deepEqual(moveFile(mixed, 'C', 'A'), [c, cc, aa, b, a, bb]);
  assert.equal(moveFile(mixed, 'A', 'A'), mixed);
});

const cases = [
  [1, [[null, 1], [null, null]]],
  [4, [[4, 1], [2, 3]]],
  [5, [[null, 1], [2, null], [null, 3], [4, 5]]],
  [8, [[8, 1], [2, 7], [6, 3], [4, 5]]],
];
for (const [count, expected] of cases) {
  test(`booklet with ${count} pages, both binding directions`, () => {
    const pages = Array.from({ length: count }, (_, index) => makePage('A', index));
    const labels = (faces) => faces.map((face) => face.map((page) => page ? page.index + 1 : null));
    assert.deepEqual(labels(bookletFaces(pages, 'left')), expected);
    assert.deepEqual(labels(bookletFaces(pages, 'right')), expected.map(([left, right]) => [right, left]));
  });
}

test('restores a two-sheet left-bound booklet that has already been split', () => {
  const printOrder = [8, 1, 2, 7, 6, 3, 4, 5].map((index) => makePage('booklet', index));
  const restored = restoreBooklet(printOrder, 'single', 'left', 2, () => assert.fail('Single pages keep their ids'));
  assert.deepEqual(restored.map((page) => page.index), [1, 2, 3, 4, 5, 6]);
  assert.equal(restored[0], printOrder[1]);
});

test('restores right-bound spreads, splitting left/right even for narrow sheets', () => {
  const printOrder = [0, 1, 2, 3].map((index) => makePage('booklet', index));
  let id = 0;
  const restored = restoreBooklet(printOrder, 'spreads', 'right', 1, () => `crop-${++id}`);
  assert.deepEqual(restored.map((page) => [page.index, page.region.part]), [
    [0, '左'], [1, '右'], [2, '左'], [3, '右'], [3, '左'], [2, '右'], [1, '左'],
  ]);
  assert.ok(restored.every((page) => page.width === 105 && page.height === 297));
  assert.equal(new Set(restored.map((page) => page.id)).size, restored.length);
});

test('keeps authored blanks and rejects incomplete input or invalid padding', () => {
  const printOrder = [4, 1, 2, 3].map((index) => makePage('booklet', index));
  printOrder[2] = insertBlankPage([], 'authored-blank')[0];
  assert.equal(restoreBooklet(printOrder, 'single', 'left', 1, () => 'unused')[1].id, 'authored-blank');
  assert.deepEqual(restoreBooklet(printOrder.slice(0, 1), 'spreads', 'left', 0, () => 'unused'), []);
  assert.deepEqual(restoreBooklet(printOrder.slice(0, 3), 'single', 'left', 0, () => 'unused'), []);
  assert.deepEqual(restoreBooklet(printOrder, 'single', 'left', 4, () => 'unused'), []);
});

test('two-up export follows the edited order and leaves only the final unused slot blank', () => {
  const [a, b, c] = [0, 1, 2].map((index) => makePage('A', index));
  const authoredBlank = insertBlankPage([], 'blank')[0];
  assert.deepEqual(twoUpFaces([c, authoredBlank, a, b]), [[c, authoredBlank], [a, b]]);
  assert.deepEqual(twoUpFaces([c, a, b]), [[c, a], [b, null]]);
  assert.deepEqual(twoUpFaces([]), []);
});

test('mixed page sizes shrink proportionally and center, with no enlargement', () => {
  assert.deepEqual(fitPage({ width: 200, height: 100 }, 100, 150),
    { scale: 0.5, width: 100, height: 50, x: 0, y: 50 });
  assert.deepEqual(fitPage({ width: 40, height: 60 }, 100, 150),
    { scale: 1, width: 40, height: 60, x: 30, y: 45 });
});
