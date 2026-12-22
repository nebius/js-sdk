import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { URL } from 'url';

import { withTimeout } from '../../util/cancelable.js';
import { Logger } from '../../util/logging.js';
import { PKCE } from './pkce.js';

/**
 * Receives one OAuth authorization code on a loopback HTTP server.
 *
 * The server tries `127.0.0.1`, then `::1` if IPv4 is unavailable. It accepts the code
 * only when the returned state matches the generated state. It then shows the
 * Nebius confirmation page in an iframe and tries to close the tab after 10 seconds.
 */
export class CallbackHandler {
  private _code: string | null = null;
  private _state: string = new PKCE().verifier;
  private _server: Server | null = null;
  private _addr: string | null = null;
  private _codePromise: Promise<string | null> | null = null;
  private _codePromiseResolve: ((code: string | null) => void) | null = null;
  private _codePromiseReject: ((err: Error) => void) | null = null;
  private readonly logger?: Logger;
  /** Creates a new callback handler. */
  constructor(logger?: Logger) {
    this.logger = logger?.withFields({ state: this._state }) ?? undefined;
    this._codePromise = new Promise<string | null>((resolve, reject) => {
      this._codePromiseResolve = resolve;
      this._codePromiseReject = reject;
    });
    // Shutdown can reject the code promise before a caller starts waiting.
    void this._codePromise.catch(() => undefined);
  }

  /** Returns the OAuth state value. */
  get state(): string {
    return this._state;
  }
  /** Returns the received authorization code. */
  get code(): string | null {
    return this._code;
  }
  /** Returns the redirect URI after the server starts; throws before then. */
  get addr(): string {
    if (!this._addr) throw new Error('not started');
    return this._addr;
  }

  /** Starts the local callback server. Call {@link waitForCode} to await the request. */
  async listenAndServe(): Promise<void> {
    if (this._server) {
      this.logger?.debug('listenAndServe: already started');
      return;
    }
    this.logger?.trace('listenAndServe: starting');
    this._server = createServer((req, res) => {
      try {
        const u = new URL(req.url || '/', `http://${req.headers.host}`);
        const uSanitized = new URL(u.toString());
        if (u.searchParams.get('code')) {
          uSanitized.searchParams.set('code', u.searchParams.get('code')?.slice(0, 3) + '...');
        }
        this.logger?.trace('server_callback: request received', {
          method: req.method,
          url: uSanitized.toString(),
          headers: req.headers,
        });
        if (u.pathname === '/') {
          const code = u.searchParams.get('code');
          const receivedState = u.searchParams.get('state');
          this._setCode(code, receivedState);
          if (this._code && receivedState === this._state) {
            this.logger?.trace('server_callback: login successful', {
              code: code ? code.slice(0, 3) + '...' : null,
              receivedState,
            });
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Referrer-Policy', 'no-referrer');
            res.end(`<!doctype html>
<html>
<head>
<title>Nebius sign-in</title>
<style>iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; background: white; }</style>
</head>
<body>
<p id="success">Sign-in successful. You can close this tab.</p>
<iframe hidden title="Nebius sign-in confirmation"></iframe>
<script>
setTimeout(() => window.close(), 10000);
history.replaceState(null, "", location.pathname);
// The hosted page allows only the IPv4 loopback origin.
if (location.hostname === "127.0.0.1") {
  const frame = document.querySelector("iframe");
  window.addEventListener("message", (event) => {
    if (event.source === frame.contentWindow && event.origin === "https://auth.nebius.com" &&
        event.data === "nebius:sign-in-ready") {
      frame.hidden = false;
      document.getElementById("success").hidden = true;
    }
  });
  frame.src = "https://auth.nebius.com/ui/success";
}
</script>
</body>
</html>`);
            return;
          }
          this.logger?.trace('server_callback: login failed', {
            code: code ? code.slice(0, 3) + '...' : null,
            receivedState,
          });
          res.statusCode = 400;
          res.setHeader('Content-Type', 'text/plain');
          res.end('Login is not successful, please try again.');
          return;
        }
        this.logger?.trace('server_callback: request not handled', {
          method: req.method,
          url: uSanitized.toString(),
        });
        res.statusCode = 404;
        res.end('Not found');
      } catch (err) {
        this.logger?.error('server_callback: internal error', { err });
        res.statusCode = 500;
        res.end('Internal error');
      }
    });
    this.logger?.trace('listenAndServe: starting server');
    const server = this._server;
    let host = '127.0.0.1';
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.on('error', (err: NodeJS.ErrnoException) => {
        if (
          !server.listening &&
          host === '127.0.0.1' &&
          (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT')
        ) {
          host = '::1';
          server.listen(0, host);
          return;
        }
        this._codePromiseReject?.(err);
        reject(err);
      });
      server.listen(0, host);
    });
    const addr = server.address() as AddressInfo;
    this._addr = `http://${host === '::1' ? '[::1]' : host}:${addr.port}`;
    this.logger?.trace('listenAndServe: server started', { addr });
  }

  private _setCode(code: string | null, receivedState: string | null) {
    if (code && receivedState === this._state) {
      this.logger?.trace('_setCode: code set', { code: code.slice(0, 3) + '...' });
      this._code = code;
      if (this._codePromiseResolve) this._codePromiseResolve(this._code);
    } else {
      this.logger?.trace('_setCode: code not set, state mismatch or missing code', {
        code: code ? code.slice(0, 3) + '...' : null,
        receivedState,
      });
    }
  }

  /** Stops the local callback server. */
  async shutdown(): Promise<void> {
    if (!this._server) return;
    this.logger?.trace('shutdown: shutting down server');
    await new Promise<void>((resolve) => this._server!.close(() => resolve()));
    this.logger?.trace('shutdown: server shut down');
    if (this._codePromiseReject) this._codePromiseReject(new Error('server shutdown'));
    this._server = null;
  }

  /** Waits for a valid code and rejects when the optional timeout expires. */
  async waitForCode(timeoutMs: number | undefined): Promise<string | null> {
    if (this._code) return this._code;
    if (!this._codePromise) return null;
    this.logger?.trace('waitForCode: waiting for code', { timeoutMs });
    if (timeoutMs === undefined) {
      return await this._codePromise;
    }
    return withTimeout(this._codePromise, timeoutMs);
  }
}
