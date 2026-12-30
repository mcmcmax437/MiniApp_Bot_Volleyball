import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SKILL_LEVELS } from '../shared/skill-levels';

export const PLAY_TYPES = ['INDOOR', 'OUTDOOR', 'BEACH'] as const;
export type PlayType = (typeof PLAY_TYPES)[number];

const SUPPORTED_CURRENCIES = ['UAH', 'PLN', 'EUR', 'USD'] as const;
type Currency = (typeof SUPPORTED_CURRENCIES)[number];

function toInt(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function toBool(v: unknown): boolean | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'boolean') return v;
  return v === 'true' || v === '1';
}

export class CreateGameDto {
  @IsOptional()
  @IsString()
  venueId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  venueName?: string;

  @IsString()
  @MaxLength(240)
  venueAddress!: string;

  /** Point the host chose on the map; both or neither. */
  @IsOptional()
  @IsLatitude()
  venueLat?: number;

  @IsOptional()
  @IsLongitude()
  venueLng?: number;

  @IsDateString()
  startAt!: string;

  @IsDateString()
  endAt!: string;

  @IsIn(SKILL_LEVELS as unknown as string[])
  skillLevel!: (typeof SKILL_LEVELS)[number];

  @IsInt()
  @Min(2)
  @Max(1000)
  spotsTotal!: number;

  @IsInt()
  @Min(0)
  @Max(10_000_000)
  totalCost!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  // ===== v3 =====

  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES as unknown as string[])
  currency?: Currency;

  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @IsOptional()
  @IsBoolean()
  isClosed?: boolean;

  @IsOptional()
  @IsBoolean()
  hidePlayersFromOutsiders?: boolean;

  /** Training with a coach: the host is the coach and does not take a spot. */
  @IsOptional()
  @IsBoolean()
  isTraining?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  coverImageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(280)
  addressHint?: string;

  @IsOptional()
  @IsIn(PLAY_TYPES as unknown as string[])
  playType?: PlayType;
}

export class ListGamesQuery {
  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn(SKILL_LEVELS as unknown as string[])
  skillLevel?: (typeof SKILL_LEVELS)[number];

  @IsOptional()
  @IsString()
  venueId?: string;

  @IsOptional()
  @IsString()
  hostId?: string;

  // Skill bucket quick-filter: "BEGINNER", "INTERMEDIATE", "ADVANCED"
  @IsOptional()
  @IsIn(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'])
  bucket?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';

  // Free-text note search
  @IsOptional()
  @IsString()
  q?: string;

  // ===== v3 filters =====

  // Show only games that still have open spots (participants < spotsTotal)
  @IsOptional()
  @Transform(({ value }) => toBool(value))
  hasSpots?: boolean;

  // Exact skill level, may be combined with date range / city
  @IsOptional()
  @IsInt()
  @Transform(({ value }) => toInt(value))
  minSpots?: number;

  @IsOptional()
  @IsInt()
  @Transform(({ value }) => toInt(value))
  maxSpots?: number;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => toBool(value))
  isPaid?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => toBool(value))
  isClosed?: boolean;

  // When false, exclude closed (private) games from results.
  @IsOptional()
  @Transform(({ value }) => toBool(value))
  includeClosed?: boolean;

  // Surface filter — INDOOR / OUTDOOR / BEACH. Combined with the date / city
  // filters above. See `PlayType` in the Prisma schema.
  @IsOptional()
  @IsIn(PLAY_TYPES as unknown as string[])
  playType?: PlayType;

  /** Narrow to a single status; default remains OPEN + FULL. */
  @IsOptional()
  @IsIn(['OPEN', 'FULL'])
  status?: 'OPEN' | 'FULL';
}
