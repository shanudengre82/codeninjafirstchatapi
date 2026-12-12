import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { executeResearchTool, TOOL_CATALOG, VALID_TOOL_NAMES } from './tools.ts';
import { runToolLoop } from './toolLoop.ts';
import type { ChatMessage, ToolName } from '../shared/types.ts';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

const toolNameEnum = z.enum(VALID_TOOL_NAMES as [ToolName, ...ToolName[]]);

const toolCallSchema = z.object({
  id: z.string().min(1).max(120),
  name: toolNameEnum,
  args: z.record(z.string(), z.unknown()),
});

const chatMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('human'),
    content: z.string().max(12_000),
    timestamp: z.string().optional(),
  }),
  z.object({
    type: z.literal('ai'),
    content: z.string().max(24_000),
    tool_calls: z.array(toolCallSchema).max(12).optional(),
    timestamp: z.string().optional(),
  }),
  z.object({
    type: z.literal('tool'),
    name: toolNameEnum,
    tool_call_id: z.string().min(1).max(120),
    content: z.string().max(32_000),
    duration_ms: z.number().nonnegative().optional(),
    status: z.enum(['ok', 'error']).optional(),
    timestamp: z.string().optional(),
  }),
]);

const toolLoopBodySchema = z.object({
  user_message: z.string().trim().min(1, 'user_message is required').max(4_000),
  chat_history: z.array(chatMessageSchema).max(120).optional().default([]),
  enabled_tools: z.array(toolNameEnum).min(1).max(4).optional(),
  max_iterations: z.number().int().min(1).max(8).optional().default(5),
  system_instruction: z.string().max(4_000).optional(),
});

const directToolBodySchema = z.object({
  query: z.string().trim().min(1, 'query is required').max(500),
  max_results: z.number().int().min(1).max(8).optional(),
});

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export type ServerlessRequest = IncomingMessage & {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

export type ServerlessResponse = ServerResponse & {
  status?: (code: number) => ServerlessResponse;
  json?: (body: unknown) => void;
};

export function handleHealth(): HandlerResult {
  return {
    status: 200,
    body: {
      status: 'ok',
      tools_count: TOOL_CATALOG.length,
      timestamp: new Date().toISOString(),
    },
  };
}

export function handleListTools(): HandlerResult {
  return {
    status: 200,
    body: {
      tools: TOOL_CATALOG,
      endpoints: {
        tool_loop: 'POST /api/tool-loop',
        direct_tool: 'POST /api/tools/:toolName',
      },
    },
  };
}

export async function handleDirectTool(
  toolParam: string,
  rawBody: unknown,
): Promise<HandlerResult> {
  const parsedTool = toolNameEnum.safeParse(toolParam);
  if (!parsedTool.success) {
    return {
      status: 400,
      body: {
        error: `Unknown tool "${toolParam}". Valid tools: ${VALID_TOOL_NAMES.join(', ')}`,
      },
    };
  }

  const parsedBody = directToolBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return {
      status: 400,
      body: {
        error: 'Invalid request body',
        details: parsedBody.error.flatten().fieldErrors,
      },
    };
  }

  try {
    const result = await executeResearchTool(
      parsedTool.data,
      parsedBody.data.query,
      parsedBody.data.max_results,
    );
    return { status: 200, body: result as unknown as Record<string, unknown> };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected tool execution error';
    return { status: 502, body: { error: message } };
  }
}

export async function handleToolLoop(rawBody: unknown): Promise<HandlerResult> {
  const parsed = toolLoopBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: 'Invalid tool_loop payload',
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  try {
    const result = await runToolLoop({
      user_message: parsed.data.user_message,
      chat_history: parsed.data.chat_history as ChatMessage[],
      enabled_tools: parsed.data.enabled_tools,
      max_iterations: parsed.data.max_iterations,
      system_instruction: parsed.data.system_instruction,
    });
    return { status: 200, body: result as unknown as Record<string, unknown> };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Tool loop execution failed';
    const status =
      message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')
        ? 403
        : message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : 500;
    return { status, body: { error: message } };
  }
}

export function sendServerlessJson(
  res: ServerlessResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (typeof res.status === 'function') {
    const nextRes = res.status(status);
    if (typeof nextRes.json === 'function') {
      nextRes.json(body);
      return;
    }
  }
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

export async function readServerlessJsonBody(
  req: ServerlessRequest,
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        return { ok: false, status: 413, error: 'Request payload exceeds 1MB limit' };
      }
      try {
        return { ok: true, data: req.body ? JSON.parse(req.body) : {} };
      } catch {
        return { ok: false, status: 400, error: 'Malformed JSON request body' };
      }
    }
    return { ok: true, data: req.body };
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        resolve({ ok: false, status: 413, error: 'Request payload exceeds 1MB limit' });
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({ ok: true, data: {} });
        return;
      }
      try {
        resolve({ ok: true, data: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, status: 400, error: 'Malformed JSON request body' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, status: 400, error: 'Failed to read request stream' });
    });
  });
}
