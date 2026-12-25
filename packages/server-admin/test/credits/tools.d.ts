// The Stripe stand-in and the credits command are plain JavaScript; the credit tests use these
// parts of them, and `lifecycle/settles.test.ts` those of the connected accounts.
declare module '*/stripe-mock/server.mjs' {
  type Step = (...args: string[]) => Promise<unknown>;
  export interface ConnectStandIn {
    secret: string;
    state: { sessions: Map<string, { object: { payment_intent: string | null } }> };
    setAccount(id: string, flags: Record<string, boolean>): Promise<unknown>;
    paySession: Step;
    idle(): Promise<void>;
    refundByHand(intentId: string, amount?: number): Promise<unknown>;
    fail(op: string, status: number, options?: { times?: number }): unknown;
    revokeAccess(accountId: string): unknown;
    clearFaults(): void;
    onRequest(
      listener: (request: { op: string; phase: string }) => unknown | Promise<unknown>,
    ): () => void;
    events(): { type: string; payload: string }[];
    books(): {
      charges: { object: { payment_intent: string; amount_refunded: number } }[];
      refunds: { object: { id: string; amount: number; status: string; payment_intent: string } }[];
    };
  }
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
    connect: ConnectStandIn;
    close(): Promise<void>;
  }
  export function startStripeMock(options?: {
    port?: number;
    publicUrl?: string | undefined;
    connect?: {
      deliver: (payload: string, headers: Record<string, string>) => Promise<{ status: number }>;
      enforceRefundLimit: boolean;
    };
  }): Promise<StripeMock>;
  export function signature(payload: string, secret: string, timestamp?: number): string;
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
