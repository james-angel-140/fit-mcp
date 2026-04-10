import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { readProfile, writeProfile } from '../storage/profileStore.js';
import { Category, Goal, ScoreConfig, UserProfile } from '../types.js';

// ── Schemas ────────────────────────────────────────────────────────────────────

const categorySchema = z.object({
  name: z.string().min(1),
  type: z.enum(['workout', 'metric', 'nutrition', 'note']),
  gapThresholdDays: z.number().int().positive().optional(),
});

const scoreMetricSchema = z.object({
  field: z.string().min(1),
  sourceCategory: z.string().min(1), // categoryId
  floor: z.number(),
  ceiling: z.number(),
  direction: z.enum(['higher_better', 'lower_better']),
});

const scoreCategorySchema = z.object({
  name: z.string().min(1),
  weight: z.number().min(0).max(1),
  metrics: z.array(scoreMetricSchema).min(1),
});

const scoreConfigSchema = z.object({
  categories: z.array(scoreCategorySchema).min(1),
}).optional();

export const createProfileSchema = z.object({
  categories: z.array(categorySchema).min(1),
  scoreConfig: scoreConfigSchema,
  baselineMetrics: z.record(z.unknown()).optional(),
});

export const updateProfileSchema = z.object({
  categories: z.array(categorySchema).optional(),
  scoreConfig: scoreConfigSchema,
});

// ── Helpers ────────────────────────────────────────────────────────────────────

function requireProfile(profile: UserProfile | null, userId: string): UserProfile {
  if (!profile) throw new Error(`No profile found. Call create_profile first.`);
  return profile;
}

function makeCategoryId(): string {
  return `cat_${uuidv4().replace(/-/g, '').slice(0, 8)}`;
}

// ── Tool handlers ──────────────────────────────────────────────────────────────

export async function createProfile(userId: string, input: unknown) {
  const existing = await readProfile(userId);
  if (existing && existing.categories.length > 0) {
    throw new Error('Profile already exists. Use update_profile to modify it.');
  }

  const { categories: rawCats, scoreConfig, baselineMetrics } = createProfileSchema.parse(input);

  const categories: Category[] = rawCats.map(c => ({
    id: makeCategoryId(),
    name: c.name,
    type: c.type,
    ...(c.gapThresholdDays !== undefined ? { gapThresholdDays: c.gapThresholdDays } : {}),
  }));

  // If scoreConfig references category names, resolve them to IDs
  const resolvedScoreConfig = resolveScoreConfigIds(scoreConfig ?? null, categories);

  const profile = existing ?? await readProfile(userId);
  if (!profile) throw new Error('User account not found.');

  const updated: UserProfile = {
    ...profile,
    categories,
    scoreConfig: resolvedScoreConfig,
  };

  await writeProfile(updated);

  return {
    message: `Profile created with ${categories.length} categories.`,
    categories: categories.map(c => ({ id: c.id, name: c.name, type: c.type })),
    scoreConfigured: resolvedScoreConfig !== null,
    baselineMetrics: baselineMetrics ?? null,
  };
}

export async function getProfile(userId: string) {
  const profile = requireProfile(await readProfile(userId), userId);

  // Never return the password hash
  const { passwordHash: _, ...safe } = profile;
  return safe;
}

export async function updateProfile(userId: string, input: unknown) {
  const profile = requireProfile(await readProfile(userId), userId);
  const { categories: rawCats, scoreConfig } = updateProfileSchema.parse(input);

  let updatedCategories = profile.categories;

  if (rawCats) {
    const newCats: Category[] = rawCats.map(c => {
      // Reuse existing id if a category with the same name exists
      const existing = profile.categories.find(
        ec => ec.name.toLowerCase() === c.name.toLowerCase()
      );
      return {
        id: existing?.id ?? makeCategoryId(),
        name: c.name,
        type: c.type,
        ...(c.gapThresholdDays !== undefined ? { gapThresholdDays: c.gapThresholdDays } : {}),
      };
    });

    // Merge: keep existing categories not in the update, add/overwrite new ones
    const newNames = new Set(newCats.map(c => c.name.toLowerCase()));
    const preserved = profile.categories.filter(c => !newNames.has(c.name.toLowerCase()));
    updatedCategories = [...preserved, ...newCats];
  }

  const resolvedScoreConfig = scoreConfig
    ? resolveScoreConfigIds(scoreConfig, updatedCategories)
    : profile.scoreConfig;

  const updated: UserProfile = {
    ...profile,
    categories: updatedCategories,
    scoreConfig: resolvedScoreConfig,
  };

  await writeProfile(updated);

  return {
    message: 'Profile updated.',
    categories: updatedCategories.map(c => ({ id: c.id, name: c.name, type: c.type })),
    scoreConfigured: resolvedScoreConfig !== null,
  };
}

// ── Utility ────────────────────────────────────────────────────────────────────

/**
 * scoreConfig.metrics[].sourceCategory may be provided as a category name
 * (from conversational onboarding) or already as a categoryId.
 * This resolves names → IDs where possible.
 */
function resolveScoreConfigIds(
  scoreConfig: ScoreConfig | null | undefined,
  categories: Category[]
): ScoreConfig | null {
  if (!scoreConfig) return null;

  return {
    categories: scoreConfig.categories.map(sc => ({
      ...sc,
      metrics: sc.metrics.map(m => {
        const byId = categories.find(c => c.id === m.sourceCategory);
        if (byId) return m;
        const byName = categories.find(
          c => c.name.toLowerCase() === m.sourceCategory.toLowerCase()
        );
        return byName ? { ...m, sourceCategory: byName.id } : m;
      }),
    })),
  };
}
