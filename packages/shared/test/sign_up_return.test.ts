import { afterEach, describe, expect, test, vi } from 'vitest';
import { signUpReturnAddress } from '../src/data/health_repository';

describe('the sign-up confirmation link', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('comes back to the page the person signed up on, without query or hash', () => {
    vi.stubGlobal('window', { location: { href: 'https://rowphpatient.pages.dev/dtouchdental?x=1#top' } });
    expect(signUpReturnAddress()).toBe('https://rowphpatient.pages.dev/dtouchdental');
  });

  test('each app returns to itself', () => {
    vi.stubGlobal('window', { location: { href: 'https://rowphadmin.pages.dev/' } });
    expect(signUpReturnAddress()).toBe('https://rowphadmin.pages.dev/');
  });

  test('a native build leaves it to the Site URL', () => {
    vi.stubGlobal('window', { location: undefined });
    expect(signUpReturnAddress()).toBeUndefined();
    vi.stubGlobal('window', { location: { href: 'exp://192.168.0.2:8081' } });
    expect(signUpReturnAddress()).toBeUndefined();
  });
});
