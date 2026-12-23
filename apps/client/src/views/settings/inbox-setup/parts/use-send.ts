// Sending a change once. React draws "working" only after the press, so two quick presses would
// both get through on `isPending` alone: a ref holds the second one back.
import { type DefaultError, type UseMutationOptions, useMutation } from '@tanstack/react-query';
import { useRef } from 'react';

export interface Send<TData, TVariables> {
  /** Sends the change; ignored while the one before is on its way. */
  send: (variables: TVariables) => void;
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
 * the mutation cache with the form.
 */
export function useSend<TData, TVariables = void>(
  options: UseMutationOptions<TData, DefaultError, TVariables>,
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
    send: (variables) => {
      if (flying.current) return;
      flying.current = true;
      mutation.mutate(variables);
    },
    working: mutation.isPending,
    error: mutation.error,
    data: mutation.data,
    clear: mutation.reset,
  };
}
