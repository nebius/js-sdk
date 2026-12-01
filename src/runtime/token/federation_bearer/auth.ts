import { spawn, spawnSync } from 'child_process';
import { request as httpRequest, type IncomingMessage } from 'http';
import { request as httpsRequest } from 'https';
import { URL } from 'url';

import { TimeoutError } from '../../util/cancelable.js';
import { Logger } from '../../util/logging.js';
import { AUTH_ENDPOINT, TOKEN_ENDPOINT } from './constants.js';
import { isWsl } from './is_wsl.js';
import { PKCE } from './pkce.js';
import { CallbackHandler } from './server.js';

/**
 * Contains the OAuth token endpoint result.
 *
 * `access_token` and `refresh_token` are secrets. Do not log this object.
 */
export interface GetTokenResult {
  /** Access token returned by the federation endpoint. */
  access_token: string;
  /** OAuth token type, normally `Bearer`. */
  token_type: string;
  /** Number of seconds until the access token expires. */
  expires_in: number;
  /** Contains the scope. */
  scope?: string;
  /** Contains the refresh token. */
  refresh_token?: string;
}

function parseHttpEndpoint(raw: string): URL {
  if (/[\x00-\x20\x7f"<>\\^`{|}]/.test(raw)) {
    throw new TypeError('HTTP or HTTPS URL contains invalid characters');
  }
  const endpoint = raw.replace(/^\/+/, '');
  const prefix = /^[^:/?#]+:([^/?#]*)/.exec(endpoint);
  const hasScheme = prefix && !endpoint.startsWith('[') && !/^[0-9]+$/.test(prefix[1]);
  const url = hasScheme ? raw : `https://${endpoint}`;
  const parts = /^https?:\/\/[^/?#]+(\/[^?#]*)?(?:\?[^#]*)?(?:#(.*))?$/is.exec(url);
  if (!parts) {
    throw new TypeError('Expected an absolute HTTP or HTTPS URL with a host');
  }
  const [, path = '', fragment = ''] = parts;
  const invalidEscape = /%(?![0-9a-f]{2})/i;
  if (invalidEscape.test(path) || invalidEscape.test(fragment)) {
    throw new TypeError('HTTP or HTTPS URL contains an invalid path or fragment escape');
  }
  try {
    return new URL(url);
  } catch {
    throw new TypeError('Invalid HTTP or HTTPS URL');
  }
}

// Successful launch leaves login waiting for its callback; only failures settle this promise.
function launchBrowser(command: string, args: string[]): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', reject);
    child.once('exit', (code, signal) => {
      if (code !== 0) reject(new Error(`Browser launcher exited with ${signal ?? code}.`));
    });
    child.unref();
  });
}

async function openBrowser(url: string, logger?: Logger): Promise<never> {
  const platform = process.platform;
  if (platform === 'win32' || (platform === 'linux' && isWsl())) {
    logger?.trace('using the Windows URL handler to open browser');
    return launchBrowser('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
  }

  if (platform === 'linux') {
    // Probe common browser open providers and pick the first available one.
    const providers = ['xdg-open', 'x-www-browser', 'www-browser'];
    for (const provider of providers) {
      logger?.trace('probing linux browser provider', { provider });
      try {
        const res = spawnSync('which', [provider], { stdio: 'ignore' });
        logger?.trace('which returned', { provider, status: res.status });
        if (res.status === 0) {
          logger?.trace('using linux browser provider', { provider });
          return launchBrowser(provider, [url]);
        }
      } catch (err) {
        logger?.debug('failed to probe linux browser provider, will try next', { err, provider });
      }
    }

    logger?.debug('browser provider not found, continuing manual login');
    return new Promise<never>(() => {});
  }

  if (platform === 'darwin') {
    logger?.trace('detected darwin, using open to open browser');
    return launchBrowser('open', [url]);
  } else {
    logger?.trace('unknown platform, using xdg-open to open browser', { platform });
    return launchBrowser('xdg-open', [url]);
  }
}

function doHttpRequest(
  urlStr: string,
  method: string,
  headers: Record<string, string>,
  body?: string,
  tls?: { ca?: Buffer | string | string[] },
  timeoutMs?: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ status: number; data: any }> {
  if (timeoutMs !== undefined && timeoutMs <= 0) return Promise.reject(new TimeoutError());
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const u = new URL(urlStr);
    const isHttps = u.protocol === 'https:';
    const opts = {
      protocol: u.protocol,
      hostname: u.hostname.startsWith('[') ? u.hostname.slice(1, -1) : u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + (u.search || ''),
      method,
      headers,
      // Pass CA bundle when using https
      ...(isHttps && tls?.ca ? { ca: tls.ca } : {}),
    };
    const req = (isHttps ? httpsRequest : httpRequest)(opts, (res: IncomingMessage) => {
      const chunks: Buffer[] = [];
      res.on('error', reject);
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
        resolve({ status: res.statusCode || 0, data });
      });
    });
    req.on('error', reject);
    if (timeoutMs !== undefined && Number.isFinite(timeoutMs)) {
      timer = setTimeout(() => req.destroy(new TimeoutError()), timeoutMs);
      timer.unref?.();
    }
    if (body) req.write(body);
    req.end();
  }).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Starts a loopback callback server and obtains an OAuth authorization code.
 *
 * The function writes the authorization URL, optionally opens it in a browser,
 * and waits until the browser redirects to the local server. `timeoutMs`
 * limits that wait. The returned verifier is secret and is required by
 * {@link getToken}.
 * The authorization endpoint must be a valid HTTP or HTTPS address.
 * The SDK uses HTTPS when the endpoint has no scheme.
 */
export async function getCode(params: {
  clientId: string;
  authEndpoint: string;
  federationId: string;
  writer?: (s: string) => void;
  noBrowserOpen?: boolean;
  timeoutMs?: number;
  logger?: Logger;
}): Promise<{ code: string; state: string; redirectUri: string; verifier: string }> {
  const { clientId, authEndpoint, federationId, writer, noBrowserOpen, timeoutMs, logger } = params;
  const base = new URL(AUTH_ENDPOINT, parseHttpEndpoint(authEndpoint));
  const pkce = new PKCE();
  const cb = new CallbackHandler(logger?.child('callback'));
  try {
    await cb.listenAndServe();
    const redirectUri = cb.addr; // e.g. http://127.0.0.1:port

    logger?.debug(`Callback handler listening`, {
      redirectUri,
    });

    base.searchParams.set('response_type', 'code');
    base.searchParams.set('client_id', clientId);
    base.searchParams.set('scope', 'openid');
    base.searchParams.set('redirect_uri', redirectUri);
    base.searchParams.set('code_challenge', pkce.challenge);
    base.searchParams.set('code_challenge_method', pkce.method);
    base.searchParams.set('state', cb.state);
    if (federationId && federationId.length > 0) {
      base.searchParams.set('federation-id', federationId);
    }

    const url = base.toString();
    const write = writer ?? ((s: string) => console.log(s));
    write(`Open this URL to continue authentication: ${url}\n`);
    logger?.info('open browser', { url, noBrowserOpen });
    logger?.trace('waiting for authorization code');
    const callback = cb.waitForCode(timeoutMs);
    const code = await (noBrowserOpen
      ? callback
      : Promise.race([callback, openBrowser(url, logger)]));
    logger?.trace('authorization code received, shutting down callback server', {
      code: code ? code.slice(0, 3) + '...' : null,
    });
    if (!code) throw new Error('Timeout waiting for authorization code');
    return { code, state: cb.state, redirectUri, verifier: pkce.verifier };
  } finally {
    await cb.shutdown();
  }
}

/**
 * Exchanges an authorization code and PKCE verifier for OAuth tokens.
 *
 * The token endpoint must be a valid HTTP or HTTPS address.
 * The SDK uses HTTPS when the endpoint has no scheme.
 * The function rejects non-success HTTP responses. Treat the returned access
 * token and optional refresh token as secrets.
 */
export async function getToken(params: {
  clientId: string;
  tokenEndpoint: string;
  code: string;
  redirectUri: string;
  verifier: string;
  ca?: Buffer | string | string[];
  logger?: Logger;
  timeoutMs?: number;
}): Promise<GetTokenResult> {
  const { clientId, tokenEndpoint, code, redirectUri, verifier, ca, logger } = params;
  const url = new URL(TOKEN_ENDPOINT, parseHttpEndpoint(tokenEndpoint)).toString();
  logger?.trace('exchanging code for token', {
    url,
    redirectUri,
    verifier: verifier.slice(0, 3) + '...',
    code: code.slice(0, 3) + '...',
  });
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: String(clientId),
    code: String(code),
    redirect_uri: String(redirectUri),
    code_verifier: String(verifier),
  }).toString();
  const res = await doHttpRequest(
    url,
    'POST',
    {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body,
    { ca },
    params.timeoutMs,
  );
  if (res.status < 200 || res.status >= 300) {
    throw new Error(
      `token endpoint error: status=${res.status}, body=${typeof res.data === 'string' ? res.data : JSON.stringify(res.data)}`,
    );
  }
  const data = res.data as GetTokenResult;
  logger?.trace('token endpoint response', {
    access_token: data.access_token.slice(0, 3) + '...',
    token_type: data.token_type,
    scope: data.scope,
    refresh_token: data.refresh_token ? data.refresh_token.slice(0, 3) + '...' : undefined,
    expires_in: data.expires_in,
  });
  return data;
}

/**
 * Completes the interactive OAuth authorization-code flow with PKCE.
 *
 * This combines {@link getCode} and {@link getToken}. `timeoutMs` bounds
 * the callback and token request together. Set `noBrowserOpen` to print the URL
 * without launching a browser.
 */
export async function authorize(params: {
  clientId: string;
  federationEndpoint: string;
  federationId: string;
  writer?: (s: string) => void;
  noBrowserOpen?: boolean;
  timeoutMs?: number;
  ca?: Buffer | string | string[];
  logger?: Logger;
}): Promise<GetTokenResult> {
  const {
    clientId,
    federationEndpoint,
    federationId,
    writer,
    noBrowserOpen,
    timeoutMs,
    ca,
    logger,
  } = params;
  const deadline =
    timeoutMs !== undefined && Number.isFinite(timeoutMs)
      ? Date.now() + Math.max(0, timeoutMs)
      : undefined;
  const remaining = () => {
    if (deadline === undefined) return undefined;
    const ms = deadline - Date.now();
    if (ms <= 0) throw new TimeoutError();
    return ms;
  };
  logger?.trace('authorize: start');
  const { code, redirectUri, verifier } = await getCode({
    clientId,
    authEndpoint: federationEndpoint,
    federationId,
    writer,
    noBrowserOpen,
    timeoutMs: remaining(),
    logger,
  });
  logger?.debug('auth code received', {
    code: code.slice(0, 3) + '...',
    redirectUri,
    verifier: verifier.slice(0, 3) + '...',
  });
  const res = await getToken({
    clientId,
    tokenEndpoint: federationEndpoint,
    code,
    redirectUri,
    verifier,
    ca,
    logger,
    timeoutMs: remaining(),
  });
  return res;
}
