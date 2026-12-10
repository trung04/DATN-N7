import { SchedulerRegistry } from '@nestjs/schedule';
import type { HotelsService } from '../../hotels/services/hotels.service';
import { SettlementBatchStatus } from '../entities/settlement-batch.entity';
import { SettlementFrequency } from '../entities/automatic-settlement-schedule.entity';
import type { AutomaticSettlementScheduleEntity } from '../entities/automatic-settlement-schedule.entity';
import type { AutomaticSettlementScheduleRepository } from '../interfaces/automatic-settlement-schedule.repository.interface';
import { AutomaticSettlementScheduleService } from './automatic-settlement-schedule.service';
import { nextSettlementRun, previousSettlementPeriod } from './settlement-schedule-calendar';
import type { SettlementsService } from './settlements.service';

describe('Automatic settlement schedule', () => {
  const scheduledAt = new Date('2026-12-07T02:30:00.000Z');
  const settings: AutomaticSettlementScheduleEntity = {
    id: 1, enabled: true, frequency: SettlementFrequency.WEEKLY, day: 1, runTime: '09:30',
    hotelIds: ['chosen-hotel'], nextRunAt: scheduledAt, lastRunAt: null, lastRunIssues: [],
    revision: 2, claimToken: null, claimUntil: null,
  };
  const repository: jest.Mocked<AutomaticSettlementScheduleRepository> = {
    get: jest.fn(), save: jest.fn(), claim: jest.fn(), renewClaim: jest.fn(), finish: jest.fn(), release: jest.fn(),
  };
  const hotels = {
    findPublicPage: jest.fn().mockResolvedValue({ items: [{ id: 'chosen-hotel' }, { id: 'other-hotel' }], total: 2 }),
    assertActive: jest.fn(),
  };
  const settlements = { settleAutomatically: jest.fn() };
  let service: AutomaticSettlementScheduleService;
  let schedule: AutomaticSettlementScheduleEntity;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-07T02:29:00.000Z'));
    schedule = { ...settings };
    repository.get.mockImplementation(async () => schedule);
    repository.claim.mockResolvedValue(true);
    repository.renewClaim.mockResolvedValue(true);
    repository.finish.mockImplementation(async (_token, nextRunAt) => { schedule = { ...schedule, nextRunAt }; });
    service = new AutomaticSettlementScheduleService(
      repository, new SchedulerRegistry(), hotels as unknown as HotelsService, settlements as unknown as SettlementsService,
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
    jest.useRealTimers();
  });

  it('runs the previous Vietnam period for one hotel with the recurring schedule disabled', async () => {
    jest.setSystemTime(new Date('2026-12-03T07:07:00Z'));
    schedule = { ...settings, enabled: false, nextRunAt: null };
    settlements.settleAutomatically.mockResolvedValueOnce({
      id: 'batch', automatic: true, status: SettlementBatchStatus.PROCESSING, bookingCount: 1, failureReason: null,
    });

    await expect(service.runNow('chosen-hotel', 'admin')).resolves.toEqual({
      hotelId: 'chosen-hotel', periodStart: '2026-11-23', periodEnd: '2026-11-29', batchId: 'batch',
      automatic: true, status: SettlementBatchStatus.PROCESSING, bookingCount: 1, failureReason: null,
    });
    expect(hotels.assertActive).toHaveBeenCalledWith('chosen-hotel');
    expect(settlements.settleAutomatically).toHaveBeenCalledWith({
      hotelId: 'chosen-hotel', periodStart: '2026-11-23', periodEnd: '2026-11-29',
    }, 'admin');
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.finish).not.toHaveBeenCalled();
  });

  it('rejects hotels outside the configured scope and reports an empty period for an eligible hotel', async () => {
    await expect(service.runNow('other-hotel', 'admin')).rejects.toThrow('phạm vi chi trả');
    expect(settlements.settleAutomatically).not.toHaveBeenCalled();

    settlements.settleAutomatically.mockResolvedValueOnce(null);
    await expect(service.runNow('chosen-hotel', 'admin')).resolves.toMatchObject({ batchId: null, status: null, bookingCount: 0 });
  });

  it('runs at the configured Vietnam minute for selected hotels and advances to the next week', async () => {
    await service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(59_999);
    expect(repository.claim).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(settlements.settleAutomatically).toHaveBeenCalledTimes(1);
    expect(settlements.settleAutomatically).toHaveBeenCalledWith({
      hotelId: 'chosen-hotel', periodStart: '2026-11-30', periodEnd: '2026-12-06',
    });
    expect(repository.finish).toHaveBeenCalledWith(expect.any(String), new Date('2026-12-14T02:30:00.000Z'), scheduledAt, []);
  });

  it('catches up the persisted period after restart, using the due date to choose the period', async () => {
    jest.setSystemTime(new Date('2026-12-15T01:00:00Z'));
    await service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(100);
    expect(settlements.settleAutomatically).toHaveBeenCalledWith({
      hotelId: 'chosen-hotel', periodStart: '2026-11-30', periodEnd: '2026-12-06',
    });
    await jest.advanceTimersByTimeAsync(100);
    expect(settlements.settleAutomatically).toHaveBeenLastCalledWith({
      hotelId: 'chosen-hotel', periodStart: '2026-12-07', periodEnd: '2026-12-13',
    });
  });

  it('does not run while disabled or if another backend owns the schedule', async () => {
    schedule = { ...schedule, enabled: false };
    await service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(repository.claim).not.toHaveBeenCalled();

    schedule = { ...schedule, enabled: true, claimUntil: new Date(Date.now() + 300_000) };
    await service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(299_999);
    expect(settlements.settleAutomatically).not.toHaveBeenCalled();
  });

  it('uses the month end for short months and selects the previous calendar month', () => {
    const monthly = { frequency: SettlementFrequency.MONTHLY, day: 31, runTime: '00:15' };
    const next = nextSettlementRun(monthly, new Date('2027-02-01T00:00:00Z'));
    expect(next.toISOString()).toBe('2027-02-27T17:15:00.000Z');
    expect(previousSettlementPeriod(monthly.frequency, next)).toEqual({ periodStart: '2027-01-01', periodEnd: '2027-01-31' });
    expect(nextSettlementRun(monthly, next).toISOString()).toBe('2027-03-30T17:15:00.000Z');
  });
});
