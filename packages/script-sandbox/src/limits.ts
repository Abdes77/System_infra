// Run limits of design part 19, 2.9 and 4.1.
export interface ScriptLimits {
  cpuMs: number;
  wallMs: number;
  calls: number;
}

export const DEFAULT_LIMITS: Readonly<ScriptLimits> = Object.freeze({
  cpuMs: 200,
  wallMs: 10_000,
  calls: 50,
});

export const LIMIT_CEILINGS: Readonly<ScriptLimits> = Object.freeze({
  cpuMs: 5_000,
  wallMs: 15_000,
  calls: 200,
});

export const FIXED_LIMITS = Object.freeze({
  memoryMb: 128,
  ioBytes: 1_048_576,
  logLines: 200,
  logLineBytes: 2048,
  logBytes: 16_384,
  sourceBytes: 102_400,
  compiledBytes: 204_800,
} as const);

const MEMBERS = ['cpuMs', 'wallMs', 'calls'] as const;

/** The defaults, then each stored member that is a finite positive whole number, clamped to its ceiling. */
export function effectiveLimits(stored: Partial<ScriptLimits>): ScriptLimits {
  const out: ScriptLimits = { ...DEFAULT_LIMITS };
  if (stored === null || typeof stored !== 'object') return out;
  for (const key of MEMBERS) {
    if (!Object.hasOwn(stored, key)) continue;
    const value: unknown = stored[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
      out[key] = Math.min(value, LIMIT_CEILINGS[key]);
    }
  }
  return out;
}
