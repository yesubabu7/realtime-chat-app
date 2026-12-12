import { z } from 'zod';

const email = z.email().trim().toLowerCase().max(254);
const password = z
  .string()
  .min(8, 'must be at least 8 characters')
  .max(72, 'must be at most 72 characters'); // bcrypt ignores bytes after 72

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_.]+$/, 'only letters, digits, _ and .'),
  email,
  password,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'is required'),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().min(20),
  password,
});

export const searchUsersQuery = z.object({
  search: z.string().trim().max(50).optional(),
});

export const sessionParams = z.object({ sessionId: z.uuid() });
