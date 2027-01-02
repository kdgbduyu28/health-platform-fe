import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { HumanCheckController } from '../src/captcha/human_check_controller';

// The widget is played by the test: [fetches] counts how often it was asked
// for a new token, which is what the person would otherwise see reloading.

class TestCheck extends HumanCheckController {
  override get enabled() {
    return true;
  }
}

describe('HumanCheckController', () => {
  let check: TestCheck;
  let fetches: number;

  beforeEach(() => {
    vi.useFakeTimers();
    check = new TestCheck('site-key');
    fetches = 0;
    check.attach(() => fetches++);
    check.gotToken('first');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('using a token does not fetch another by itself', async () => {
    expect(await check.token()).toBe('first');
    check.spent();
    expect(fetches).toBe(0);
    expect(check.state.passed).toBe(true);
  });

  test('the next request fetches exactly one, and still reads as passed', async () => {
    await check.token();
    check.spent();
    const next = check.token();
    expect(fetches).toBe(1);
    expect(check.state.passed).toBe(true);
    check.gotToken('second');
    expect(await next).toBe('second');
    expect(fetches).toBe(1);
  });

  test('a token that ran out unused is replaced only when needed', async () => {
    check.lostToken();
    expect(fetches).toBe(0);
    const next = check.token();
    expect(fetches).toBe(1);
    check.gotToken('second');
    expect(await next).toBe('second');
  });

  test('gives up after a while, but not while Cloudflare waits for a click', async () => {
    await check.token();
    check.spent();
    const next = check.token(1000);
    check.setInteractive(true);
    await vi.advanceTimersByTimeAsync(5000);
    check.gotToken('clicked');
    expect(await next).toBe('clicked');

    check.spent();
    const silent = check.token(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await silent).toBeNull();
  });

  test('a failed check says so and lets the request go without a token', async () => {
    await check.token();
    check.spent();
    const next = check.token();
    check.failed('no');
    expect(await next).toBeNull();
    expect(check.state).toEqual({ error: 'no', interactive: false, passed: false });
  });
});
