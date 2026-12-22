/** The parameters each function uses when it gets none, by function name (spec Q41.202). */
export const DEFAULTS: Readonly<Record<string, Readonly<Record<string, number>>>> = Object.freeze({
  pacing: Object.freeze({ under: 0.85, over: 1.1 }),
  waste: Object.freeze({ alpha: 0.05, tolerance: 1.5, minSpendMinor: 2000 }),
  anomaly: Object.freeze({ window: 28, minPoints: 14, threshold: 3.5 }),
  fatigue: Object.freeze({ recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33 }),
  compareRates: Object.freeze({
    minTries: 200,
    minHits: 20,
    minDays: 7,
    maxDays: 28,
    z: 2.81,
    sameWithin: 0.1,
  }),
  splitBudget: Object.freeze({ maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 }),
});
