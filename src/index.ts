import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { Request, Response } from 'express';
import { z } from 'zod';
import { extractUser } from './auth/middleware.js';
import { authLogin, authRegister } from './tools/auth.js';
import { deleteEntry, getHistory, logEntry } from './tools/entries.js';
import { setGoal } from './tools/goals.js';
import { createProfile, getProfile, updateProfile } from './tools/profile.js';
import { getSummary } from './tools/summary.js';

const app = express();
app.use(express.json());

// ── Structured request logger ────────────────────────────────────────────────

function log(tool: string, userId: string | 'anonymous', durationMs: number, success: boolean, error?: string) {
  const entry = {
    ts: new Date().toISOString(),
    tool,
    userId,
    durationMs,
    success,
    ...(error ? { error } : {}),
  };
  console.log(JSON.stringify(entry));
}

// ── Tool wrapper: handles errors + timing ────────────────────────────────────

async function run<T>(
  tool: string,
  userId: string,
  fn: () => Promise<T>
): Promise<{ content: [{ type: 'text'; text: string }] }> {
  const start = Date.now();
  try {
    const result = await fn();
    log(tool, userId, Date.now() - start, true);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(tool, userId, Date.now() - start, false, message);
    return { content: [{ type: 'text', text: `Error: ${message}` }] };
  }
}

// Same wrapper for unauthenticated tools
async function runAnon<T>(
  tool: string,
  fn: () => Promise<T>
): Promise<{ content: [{ type: 'text'; text: string }] }> {
  return run(tool, 'anonymous', fn);
}

// ── MCP server factory ───────────────────────────────────────────────────────

function createMcpServer(authHeader: string | undefined): McpServer {
  const server = new McpServer({
    name: 'fitmcp',
    version: '0.1.0',
  });

  // ── Auth tools (no token required) ────────────────────────────────────────

  server.tool(
    'auth_register',
    'Create a new FitMCP account. Returns a JWT token — store it for all future sessions.',
    {
      email: z.string().email().describe('User email address'),
      password: z.string().min(8).describe('Password (minimum 8 characters)'),
      name: z.string().min(1).describe('Display name'),
    },
    async (args) => runAnon('auth_register', () => authRegister(args))
  );

  server.tool(
    'auth_login',
    'Log in to FitMCP. Returns a JWT token.',
    {
      email: z.string().email().describe('User email address'),
      password: z.string().describe('Password'),
    },
    async (args) => runAnon('auth_login', () => authLogin(args))
  );

  // ── Authenticated tools ───────────────────────────────────────────────────

  function getUser() {
    return extractUser(authHeader);
  }

  server.tool(
    'create_profile',
    'Scaffold a fitness profile with tracking categories and an optional scoring config. Call this once after registering.',
    {
      categories: z.array(z.object({
        name: z.string().describe('Category name, e.g. "Cycling", "Strength Training"'),
        type: z.enum(['workout', 'metric', 'nutrition', 'note']),
        gapThresholdDays: z.number().int().positive().optional()
          .describe('Days without a log entry before a logging_gap signal fires. Default: 7'),
      })).min(1),
      scoreConfig: z.object({
        categories: z.array(z.object({
          name: z.string(),
          weight: z.number().min(0).max(1).describe('Weight as a decimal, e.g. 0.35 for 35%'),
          metrics: z.array(z.object({
            field: z.string().describe('The data field name to score, e.g. "ftp_watts"'),
            sourceCategory: z.string().describe('Category name or ID where this field is logged'),
            floor: z.number().describe('Minimum expected value (scores 0 at or below this)'),
            ceiling: z.number().describe('Maximum expected value (scores 100 at or above this)'),
            direction: z.enum(['higher_better', 'lower_better']),
          })).min(1),
        })).min(1),
      }).optional().describe('Optional composite fitness scoring configuration'),
      baselineMetrics: z.record(z.unknown()).optional()
        .describe('Any known baseline metrics to note at onboarding'),
    },
    async (args) => {
      const { userId } = getUser();
      return run('create_profile', userId, () => createProfile(userId, args));
    }
  );

  server.tool(
    'get_profile',
    'Return the full user profile: categories, scoring config, and active goals.',
    {},
    async () => {
      const { userId } = getUser();
      return run('get_profile', userId, () => getProfile(userId));
    }
  );

  server.tool(
    'update_profile',
    'Add or modify tracking categories or the scoring config. Existing categories not mentioned are preserved.',
    {
      categories: z.array(z.object({
        name: z.string(),
        type: z.enum(['workout', 'metric', 'nutrition', 'note']),
        gapThresholdDays: z.number().int().positive().optional(),
      })).optional(),
      scoreConfig: z.object({
        categories: z.array(z.object({
          name: z.string(),
          weight: z.number().min(0).max(1),
          metrics: z.array(z.object({
            field: z.string(),
            sourceCategory: z.string(),
            floor: z.number(),
            ceiling: z.number(),
            direction: z.enum(['higher_better', 'lower_better']),
          })).min(1),
        })).min(1),
      }).optional(),
    },
    async (args) => {
      const { userId } = getUser();
      return run('update_profile', userId, () => updateProfile(userId, args));
    }
  );

  server.tool(
    'log_entry',
    'Save a data point for any tracking category. The data object can contain any fields relevant to that category.',
    {
      categoryId: z.string().describe('The category ID to log under (from get_profile)'),
      date: z.string().describe('Date of the entry in YYYY-MM-DD format'),
      data: z.record(z.unknown()).describe('Free-form key-value data for this entry'),
    },
    async (args) => {
      const { userId } = getUser();
      return run('log_entry', userId, () => logEntry(userId, args));
    }
  );

  server.tool(
    'get_history',
    'Retrieve past log entries, with optional filters by category, date range, or limit.',
    {
      categoryId: z.string().optional().describe('Filter by category ID'),
      fromDate: z.string().optional().describe('Start date (YYYY-MM-DD, inclusive)'),
      toDate: z.string().optional().describe('End date (YYYY-MM-DD, inclusive)'),
      limit: z.number().int().positive().max(500).optional().describe('Maximum entries to return'),
    },
    async (args) => {
      const { userId } = getUser();
      return run('get_history', userId, () => getHistory(userId, args));
    }
  );

  server.tool(
    'get_summary',
    'Return aggregated stats and structured coaching signals for the given period. Use this at the start of each session to load context.',
    {
      period: z.enum(['week', 'month', 'all']).default('week')
        .describe('Time period to summarise'),
    },
    async (args) => {
      const { userId } = getUser();
      return run('get_summary', userId, () => getSummary(userId, args));
    }
  );

  server.tool(
    'set_goal',
    'Create or update a fitness goal with a target value and deadline.',
    {
      categoryId: z.string().describe('Category this goal belongs to'),
      field: z.string().describe('The data field to track, e.g. "ftp_watts", "weight_kg"'),
      target: z.number().describe('The target value to reach'),
      deadline: z.string().describe('Goal deadline in YYYY-MM-DD format'),
    },
    async (args) => {
      const { userId } = getUser();
      return run('set_goal', userId, () => setGoal(userId, args));
    }
  );

  server.tool(
    'delete_entry',
    'Remove a specific log entry by ID.',
    {
      entryId: z.string().describe('The entry ID to delete (from get_history)'),
    },
    async (args) => {
      const { userId } = getUser();
      return run('delete_entry', userId, () => deleteEntry(userId, args));
    }
  );

  return server;
}

// ── Express route: MCP over HTTP ─────────────────────────────────────────────

app.post('/mcp', async (req: Request, res: Response) => {
  const authHeader = req.headers['authorization'] as string | undefined;

  const server = createMcpServer(authHeader);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless — new session per request
  });

  res.on('close', () => {
    transport.close();
    server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), event: 'transport_error', error: String(err) }));
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

app.get('/mcp', async (req: Request, res: Response) => {
  res.status(405).json({ error: 'Use POST /mcp for MCP requests.' });
});

app.delete('/mcp', async (req: Request, res: Response) => {
  res.status(405).json({ error: 'Use POST /mcp for MCP requests.' });
});

// ── Health check ──────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'fitmcp', version: '0.1.0' });
});

// ── Start ─────────────────────────────────────────────────────────────────────

const PORT = parseInt(process.env.PORT ?? '3000', 10);
app.listen(PORT, () => {
  console.log(JSON.stringify({
    ts: new Date().toISOString(),
    event: 'server_start',
    port: PORT,
    env: process.env.NODE_ENV ?? 'development',
  }));
});
