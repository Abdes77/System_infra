// The keyboard sensor of the board: dnd-kit's `KeyboardSensor` with one change, it listens for the
// keys of the drag from the moment the drag starts.
//
// dnd-kit's sensor starts the drag first (the card is lifted, `aria-pressed` is set, the overlay
// shows and the column is announced, all in the task of the Space that lifted it) and adds its
// `keydown` listener only in a later task (`setTimeout`), so that the Space still on its way to the
// document does not reach the listener and drop the card at once. An arrow key the browser handles
// before that task is lost: the board says the card is lifted, the user presses an arrow, and the
// card stays where it was. Browsers handle input before timers, so under load that is not rare
// (e2e/crm.spec.ts failed so in CI: "is over Proposal." stayed after ArrowRight). This sensor adds
// the listener at once and skips the one event that started the drag instead.
import { KeyboardSensor, type KeyboardSensorProps } from '@dnd-kit/core';

/**
 * The members of dnd-kit's `KeyboardSensor` that `attach` uses. Its typings mark them private;
 * they are plain members at run time, set by its constructor before it calls `attach`.
 */
interface KeyboardSensorInternals {
  props: KeyboardSensorProps;
  listeners: { add(eventName: string, handler: (event: Event) => void): void };
  windowListeners: { add(eventName: string, handler: (event: Event) => void): void };
  handleStart(): void;
  handleKeyDown(event: Event): void;
  handleCancel(event: Event): void;
}

/** The board's keyboard sensor: the keys of a drag count from the lift on. */
export class ColumnKeyboardSensor extends KeyboardSensor {}

// `attach` is private in dnd-kit's typings, so it is replaced on the prototype rather than declared
// in the class. dnd-kit's constructor calls it once, after binding the handlers.
Object.defineProperty(ColumnKeyboardSensor.prototype, 'attach', {
  configurable: true,
  writable: true,
  value: function attach(this: KeyboardSensorInternals) {
    this.handleStart();
    this.windowListeners.add('resize', this.handleCancel);
    this.windowListeners.add('visibilitychange', this.handleCancel);
    // The Space that started the drag is still on its way to the document: skip that one event.
    const lift = this.props.event;
    this.listeners.add('keydown', (event) => {
      if (event !== lift) this.handleKeyDown(event);
    });
  },
});
