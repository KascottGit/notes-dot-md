import { describe, expect, it } from 'vitest';
import {
  authorizeUrl,
  createTokenCache,
  exchangeCode,
  GoogleRevoked,
  GoogleUnavailable,
  isAllowed,
  s256,
} from './google';

const client = {
  clientId: 'cid',
  clientSecret: 'secret',
  redirectUri: 'https://w.example/callback',
};

function idToken(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${b64({ alg: 'RS256' })}.${b64(claims)}.sig`;
}

function google(responses: { status: number; body: unknown }[]) {
  const requests: URLSearchParams[] = [];
  const fetchFn: typeof fetch = async (_url, init) => {
    requests.push(new URLSearchParams(String(init?.body)));
    const next = responses.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(next.body), { status: next.status });
  };
  return { fetchFn, requests };
}

describe('Google sign-in', () => {
  it('asks for Drive, openid and email, offline, with PKCE', () => {
    const url = new URL(authorizeUrl(client, 'st', 'ch'));
    expect(url.searchParams.get('scope')).toBe(
      'openid email https://www.googleapis.com/auth/drive',
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('redirect_uri')).toBe(client.redirectUri);
  });

  it('computes the S256 challenge (RFC 7636 appendix B)', async () => {
    expect(await s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('reads the account from the ID token and keeps the refresh token', async () => {
    const g = google([
      {
        status: 200,
        body: {
          access_token: 'at',
          refresh_token: 'rt',
          id_token: idToken({ sub: '42', email: 'Me@Example.com', email_verified: true }),
        },
      },
    ]);
    const user = await exchangeCode(client, 'code', 'verifier', g.fetchFn);
    expect(user).toEqual({
      sub: '42',
      email: 'Me@Example.com',
      emailVerified: true,
      refreshToken: 'rt',
    });
    expect(g.requests[0]!.get('code_verifier')).toBe('verifier');
    expect(g.requests[0]!.get('client_secret')).toBe('secret');
  });
});

describe('allowlist', () => {
  it('lets in only the allowed email, verified, in any case', () => {
    expect(isAllowed({ email: 'Me@Example.com', emailVerified: true }, 'me@example.com ')).toBe(
      true,
    );
    expect(isAllowed({ email: 'me@example.com', emailVerified: false }, 'me@example.com')).toBe(
      false,
    );
    expect(isAllowed({ email: 'other@example.com', emailVerified: true }, 'me@example.com')).toBe(
      false,
    );
    expect(isAllowed({ email: '', emailVerified: true }, '')).toBe(false);
  });
});

describe('access tokens', () => {
  it('keeps them in memory until shortly before they expire', async () => {
    let now = 0;
    const g = google([
      { status: 200, body: { access_token: 'a1', expires_in: 3600 } },
      { status: 200, body: { access_token: 'a2', expires_in: 3600 } },
    ]);
    const cache = createTokenCache(client, g.fetchFn, () => now);
    expect(await cache.get('rt')).toBe('a1');
    now = 3000_000;
    expect(await cache.get('rt')).toBe('a1');
    now = 3550_000;
    expect(await cache.get('rt')).toBe('a2');
    expect(g.requests).toHaveLength(2);
    expect(g.requests[0]!.get('refresh_token')).toBe('rt');
  });

  it('refreshes after a Drive 401', async () => {
    const g = google([
      { status: 200, body: { access_token: 'a1' } },
      { status: 200, body: { access_token: 'a2' } },
    ]);
    const source = createTokenCache(client, g.fetchFn).source('rt');
    expect(await source.getToken()).toBe('a1');
    source.invalidate();
    expect(await source.getToken()).toBe('a2');
  });

  it('tells a refusal (invalid_grant) from an outage', async () => {
    const g = google([
      { status: 400, body: { error: 'invalid_grant' } },
      { status: 503, body: {} },
    ]);
    const cache = createTokenCache(client, g.fetchFn);
    await expect(cache.get('rt')).rejects.toBeInstanceOf(GoogleRevoked);
    await expect(cache.get('rt')).rejects.toBeInstanceOf(GoogleUnavailable);
  });
});
