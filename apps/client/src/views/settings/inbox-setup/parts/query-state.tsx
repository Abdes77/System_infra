// The states of what a page reads: loading, failed with "Try again", and its data. A later reading
// that fails leaves the data on screen, with the notice above it.
import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { FailedCall } from './failed-call';
import { Loading } from './loading';
import { useFocusAfter } from './use-focus-after';

export function QueryState<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  // While a failed reading is tried again the query itself says "loading, no error": the notice
  // stays all the same, or its button would vanish under the focus.
  const [retried, setRetried] = useState<unknown>(null);
  const area = useRef<HTMLDivElement>(null);
  const retrying = retried !== null;
  useFocusAfter(retrying, area);
  const error = retried ?? query.error;
  // Ended by what the query says, so that the notice and what replaces it change in one drawing.
  if (retrying && !query.isFetching && query.error !== retried) setRetried(null);
  const retry = () => {
    setRetried(query.error);
    void query.refetch();
  };
  return (
    <div ref={area} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {error !== null ? <FailedCall error={error} onRetry={retry} retrying={retrying} /> : null}
      {query.data !== undefined ? children(query.data) : error === null ? <Loading /> : null}
    </div>
  );
}
