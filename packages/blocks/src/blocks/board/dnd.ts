// The drag and drop rules of the board that do not need React: which column a drag is over, and
// where an arrow key sends a keyboard drag. Pure functions over the geometry `@dnd-kit/core` gives.
import type {
  CollisionDetection,
  KeyboardCoordinateGetter,
  KeyboardSensorOptions,
} from '@dnd-kit/core';
import { nextCentre } from './model.ts';

/**
 * The column whose centre is nearest to the pointer (to the dragged card, in a keyboard drag).
 * Columns stand side by side, so only the horizontal position matters; a card dropped above or
 * below the cards of a column is still dropped on that column.
 */
export const columnCollision: CollisionDetection = ({
  collisionRect,
  droppableRects,
  droppableContainers,
  pointerCoordinates,
}) => {
  const x = pointerCoordinates?.x ?? collisionRect.left + collisionRect.width / 2;
  let best: (typeof droppableContainers)[number] | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const container of droppableContainers) {
    const rect = droppableRects.get(container.id);
    if (!rect) continue;
    const distance = Math.abs(rect.left + rect.width / 2 - x);
    if (distance < bestDistance) {
      best = container;
      bestDistance = distance;
    }
  }
  return best ? [{ id: best.id, data: { droppableContainer: best, value: bestDistance } }] : [];
};

/** Arrow left and right move the dragged card to the next column on that side. */
export const columnKeyboard: KeyboardCoordinateGetter = (
  event,
  { context: { collisionRect, droppableRects, droppableContainers } },
) => {
  const dir = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
  if (!dir || !collisionRect) return undefined;
  const centres: number[] = [];
  for (const container of droppableContainers.getEnabled()) {
    const rect = droppableRects.get(container.id);
    if (rect) centres.push(rect.left + rect.width / 2);
  }
  const x = collisionRect.left + collisionRect.width / 2;
  const target = nextCentre(centres, x, dir);
  if (target === undefined) return undefined;
  return { x: collisionRect.left + (target - x), y: collisionRect.top };
};

/**
 * The keyboard drag of the board: Space lifts, the arrow keys move a column, Space or Enter
 * drops, Escape cancels. When the columns are wider than the screen, an arrow key scrolls the page
 * or the board instead of moving the card; that scroll is instant, so the column announced as the
 * one the card is over is the column it is dropped on. With the default smooth scroll the column
 * under the card kept changing while the scroll ran, and a drop right after the announcement
 * could land on another column.
 */
export const BOARD_KEYBOARD: KeyboardSensorOptions = {
  coordinateGetter: columnKeyboard,
  keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
  scrollBehavior: 'instant',
};
