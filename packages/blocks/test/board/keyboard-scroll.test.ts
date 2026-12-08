// The keyboard drag of the board scrolls at once when the next column is out of view: with a
// smooth scroll the columns kept moving under the card after the board had announced a column, and
// Space could drop the card on another column than the one announced (T01CS06).
import { describe, expect, it } from 'vitest';
import { columnKeyboard, columnKeyboardOptions } from '../../src/blocks/board/dnd.ts';

describe('columnKeyboardOptions', () => {
  it('scrolls without animation and keeps the keys and the column rule', () => {
    expect(columnKeyboardOptions.scrollBehavior).toBe('instant');
    expect(columnKeyboardOptions.coordinateGetter).toBe(columnKeyboard);
    expect(columnKeyboardOptions.keyboardCodes).toEqual({
      start: ['Space'],
      cancel: ['Escape'],
      end: ['Space', 'Enter'],
    });
  });
});
