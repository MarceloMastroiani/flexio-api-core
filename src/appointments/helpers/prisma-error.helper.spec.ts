import { describe, expect, it } from 'vitest';
import { isOverlapError } from './prisma-error.helper';

describe('isOverlapError', () => {
  it('detecta código 23P01 directo', () => {
    expect(isOverlapError({ code: '23P01' })).toBe(true);
  });

  it('detecta 23P01 anidado en meta/cause', () => {
    expect(
      isOverlapError({
        code: 'P2010',
        meta: {
          code: '23P01',
          driverAdapterError: { cause: { originalCode: '23P01' } },
        },
      }),
    ).toBe(true);
  });

  it('detecta el nombre de la constraint en el mensaje', () => {
    expect(
      isOverlapError(
        new Error(
          'ERROR: conflicting key value violates exclusion constraint "no_overlapping_appointments"',
        ),
      ),
    ).toBe(true);
  });

  it('detecta la constraint de booking verifications', () => {
    expect(
      isOverlapError(
        new Error(
          'violates exclusion constraint "no_overlapping_booking_verifications"',
        ),
      ),
    ).toBe(true);
  });

  it('detecta el nombre de la constraint en un cause no enumerable', () => {
    const error = new Error('raw query failed', {
      cause: { message: 'constraint no_overlapping_appointments violated' },
    });
    expect(isOverlapError(error)).toBe(true);
  });

  it('no confunde otros errores', () => {
    expect(isOverlapError({ code: 'P2002' })).toBe(false);
    expect(isOverlapError(new Error('unique constraint failed'))).toBe(false);
    expect(isOverlapError(null)).toBe(false);
    expect(isOverlapError('otra cosa')).toBe(false);
  });

  it('tolera referencias circulares', () => {
    const error: Record<string, unknown> = { code: 'P2002' };
    error.self = error;
    expect(isOverlapError(error)).toBe(false);
  });
});
