import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { type SkillLevel } from '../shared/skill-levels';
import type { User } from '@prisma/client';
import {
  computeWeightedSkillLevel,
  skillLevelToNumber,
} from './skill-aggregator';
import { AnalyticsService } from '../analytics/analytics.service';

/** How many peer votes one coach rating is worth. */
const COACH_VOTES = 3;

@Injectable()
export class EvaluationsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EvaluationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly analytics: AnalyticsService,
  ) {}

  /**
   * One-shot backfill on app start: any user who already has a self-declared
   * `skillLevel` but no `evaluatedSkillLevel` (e.g. they picked their level
   * before the weighted-aggregator hook shipped) gets recalibrated here so
   * the very next `/auth/me` response carries the cached weighted value and
   * the client badge renders immediately.
   *
   * Runs once at boot. Idempotent. Errors on individual users are logged and
   * skipped so a single bad row can't block startup.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const stale = await this.prisma.user.findMany({
        where: {
          skillLevel: { not: null },
          evaluatedSkillLevel: null,
        },
        select: { id: true },
      });
      if (stale.length === 0) return;
      this.logger.log(
        `Backfilling evaluatedSkillLevel for ${stale.length} user(s) on startup`,
      );
      for (const u of stale) {
        try {
          await this.recalibrateUserSkill(u.id);
        } catch (e) {
          this.logger.warn(
            `Backfill failed for user ${u.id}: ${(e as Error).message}`,
          );
        }
      }
    } catch (e) {
      // Never block app startup on a backfill failure.
      this.logger.error(`Startup backfill error: ${(e as Error).message}`);
    }
  }

  /**
   * Rating unlocks only when the game is FINISHED — host Finish, or the
   * scheduler auto-finish at startAt + 5h. Not at endAt (that can be mid-match).
   */
  private isReadyForEval(game: { status: string }): boolean {
    return game.status === 'FINISHED';
  }

  /** Submit evaluations for one or more co-players from a finished game. */
  async submitMany(
    me: User,
    gameId: string,
    items: Array<{ evaluateeId: string; skillLevel: SkillLevel; note?: string }>,
  ) {
    if (!items.length) throw new BadRequestException('Nothing to submit');

    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { participants: true },
    });
    if (!game) throw new NotFoundException('Game not found');
    if (!this.isReadyForEval(game)) {
      throw new BadRequestException('Game must be FINISHED to evaluate');
    }
    if (game.isTraining) {
      if (game.hostId !== me.id) {
        throw new ForbiddenException('Only the coach rates players after a training');
      }
    } else if (!game.participants.some((p) => p.userId === me.id)) {
      throw new ForbiddenException('Only participants can submit evaluations');
    }

    const validEvaluatees = new Set(game.participants.map((p) => p.userId));
    for (const it of items) {
      if (it.evaluateeId === me.id) {
        throw new BadRequestException('Cannot evaluate yourself');
      }
      if (!validEvaluatees.has(it.evaluateeId)) {
        throw new BadRequestException(`User ${it.evaluateeId} was not in this game`);
      }
      // Note: we don't validate the SkillLevel value here — it's already
      // enforced by the DTO (`@IsIn(SKILL_LEVELS)`).
    }

    // Snapshot the set of evaluatees we need to recalibrate. Done up front
    // so the work after the transaction is independent of what changed
    // inside it.
    const affectedIds = Array.from(new Set(items.map((i) => i.evaluateeId)));

    // Transaction: upsert each evaluation row AND recompute each affected
    // user's evaluatedSkillLevel inside the same DB transaction. This
    // guarantees the cached aggregated level can never be left stale
    // relative to the evaluation rows that produced it (if the process
    // dies mid-transaction, both halves roll back together).
    const txResults = await this.prisma.$transaction(async (tx) => {
      const upserts = await Promise.all(
        items.map((it) =>
          tx.gameEvaluation.upsert({
            where: {
              gameId_evaluatorId_evaluateeId: {
                gameId,
                evaluatorId: me.id,
                evaluateeId: it.evaluateeId,
              },
            },
            create: {
              gameId,
              evaluatorId: me.id,
              evaluateeId: it.evaluateeId,
              skillLevel: it.skillLevel,
              note: it.note ?? null,
            },
            update: {
              skillLevel: it.skillLevel,
              note: it.note ?? null,
            },
          }),
        ),
      );

      for (const id of affectedIds) {
        await this.recalibrateUserSkillInTx(tx, id);
      }

      return upserts;
    });

    void this.analytics.trackEvent(me.id, 'evaluation_submit', {
      screen: `/games/${gameId}`,
      target: gameId,
      meta: { count: txResults.length },
    });

    return { count: txResults.length };
  }

  /** List the evaluations I have already submitted for a game. */
  async listMine(me: User, gameId: string) {
    return this.prisma.gameEvaluation.findMany({
      where: { evaluatorId: me.id, gameId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Finished games the current user played in, where they still owe a
   * co-player rating (haven't submitted any `GameEvaluation` rows yet)
   * and there is at least one other participant to rate.
   *
   * Used by the mini-app to prompt every participant — not just the host —
   * on their next app open. The client additionally tracks local dismissals
   * (Skip / X) so a player who declines is never asked again for that game.
   */
  async listPending(me: User) {
    const games = await this.prisma.game.findMany({
      where: {
        status: 'FINISHED',
        OR: [
          // Regular games: every player rates the others.
          { isTraining: false, participants: { some: { userId: me.id } } },
          // Trainings: only the coach rates.
          { isTraining: true, hostId: me.id },
        ],
      },
      orderBy: { endAt: 'desc' },
      take: 30,
      include: {
        venue: { select: { name: true } },
        participants: { select: { userId: true } },
        evaluations: {
          where: { evaluatorId: me.id },
          select: { id: true },
          take: 1,
        },
      },
    });

    return {
      games: games
        .filter(
          (g) =>
            g.participants.filter((p) => p.userId !== me.id).length > 0 &&
            g.evaluations.length === 0,
        )
        .map((g) => ({
          id: g.id,
          venueName: g.venue.name,
          startAt: g.startAt.toISOString(),
          endAt: g.endAt.toISOString(),
        })),
    };
  }

  /**
   * Public, standalone recompute. Used by callers that don't already hold a
   * transaction (e.g. the user's own level edit). Wraps the inner work in a
   * transaction so partial failures don't corrupt `evaluatedSkillLevel`.
   */
  async recalibrateUserSkill(userId: string) {
    return this.prisma.$transaction(async (tx) =>
      this.recalibrateUserSkillInTx(tx, userId),
    );
  }

  /**
   * Compute and persist the user-facing weighted skill level for a single
   * user. Must be called inside a transaction (see {@link recalibrateUserSkill}
   * for the standalone wrapper).
   */
  private async recalibrateUserSkillInTx(
    tx: Prisma.TransactionClient,
    userId: string,
  ) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { skillLevel: true, skillLockedByAdmin: true },
    });
    if (!user) return null;
    // Admin-locked scores are authoritative until an admin unlocks them.
    if (user.skillLockedByAdmin) return null;

    const rows = await tx.gameEvaluation.findMany({
      where: { evaluateeId: userId },
      select: {
        skillLevel: true,
        evaluatorId: true,
        game: { select: { isTraining: true, hostId: true } },
      },
    });
    // A coach's rating after a training counts as COACH_VOTES peer votes.
    const peerLevels = rows.flatMap((r) => {
      const fromCoach = r.game.isTraining && r.game.hostId === r.evaluatorId;
      return Array<SkillLevel>(fromCoach ? COACH_VOTES : 1).fill(r.skillLevel as SkillLevel);
    });

    const result = computeWeightedSkillLevel({
      selfLevel: (user.skillLevel as SkillLevel | null) ?? null,
      peerLevels,
    });

    // Persist only when there's a level to display — keeps the column
    // sparse for users with no signal at all.
    if (result.level === null) {
      // Don't blindly null out an existing value — only clear it if the
      // caller explicitly wants that. For now, leave it untouched.
      return null;
    }

    await tx.user.update({
      where: { id: userId },
      data: { evaluatedSkillLevel: result.level, evaluatedAt: new Date() },
    });
    return { ...result, meanNumeric: result.mean ?? skillLevelToNumber(result.level) };
  }

  /** Eligible co-players in a finished game. */
  async listEligibleEvaluators(me: User, gameId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true,
                photoUrl: true,
                role: true,
                skillLevel: true,
                evaluatedSkillLevel: true,
            showWheelchairBadge: true,
              },
            },
          },
        },
      },
    });
    if (!game) throw new NotFoundException('Game not found');
    if (!this.isReadyForEval(game)) {
      throw new BadRequestException('Game must be FINISHED');
    }
    const allowed = game.isTraining
      ? game.hostId === me.id
      : game.participants.some((p) => p.userId === me.id);
    if (!allowed) {
      throw new ForbiddenException('Only participants can list evaluators');
    }

    const mine = await this.prisma.gameEvaluation.findMany({
      where: { evaluatorId: me.id, gameId },
    });
    const mineByEvaluatee = new Map(mine.map((e) => [e.evaluateeId, e.skillLevel]));

    return {
      currency: game.currency,
      self: me.id,
      candidates: game.participants
        .filter((p) => p.userId !== me.id)
        .map((p) => ({
          ...p.user,
          alreadyRated: mineByEvaluatee.has(p.userId),
          ratedAs: mineByEvaluatee.get(p.userId) ?? null,
        })),
    };
  }
}
