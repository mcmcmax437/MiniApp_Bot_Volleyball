/**
 * One player's share of the total, rounded to a whole unit of the currency
 * (26.47 → 26, 26.50 → 27). Amounts are in minor units. A paid game never
 * rounds down to a free one.
 * Mirrored in apps/mini-app/src/lib/price.ts.
 */
export function playerShare(totalCost: number, players: number): number {
  if (!(totalCost > 0) || !(players > 0)) return 0;
  return Math.max(1, Math.round(totalCost / players / 100)) * 100;
}
