// Fixed cases of `payables.ts` (design part 17, section 4.1, rule 6). Expected values by hand.

export type PayablesCase = {
  why: string;
  fn: string;
  args: readonly unknown[];
  expected: { value: unknown };
};

export const PAYABLES_CASES: readonly PayablesCase[] = [
  {
    why: 'state: open equal to total is open',
    fn: 'paymentStateOf',
    args: [1000n, 1000n],
    expected: { value: 'open' },
  },
  {
    why: 'state: open above total is still open',
    fn: 'paymentStateOf',
    args: [1000n, 1200n],
    expected: { value: 'open' },
  },
  {
    why: 'state: one minor unit paid is partial',
    fn: 'paymentStateOf',
    args: [1000n, 999n],
    expected: { value: 'partial' },
  },
  {
    why: 'state: 400 of 1000 open is partial',
    fn: 'paymentStateOf',
    args: [1000n, 400n],
    expected: { value: 'partial' },
  },
  {
    why: 'state: one minor unit open is partial',
    fn: 'paymentStateOf',
    args: [1000n, 1n],
    expected: { value: 'partial' },
  },
  {
    why: 'state: open 0 is paid',
    fn: 'paymentStateOf',
    args: [1000n, 0n],
    expected: { value: 'paid' },
  },
  {
    why: 'state: negative open is still paid',
    fn: 'paymentStateOf',
    args: [1000n, -5n],
    expected: { value: 'paid' },
  },
  {
    why: 'state: zero total and zero open is paid',
    fn: 'paymentStateOf',
    args: [0n, 0n],
    expected: { value: 'paid' },
  },
  {
    why: 'pay: 400 of 1000 leaves 600',
    fn: 'checkPayment',
    args: [1000n, 400n],
    expected: { value: { ok: true, openAfter: 600n } },
  },
  {
    why: 'pay: full payment leaves 0',
    fn: 'checkPayment',
    args: [1000n, 1000n],
    expected: { value: { ok: true, openAfter: 0n } },
  },
  {
    why: 'pay: one unit too much is overpayment',
    fn: 'checkPayment',
    args: [1000n, 1001n],
    expected: { value: { ok: false, code: 'overpayment' } },
  },
  {
    why: 'pay: payment on open 0 is overpayment',
    fn: 'checkPayment',
    args: [0n, 1n],
    expected: { value: { ok: false, code: 'overpayment' } },
  },
  {
    why: 'pay: payment on negative open is overpayment',
    fn: 'checkPayment',
    args: [-200n, 50n],
    expected: { value: { ok: false, code: 'overpayment' } },
  },
  {
    why: 'pay: amount 0 is refused',
    fn: 'checkPayment',
    args: [1000n, 0n],
    expected: { value: { ok: false, code: 'amount_zero' } },
  },
  {
    why: 'pay: amount 0 on negative open is amount_zero',
    fn: 'checkPayment',
    args: [-200n, 0n],
    expected: { value: { ok: false, code: 'amount_zero' } },
  },
  {
    why: 'refund: 150 of 200 owed back leaves -50',
    fn: 'checkPayment',
    args: [-200n, -150n],
    expected: { value: { ok: true, openAfter: -50n } },
  },
  {
    why: 'refund: full refund leaves 0',
    fn: 'checkPayment',
    args: [-200n, -200n],
    expected: { value: { ok: true, openAfter: 0n } },
  },
  {
    why: 'refund: one unit beyond what is owed back',
    fn: 'checkPayment',
    args: [-200n, -201n],
    expected: { value: { ok: false, code: 'refund_exceeds' } },
  },
  {
    why: 'refund: refund on positive open is refused',
    fn: 'checkPayment',
    args: [100n, -1n],
    expected: { value: { ok: false, code: 'refund_exceeds' } },
  },
  {
    why: 'refund: refund on open 0 is refused',
    fn: 'checkPayment',
    args: [0n, -1n],
    expected: { value: { ok: false, code: 'refund_exceeds' } },
  },
];
