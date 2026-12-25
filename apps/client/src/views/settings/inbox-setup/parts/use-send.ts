// Sending a change once. React draws "working" only after the press, so two quick presses would
// both get through on `isPending` alone: a ref holds the second one back.
import { type DefaultError, type UseMutationOptions, useMutation } from '@tanstack/react-query';
import { useRef } from 'react';

export interface Send<TData, TVariables> {
  /**
   * Sends the change; ignored while the one before is on its way. `onSent` runs after a success
   * and only while this form is still drawn: close the form there. In the options' `onSuccess`,
   * which runs in any case, a late answer would close the form that was opened after this one.
   */
  send: (variables: TVariables, onSent?: (data: TData) => void) => void;
  working: boolean;
  /** Why the last one was refused; null while working and after a success. */
  error: unknown;
  data: TData | undefined;
  /** Forgets the last answer and its error. */
  clear: () => void;
}

/**
 * A mutation that a double press sends once, until its `onSettled` (the reading again) is done.
 * One that carries a secret takes `...SECRET_MUTATION` of `connections.tsx`, so its input leaves
 * the mutation cache with the form. One whose answer is written into the app's client takes
 * `ownCache(queryClient)` in its `onMutate` and writes through that: an answer that comes after
 * somebody else signed in is not theirs.
 */
export function useSend<TData, TVariables = void, TStarted = unknown>(
  options: UseMutationOptions<TData, DefaultError, TVariables, TStarted>,
): Send<TData, TVariables> {
  const flying = useRef(false);
  const mutation = useMutation({
    ...options,
    onSettled: async (...args) => {
      try {
        await options.onSettled?.(...args);
      } finally {
        flying.current = false;
      }
    },
  });
  return {
    send: (variables, onSent) => {
      if (flying.current) return;
      flying.current = true;
      mutation.mutate(variables, { onSuccess: (data) => onSent?.(data) });
    },
    working: mutation.isPending,
    error: mutation.error,
    data: mutation.data,
    clear: mutation.reset,
  };
}
