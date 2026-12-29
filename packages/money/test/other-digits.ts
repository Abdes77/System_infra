// A browser whose own currency digits differ from the platform's: Chromium 159 gives RSD none,
// Node 22 (and every amount we store) two. Here also KWD none and JPY two, both ways wrong.
const OTHER: Record<string, number> = { RSD: 0, KWD: 0, JPY: 2 };

/** Runs `run` where `Intl.NumberFormat` takes these digits when the caller names none. */
export function withOtherDigits<T>(run: () => T): T {
  const own = Intl.NumberFormat;
  class Other extends own {
    constructor(lang?: string | string[], options: Intl.NumberFormatOptions = {}) {
      const digits = options.style === 'currency' ? OTHER[options.currency ?? ''] : undefined;
      super(
        lang,
        digits === undefined
          ? options
          : { minimumFractionDigits: digits, maximumFractionDigits: digits, ...options },
      );
    }
  }
  try {
    Intl.NumberFormat = Other as unknown as typeof Intl.NumberFormat;
    return run();
  } finally {
    Intl.NumberFormat = own;
  }
}
