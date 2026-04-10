import bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { signToken } from '../auth/jwt.js';
import { findProfileByEmail, profileExists, readProfile, writeProfile } from '../storage/profileStore.js';
import { UserProfile } from '../types.js';

const BCRYPT_ROUNDS = 12;

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export async function authRegister(input: unknown) {
  const { email, password, name } = registerSchema.parse(input);

  const existing = await findProfileByEmail(email);
  if (existing) {
    throw new Error('An account with that email already exists.');
  }

  const userId = `usr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const profile: UserProfile = {
    id: userId,
    name,
    email,
    passwordHash,
    createdAt: new Date().toISOString(),
    categories: [],
    goals: [],
    scoreConfig: null,
  };

  await writeProfile(profile);

  const token = signToken({ userId, email });
  return {
    message: `Account created for ${name}. Store your token — you'll need it for every session.`,
    userId,
    token,
  };
}

export async function authLogin(input: unknown) {
  const { email, password } = loginSchema.parse(input);

  const profile = await findProfileByEmail(email);
  if (!profile) {
    throw new Error('Invalid email or password.');
  }

  const valid = await bcrypt.compare(password, profile.passwordHash);
  if (!valid) {
    throw new Error('Invalid email or password.');
  }

  const token = signToken({ userId: profile.id, email });
  return {
    message: `Welcome back, ${profile.name}.`,
    userId: profile.id,
    token,
  };
}
