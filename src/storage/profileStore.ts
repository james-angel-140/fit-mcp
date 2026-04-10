import fs from 'fs/promises';
import path from 'path';
import { UserProfile } from '../types.js';

const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');

function userDir(userId: string): string {
  return path.join(DATA_DIR, 'users', userId);
}

function profilePath(userId: string): string {
  return path.join(userDir(userId), 'profile.json');
}

export async function profileExists(userId: string): Promise<boolean> {
  try {
    await fs.access(profilePath(userId));
    return true;
  } catch {
    return false;
  }
}

export async function readProfile(userId: string): Promise<UserProfile | null> {
  try {
    const raw = await fs.readFile(profilePath(userId), 'utf-8');
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export async function writeProfile(profile: UserProfile): Promise<void> {
  const dir = userDir(profile.id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(profilePath(profile.id), JSON.stringify(profile, null, 2), 'utf-8');
}

export async function findProfileByEmail(email: string): Promise<UserProfile | null> {
  try {
    const usersDir = path.join(DATA_DIR, 'users');
    const entries = await fs.readdir(usersDir);
    for (const entry of entries) {
      const pPath = path.join(usersDir, entry, 'profile.json');
      try {
        const raw = await fs.readFile(pPath, 'utf-8');
        const profile = JSON.parse(raw) as UserProfile;
        if (profile.email === email) return profile;
      } catch {
        // skip malformed or missing files
      }
    }
    return null;
  } catch {
    return null;
  }
}
