import { describe, expect, it } from 'vitest';
import { isDisposableEmail } from './disposable-domains';

describe('isDisposableEmail', () => {
  it('detecta dominios temporales conocidos', () => {
    expect(isDisposableEmail('ana@mailinator.com')).toBe(true);
    expect(isDisposableEmail('ANA@YOPMAIL.COM')).toBe(true);
    expect(isDisposableEmail('  ana@10minutemail.com  ')).toBe(true);
    expect(isDisposableEmail('ana@sub.guerrillamail.com')).toBe(true);
  });

  it('no marca emails válidos', () => {
    expect(isDisposableEmail('ana@gmail.com')).toBe(false);
    expect(isDisposableEmail('ana@empresa.com.ar')).toBe(false);
    expect(isDisposableEmail('sin-arroba')).toBe(false);
  });
});
