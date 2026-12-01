/**
 * Connectors are stored once (Claude Code style) and translated into each
 * agent CLI's native MCP configuration format.
 */
import type { McpServerConfig } from '@/core/types';

type Servers = Record<string, McpServerConfig>;
const map = (s: Servers, f: (c: McpServerConfig) => unknown) =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, f(v)]));

export const mcpFormats: Record<string, (s: Servers) => Record<string, unknown>> = {
  'claude-code': (s) => s,
  pi: (s) => s,
  codex: (s) =>
    map(s, (c) =>
      c.type === 'http'
        ? { url: c.url, http_headers: c.headers ?? {} }
        : { command: c.command, args: c.args ?? [], env: c.env ?? {} },
    ),
  'github-copilot': (s) =>
    map(s, (c) =>
      c.type === 'http'
        ? { type: 'http', url: c.url, headers: c.headers ?? {}, tools: ['*'] }
        : { type: 'local', command: c.command, args: c.args ?? [], env: c.env ?? {}, tools: ['*'] },
    ),
  opencode: (s) =>
    map(s, (c) =>
      c.type === 'http'
        ? { type: 'remote', url: c.url, headers: c.headers ?? {}, enabled: true }
        : { type: 'local', command: [c.command, ...(c.args ?? [])], environment: c.env ?? {}, enabled: true },
    ),
};
