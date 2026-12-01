/**
 * Connector templates. Each becomes an MCP server (remote HTTP or local
 * command) plus optional environment variables for the agent's workspace.
 */
import type { ConfigField, McpServerConfig } from '@/core/types';

export interface ConnectorTemplate {
  id: string;
  name: string;
  category: 'Code' | 'Project management' | 'Docs & knowledge' | 'Data' | 'Monitoring' | 'Browser' | 'Custom';
  description: string;
  logo: string;
  fields: ConfigField[];
  /** Build the MCP server definition from saved values. */
  mcp?: (v: Record<string, string>) => McpServerConfig | null;
  /** Extra environment variables exposed to the agent (e.g. GITHUB_TOKEN). */
  env?: (v: Record<string, string>) => Record<string, string>;
  docs?: string;
}

const bearer = (token?: string): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

export const CONNECTOR_TEMPLATES: ConnectorTemplate[] = [
  {
    id: 'github',
    name: 'GitHub',
    category: 'Code',
    description: 'Let agents read issues and pull requests, open PRs, and clone or push to your repositories.',
    logo: 'GH',
    fields: [
      { name: 'token', label: 'Personal access token', secret: true, placeholder: 'github_pat_…', help: 'Fine-grained token with Contents, Issues and Pull requests access.' },
      { name: 'repos', label: 'Allowed repositories', optional: true, placeholder: 'acme/web, acme/api' },
    ],
    mcp: (v) => ({ type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: bearer(v.token) }),
    env: (v) => ({ GITHUB_TOKEN: v.token, GH_TOKEN: v.token }),
    docs: 'https://github.com/github/github-mcp-server',
  },
  {
    id: 'linear',
    name: 'Linear',
    category: 'Project management',
    description: 'Read and update Linear issues, projects and cycles.',
    logo: 'LN',
    fields: [{ name: 'token', label: 'API key', secret: true, placeholder: 'lin_api_…' }],
    mcp: (v) => ({ type: 'http', url: 'https://mcp.linear.app/mcp', headers: bearer(v.token) }),
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'Docs & knowledge',
    description: 'Search and edit Notion pages and databases.',
    logo: 'NO',
    fields: [{ name: 'token', label: 'Integration token', secret: true, placeholder: 'ntn_…' }],
    mcp: (v) => ({ type: 'http', url: 'https://mcp.notion.com/mcp', headers: bearer(v.token) }),
  },
  {
    id: 'sentry',
    name: 'Sentry',
    category: 'Monitoring',
    description: 'Look up errors, stack traces and releases while fixing bugs.',
    logo: 'SE',
    fields: [{ name: 'token', label: 'Auth token', secret: true }],
    mcp: (v) => ({ type: 'http', url: 'https://mcp.sentry.dev/mcp', headers: bearer(v.token) }),
  },
  {
    id: 'context7',
    name: 'Context7',
    category: 'Docs & knowledge',
    description: 'Up-to-date library documentation for the agent, on demand.',
    logo: 'C7',
    fields: [{ name: 'token', label: 'API key', secret: true, optional: true }],
    mcp: (v) => ({ type: 'http', url: 'https://mcp.context7.com/mcp', headers: (v.token ? { CONTEXT7_API_KEY: v.token } : {}) as Record<string, string> }),
  },
  {
    id: 'supabase',
    name: 'Supabase',
    category: 'Data',
    description: 'Query tables, manage migrations and inspect logs in your Supabase project.',
    logo: 'SB',
    fields: [
      { name: 'token', label: 'Access token', secret: true },
      { name: 'projectRef', label: 'Project ref', optional: true },
    ],
    mcp: (v) => ({
      type: 'http',
      url: `https://mcp.supabase.com/mcp${v.projectRef ? `?project_ref=${encodeURIComponent(v.projectRef)}` : ''}`,
      headers: bearer(v.token),
    }),
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    category: 'Data',
    description: 'Read-only SQL access to a Postgres database.',
    logo: 'PG',
    fields: [{ name: 'url', label: 'Connection string', secret: true, placeholder: 'postgres://user:pass@host:5432/db' }],
    mcp: (v) => ({ type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', v.url] }),
  },
  {
    id: 'playwright',
    name: 'Browser (Playwright)',
    category: 'Browser',
    description: 'Let the agent open pages, click around and take screenshots to check its work.',
    logo: 'PW',
    fields: [],
    mcp: () => ({ type: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest', '--headless'] }),
  },
  {
    id: 'custom-http',
    name: 'Custom MCP server (URL)',
    category: 'Custom',
    description: 'Any remote MCP server reachable over HTTPS.',
    logo: '⟷',
    fields: [
      { name: 'url', label: 'Server URL', placeholder: 'https://mcp.example.com/mcp' },
      { name: 'token', label: 'Bearer token', secret: true, optional: true },
      { name: 'headers', label: 'Extra headers (JSON)', optional: true, placeholder: '{"X-Team":"acme"}' },
    ],
    mcp: (v) => ({
      type: 'http',
      url: v.url,
      headers: { ...bearer(v.token), ...(v.headers ? (JSON.parse(v.headers) as Record<string, string>) : {}) },
    }),
  },
  {
    id: 'custom-stdio',
    name: 'Custom MCP server (command)',
    category: 'Custom',
    description: 'An MCP server started as a command inside the agent’s environment.',
    logo: '›_',
    fields: [
      { name: 'command', label: 'Command', placeholder: 'npx' },
      { name: 'args', label: 'Arguments', optional: true, placeholder: '-y @acme/mcp-server --flag' },
      { name: 'env', label: 'Environment (KEY=value per line)', secret: true, optional: true },
    ],
    mcp: (v) => ({
      type: 'stdio',
      command: v.command,
      args: v.args ? v.args.split(/\s+/).filter(Boolean) : [],
      env: Object.fromEntries(
        (v.env ?? '')
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.includes('='))
          .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
      ),
    }),
  },
];

export const connectorTemplate = (id: string) => CONNECTOR_TEMPLATES.find((t) => t.id === id);
