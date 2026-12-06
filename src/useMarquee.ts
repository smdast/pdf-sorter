import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

interface Point {
  x: number;
  y: number;
}

interface Gesture {
  pointerId: number;
  area: HTMLDivElement;
  start: Point;
  cursor: Point;
  initialCursor: Point;
  base: ReadonlySet<string>;
  additive: boolean;
  active: boolean;
}

function paint({ area, start, cursor, base, additive }: Gesture) {
  const bounds = area.getBoundingClientRect();
  const x = start.x - window.scrollX;
  const y = start.y - window.scrollY;
  const left = Math.max(bounds.left, Math.min(x, cursor.x));
  const right = Math.min(bounds.right, Math.max(x, cursor.x));
  const top = Math.max(bounds.top, Math.min(y, cursor.y));
  const bottom = Math.min(bounds.bottom, Math.max(y, cursor.y));
  const ids = new Set(additive ? base : undefined);

  for (const card of area.querySelectorAll<HTMLElement>('[data-page-id]')) {
    const box = card.getBoundingClientRect();
    if (box.left < right && box.right > left && box.top < bottom && box.bottom > top) {
      ids.add(card.dataset.pageId!);
    }
  }
  return { ids, box: { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) } };
}

export function useMarquee(
  selected: ReadonlySet<string>, onSelect: (ids: Set<string>) => void, disabled: boolean,
) {
  const gesture = useRef<Gesture | null>(null);
  const [frame, setFrame] = useState<ReturnType<typeof paint> | null>(null);

  const cancel = useCallback(() => {
    const drag = gesture.current;
    if (!drag) return false;
    gesture.current = null;
    setFrame(null);
    if (drag.area.hasPointerCapture(drag.pointerId)) drag.area.releasePointerCapture(drag.pointerId);
    return true;
  }, []);

  useEffect(() => {
    function onScroll() {
      const drag = gesture.current;
      if (drag?.active) setFrame(paint(drag));
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && cancel()) event.preventDefault();
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cancel]);

  useEffect(() => {
    if (disabled) cancel();
  }, [disabled, cancel]);

  function updateCursor(event: PointerEvent<HTMLDivElement>, drag: Gesture) {
    drag.cursor = { x: event.clientX, y: event.clientY };
    drag.active ||= Math.hypot(drag.cursor.x - drag.initialCursor.x, drag.cursor.y - drag.initialCursor.y) >= 4;
  }

  return {
    frame,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (disabled || gesture.current || event.pointerType !== 'mouse' || event.button !== 0) return;
        if ((event.target as Element).closest('[data-page-id], button, input, label')) return;
        event.preventDefault();
        const cursor = { x: event.clientX, y: event.clientY };
        gesture.current = {
          pointerId: event.pointerId,
          area: event.currentTarget,
          start: { x: cursor.x + window.scrollX, y: cursor.y + window.scrollY },
          cursor,
          initialCursor: cursor,
          base: selected,
          additive: event.ctrlKey || event.metaKey || event.shiftKey,
          active: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const drag = gesture.current;
        if (drag?.pointerId !== event.pointerId) return;
        updateCursor(event, drag);
        if (drag.active) setFrame(paint(drag));
      },
      onPointerUp(event: PointerEvent<HTMLDivElement>) {
        const drag = gesture.current;
        if (drag?.pointerId !== event.pointerId) return;
        updateCursor(event, drag);
        if (drag.active) onSelect(paint(drag).ids);
        else if (!drag.additive) onSelect(new Set());
        cancel();
      },
      onPointerCancel(event: PointerEvent<HTMLDivElement>) {
        if (gesture.current?.pointerId === event.pointerId) cancel();
      },
      onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
        if (gesture.current?.pointerId === event.pointerId) cancel();
      },
    },
  };
}
