import { z } from 'zod';
import { ROLE_CODES } from '../domain/roles';
export const quotaPolicySchema = z.object({ maxMessagesPerDay: z.number().int().min(0).max(100000), maxRecipientsPerDay: z.number().int().min(0).max(1000000) });
export const quotaRoleParams = z.object({ role: z.enum(ROLE_CODES) });
export const quotaUserParams = z.object({ userId: z.string().uuid() });
export const quotaGlobalSchema = z.object({ globalEmailCap: z.number().int().min(0).max(1000000), timezoneOffsetMinutes: z.number().int().min(-720).max(840).optional() });
