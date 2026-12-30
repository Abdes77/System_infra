// The terms a tenant accepts before advertising starts (Q41.1140, design part 41, A22 and A24).
// The text is `terms.*` of ../locales/en.json, in the order shown; no lawyer has checked it yet
// (docs/HUMAN_TODO.md, 41-11), so production refuses it until staff switch it on.
import { refusalApplies } from '../../domain.ts';
import en from '../locales/en.json' with { type: 'json' };
import { advertisingText } from '../text.ts';

/** raise it with every change of the text */
export const TERMS_NUMBER = 1;

function checkFee(feeBp: number): void {
  if (!Number.isSafeInteger(feeBp) || feeBp < 0) {
    throw new RangeError(`not a fee in basis points: ${feeBp}`);
  }
}

/** The version a tenant accepts: `<terms number>.<fee in basis points>`. A new fee is a new version. */
export function termsVersion(feeBp: number): string {
  checkFee(feeBp);
  return `${TERMS_NUMBER}.${feeBp}`;
}

/**
 * Whether the terms may be accepted here: always outside production (`refusalApplies`), in
 * production only with `ADVERTISING_TERMS_READY=1`.
 */
export function termsReady(env: NodeJS.ProcessEnv = process.env): boolean {
  return !refusalApplies(env) || env.ADVERTISING_TERMS_READY === '1';
}

/** The paragraphs of the terms with the fee in per cent: 1,500 basis points read `15`. */
export function termsText(feeBp: number): string[] {
  checkFee(feeBp);
  const hundredths = String(feeBp % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  const fee = `${Math.floor(feeBp / 100)}${hundredths === '' ? '' : `.${hundredths}`}`;
  return Object.keys(en.terms).map((key) => advertisingText(`terms.${key}`, { fee }));
}
