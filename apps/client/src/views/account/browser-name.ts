// A sign-in's browser and system in words, from the text the browser sent. A table of our own with
// the names people know; nothing of the text itself is ever shown.

/** The first row that matches counts: most browsers name the ones they are built on as well. */
const BROWSERS: readonly [RegExp, string][] = [
  [/\b(?:Edg|EdgA|EdgiOS|Edge)\//, 'Edge'],
  [/\b(?:OPR|OPiOS|Opera)\//, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS|Chromium|HeadlessChrome)\//, 'Chrome'],
  [/\bVersion\/[\d.]+ (?:Mobile\/\w+ )?Safari\//, 'Safari'],
];
const SYSTEMS: readonly [RegExp, string][] = [
  [/\biPad\b/, 'iPad'],
  [/\b(?:iPhone|iPod)\b/, 'iPhone'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\b(?:Macintosh|Mac OS X)\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

/** A browser's text is a few hundred characters; more of it is not looked at. */
const LOOKED_AT = 512;

export interface BrowserWords {
  unknown: string;
  on: (browser: string, system: string) => string;
}

export function browserName(userAgent: string | null, words: BrowserWords): string {
  const text = userAgent?.slice(0, LOOKED_AT) ?? '';
  const named = (table: readonly [RegExp, string][]) =>
    table.find(([form]) => form.test(text))?.[1];
  const browser = named(BROWSERS);
  if (!browser) return words.unknown;
  const system = named(SYSTEMS);
  return system ? words.on(browser, system) : browser;
}
