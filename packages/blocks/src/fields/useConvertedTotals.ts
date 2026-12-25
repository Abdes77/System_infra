// The totals of a block that may ask for them converted. When the server refuses the conversion
// itself (`out_of_range` at `convert`) the block asks once more without it; every other error is
// the block's error as it is.
import { useState } from 'react';
import type { TotalsQuery } from '../contract.ts';
import { type BlockDataError, type TotalsState, useTotals } from '../hooks.ts';

function refusesConversion(error: BlockDataError | null): boolean {
  return error?.issues?.some((i) => i.path === 'convert' && i.code === 'out_of_range') ?? false;
}

export function useConvertedTotals(
  query: TotalsQuery,
  convert: boolean,
): TotalsState & { refused: boolean } {
  // Remembered for the query it was refused for: another filter is asked converted again.
  const key = convert ? JSON.stringify(query) : '';
  const [refusedKey, setRefusedKey] = useState<string | null>(null);
  const asks = convert && refusedKey !== key;
  const totals = useTotals(asks ? { ...query, convert: {} } : query);
  if (asks && refusesConversion(totals.error)) setRefusedKey(key);
  const { conversion, ...rest } = totals;
  // What is said of the conversion belongs to amounts that are shown: after a failed read again the
  // runtime still holds the last answer beside the error, and the block shows only the error.
  const shows = totals.status === 'success';
  return {
    ...rest,
    ...(shows && conversion ? { conversion } : {}),
    refused: shows && convert && !asks,
  };
}
