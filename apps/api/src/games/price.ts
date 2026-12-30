/**
 * One player's share of the total, rounded up to a whole unit of the currency
 * (26.01 → 27), so the host never collects less than the total. Amounts are
 * in minor units.
 * Mirrored in apps/mini-app/src/lib/price.ts.
 */
export function playerShare(totalCost: number, players: number): number {
  if (!(totalCost > 0) || !(players > 0)) return 0;
  return Math.ceil(totalCost / (players * 100)) * 100;
}
