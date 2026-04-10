import jwt from 'jsonwebtoken';
import { TokenPayload } from '../types.js';

const SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-in-production';
const EXPIRY = '30d';

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, SECRET, { expiresIn: EXPIRY });
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, SECRET) as TokenPayload;
}
