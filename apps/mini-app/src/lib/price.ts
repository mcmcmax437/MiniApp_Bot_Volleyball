/**
 * One player's share of the total, rounded up to a whole unit of the currency
 * (26.01 → 27), so the host never collects less than the total. Amounts are
 * in minor units.
 * Mirrored in apps/api/src/games/price.ts.
 */
export function playerShare(totalCost: number, players: number): number {
  if (!(totalCost > 0) || !(players > 0)) return 0;
  return Math.ceil(totalCost / (players * 100)) * 100;
}

/** Minor units as text, without ".00" on whole amounts. */
export function amountText(minor: number): string {
  const v = minor / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
