// Whether a block with the setting `convertMoney` asks for converted totals: only in a workspace
// with exchange rates and a default company. The money context is asked only when both the setting
// and the feature are on, because `useMoney` always asks the server.
import type { ReactNode } from 'react';
import { hasMoneyRates, useMoney } from '../hooks.ts';

interface GateProps {
  /** Shown until the money context has answered, so that no total is asked twice. */
  pending: ReactNode;
  children: (convert: boolean) => ReactNode;
}

export function ConvertGate({ on, pending, children }: GateProps & { on: boolean | undefined }) {
  const hasRates = hasMoneyRates();
  if (!on || !hasRates) return children(false);
  return <AskMoney pending={pending}>{children}</AskMoney>;
}

function AskMoney({ pending, children }: GateProps) {
  const money = useMoney();
  if (money.status === 'loading') return pending;
  // Without a default company (or without an answer) the setting does nothing.
  return children(Boolean(money.context?.defaultEntityId));
}
