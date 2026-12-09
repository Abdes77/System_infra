// The board's keyboard drag takes the keys pressed right after the lift. dnd-kit's own keyboard
// sensor adds its key listener only in a task after the lift, so an arrow key the browser handles
// first was lost while the board already said the card was lifted (e2e/crm.spec.ts, TFX1S01b).
import { KeyboardSensor, type KeyboardSensorProps } from '@dnd-kit/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { columnKeyboardOptions } from '../../src/blocks/board/dnd.ts';
import { ColumnKeyboardSensor } from '../../src/blocks/board/keyboard.ts';

const rect = (left: number) => ({
  left,
  width: 100,
  top: 0,
  height: 100,
  right: left + 100,
  bottom: 100,
});
const ids = ['column:a', 'column:b'];

/**
 * Starts a keyboard drag of a card in column a, the way dnd-kit does it: the sensor is made while
 * the Space that lifts the card is being handled, and that Space then reaches the document.
 */
function lift(Sensor: typeof KeyboardSensor) {
  const card = document.createElement('div');
  document.body.append(card);
  const space = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true });
  const seen = { started: 0, moves: [] as { x: number; y: number }[], ends: 0, cancels: 0 };
  const props = {
    active: 'card',
    activeNode: {
      id: 'card',
      key: 'card',
      node: { current: card },
      activatorNode: { current: card },
      data: { current: {} },
    },
    event: space,
    options: columnKeyboardOptions,
    context: {
      current: {
        collisionRect: rect(0),
        droppableRects: new Map([
          ['column:a', rect(0)],
          ['column:b', rect(200)],
        ]),
        droppableContainers: Object.assign(
          ids.map((id) => ({ id })),
          { getEnabled: () => ids.map((id) => ({ id })) },
        ),
        scrollableAncestors: [],
      },
    },
    onStart: () => {
      seen.started += 1;
    },
    onMove: (to: { x: number; y: number }) => {
      seen.moves.push(to);
    },
    onEnd: () => {
      seen.ends += 1;
    },
    onCancel: () => {
      seen.cancels += 1;
    },
    onPending: () => {},
    onAbort: () => {},
  } as unknown as KeyboardSensorProps;
  new Sensor(props);
  card.dispatchEvent(space);
  const press = (code: string) =>
    card.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  return { seen, press };
}

// The timers are fake, so that "the tasks after the lift" run exactly where a test says.
const nextTasks = () => vi.runOnlyPendingTimers();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the board keyboard sensor', () => {
  it('moves the card on an arrow key pressed right after the lift, before any other task', () => {
    const { seen, press } = lift(ColumnKeyboardSensor);
    expect(seen.started).toBe(1);
    press('ArrowRight');
    expect(seen.moves).toEqual([{ x: 200, y: 0 }]);
    press('Escape');
  });

  it('does not drop the card on the Space that lifted it, and drops it on the next one', () => {
    const { seen, press } = lift(ColumnKeyboardSensor);
    expect(seen.ends).toBe(0);
    nextTasks();
    expect(seen.ends).toBe(0);
    press('ArrowRight');
    press('Space');
    expect(seen.moves).toHaveLength(1);
    expect(seen.ends).toBe(1);
    // The drag is over: its listener is gone, also after the next task.
    nextTasks();
    press('ArrowRight');
    press('Space');
    expect(seen.moves).toHaveLength(1);
    expect(seen.ends).toBe(1);
  });

  it('cancels on Escape at once', () => {
    const { seen, press } = lift(ColumnKeyboardSensor);
    press('Escape');
    expect(seen.cancels).toBe(1);
    expect(seen.ends).toBe(0);
  });

  it('is needed: dnd-kit’s own sensor loses an arrow key pressed before its next task', () => {
    // The cause. If an update of @dnd-kit/core listens at once, this fails and the board's own
    // sensor can go.
    const { seen, press } = lift(KeyboardSensor);
    press('ArrowRight');
    expect(seen.moves).toEqual([]);
    nextTasks();
    press('ArrowRight');
    expect(seen.moves).toEqual([{ x: 200, y: 0 }]);
    press('Escape');
  });
});
