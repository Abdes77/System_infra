// What a card of one setting and the form of a whole module share when they write: one write at a
// time, what it ended with, and where the focus goes when the button that was pressed is gone.
import { useEffect, useRef, useState } from 'react';
import type { BlockDataError } from '../../hooks.ts';
import type { SettingsOutcome } from '../../modules.ts';

/** What the last press ended with; an error is a refusal. */
export type Note = 'saved' | 'resetDone' | 'conflict' | 'changed' | BlockDataError;

/** The refusal a note stands for. */
export const refusalOf = (note: Note | null): BlockDataError | null =>
  typeof note === 'object' ? note : null;

/** `home`: where the focus goes. */
export function useWriting(home: () => HTMLElement | null) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const sending = useRef(false);
  const acted = useRef(false);
  /** What had the focus at the press: the button, or the body where a click gives it none. */
  const pressed = useRef<Element | null>(null);
  /** The press has ended with the focus still on its button. */
  const stayed = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // A control that was used and then went away or was disabled hands the focus to its setting. It may
  // go later than the press ends, with the read that follows (a conflict, a reset), so it is watched
  // until then or until the person is somewhere else.
  useEffect(() => {
    if (!acted.current || busy) return;
    const active = document.activeElement;
    const nowhere = !active?.isConnected || active === document.body;
    const button = pressed.current;
    const stands =
      button?.isConnected && button !== document.body && !(button as HTMLButtonElement).disabled;
    if (stands && active === button) {
      stayed.current = true;
      return;
    }
    acted.current = false;
    // A browser may take the focus from a button while it is disabled, and does not give it back.
    // From one that kept it and stands, only the person took it.
    if (stands ? nowhere && !stayed.current : nowhere || active === button) home()?.focus();
  });

  const act = () => {
    acted.current = true;
    stayed.current = false;
    pressed.current = document.activeElement;
  };

  return {
    busy,
    note,
    setNote,
    /** A button that writes nothing was pressed and may go. */
    press: act,
    /**
     * One write at a time: the guard holds before the buttons are drawn disabled. An answer that
     * comes after the block was left changes nothing.
     */
    async write(
      run: () => Promise<SettingsOutcome> | undefined,
      ended: (outcome: SettingsOutcome) => Note,
    ): Promise<void> {
      if (sending.current) return;
      sending.current = true;
      act();
      setBusy(true);
      setNote(null);
      try {
        const outcome = await run();
        if (outcome && here.current) setNote(ended(outcome));
      } finally {
        sending.current = false;
        setBusy(false);
      }
    },
  };
}
