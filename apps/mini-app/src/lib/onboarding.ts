import type { ApiUser } from '../api';
import { hasSkillBadge } from './skill';

/**
 * Level onboarding rules (one shot):
 * - The self-level picker is offered only while the player has no level at
 *   all (no self pick, no peer-rated level, no wheelchair badge).
 * - It opens automatically at most once per player on a device. Opening it
 *   marks it seen, so leaving without a pick does not bring it back.
 * - Once a level exists it never shows again: peers' ratings take over.
 */
export function needsLevelPick(me: ApiUser | null | undefined): boolean {
  return !!me && !hasSkillBadge(me);
}

const seenKey = (userId: string) => `volley:welcome-seen:${userId}`;

export function welcomeSeen(userId: string): boolean {
  try {
    return localStorage.getItem(seenKey(userId)) === '1' ||
      // Legacy device-wide flag from older builds.
      localStorage.getItem('volley:onboarded:v1') === '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeen(userId: string): void {
  try {
    localStorage.setItem(seenKey(userId), '1');
  } catch {
    /* ignore */
  }
}
