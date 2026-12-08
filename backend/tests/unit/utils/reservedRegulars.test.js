import { jest } from '@jest/globals';
import { isRegistrationClosedForNoSignups } from '../../../src/utils/helpers.js';
import {
  accessEndsDateFromTransaction,
  endOfNextCalendarMonth,
  evaluateDropInCapacity,
  holdsReservedSeat,
  isEligibleWeeklyClass,
  isRegularsListFull,
  currentPayingRegularSeats,
  occupiedSeatCount,
  reservedSeatMovePatch,
  startOfNextUtcDay,
  utcWeekday,
} from '../../../src/utils/reservedRegulars.js';
import { applyOverrideToEvent } from '../../../src/utils/occurrenceOverrides.js';

describe('reserved regular capacity', () => {
  it('counts drop-ins plus the regulars list, without double-counting', () => {
    expect(occupiedSeatCount(3, ['a', 'b'])).toBe(5);
    expect(occupiedSeatCount(0, [])).toBe(0);
    expect(occupiedSeatCount(4, { reservedRegularUserIds: ['a'] })).toBe(5);
  });

  it('lets a date display above max while still rejecting a new drop-in', () => {
    const decision = evaluateDropInCapacity({
      dropInCount: 4,
      reservedRegularUserIds: ['a', 'b', 'c'],
      maxRegistrations: 6,
    });
    expect(decision.occupied).toBe(7);
    expect(decision.ok).toBe(false);
    expect(decision.reason).toBe('full');
  });

  it('does not auto-close a class that has only regulars', () => {
    expect(
      isRegistrationClosedForNoSignups({
        dateValue: new Date(),
        startTime: '00:00',
        registeredCount: occupiedSeatCount(0, ['regular-1']),
      })
    ).toBe(false);

    const decision = evaluateDropInCapacity({
      dropInCount: 0,
      reservedRegularUserIds: ['regular-1'],
      maxRegistrations: 6,
      enforceAutoClose: true,
      autoCloseClosed: true,
    });
    expect(decision.ok).toBe(true);
  });

  it('still auto-closes an empty class with no regulars', () => {
    const decision = evaluateDropInCapacity({
      dropInCount: 0,
      reservedRegularUserIds: [],
      maxRegistrations: 6,
      enforceAutoClose: true,
      autoCloseClosed: true,
    });
    expect(decision.reason).toBe('auto_close');
  });

  it('grays a class only when the regulars list itself is full', () => {
    expect(isRegularsListFull(['a', 'b'], 2)).toBe(true);
    expect(isRegularsListFull(['a'], 6)).toBe(false);
  });

  it('lists Sunday as weekday 0 and keeps an ongoing weekly subscription class', () => {
    expect(utcWeekday(new Date('2026-11-08T00:00:00.000Z'))).toBe(0);
    expect(
      isEligibleWeeklyClass({
        isActive: true,
        isRecurring: true,
        recurringIntervalDays: 7,
        eventType: 'subscription_only',
        recurrenceEndDate: null,
      })
    ).toBe(true);
    expect(
      isEligibleWeeklyClass({
        isActive: true,
        isRecurring: true,
        recurringIntervalDays: 7,
        eventType: 'trial',
      })
    ).toBe(false);
  });

  it('holds a cancelled seat only until reservationReleaseAt', () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    expect(
      holdsReservedSeat({
        transactionType: 'reserved_subscription',
        reservedEventId: 'evt',
        isActive: false,
        reservationReleaseAt: future,
      })
    ).toBe(true);
    expect(
      holdsReservedSeat({
        transactionType: 'reserved_subscription',
        reservedEventId: 'evt',
        isActive: false,
        reservationReleaseAt: past,
      })
    ).toBe(false);
  });

  it('scans from the next day through the end of the next calendar month', () => {
    const from = new Date('2026-11-08T15:00:00.000Z');
    expect(startOfNextUtcDay(from).toISOString()).toBe('2026-11-09T00:00:00.000Z');
    expect(endOfNextCalendarMonth(from).toISOString()).toBe('2026-12-31T23:59:59.999Z');
  });

  it('gives reserved subscriptions the same one-month access end and no entrance counter', () => {
    const iso = accessEndsDateFromTransaction({
      transactionType: 'reserved_subscription',
      lastRenewalDate: '2026-11-08T10:00:00.000Z',
    });
    expect(iso.startsWith('2026-12-08')).toBe(true);
    expect(accessEndsDateFromTransaction({ transactionType: 'punch_card' })).toBeNull();
  });

  it('counts occupancy from an applied date override, not the series list', () => {
    const series = { reservedRegularUserIds: ['a', 'b', 'c'] };
    const resolved = applyOverrideToEvent(series, {
      overrides: { reservedRegularUserIds: ['a'] },
    });
    expect(occupiedSeatCount(2, series)).toBe(5);
    expect(occupiedSeatCount(2, resolved)).toBe(3);
  });

  it('counts each currently paying regular once, on the class they pay for', () => {
    const paying = (userId, eventId, extra = {}) => ({
      userId,
      transactionType: 'reserved_subscription',
      isActive: true,
      reservedEventId: eventId,
      ...extra,
    });

    expect(
      currentPayingRegularSeats([
        paying('u1', 'class-a', { lastPaymentDate: '2026-11-01T00:00:00.000Z' }),
        paying('u1', 'class-b', { lastPaymentDate: '2026-12-01T00:00:00.000Z' }),
        paying('u2', 'class-a'),
        paying('u3', 'class-a_2026-12-08'),
        {
          userId: 'u4',
          transactionType: 'reserved_subscription',
          isActive: false,
          reservedEventId: 'class-a',
          reservationReleaseAt: '2026-12-31T00:00:00.000Z',
        },
        { userId: 'u5', transactionType: 'subscription', isActive: true },
        paying('u6', ''),
      ])
    ).toEqual([
      { userId: 'u1', eventId: 'class-b' },
      { userId: 'u2', eventId: 'class-a' },
      { userId: 'u3', eventId: 'class-a' },
    ]);
  });

  it('re-points a reserved seat without cancelling the transaction', () => {
    const original = {
      transactionType: 'reserved_subscription',
      reservedEventId: 'old-series',
      isActive: true,
    };
    const patch = reservedSeatMovePatch('new-series', new Date('2026-11-23T12:00:00.000Z'));
    expect(patch.reservedEventId).toBe('new-series');
    expect(patch).not.toHaveProperty('isActive');
    expect(holdsReservedSeat({ ...original, ...patch })).toBe(true);
  });
});

describe('admin transfer of a reserved seat', () => {
  const db = {
    collection: jest.fn(),
    runTransaction: jest.fn(),
    batch: jest.fn(),
  };
  let reservedRegularService;
  const transactionUpdates = [];

  beforeAll(async () => {
    jest.unstable_mockModule('../../../src/config/firebase.js', () => ({ db }));
    jest.unstable_mockModule('../../../src/services/cacheService.js', () => ({
      default: {
        delPattern: jest.fn().mockResolvedValue(undefined),
        del: jest.fn().mockResolvedValue(undefined),
        getEventKey: jest.fn((id) => `event:${id}`),
        invalidateUserCache: jest.fn().mockResolvedValue(undefined),
      },
    }));
    jest.unstable_mockModule('../../../src/services/emailService.js', () => ({
      default: { sendHtmlEmail: jest.fn() },
    }));
    jest.unstable_mockModule('../../../src/utils/logger.js', () => ({
      default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
    }));
    jest.unstable_mockModule('../../../src/services/occurrenceOverrideService.js', () => ({
      default: {
        getForOccurrence: jest.fn(),
        getForOccurrences: jest.fn(),
        applyToEvent: jest.fn((event) => event),
        isCancelled: jest.fn(() => false),
      },
    }));
    jest.unstable_mockModule('../../../src/services/registrationService.js', () => ({
      default: { countRegistrationsByEventAndDate: jest.fn() },
    }));
    jest.unstable_mockModule('../../../src/services/userService.js', () => ({
      default: {
        getUserById: jest.fn(),
        getUsersByIds: jest.fn(),
      },
    }));
    reservedRegularService = (await import('../../../src/services/reservedRegularService.js')).default;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    transactionUpdates.length = 0;

    const lockRef = {
      id: 'user-1',
      _collection: 'reserved_regular_locks',
      get: jest.fn().mockResolvedValue({
        exists: true,
        data: () => ({ eventId: 'old-series', userId: 'user-1' }),
      }),
      set: jest.fn().mockResolvedValue(undefined),
    };
    const fromRef = {
      id: 'old-series',
      _collection: 'events',
      get: jest.fn(),
    };
    const toRef = {
      id: 'new-series',
      _collection: 'events',
      get: jest.fn(),
    };
    const txDocRef = { id: 'tx-1' };

    db.collection.mockImplementation((name) => {
      if (name === 'reserved_regular_locks') {
        return { doc: () => lockRef };
      }
      if (name === 'events') {
        return {
          doc: (id) => (id === 'new-series' ? toRef : fromRef),
        };
      }
      if (name === 'transactions') {
        return {
          where: () => ({
            get: async () => ({
              docs: [
                {
                  id: 'tx-1',
                  ref: txDocRef,
                  data: () => ({
                    userId: 'user-1',
                    transactionType: 'reserved_subscription',
                    reservedEventId: 'old-series',
                    isActive: true,
                  }),
                },
              ],
            }),
          }),
        };
      }
      return { doc: () => ({}), where: () => ({ get: async () => ({ docs: [] }) }) };
    });

    db.runTransaction.mockImplementation(async (callback) => {
      const txApi = {
        get: async (ref) => {
          if (ref.id === 'new-series') {
            return {
              exists: true,
              id: 'new-series',
              data: () => ({ reservedRegularUserIds: [], maxRegistrations: 6 }),
            };
          }
          if (ref.id === 'old-series') {
            return {
              exists: true,
              id: 'old-series',
              data: () => ({ reservedRegularUserIds: ['user-1'] }),
            };
          }
          return {
            exists: true,
            data: () => ({ eventId: 'old-series', userId: 'user-1' }),
          };
        },
        update: jest.fn(),
        set: jest.fn(),
      };
      await callback(txApi);
    });

    db.batch.mockReturnValue({
      update: (ref, data) => {
        transactionUpdates.push({ ref, data });
      },
      commit: async () => {},
    });
  });

  it('re-points reservedEventId and does not cancel the Hyp transaction', async () => {
    await reservedRegularService.transferHolder('user-1', 'old-series', 'new-series');

    expect(transactionUpdates).toHaveLength(1);
    expect(transactionUpdates[0].data.reservedEventId).toBe('new-series');
    expect(transactionUpdates[0].data.isActive).toBeUndefined();
    expect(transactionUpdates[0].data).not.toHaveProperty('isActive');
  });
});
