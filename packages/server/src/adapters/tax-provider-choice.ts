// Which tax provider this process uses (design part 15, "Country packs re-cut", R4, T15PS05), and the
// start-up check that refuses a wrong setting. A missing key is not one: the process starts, the
// provider is off and says so in one line (autobuild/COORDINATION.md, section 7).
// `taxProviderChoice` (`tax-provider.ts`) is the pure rule; this file adds what must never be a
// guess in a real deployment: `fake` (fixed, invented rates) is refused when APP_ENV or VERCEL_ENV is
// `production`, and a Vercel preview with TAX_PROVIDER unset gets `stripe` (never `fake`). A `stripe`
// choice without STRIPE_TAX_API_KEY stays the Stripe driver, which then answers every call
// `unavailable` (`key_missing`) and calls nobody. Messages name the variable, never a value.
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

/** The start-up line of a process whose choice is `stripe` while STRIPE_TAX_API_KEY is empty. */
export const TAX_PROVIDER_OFF_WARNING = 'tax provider off: STRIPE_TAX_API_KEY is not set';

/**
 * The start-up check: throws an `Error` that names the variable (never a value) when TAX_PROVIDER is
 * invalid, when it is `fake` in production, or when the choice is `stripe` and STRIPE_TAX_API_KEY
 * holds a space or control character. With an empty key it logs `TAX_PROVIDER_OFF_WARNING` and
 * returns: the process starts and the provider is off. It does not look at the test seam.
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
    console.warn(TAX_PROVIDER_OFF_WARNING);
    return;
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
