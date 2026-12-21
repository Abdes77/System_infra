// Which tax provider this process uses (design part 15, "Country packs re-cut", R4, T15PS05), and the
// start-up check that refuses a process which could compute US sales tax without a way to do it.
// `taxProviderChoice` (`tax-provider.ts`) is the pure rule; this file adds what must never be a
// guess in a real deployment: `fake` (fixed, invented rates) is refused when APP_ENV or VERCEL_ENV is
// `production`, a Vercel preview with TAX_PROVIDER unset gets `stripe` (never `fake`), and a `stripe`
// choice without STRIPE_TAX_API_KEY stops the start (a message names the variable, never a value).
// It lives apart from `tax-provider.ts` so that file imports neither driver. The test seam is
// refused outside APP_ENV=test, as `setEgressForTests` in `egress.ts`.
import { type TaxProvider, taxProviderChoice } from './tax-provider.ts';
import { fakeTaxProvider } from './tax-provider-fake.ts';
import { stripeTaxKeyUsable, stripeTaxProvider } from './tax-provider-stripe.ts';

type Env = Record<string, string | undefined>;

let override: TaxProvider | null = null;
/** The one fake of the process; its state is in FAKE_TAX_DIR, which other processes share. */
let sharedFake: TaxProvider | null = null;

function lower(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/** The choice, with the rules of this file applied; throws on an invalid or refused value. */
function resolveChoice(env: Env): 'stripe' | 'fake' {
  const set = (env.TAX_PROVIDER ?? '').trim() !== '';
  const vercel = lower(env.VERCEL_ENV);
  // A hosted preview or production deployment without a choice is fail-safe: Stripe, whatever APP_ENV says.
  const choice =
    !set && (vercel === 'preview' || vercel === 'production') ? 'stripe' : taxProviderChoice(env);
  if (choice === 'fake' && (lower(env.APP_ENV) === 'production' || vercel === 'production')) {
    throw new Error('tax: TAX_PROVIDER=fake is refused when APP_ENV or VERCEL_ENV is production');
  }
  return choice;
}

/**
 * The tax provider of this process: the one `setTaxProviderForTests` put in place, else the one
 * TAX_PROVIDER chooses (`fake` or `stripe`; with an empty STRIPE_TAX_API_KEY the Stripe driver
 * answers `unavailable`). Throws on an invalid TAX_PROVIDER and on `fake` in production.
 */
export function taxProviderAdapter(env: Env = process.env): TaxProvider {
  if (override) return override;
  if (resolveChoice(env) === 'fake') {
    sharedFake ??= fakeTaxProvider();
    return sharedFake;
  }
  return stripeTaxProvider({ apiKey: (env.STRIPE_TAX_API_KEY ?? '').trim() });
}

/**
 * The start-up check: throws an `Error` that names the variable (never a value) when TAX_PROVIDER is
 * invalid, when it is `fake` in production, or when the choice is `stripe` and STRIPE_TAX_API_KEY is
 * empty or holds a space or control character. It does not look at the test seam: a process that starts must be able to run for real.
 */
export function assertTaxProviderConfig(env: Env = process.env): void {
  let choice: 'stripe' | 'fake';
  try {
    choice = resolveChoice(env);
  } catch {
    const set = (env.TAX_PROVIDER ?? '').trim();
    throw new Error(
      set === 'fake'
        ? 'TAX_PROVIDER=fake is refused when APP_ENV or VERCEL_ENV is production'
        : 'TAX_PROVIDER must be stripe or fake',
    );
  }
  if (choice !== 'stripe') return;
  const key = (env.STRIPE_TAX_API_KEY ?? '').trim();
  if (key === '') {
    throw new Error('STRIPE_TAX_API_KEY is required when TAX_PROVIDER resolves to stripe');
  }
  if (!stripeTaxKeyUsable(key)) {
    throw new Error(
      'STRIPE_TAX_API_KEY must be visible ASCII without spaces, line breaks or control characters',
    );
  }
}

/**
 * Test seam (like `setEgressForTests`): the given provider wins over the choice of the
 * environment; `null` removes it. Refused unless APP_ENV is `test`, and refused in a Vercel
 * production deployment whatever APP_ENV says (as `fake` is), so it can never replace a production
 * answer.
 */
export function setTaxProviderForTests(p: TaxProvider | null): void {
  if (lower(process.env.APP_ENV) !== 'test' || lower(process.env.VERCEL_ENV) === 'production') {
    throw new Error('setTaxProviderForTests: only with APP_ENV=test, never in Vercel production');
  }
  override = p;
}
