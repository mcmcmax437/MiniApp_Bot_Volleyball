/**
 * One player's share of the total, rounded to a whole unit of the currency
 * (26.47 → 26, 26.50 → 27). Amounts are in minor units. A paid game never
 * rounds down to a free one.
 * Mirrored in apps/api/src/games/price.ts.
 */
export function playerShare(totalCost: number, players: number): number {
  if (!(totalCost > 0) || !(players > 0)) return 0;
  return Math.max(1, Math.round(totalCost / players / 100)) * 100;
}

/** Minor units as text, without ".00" on whole amounts. */
export function amountText(minor: number): string {
  const v = minor / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
