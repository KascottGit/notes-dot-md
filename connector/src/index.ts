/**
 * The notes.md connector worker (docs/spec/claude.md "The notes.md connector"):
 * the OAuth server Claude signs in to, and the MCP tools at `/mcp`.
 */
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler, getMcpAuthContext } from 'agents/mcp/server';
import { env as workerEnv } from 'cloudflare:workers';
import { z } from 'zod';
import { createDriveClient } from '../../src/drive/client';
import FORMAT from '../FORMAT.md';
import {
  checkGoogleAccess,
  checkRegistration,
  handleAuth,
  renewGoogle,
  type Env,
  type Props,
} from './auth';
import { createTokenCache, GoogleRevoked, type TokenCache } from './google';
import { listNotesTool, readNoteTool, ToolError } from './tools';

let tokens: TokenCache | null = null;
function tokenCache(env: Env): TokenCache {
  tokens ??= createTokenCache({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
  });
  return tokens;
}

function log(entry: { tool?: string; status: string; error?: string }) {
  // Tool names, status and error kinds only: never note text or tokens.
  console.log(JSON.stringify(entry));
}

function errorKind(e: unknown): string {
  return e instanceof Error ? e.name : typeof e;
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

async function run(
  tool: string,
  fn: (drive: ReturnType<typeof createDriveClient>) => Promise<unknown>,
): Promise<ToolResult> {
  const props = getMcpAuthContext()?.props as Partial<Props> | undefined;
  const refreshToken = props?.googleRefreshToken;
  if (!refreshToken) return { content: [{ type: 'text', text: 'Not signed in.' }], isError: true };
  const drive = createDriveClient(tokenCache(workerEnv as unknown as Env).source(refreshToken));
  try {
    const result = await fn(drive);
    log({ tool, status: 'ok' });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    log({ tool, status: 'error', error: errorKind(e) });
    const text =
      e instanceof ToolError
        ? e.message
        : e instanceof GoogleRevoked
          ? 'Google access ended. Sign in to the connector again.'
          : 'Google Drive could not be reached. Try again.';
    return { content: [{ type: 'text', text }], isError: true };
  }
}

function createServer() {
  const server = new McpServer({ name: 'notes.md', version: '1.0.0' }, { instructions: FORMAT });

  server.registerTool(
    'list_notes',
    {
      title: 'List notes',
      description:
        'List the notes.md categories and their notes, newest first: id, title, category, kind (note, board or story), modified time and preview line. Optionally only one category, by name.',
      inputSchema: z.object({
        category: z.string().optional().describe('A category name, any case'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ category }) => run('list_notes', (drive) => listNotesTool(drive, { category })),
  );

  server.registerTool(
    'read_note',
    {
      title: 'Read note',
      description:
        'Read a note, board or story by its id (from list_notes): its markdown text exactly as stored, and for a board its columns and cards, for a story its chapters and tiles. See the server instructions for the format.',
      inputSchema: z.object({ id: z.string().describe('The note id from list_notes') }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => run('read_note', (drive) => readNoteTool(drive, { id })),
  );

  return server;
}

const mcpHandler = createMcpHandler(createServer);

const apiHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const props = ctx.props as Partial<Props> | undefined;
    const refused = await checkGoogleAccess(tokenCache(env), props, env.MCP_RESOURCE, log);
    return refused ?? mcpHandler(request, env, ctx);
  },
};

export default new OAuthProvider<Env>({
  apiRoute: '/mcp',
  apiHandler,
  defaultHandler: { fetch: (request, env) => handleAuth(request, env as Env) },
  authorizeEndpoint: '/authorize',
  tokenEndpoint: '/token',
  clientRegistrationEndpoint: '/register',
  resourceMetadata: { resource: (workerEnv as unknown as Env).MCP_RESOURCE },
  // The grant lives while Claude keeps using it; Google's own refresh token sets the real limit.
  refreshTokenIdleTTL: 30 * 24 * 3600,
  clientRegistrationCallback: ({ clientMetadata }) => checkRegistration(clientMetadata),
  tokenExchangeCallback: async ({ grantType, props, env }) => {
    if (grantType === 'refresh_token')
      return renewGoogle(tokenCache(env as Env), props as Props, log);
  },
});
