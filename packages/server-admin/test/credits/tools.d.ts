// The Stripe stand-in and the credits command are plain JavaScript; the credit tests use these
// parts of them.
declare module '*/stripe-mock/server.mjs' {
  export interface StripeMock {
    /** The address the Stripe client is pointed at. */
    url: string;
    port: number;
    state: {
      customers: Map<string, { id: string; balance: number; currency: string | null }>;
      invoices: Map<string, Record<string, unknown>>;
      balanceTransactions: Map<
        string,
        {
          id: string;
          amount: number;
          currency: string;
          description: string | null;
          metadata: Record<string, string>;
        }[]
      >;
      idempotency: Map<string, { fingerprint: string; answer: unknown }>;
    };
    close(): Promise<void>;
  }
  export function startStripeMock(options?: { port?: number }): Promise<StripeMock>;
}

declare module '*/credits/run.mjs' {
  type Fn = (...args: never[]) => Promise<unknown>;
  export const BUDGET_MS: number;
  export function main(
    argv: string[],
    deps?: {
      compute?: Fn;
      apply?: Fn;
      run?: Fn;
      now?: () => Date;
      log?: (line: string) => void;
    },
  ): Promise<number>;
  export function creditFunctions(
    credits: unknown,
    base?: Record<string, unknown>,
  ): { compute: Fn; apply: Fn; run: Fn };
}
