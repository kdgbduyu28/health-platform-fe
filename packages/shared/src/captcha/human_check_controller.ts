import { SupabaseConfig } from '../config/supabase_config';
import { inBrowser } from '../platform/browser';

/// The "are you human" check in front of sign-in, sign-up and password reset.
///
/// Supabase Auth refuses those three requests without a fresh Cloudflare
/// Turnstile token once CAPTCHA protection is on for the project (see the
/// backend README), so the check is enforced by the server, not by this form.
/// With no site key configured, or outside a browser, it is off: [token]
/// answers null and HumanCheck draws nothing.
export class HumanCheckController {
  constructor(readonly siteKey: string = SupabaseConfig.turnstileSiteKey) {}

  get enabled(): boolean {
    return this.siteKey !== '' && inBrowser();
  }

  private readyToken: string | null = null;
  /// The widget's last token was used or ran out, and no new one has been
  /// asked for. The next [token] does that.
  private stale = false;
  private waiting: ((token: string | null) => void) | null = null;
  private resetWidget: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private snapshot = { error: null as string | null, interactive: false, passed: false };

  /// Why the check could not finish; whether Cloudflare wants a click, the
  /// only time its box is shown; and whether the person has passed it, which
  /// stays true while later tokens are fetched.
  get state() {
    return this.snapshot;
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private emit(next: Partial<typeof this.snapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const l of [...this.listeners]) l();
  }

  /// The token for the next auth request, or null when the check is off.
  ///
  /// Tokens are single-use: this hands the current one over, and [spent]
  /// must follow the request that used it. The first is usually ready by the
  /// time the form is filled in. After that, a new one is fetched here, when
  /// there is a request to spend it on, and never just because one was used.
  ///
  /// Never throws. If the check failed or has not finished, the request goes
  /// without a token and Supabase decides: while CAPTCHA is off there, a
  /// blocked or broken widget cannot lock anyone out; once it is on, Supabase
  /// refuses and the person is told to let the check finish.
  token(timeoutMs = 15_000): Promise<string | null> {
    if (!this.enabled || this.snapshot.error != null) return Promise.resolve(null);
    if (this.readyToken != null) {
      const t = this.readyToken;
      this.readyToken = null;
      return Promise.resolve(t);
    }
    return new Promise((resolve) => {
      const giveUp = () => {
        // Cloudflare is waiting for a click: give them the time to make it.
        if (this.snapshot.interactive && this.resetWidget != null) {
          timer = setTimeout(giveUp, timeoutMs);
          return;
        }
        if (this.waiting === done) this.waiting = null;
        resolve(null);
      };
      let timer = setTimeout(giveUp, timeoutMs);
      const done = (t: string | null) => {
        clearTimeout(timer);
        resolve(t);
      };
      this.waiting = done;
      if (this.stale) {
        this.stale = false;
        this.resetWidget?.();
      }
    });
  }

  /// The token [token] gave out has gone with a request, whether or not that
  /// succeeded: it cannot be used again.
  spent(): void {
    this.stale = true;
  }

  /// @internal — the widget's side.
  attach(reset: () => void) {
    this.resetWidget = reset;
    this.readyToken = null;
    this.stale = false; // a new widget starts by fetching a token
    this.emit({ error: null, interactive: false, passed: false });
  }

  detach(reset: () => void) {
    if (this.resetWidget === reset) this.resetWidget = null;
  }

  gotToken(token: string) {
    this.stale = false;
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w(token);
    } else {
      this.readyToken = token;
    }
    this.emit({ error: null, interactive: false, passed: true });
  }

  /// The token ran out unused.
  lostToken() {
    this.readyToken = null;
    this.stale = true;
  }

  failed(message: string) {
    this.readyToken = null;
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w(null);
    }
    this.emit({ error: message, interactive: false, passed: false });
  }

  setInteractive(interactive: boolean) {
    this.emit({ interactive });
  }
}
