import { OAuthError, OAuthProvider, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { describe, expect, it, vi } from 'vitest';
import {
  checkGoogleAccess,
  checkRegistration,
  handleAuth,
  PRIVATE_PAGE,
  renewGoogle,
  type Env,
} from './auth';
import { createTokenCache } from './google';

const RESOURCE = 'https://connector.example.workers.dev/mcp';

/** Enough of Workers KV for the OAuth provider's registration. */
function memoryKv(): KVNamespace {
  const data = new Map<string, string>();
  const kv = {
    get: async (key: string, type?: unknown) => {
      const value = data.get(key) ?? null;
      const wantsJson =
        type === 'json' ||
        (typeof type === 'object' && type && 'type' in type && type.type === 'json');
      return value !== null && wantsJson ? JSON.parse(value) : value;
    },
    put: async (key: string, value: string) => void data.set(key, value),
    delete: async (key: string) => void data.delete(key),
    list: async () => ({ keys: [...data.keys()].map((name) => ({ name })), list_complete: true }),
  };
  // A partial KV is enough here.
  return kv as unknown as KVNamespace;
}

function env(overrides: Partial<Env> = {}): Env {
  return {
    OAUTH_KV: memoryKv(),
    OAUTH_PROVIDER: {} as OAuthHelpers,
    MCP_RESOURCE: RESOURCE,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'secret',
    ALLOWED_EMAIL: 'me@example.com',
    ...overrides,
  };
}

describe('client registration', () => {
  it("allows only Claude's redirect addresses", () => {
    expect(
      checkRegistration({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }),
    ).toBeUndefined();
    expect(
      checkRegistration({
        redirect_uris: [
          'https://claude.ai/api/mcp/auth_callback',
          'https://claude.com/api/mcp/auth_callback',
        ],
      }),
    ).toBeUndefined();
    for (const uris of [
      ['https://evil.example/cb'],
      ['https://claude.ai/api/mcp/auth_callback', 'https://evil.example/cb'],
      ['https://claude.ai/api/mcp/auth_callback/'],
      [],
      'https://claude.ai/api/mcp/auth_callback',
    ]) {
      expect(checkRegistration({ redirect_uris: uris })).toMatchObject({
        code: 'invalid_redirect_uri',
        status: 400,
      });
    }
  });

  it('is enforced by the OAuth provider', async () => {
    const provider = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: { fetch: () => new Response('api') },
      defaultHandler: { fetch: () => new Response('default') },
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/token',
      clientRegistrationEndpoint: '/register',
      resourceMetadata: { resource: RESOURCE },
      clientRegistrationCallback: ({ clientMetadata }) => checkRegistration(clientMetadata),
    });
    const register = (redirect: string) =>
      provider.fetch(
        new Request('https://connector.example.workers.dev/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_name: 'Claude',
            redirect_uris: [redirect],
            token_endpoint_auth_method: 'none',
          }),
        }),
        env(),
        { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
      );
    const bad = await register('https://evil.example/cb');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_redirect_uri');
    expect((await register('https://claude.ai/api/mcp/auth_callback')).status).toBe(201);
  });
});

function idToken(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${b64({ alg: 'RS256' })}.${b64(claims)}.sig`;
}

describe('Google callback', () => {
  function signIn(claims: Record<string, unknown>) {
    const completeAuthorization = vi.fn(async () => ({
      redirectTo: 'https://claude.ai/api/mcp/auth_callback?code=c',
    }));
    const helpers = {
      finishUpstream: async () => ({
        request: { scope: [] },
        data: { verifier: 'v' },
        headers: new Headers(),
      }),
      completeAuthorization,
    } as unknown as OAuthHelpers;
    const fetchFn: typeof fetch = async () =>
      new Response(
        JSON.stringify({ access_token: 'at', refresh_token: 'rt', id_token: idToken(claims) }),
      );
    const response = handleAuth(
      new Request('https://connector.example.workers.dev/callback?code=abc&state=s'),
      env({ OAUTH_PROVIDER: helpers }),
      fetchFn,
    );
    return { response, completeAuthorization };
  }

  it('makes a grant for the allowed account, with the refresh token in its props', async () => {
    const { response, completeAuthorization } = signIn({
      sub: '42',
      email: 'ME@example.com',
      email_verified: true,
    });
    const res = await response;
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('claude.ai');
    expect(completeAuthorization).toHaveBeenCalledWith(
      expect.objectContaining({ userId: '42', props: { googleRefreshToken: 'rt' } }),
    );
  });

  it('refuses any other account, or an unverified email, and makes no grant', async () => {
    for (const claims of [
      { sub: '1', email: 'other@example.com', email_verified: true },
      { sub: '2', email: 'me@example.com', email_verified: false },
      { sub: '3' },
    ]) {
      const { response, completeAuthorization } = signIn(claims);
      const res = await response;
      expect(res.status).toBe(403);
      expect(await res.text()).toContain(PRIVATE_PAGE);
      expect(completeAuthorization).not.toHaveBeenCalled();
    }
  });
});

describe('when Google ends access', () => {
  const refused: typeof fetch = async () =>
    new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  const log = () => {};

  it('answers MCP requests with a 401 pointing at the resource metadata', async () => {
    const res = await checkGoogleAccess(
      createTokenCache({ clientId: 'c', clientSecret: 's' }, refused),
      { googleRefreshToken: 'rt' },
      RESOURCE,
      log,
    );
    expect(res?.status).toBe(401);
    expect(res?.headers.get('WWW-Authenticate')).toContain(
      'resource_metadata="https://connector.example.workers.dev/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it('revokes the grant when Claude renews its token (invalid_grant)', async () => {
    const tokens = createTokenCache({ clientId: 'c', clientSecret: 's' }, refused);
    const error = await renewGoogle(tokens, { googleRefreshToken: 'rt' }, log).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(OAuthError);
    expect((error as OAuthError).code).toBe('invalid_grant');
  });

  it('keeps the grant through an outage', async () => {
    const down: typeof fetch = async () => new Response('', { status: 503 });
    const tokens = createTokenCache({ clientId: 'c', clientSecret: 's' }, down);
    const error = await renewGoogle(tokens, { googleRefreshToken: 'rt' }, log).catch(
      (e: unknown) => e,
    );
    expect((error as OAuthError).code).toBe('temporarily_unavailable');
    expect(await checkGoogleAccess(tokens, { googleRefreshToken: 'rt' }, RESOURCE, log)).toBeNull();
  });

  it('keeps a new Google refresh token', async () => {
    const rotated: typeof fetch = async () =>
      new Response(JSON.stringify({ access_token: 'a', refresh_token: 'rt2' }));
    const tokens = createTokenCache({ clientId: 'c', clientSecret: 's' }, rotated);
    expect(await renewGoogle(tokens, { googleRefreshToken: 'rt' }, log)).toEqual({
      newProps: { googleRefreshToken: 'rt2' },
    });
  });
});
