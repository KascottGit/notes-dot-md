/**
 * The connector's sign-in pages: the redirect-address check on registration,
 * the consent page, the Google redirect and its callback with the allowlist.
 */
import {
  AuthorizationError,
  authorizationErrorRedirect,
  CimdFetchError,
  OAuthError,
  type ClientRegistrationCallbackResult,
  type ConsentDescription,
  type OAuthHelpers,
} from '@cloudflare/workers-oauth-provider';
import {
  authorizeUrl,
  exchangeCode,
  GoogleRevoked,
  GoogleUnavailable,
  isAllowed,
  newVerifier,
  s256,
  type GoogleClient,
  type TokenCache,
} from './google';

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  /** The URL Claude connects to; every token is bound to it. */
  MCP_RESOURCE: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ALLOWED_EMAIL: string;
  /** Signs the "remembered" consent cookie. Optional: without it the page shows every time. */
  CONSENT_SECRET?: string;
}

/** What the grant keeps, encrypted by the OAuth provider. */
export interface Props {
  googleRefreshToken: string;
}

/** Claude's own redirect addresses for custom connectors. */
export const CLAUDE_REDIRECT_URIS: readonly string[] = [
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
];

/** Dynamic registration is only for Claude: every redirect URI must be one of Claude's. */
export function checkRegistration(
  metadata: Record<string, unknown>,
): ClientRegistrationCallbackResult | void {
  const uris = metadata['redirect_uris'];
  const ok =
    Array.isArray(uris) &&
    uris.length > 0 &&
    uris.every((u) => typeof u === 'string' && CLAUDE_REDIRECT_URIS.includes(u));
  if (!ok) {
    return {
      code: 'invalid_redirect_uri',
      description: 'This connector is only for Claude.',
      status: 400,
    };
  }
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string, status = 200, headers = new Headers()): Response {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  const html = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
  body { font: 17px/1.5 system-ui, sans-serif; max-width: 28rem; margin: 3rem auto; padding: 0 1.25rem; color: #222; }
  h1 { font-size: 1.4rem; }
  button { font: inherit; padding: 0.6rem 1.2rem; border-radius: 0.5rem; border: 1px solid #888; background: #fff; }
  button.primary { background: #222; color: #fff; border-color: #222; }
  @media (prefers-color-scheme: dark) { body { background: #1b1b1b; color: #eee; } button { background: #2a2a2a; color: #eee; } button.primary { background: #eee; color: #111; } }
</style>
${body}`;
  return new Response(html, { status, headers });
}

export function consentPage(
  details: ConsentDescription,
  handle: string,
  headers: Headers,
): Response {
  const name = escape(details.clientName || 'An app');
  return page(
    'notes.md connector',
    `<h1>Allow ${name} to open your notes?</h1>
<p>It can read your notes.md notes in Google Drive. Access goes to <strong>${escape(details.redirectHost)}</strong>.</p>
<p>Next, Google asks you to sign in.</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <p><button class="primary" name="decision" value="approve">Allow</button> <button name="decision" value="deny">Deny</button></p>
</form>`,
    200,
    headers,
  );
}

export const PRIVATE_PAGE = 'This connector is private';

export function privatePage(headers?: Headers): Response {
  return page(
    PRIVATE_PAGE,
    `<h1>${PRIVATE_PAGE}</h1><p>Only its owner's Google account can sign in.</p>`,
    403,
    headers,
  );
}

function errorPage(message: string): Response {
  return page(
    'Sign-in failed',
    `<h1>Sign-in failed</h1><p>${escape(message)}</p><p>Start again from Claude.</p>`,
    400,
  );
}

function googleClient(env: Env, request: Request): GoogleClient {
  return {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: new URL('/callback', request.url).href,
  };
}

function remember(env: Env) {
  const secret = env.CONSENT_SECRET ?? '';
  return secret.length >= 32 ? { secret } : null;
}

interface Upstream {
  verifier: string;
}

/** After consent: on to Google, with PKCE and the provider's browser-bound `state`. */
async function toGoogle(
  env: Env,
  request: Request,
  authRequest: Parameters<OAuthHelpers['beginUpstream']>[0],
  headers?: Headers,
): Promise<Response> {
  const verifier = newVerifier();
  const upstream = await env.OAUTH_PROVIDER.beginUpstream(authRequest, {
    data: { verifier } satisfies Upstream,
    ...(headers ? { headers } : {}),
  });
  upstream.headers.set(
    'Location',
    authorizeUrl(googleClient(env, request), upstream.state, await s256(verifier)),
  );
  return new Response(null, { status: 302, headers: upstream.headers });
}

async function authorize(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const saved = remember(env);
  if (request.method === 'GET') {
    const authRequest = await oauth.parseAuthRequest(request);
    if (saved && (await oauth.isConsentRemembered(request, authRequest, saved))) {
      return toGoogle(env, request, authRequest);
    }
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return consentPage(details, consent.handle, consent.headers);
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const form = await request.formData();
  const handle = String(form.get('handle') ?? '');
  if (form.get('decision') !== 'approve') {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(request, handle, saved ? { remember: saved } : {});
  return toGoogle(env, request, approved.request, approved.headers);
}

async function callback(request: Request, env: Env, fetchFn: typeof fetch): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const { request: original, data, headers } = await oauth.finishUpstream<Upstream>(request);
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  if (params.get('error') || !code) {
    headers.set('Location', authorizationErrorRedirect(original, 'access_denied'));
    return new Response(null, { status: 302, headers });
  }
  let user;
  try {
    user = await exchangeCode(googleClient(env, request), code, data.verifier, fetchFn);
  } catch (e) {
    if (e instanceof GoogleRevoked) return errorPage('Google did not accept the sign-in.');
    throw e;
  }
  if (!isAllowed(user, env.ALLOWED_EMAIL)) return privatePage(headers);
  if (!user.refreshToken) return errorPage('Google sent no refresh token.');
  const props: Props = { googleRefreshToken: user.refreshToken };
  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: user.sub || user.email.toLowerCase(),
    metadata: {},
    scope: original.scope,
    props,
  });
  headers.set('Location', redirectTo);
  return new Response(null, { status: 302, headers });
}

/** Everything outside `/mcp` and the provider's own endpoints. */
export async function handleAuth(
  request: Request,
  env: Env,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  try {
    if (path === '/authorize') return await authorize(request, env);
    if (path === '/callback' && request.method === 'GET')
      return await callback(request, env, fetchFn);
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) {
      return Response.redirect(error.redirectTo, 302);
    }
    if (error instanceof AuthorizationError) return errorPage(error.description);
    if (error instanceof CimdFetchError) return errorPage('This app could not be verified.');
    throw error;
  }
  if (path === '/')
    return page(
      'notes.md connector',
      '<h1>notes.md connector</h1><p>Add it in Claude under Settings → Connectors.</p>',
    );
  return new Response('Not found', { status: 404 });
}

type Log = (entry: { status: string; error?: string }) => void;

/** The 401 that makes Claude renew its token (or sign in again), pointing at the resource metadata. */
export function signInAgain(resource: string): Response {
  const url = new URL(resource);
  const path = url.pathname === '/' ? '' : url.pathname;
  const metadata = `${url.origin}/.well-known/oauth-protected-resource${path}`;
  return new Response(null, {
    status: 401,
    headers: {
      'Cache-Control': 'no-store',
      'WWW-Authenticate': `Bearer realm="OAuth", resource_metadata="${metadata}", error="invalid_token"`,
    },
  });
}

/**
 * Before an MCP request: a 401 when Google has ended access. Claude then
 * renews its token, `renewGoogle` hears the same refusal and the grant is
 * revoked, so Claude signs in again instead of looping. Null to go on.
 */
export async function checkGoogleAccess(
  tokens: TokenCache,
  props: Partial<Props> | undefined,
  resource: string,
  log: Log,
): Promise<Response | null> {
  const refreshToken = props?.googleRefreshToken;
  if (!refreshToken) return signInAgain(resource);
  try {
    await tokens.get(refreshToken);
  } catch (e) {
    if (e instanceof GoogleRevoked) {
      log({ status: '401', error: e.name });
      return signInAgain(resource);
    }
    // Google unreachable: the tools report it.
  }
  return null;
}

/**
 * When Claude renews its token: refresh Google's too. A refusal revokes the
 * grant (`invalid_grant`); an outage leaves it for a retry.
 */
export async function renewGoogle(
  tokens: TokenCache,
  props: Props,
  log: Log,
): Promise<{ newProps: Props } | undefined> {
  try {
    const fresh = await tokens.refresh(props.googleRefreshToken);
    return fresh.refreshToken
      ? { newProps: { googleRefreshToken: fresh.refreshToken } }
      : undefined;
  } catch (e) {
    log({ status: 'refresh', error: e instanceof Error ? e.name : 'unknown' });
    if (e instanceof GoogleRevoked) {
      throw new OAuthError('invalid_grant', { description: 'Google access ended' });
    }
    if (e instanceof GoogleUnavailable) {
      throw new OAuthError('temporarily_unavailable', {
        description: 'Google is unavailable',
        statusCode: 503,
      });
    }
    throw e;
  }
}
