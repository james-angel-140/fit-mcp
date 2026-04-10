import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { readProfile, writeProfile } from '../storage/profileStore.js';
import { Goal } from '../types.js';

export const setGoalSchema = z.object({
  categoryId: z.string().min(1),
  field: z.string().min(1),
  target: z.number(),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'deadline must be YYYY-MM-DD'),
});

export async function setGoal(userId: string, input: unknown) {
  const { categoryId, field, target, deadline } = setGoalSchema.parse(input);

  const profile = await readProfile(userId);
  if (!profile) throw new Error('Profile not found. Call create_profile first.');

  const category = profile.categories.find(c => c.id === categoryId);
  if (!category) {
    throw new Error(
      `Category "${categoryId}" not found. ` +
      `Available: ${profile.categories.map(c => `${c.name} (${c.id})`).join(', ')}`
    );
  }

  // Update existing goal for the same category+field, or create a new one
  const existingIndex = profile.goals.findIndex(
    g => g.categoryId === categoryId && g.field === field
  );

  const goal: Goal = {
    id: existingIndex >= 0 ? profile.goals[existingIndex].id : `goal_${uuidv4().replace(/-/g, '').slice(0, 8)}`,
    categoryId,
    field,
    target,
    deadline,
    createdAt: existingIndex >= 0 ? profile.goals[existingIndex].createdAt : new Date().toISOString(),
  };

  if (existingIndex >= 0) {
    profile.goals[existingIndex] = goal;
  } else {
    profile.goals.push(goal);
  }

  await writeProfile(profile);

  const action = existingIndex >= 0 ? 'updated' : 'created';
  return {
    message: `Goal ${action}: reach ${target} for "${field}" in "${category.name}" by ${deadline}.`,
    goal,
  };
}
