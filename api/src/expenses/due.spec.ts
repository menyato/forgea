import { nextDue } from './due.js';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const day = (v: Date | null) => v?.toISOString().slice(0, 10) ?? null;

describe('when an expense is due next', () => {
  it('moves a period on from its own day', () => {
    expect(day(nextDue(d('2026-12-05'), 'MONTH', d('2026-12-05')))).toBe(
      '2027-01-05',
    );
    expect(day(nextDue(d('2026-12-05'), 'YEAR', d('2026-12-05')))).toBe(
      '2027-12-05',
    );
    expect(day(nextDue(d('2026-12-05'), 'QUARTER', d('2027-03-05')))).toBe(
      '2027-06-05',
    );
    expect(day(nextDue(d('2026-12-05'), 'WEEK', d('2026-12-05')))).toBe(
      '2026-12-12',
    );
    expect(nextDue(d('2026-12-05'), 'ONCE', d('2026-12-05'))).toBeNull();
  });
  it('keeps the 31st through short months', () => {
    const anchor = d('2027-01-31');
    expect(day(nextDue(anchor, 'MONTH', d('2027-01-31')))).toBe('2027-02-28');
    expect(day(nextDue(anchor, 'MONTH', d('2027-02-28')))).toBe('2027-03-31');
    expect(day(nextDue(d('2028-02-29'), 'YEAR', d('2028-02-29')))).toBe(
      '2029-02-28',
    );
  });
});
