import assert from 'node:assert/strict';
import test from 'node:test';
import { bookletFaces, fileOrder, fitPage, moveFile, movePage } from '../src/layout.ts';

function makePage(fileId, index) {
  return { id: `${fileId}:${index}`, fileId, index, width: 210, height: 297 };
}

test('pages move across source files in either direction', () => {
  const a = makePage('A', 0);
  const b = makePage('B', 0);
  const c = makePage('C', 0);
  assert.deepEqual(movePage([a, b, c], a.id, c.id), [b, c, a]);
  assert.deepEqual(movePage([a, b, c], c.id, a.id), [c, a, b]);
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

test('mixed page sizes shrink proportionally and center, with no enlargement', () => {
  assert.deepEqual(fitPage({ width: 200, height: 100 }, 100, 150),
    { scale: 0.5, width: 100, height: 50, x: 0, y: 50 });
  assert.deepEqual(fitPage({ width: 40, height: 60 }, 100, 150),
    { scale: 1, width: 40, height: 60, x: 30, y: 45 });
});
