import { describe, expect, it, vi } from 'vitest';

import { createErrorReporter, describe as describeError } from '../src/platform/error_reporter';

const fakeSupabase = () => {
  const rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
  return { rpc } as unknown as { rpc: typeof rpc };
};

describe('createErrorReporter', () => {
  it('sends a crash to report_client_error, with the app and the build', () => {
    const db = fakeSupabase();
    createErrorReporter(db as never, 'assistant', { enabled: true }).report(new TypeError('x is undefined'), {
      componentStack: '\n  at Board',
    });
    expect(db.rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = db.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(fn).toBe('report_client_error');
    expect(args.p_app).toBe('assistant');
    expect(args.p_message).toBe('TypeError: x is undefined');
    expect(String(args.p_stack)).toContain('at Board');
    expect(args.p_release).toBe('dev');
  });

  it('sends the same message once, and at most ten per page load', () => {
    const db = fakeSupabase();
    const r = createErrorReporter(db as never, 'doctor', { enabled: true });
    r.report(new Error('same'));
    r.report(new Error('same'));
    expect(db.rpc).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) r.report(new Error(`n${i}`));
    expect(db.rpc).toHaveBeenCalledTimes(10);
  });

  it('ignores the network dropping, and sends nothing when turned off', () => {
    const db = fakeSupabase();
    createErrorReporter(db as never, 'patient', { enabled: true }).report(new TypeError('Failed to fetch'));
    createErrorReporter(db as never, 'patient', { enabled: false }).report(new Error('real'));
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('never throws, even when sending does', () => {
    const db = { rpc: () => { throw new Error('down'); } };
    expect(() => createErrorReporter(db as never, 'admin', { enabled: true }).report(new Error('x'))).not.toThrow();
    const rejecting = { rpc: () => Promise.reject(new Error('down')) };
    expect(() => createErrorReporter(rejecting as never, 'admin', { enabled: true }).report(new Error('y'))).not.toThrow();
  });
});

describe('describe', () => {
  it('reads errors, strings and other thrown things', () => {
    expect(describeError(new RangeError('bad')).message).toBe('RangeError: bad');
    expect(describeError('plain').message).toBe('plain');
    expect(describeError({ code: 42 }).message).toBe('{"code":42}');
    expect(describeError(null).message).toBe('');
  });
});
