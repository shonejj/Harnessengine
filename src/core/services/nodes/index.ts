import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from '@/db';
import { isOnline } from '@/core/services/nodes/channel';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** Placeholder owner while an enrollment is in progress. */
export const CLAIMING = '00000000-0000-0000-0000-000000000000';

export async function createEnrollmentToken(name: string, ttlHours = 24) {
  const token = randomBytes(24).toString('base64url');
  await db.insert(schema.enrollmentTokens).values({
    name,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + ttlHours * 3600_000),
  });
  return token;
}

export async function enrollNode(token: string, name: string, info: Record<string, any>) {
  const row = await db.query.enrollmentTokens.findFirst({ where: eq(schema.enrollmentTokens.tokenHash, sha256(token)) });
  if (!row || row.usedByNode || row.expiresAt < new Date()) throw new Error('This install token is invalid, used or expired');
  // Claim the token atomically so it can enroll exactly one server.
  const claimed = await db
    .update(schema.enrollmentTokens)
    .set({ usedByNode: CLAIMING })
    .where(and(eq(schema.enrollmentTokens.id, row.id), isNull(schema.enrollmentTokens.usedByNode)))
    .returning();
  if (!claimed.length) throw new Error('This install token was already used');
  const secret = randomBytes(32).toString('base64url');
  const [node] = await db
    .insert(schema.nodes)
    .values({
      name: name || row.name,
      secretHash: sha256(secret),
      hostname: info.hostname,
      os: info.os,
      arch: info.arch,
      agentVersion: info.agentVersion,
      info,
      lastSeenAt: new Date(),
    })
    .returning();
  await db.update(schema.enrollmentTokens).set({ usedByNode: node.id }).where(eq(schema.enrollmentTokens.id, row.id));
  return { nodeId: node.id, secret };
}

export async function authNode(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  return (await db.query.nodes.findFirst({ where: eq(schema.nodes.secretHash, sha256(token)) })) ?? null;
}

/** Heartbeat from a server's long poll: last-seen, metrics and host info. */
export async function recordHeartbeat(node: typeof schema.nodes.$inferSelect, metrics?: Record<string, number>, info?: Record<string, any>) {
  await db
    .update(schema.nodes)
    .set({
      lastSeenAt: new Date(),
      metrics: metrics ?? node.metrics,
      ...(info ? { info, hostname: info.hostname, os: info.os, arch: info.arch, agentVersion: info.agentVersion } : {}),
    })
    .where(eq(schema.nodes.id, node.id));
}

export async function deleteNode(id: string) {
  await db.delete(schema.nodes).where(eq(schema.nodes.id, id));
}

export async function nodeOnline(id: string) {
  const n = await db.query.nodes.findFirst({ where: eq(schema.nodes.id, id) });
  return isOnline(n?.lastSeenAt ?? null);
}

export async function listNodes() {
  const rows = await db.query.nodes.findMany({ orderBy: desc(schema.nodes.createdAt) });
  return rows.map(({ secretHash, ...n }) => ({ ...n, online: isOnline(n.lastSeenAt) }));
}
export type PublicNode = Awaited<ReturnType<typeof listNodes>>[number];

export function agentPackageJson() {
  const root = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
  const pick = ['ai', '@ai-sdk/harness', '@ai-sdk/harness-claude-code', '@ai-sdk/harness-codex', '@ai-sdk/harness-github-copilot', '@ai-sdk/harness-opencode', '@ai-sdk/harness-pi', 'zod'];
  return {
    name: 'harnessengine-agent',
    version: '0.3.0',
    private: true,
    type: 'module',
    main: 'agent.mjs',
    dependencies: Object.fromEntries(pick.map((p) => [p, root.dependencies[p]])),
  };
}

let bundleCache: string | undefined;
export async function agentBundle() {
  if (bundleCache && process.env.NODE_ENV === 'production') return bundleCache;
  const esbuild = await import('esbuild');
  const out = await esbuild.build({
    entryPoints: [resolve(process.cwd(), 'src/agent/main.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    write: false,
    // SDKs used only by control-plane plugins load lazily and are not installed on servers.
    external: ['ai', '@ai-sdk/*', 'zod', 'e2b', '@e2b/*', '@aws-sdk/*', '@modelcontextprotocol/*', 'pg', 'drizzle-orm'],
    banner: { js: '// Harnessengine server agent – generated bundle' },
  });
  return (bundleCache = out.outputFiles[0].text);
}

export function installScript(masterUrl: string, token?: string) {
  return INSTALL_TEMPLATE.replaceAll('__MASTER_URL__', masterUrl).replaceAll('__TOKEN__', token ?? '');
}

const INSTALL_TEMPLATE = String.raw`#!/usr/bin/env bash
# Harnessengine server agent installer
#   curl -fsSL __MASTER_URL__/install.sh | sudo bash -s -- --token <TOKEN> [--name NAME] [--dir DIR] [--with-clis] [--no-service]
set -euo pipefail

MASTER_URL="__MASTER_URL__"
TOKEN="__TOKEN__"
NAME="$(hostname)"
DIR="/opt/harnessengine-agent"
WITH_CLIS=0
SERVICE=1

while [ $# -gt 0 ]; do
  case "$1" in
    --token) TOKEN="$2"; shift 2;;
    --name) NAME="$2"; shift 2;;
    --dir) DIR="$2"; shift 2;;
    --master) MASTER_URL="$2"; shift 2;;
    --with-clis) WITH_CLIS=1; shift;;
    --no-service) SERVICE=0; shift;;
    *) echo "unknown option $1"; exit 1;;
  esac
done

[ -n "$TOKEN" ] || { echo "error: --token is required (copy the command from the dashboard)"; exit 1; }
say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }

# 1. Node.js 20+
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  say "Installing Node.js 22"
  if command -v apt-get >/dev/null; then curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs git
  elif command -v dnf >/dev/null; then curl -fsSL https://rpm.nodesource.com/setup_22.x | bash - && dnf install -y nodejs git
  elif command -v yum >/dev/null; then curl -fsSL https://rpm.nodesource.com/setup_22.x | bash - && yum install -y nodejs git
  else echo "Please install Node.js 20+ and re-run"; exit 1; fi
fi

# 2. Agent
say "Installing the Harnessengine agent into $DIR"
mkdir -p "$DIR/data"
cd "$DIR"
curl -fsSL "$MASTER_URL/api/agent/package" -o package.json
curl -fsSL "$MASTER_URL/api/agent/bundle" -o agent.mjs
npm install --omit=dev --no-audit --no-fund --loglevel=error

if [ "$WITH_CLIS" = 1 ]; then
  say "Installing agent CLIs (Claude Code, Codex, Copilot, OpenCode)"
  npm install -g @anthropic-ai/claude-code @openai/codex @github/copilot opencode-ai --no-audit --no-fund --loglevel=error || true
fi

printf 'MASTER_URL=%s\nENROLL_TOKEN=%s\nNODE_NAME=%s\nWORK_DIR=%s\n' "$MASTER_URL" "$TOKEN" "$NAME" "$DIR/data" > agent.env
chmod 600 agent.env

# 3. Service
if [ "$SERVICE" = 1 ] && command -v systemctl >/dev/null 2>&1 && [ "$(id -u)" = 0 ]; then
  say "Registering systemd service harnessengine-agent"
  printf '%s\n' \
    '[Unit]' \
    'Description=Harnessengine server agent' \
    'After=network-online.target' \
    'Wants=network-online.target' \
    '' \
    '[Service]' \
    "EnvironmentFile=$DIR/agent.env" \
    "WorkingDirectory=$DIR" \
    "ExecStart=$(command -v node) $DIR/agent.mjs" \
    'Restart=always' \
    'RestartSec=5' \
    '' \
    '[Install]' \
    'WantedBy=multi-user.target' > /etc/systemd/system/harnessengine-agent.service
  systemctl daemon-reload
  systemctl enable --now harnessengine-agent
else
  say "Starting the agent in the background (logs: $DIR/agent.log)"
  set -a; . ./agent.env; set +a
  nohup node agent.mjs >> agent.log 2>&1 &
  echo $! > agent.pid
fi

say "Done. This server will appear as \"$NAME\" in your Harnessengine dashboard within a few seconds."
`;
