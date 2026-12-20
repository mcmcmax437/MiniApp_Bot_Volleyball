import type { ApiUser } from '../api';
import { hasSkillBadge } from './skill';

/**
 * Level onboarding rules (one shot, per account):
 * - The self-level picker is offered only while the player has no level at
 *   all (no self pick, no peer-rated level, no wheelchair badge).
 * - It opens automatically once per account. Opening it stores
 *   `welcomeSeenAt` on the server, so it does not come back on this or any
 *   other device, even if the player left without picking.
 * - Once a level exists it never shows again: peers' ratings take over.
 */
export function needsLevelPick(me: ApiUser | null | undefined): boolean {
  return !!me && !hasSkillBadge(me);
}

export function welcomeSeen(me: ApiUser | null | undefined): boolean {
  return !!me?.welcomeSeenAt;
}
