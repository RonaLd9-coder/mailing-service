import type { SettingsStore } from './contracts';
import { prisma } from './prismaClient';

export class SettingsRepository implements SettingsStore {
  async getNumber(key: string, fallback: number): Promise<number> {
    const row = await prisma.systemSetting.findUnique({ where: { key }, select: { value: true } });
    const value = row?.value;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
  }
}
