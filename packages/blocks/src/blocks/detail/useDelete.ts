// Deleting the record of a detail block. The runtime takes the row out of its cache before the
// server answers, so the row, the dialog and the state live here, above the part that draws the
// record.
import type { RecordRow } from '@erp/records/model';
import { useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { type BlockDataError, useAction } from '../../hooks.ts';
import { payloadOf } from '../form/model.ts';
import type { DetailSettings } from './settings.ts';

export type Refusal = 'referenced' | 'changed' | 'forbidden' | 'notFound' | 'offline' | 'other';

type State =
  | { kind: 'idle' }
  | { kind: 'asking' | 'deleting' | 'deleted'; row: RecordRow }
  | { kind: 'refused'; row: RecordRow; refusal: Refusal };

const IDLE: State = { kind: 'idle' };

function refusalOf(error: unknown): Refusal {
  const { code, reason } = (error ?? {}) as Partial<BlockDataError>;
  if (code === 'CONFLICT') return reason === 'referenced' ? 'referenced' : 'changed';
  if (code === 'FORBIDDEN') return 'forbidden';
  if (code === 'NOT_FOUND') return 'notFound';
  // A call that ended without an answer of the API has no code of its own.
  return code === 'UNKNOWN' ? 'offline' : 'other';
}

export interface Removal {
  /** The row the block draws while the dialog is open; null otherwise. */
  held: RecordRow | null;
  deleted: boolean;
  deleting: boolean;
  refusal: Refusal | null;
  open(row: RecordRow, opener: HTMLElement): void;
  close(): void;
  confirm(typeId: string, reread: () => void): Promise<void>;
  /** Puts the focus back on the button that opened the dialog, when it still stands. */
  focusOpener(): void;
}

export function useDelete(
  recordId: string | null,
  emit: BlockProps<DetailSettings>['emit'],
): Removal {
  const { removeRecord } = useAction();
  const [stored, setState] = useState<State>(IDLE);
  const opener = useRef<HTMLElement | null>(null);
  // A state of another record than the one the page shows now counts for nothing.
  const state = stored.kind !== 'idle' && stored.row.id === recordId ? stored : IDLE;
  const held = state.kind === 'idle' || state.kind === 'deleted' ? null : state.row;

  return {
    held,
    deleted: state.kind === 'deleted',
    deleting: state.kind === 'deleting',
    refusal: state.kind === 'refused' ? state.refusal : null,
    open(row, button) {
      opener.current = button;
      setState({ kind: 'asking', row });
    },
    close: () => setState(IDLE),
    async confirm(typeId, reread) {
      if (!held) return;
      const row = held;
      // Offline the call would wait, with the dialog shut to Cancel: say so at once.
      if (!navigator.onLine) {
        setState({ kind: 'refused', row, refusal: 'offline' });
        return;
      }
      setState({ kind: 'deleting', row });
      const settle = (next: State) =>
        setState((s) => (s.kind === 'deleting' && s.row === row ? next : s));
      try {
        await removeRecord(typeId, row.id, row.version);
      } catch (error) {
        const refusal = refusalOf(error);
        settle({ kind: 'refused', row, refusal });
        if (refusal === 'changed') reread();
        return;
      }
      settle({ kind: 'deleted', row });
      emit('deleted', payloadOf(row));
    },
    focusOpener() {
      if (opener.current?.isConnected) opener.current.focus();
    },
  };
}
