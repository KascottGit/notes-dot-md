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
import {
  appendToNoteTool,
  checkTaskTool,
  createNoteTool,
  listNotesTool,
  readNoteTool,
  replaceInNoteTool,
  searchNotesTool,
  ToolError,
} from './tools';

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

  server.registerTool(
    'search_notes',
    {
      title: 'Search notes',
      description:
        'Find notes whose text or title has every word of the query (whole words and word starts), newest first, listed like list_notes. Optionally only one category. New text is found after a short delay.',
      inputSchema: z.object({
        query: z.string().describe('Words to search for'),
        category: z.string().optional().describe('A category name, any case'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, category }) =>
      run('search_notes', (drive) => searchNotesTool(drive, { query, category })),
  );

  server.registerTool(
    'create_note',
    {
      title: 'Create note',
      description:
        'Create a note, board or story in an existing category (General by default). A board or story without text starts empty, with its marker; with text, the marker is added if missing. A taken title gets " (2)". Returns the new note like list_notes.',
      inputSchema: z.object({
        title: z.string().describe('The title (file name without .md)'),
        category: z.string().optional().describe('An existing category name, any case'),
        kind: z.enum(['note', 'board', 'story']).optional().describe('Default: note'),
        text: z
          .string()
          .optional()
          .describe('The markdown text, in the format of the server instructions'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run('create_note', (drive) => createNoteTool(drive, args)),
  );

  server.registerTool(
    'append_to_note',
    {
      title: 'Append to note',
      description:
        'Add text at the end of a note, or at the end of the section under a heading (up to the next heading of the same or a higher level). The text starts on its own line after a blank line. Notes only, not boards or stories.',
      inputSchema: z.object({
        id: z.string().describe('The note id'),
        text: z.string().describe('The markdown to add'),
        heading: z
          .string()
          .optional()
          .describe("A heading's text without the #s, any case; it must occur once"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run('append_to_note', (drive) => appendToNoteTool(drive, args)),
  );

  server.registerTool(
    'replace_in_note',
    {
      title: 'Replace in note',
      description:
        'Replace an exact piece of text that occurs exactly once in the note, as it is in Drive now. If it is missing or occurs more than once, nothing is saved: read the note again. In a board or story it edits only the text inside cards and tiles, never headings.',
      inputSchema: z.object({
        id: z.string().describe('The note id'),
        old_text: z.string().describe('The exact text to replace, as read_note gave it'),
        new_text: z.string().describe('The text to put in its place; empty deletes old_text'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => run('replace_in_note', (drive) => replaceInNoteTool(drive, args)),
  );

  server.registerTool(
    'check_task',
    {
      title: 'Check task',
      description:
        'Tick or untick a task item (- [ ] / - [x]) found by its text, in a note, board card or story tile. Exactly one task must have that text.',
      inputSchema: z.object({
        id: z.string().describe('The note id'),
        task: z.string().describe('The task text after the checkbox, any case'),
        done: z.boolean().describe('true to tick, false to untick'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => run('check_task', (drive) => checkTaskTool(drive, args)),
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
