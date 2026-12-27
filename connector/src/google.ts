/**
 * Google sign-in for the connector: the authorize URL, the code exchange,
 * the one-account allowlist and refreshing access tokens. No Cloudflare code.
 *
 * The refresh token lives only in the grant's encrypted props; access tokens
 * only in memory.
 */
import type { TokenSource } from '../../src/drive/client';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** Same Drive scope as the app (`auth/google.ts`), plus who signed in. */
export const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/drive';

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Google refused the refresh token for good (expired after 7 days in Testing, or access revoked). */
export class GoogleRevoked extends Error {
  constructor() {
    super('Google access ended');
    this.name = 'GoogleRevoked';
  }
}

/** Google could not be reached or failed; the grant stays. */
export class GoogleUnavailable extends Error {
  constructor(status: number) {
    super(`Google token request failed (${status})`);
    this.name = 'GoogleUnavailable';
  }
}

export async function s256(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(hash));
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newVerifier(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function authorizeUrl(client: GoogleClient, state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // A refresh token on every sign-in, not only the first.
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${AUTH_URL}?${params}`;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  error?: string;
}

async function tokenRequest(fetchFn: typeof fetch, body: URLSearchParams): Promise<TokenResponse> {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  let data: TokenResponse = {};
  try {
    data = (await res.json()) as TokenResponse;
  } catch {
    // Not JSON.
  }
  if (res.ok) return data;
  if (data.error === 'invalid_grant') throw new GoogleRevoked();
  throw new GoogleUnavailable(res.status);
}

export interface SignedIn {
  sub: string;
  email: string;
  emailVerified: boolean;
  refreshToken: string | null;
}

/** Exchange the callback's code. The ID token comes straight from Google over TLS, so its claims are read without a signature check (OpenID Connect Core 3.1.3.7). */
export async function exchangeCode(
  client: GoogleClient,
  code: string,
  verifier: string,
  fetchFn: typeof fetch = fetch,
): Promise<SignedIn> {
  const data = await tokenRequest(
    fetchFn,
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      redirect_uri: client.redirectUri,
    }),
  );
  const claims = data.id_token ? idTokenClaims(data.id_token) : {};
  return {
    sub: typeof claims.sub === 'string' ? claims.sub : '',
    email: typeof claims.email === 'string' ? claims.email : '',
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    refreshToken: data.refresh_token ?? null,
  };
}

function idTokenClaims(token: string): Record<string, unknown> {
  try {
    const payload = token.split('.')[1] ?? '';
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Only the owner's account may sign in: a verified email equal to `ALLOWED_EMAIL`, any case. */
export function isAllowed(
  user: Pick<SignedIn, 'email' | 'emailVerified'>,
  allowed: string,
): boolean {
  const want = allowed.trim().toLowerCase();
  return !!want && user.emailVerified && user.email.trim().toLowerCase() === want;
}

export interface AccessToken {
  token: string;
  /** Milliseconds since the epoch. */
  expiresAt: number;
  /** Set when Google sent a new refresh token. */
  refreshToken?: string;
}

export async function refreshAccessToken(
  client: Pick<GoogleClient, 'clientId' | 'clientSecret'>,
  refreshToken: string,
  fetchFn: typeof fetch = fetch,
  now = Date.now(),
): Promise<AccessToken> {
  const data = await tokenRequest(
    fetchFn,
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: client.clientId,
      client_secret: client.clientSecret,
    }),
  );
  if (!data.access_token) throw new GoogleUnavailable(200);
  return {
    token: data.access_token,
    expiresAt: now + (data.expires_in ?? 3600) * 1000,
    ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
  };
}

/** Access tokens in memory, per refresh token, for as long as the worker instance lives. */
export function createTokenCache(
  client: Pick<GoogleClient, 'clientId' | 'clientSecret'>,
  fetchFn: typeof fetch = fetch,
  clock: () => number = Date.now,
) {
  const cache = new Map<string, AccessToken>();

  async function get(refreshToken: string): Promise<string> {
    const hit = cache.get(refreshToken);
    if (hit && hit.expiresAt - 60_000 > clock()) return hit.token;
    return (await refresh(refreshToken)).token;
  }

  async function refresh(refreshToken: string): Promise<AccessToken> {
    try {
      const fresh = await refreshAccessToken(client, refreshToken, fetchFn, clock());
      cache.set(refreshToken, fresh);
      return fresh;
    } catch (e) {
      cache.delete(refreshToken);
      throw e;
    }
  }

  /** A `TokenSource` for `createDriveClient`: after a Drive 401 the next call refreshes. */
  function source(refreshToken: string): TokenSource {
    return {
      getToken: () => get(refreshToken),
      invalidate: () => cache.delete(refreshToken),
    };
  }

  return { get, refresh, source };
}

export type TokenCache = ReturnType<typeof createTokenCache>;
