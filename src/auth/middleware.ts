import { verifyToken } from './jwt.js';
import { TokenPayload } from '../types.js';

/**
 * Extracts and verifies the Bearer token from an Authorization header string.
 * Returns the decoded payload or throws if invalid/missing.
 */
export function extractUser(authHeader: string | undefined): TokenPayload {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header. Expected: Bearer <token>');
  }
  const token = authHeader.slice(7);
  try {
    return verifyToken(token);
  } catch {
    throw new Error('Invalid or expired token. Please log in again.');
  }
}
