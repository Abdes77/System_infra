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

/** `home`: where the focus goes; `going`: the element is still there and goes with the next read. */
export function useWriting(home: () => HTMLElement | null, going?: (active: Element) => boolean) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const sending = useRef(false);
  const acted = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // A control that was used and then went away or was disabled hands the focus to its setting.
  useEffect(() => {
    if (!acted.current || busy) return;
    acted.current = false;
    const active = document.activeElement;
    const lost =
      !active?.isConnected ||
      active === document.body ||
      (active as HTMLButtonElement).disabled ||
      going?.(active);
    if (lost) home()?.focus();
  });

  return {
    busy,
    note,
    setNote,
    /** A button that writes nothing was pressed and may go. */
    press: () => {
      acted.current = true;
    },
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
      acted.current = true;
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
