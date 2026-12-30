/** Which key the live check of advertising money may use (track TADY, TADYS12). No call is made here. */

/**
 * The key to run with; null when the check is not asked for, and is skipped: without `ERP_LIVE=1`,
 * which only `pnpm test:live` sets, or without a key. Any key but a secret key of Stripe's test mode
 * throws, so nothing is ever charged for real. The error never holds the key.
 */
export function testModeKey(env: Record<string, string | undefined>): string | null {
  const key = env.STRIPE_SECRET_KEY ?? '';
  if (env.ERP_LIVE !== '1' || key === '') return null;
  if (!key.startsWith('sk_test_')) {
    throw new Error('ads-funds.live: refusing a key that is not a test key (sk_test_)');
  }
  return key;
}
