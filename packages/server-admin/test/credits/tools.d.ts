// The Stripe stand-in and the credits command are plain JavaScript; the credit tests use these
// parts of them, `lifecycle/settles.test.ts` those of the connected accounts,
// `lifecycle/ended-walk.test.ts` those of the server's own billing tests, whose helpers it shares,
// and `prices/` its products and prices, with what the plans of
// `packages/server/test/billing/price-lines.ts` take.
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
  interface SubscriptionStandIn extends Record<string, unknown> {
    items: { data: { current_period_start: number; current_period_end: number }[] };
  }
  interface InvoiceStandIn extends Record<string, unknown> {
    lines: { data: { period: { start: number; end: number } }[] };
  }
  export interface StandInPrice {
    id: string;
    product: string;
    lookup_key: string | null;
    unit_amount: number | null;
    metadata?: Record<string, string>;
    [field: string]: unknown;
  }
  export interface StandInPrices {
    /** Every request for a product or a price so far. */
    asked: string[];
    fail(part: string, when?: 'before' | 'after', times?: number): void;
    answerAmount(amount: number): void;
    makeUnlike(fields: Record<string, unknown>): void;
  }
  export interface StripeMock {
    /** The address the Stripe client is pointed at. */
    url: string;
    port: number;
    /** The webhook secret. */
    secret: string;
    prices: StandInPrices;
    addPrice(input: {
      lookup_key: string;
      unit_amount: number;
      tax_behavior?: string;
    }): StandInPrice;
    state: {
      prices: Map<string, StandInPrice>;
      customers: Map<string, { id: string; balance: number; currency: string | null }>;
      subscriptions: Map<string, SubscriptionStandIn>;
      sessions: Map<string, { subscription: string | null }>;
      invoices: Map<string, InvoiceStandIn>;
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
    pay(sessionId: string): Promise<{ subscription: string | null }>;
    setQuantity(subscriptionId: string, quantity: number): Promise<unknown>;
    renew(subscriptionId: string, outcome: 'paid' | 'failed'): Promise<{ id: string }>;
    cancel(subscriptionId: string): Promise<unknown>;
    endPeriod(subscriptionId: string): Promise<unknown>;
    payInvoice(invoiceId: string): Promise<unknown>;
    close(): Promise<void>;
  }
  export function startStripeMock(options?: {
    port?: number;
    publicUrl?: string | undefined;
    deliver?: (payload: string, headers: Record<string, string>) => Promise<{ status: number }>;
    connect?: {
      deliver: (payload: string, headers: Record<string, string>) => Promise<{ status: number }>;
      enforceRefundLimit: boolean;
    };
  }): Promise<StripeMock>;
  export function fixture(type: string): Record<string, unknown>;
  export function buildEvent(
    type: string,
    object: unknown,
    previous?: unknown,
  ): Record<string, unknown>;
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
