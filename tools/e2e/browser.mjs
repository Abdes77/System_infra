// The browser the Playwright suite runs in. The build machine has Chromium at
// /opt/pw-browsers/chromium and never installs another; GitHub's machine has none, so its job
// sets E2E_BROWSER=bundled and runs `playwright install chromium` first.
export const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';

export function browserUse(env = process.env) {
  const choice = env.E2E_BROWSER ?? '';
  if (choice === '' || choice === 'preinstalled') {
    return { launchOptions: { executablePath: PREINSTALLED_CHROMIUM } };
  }
  if (choice === 'bundled') return { channel: 'chromium' };
  throw new Error(`E2E_BROWSER must be "preinstalled" or "bundled", got "${choice}"`);
}
