// The browser choice of the Playwright suite (tools/e2e/browser.mjs).
import { describe, expect, it } from 'vitest';
import { browserUse, PREINSTALLED_CHROMIUM } from '../e2e/browser.mjs';

describe('browserUse', () => {
  it('uses the pre-installed Chromium when E2E_BROWSER is unset, empty or "preinstalled"', () => {
    const expected = { launchOptions: { executablePath: PREINSTALLED_CHROMIUM } };
    expect(PREINSTALLED_CHROMIUM).toBe('/opt/pw-browsers/chromium');
    expect(browserUse({})).toEqual(expected);
    expect(browserUse({ E2E_BROWSER: '' })).toEqual(expected);
    expect(browserUse({ E2E_BROWSER: 'preinstalled' })).toEqual(expected);
  });

  it('uses the Chromium that playwright install provides when E2E_BROWSER is "bundled"', () => {
    expect(browserUse({ E2E_BROWSER: 'bundled' })).toEqual({ channel: 'chromium' });
  });

  it('throws an error naming both values for any other value', () => {
    expect(() => browserUse({ E2E_BROWSER: 'firefox' })).toThrow(/preinstalled.*bundled/);
  });
});
