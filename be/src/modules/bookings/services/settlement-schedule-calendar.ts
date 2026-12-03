import { SettlementFrequency } from '../entities/automatic-settlement-schedule.entity';

export const SETTLEMENT_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Cadence = { frequency: SettlementFrequency; day: number; runTime: string };

function localCalendarDate(instant: Date): Date {
  // Use UTC date operations on a clock shifted to Vietnam time.
  return new Date(instant.getTime() + VIETNAM_OFFSET_MS);
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function nextSettlementRun(schedule: Cadence, after: Date): Date {
  const local = localCalendarDate(after);
  const [hour, minute] = schedule.runTime.split(':').map(Number);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  if (schedule.frequency === SettlementFrequency.WEEKLY) {
    const delta = (schedule.day % 7 - local.getUTCDay() + 7) % 7;
    const candidate = Date.UTC(year, month, local.getUTCDate() + delta, hour, minute) - VIETNAM_OFFSET_MS;
    return new Date(candidate > after.getTime() ? candidate : candidate + 7 * DAY_MS);
  }

  const atMonthDay = (offset: number) => {
    const lastDay = new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate();
    return Date.UTC(year, month + offset, Math.min(schedule.day, lastDay), hour, minute) - VIETNAM_OFFSET_MS;
  };
  const candidate = atMonthDay(0);
  return new Date(candidate > after.getTime() ? candidate : atMonthDay(1));
}

export function previousSettlementPeriod(frequency: SettlementFrequency, scheduledAt: Date) {
  const local = localCalendarDate(scheduledAt);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  if (frequency === SettlementFrequency.MONTHLY) {
    return {
      periodStart: isoDate(Date.UTC(year, month - 1, 1)),
      periodEnd: isoDate(Date.UTC(year, month, 0)),
    };
  }
  const daysSinceMonday = (local.getUTCDay() + 6) % 7;
  const weekStart = Date.UTC(year, month, local.getUTCDate() - daysSinceMonday);
  return { periodStart: isoDate(weekStart - 7 * DAY_MS), periodEnd: isoDate(weekStart - DAY_MS) };
}
