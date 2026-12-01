# Harnessengine

Run AI coding agents (Claude Code, Codex, GitHub Copilot, OpenCode, Pi and others) in isolated environments, either in the cloud or on your own servers, and manage everything from one dashboard.

Every project gets:

- **its own environment**: a tiny VM (Cloudflare, E2B, Vercel Sandbox, Amazon EC2), a workspace on one of **your own servers**, or a folder on this machine;
- **an agent** of your choice, connected to any **model provider**, including your own OpenAI- or Anthropic-compatible gateway;
- **skills** (Superpowers, Karpathy guidelines, Ponytail, Caveman, Taste, …), picked for you from the task description;
- **connectors** (GitHub, Linear, Notion, Sentry, Supabase, Postgres, a browser, or any MCP server).

Built with Next.js 15, Postgres (Drizzle), the [Vercel AI SDK harness layer](https://ai-sdk.dev/docs/ai-sdk-harnesses/overview) (`HarnessAgent` + `@ai-sdk/harness-*` adapters), and [AI Elements](https://github.com/vercel/ai-elements) for the agent UI.

![Projects](docs/screenshots/01-projects.png)

## What's in the dashboard

| Page | What it does |
| --- | --- |
| **Projects** | Every project with its agent, where it runs, its status and recent tasks. |
| **New project** | Describe the task, optionally start from a git repository, pick an agent, an environment, skills (suggested from your task text) and connectors. |
| **Project › Conversation** | Live agent output rendered with AI Elements (messages, reasoning, tool calls, task lists). Runs continue on the server if the browser closes and replay on reload. |
| **Project › Files** | Working-tree file manager: the git working tree (tracked plus untracked, not ignored) with A/M/D badges and branch, syntax-highlighted preview, download, upload and delete. |
| **Project › Environment** | Health of this project's environment (CPU, memory, disk, uptime) with stop/start, snapshot, restore and delete, plus an activity log. |
| **Environments** | Monitoring across all providers, provider setup (keys stored encrypted) and a lifecycle audit log. |
| **Your servers** | Bring your own VPS or staging server: generate a one-line install command, then watch the server's health, the tools it has installed and its running tasks. |
| **Connectors** | A catalog of MCP connectors plus custom HTTP/command MCP servers. **Test** connects and lists the server's tools. |
| **Skills** | Skill finder across the curated catalog and live GitHub search; add skills to your library. |
| **Agents** | Every agent, what it supports, and which model providers it can use. |
| **Settings** | Model providers (Anthropic, OpenAI, Gemini, AI Gateway, OpenRouter, Bedrock, Azure, custom OpenAI- or Anthropic-compatible), agent account tokens and general settings. |

## Architecture

```
                         ┌──────────────── Harnessengine control plane (Next.js + Postgres) ─────────────────┐
 Browser ── AI Elements ─┤  core/engine  Registry<HarnessPlugin>  claude-code · codex · copilot · opencode · pi │
 AG-UI clients ──────────┤               Registry<SandboxPlugin>  cloudflare · e2b · vercel · aws · server · local
                         │               Registry<SkillSource>    curated · github                              │
                         │  core/runner  project → credentials + connectors → environment → HarnessAgent       │
                         │               → normalized RunEvents → Postgres + live SSE / AG-UI                   │
                         │  core/nodes   command channel for your servers (long-poll, outbound HTTPS only)      │
                         └───────────────────────────────────────────────────────────────────────────────────────┘
        │ HTTP + WS bridge                       │ AI SDK sandbox adapters            │ outbound long-poll
 Cloudflare Worker → Container VM        E2B / Vercel microVMs                 harnessengine-agent on your server / EC2
```

### Environments and their lifecycle

Every provider implements the AI SDK `HarnessV1NetworkSandboxSession` contract, so any agent runs in any environment. Each provider can also offer lifecycle operations:

| Provider | Isolation | Stop/Start | Snapshot | Restore | Delete |
| --- | --- | --- | --- | --- | --- |
| Cloudflare (`infra/cloudflare`) | Container VM per project | ✓ | ✓ container snapshot | ✓ | ✓ |
| E2B (`@e2b/ai-sdk-sandbox`) | Firecracker microVM | ✓ pause/resume (memory kept) | ✓ | – | ✓ |
| Vercel Sandbox (`@ai-sdk/sandbox-vercel`) | Firecracker microVM | ✓ | – | – | ✓ |
| Amazon EC2 | VM in your AWS account | ✓ | ✓ AMI | – | ✓ terminate |
| Your servers | workspace folder | – | ✓ tarball | ✓ | ✓ |
| This machine | folder (no isolation) | – | ✓ tarball | ✓ | ✓ |

Every environment is recorded in Postgres (`environments`, `environment_events`) with health metrics and snapshots.

### Bring your own server

1. **Your servers → Generate install command** creates a one-time enrollment token.
2. Run `curl -fsSL https://<dashboard>/install.sh | sudo bash -s -- --token <TOKEN>` on the server. The script installs Node.js if needed, downloads the agent bundle (`/api/agent/bundle`) and its dependencies, and registers a systemd service. Pass `--with-clis` to also install Claude Code, Codex, Copilot and OpenCode.
3. The agent enrolls, then **long-polls** the dashboard for commands. It only makes outbound HTTPS requests: no open ports and no VPN.
4. Projects on that server run the agent **on the server itself**, using the same harness plugins as the control plane. Events stream back as they happen, and files, snapshots and health metrics all go through the same channel.

Amazon EC2 reuses this mechanism: it launches an instance whose user-data runs the installer, and the instance enrolls itself.

### Credentials and model providers

API keys and tokens are encrypted with AES-256-GCM (`HE_SECRET_KEY`) and are never sent to the browser. Before each run, the agent's credentials are resolved from, in order: its account tokens, the project's model provider (or the default one), then server environment variables. They are passed to the adapter through `auth: { ENV: value }`. Custom endpoints are mapped onto each agent's native settings: `OPENAI_BASE_URL` for Codex and OpenCode, and `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` for Claude Code.

### Connectors

Connectors are stored once, then translated into each agent's native MCP config: Claude Code JSON, Codex `mcp_servers`, Copilot `mcp-config`, and OpenCode `remote`/`local` entries. They are passed through the adapter's `mcpServers` setting. The GitHub connector also exports `GITHUB_TOKEN`, so the agent can clone and push.

### Agent UI

- The project conversation is built from **AI Elements** components (Conversation, Message, Reasoning, Tool, Task, Shimmer, FileTree, CodeBlock). Their sources were copied into `src/components/ai-elements` from `vercel/ai-elements`, as the shadcn registry intends.
- **AG-UI protocol**: `POST /api/projects/:id/agui` accepts a `RunAgentInput` and streams AG-UI events (`RUN_STARTED`, `TEXT_MESSAGE_*`, `TOOL_CALL_*`, `RUN_FINISHED`), so CopilotKit, assistant-ui's AG-UI runtime or any AG-UI client can drive a project.

## Run it

```bash
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:setup          # create tables + install the curated skills from GitHub
npm run dev               # http://localhost:3000
```

The **Demo (offline)** agent and the **This machine** environment work without any keys, so you can try the whole flow first. Then add a model provider in **Settings** and an environment provider in **Environments → Providers**, or connect one of your own servers.

To deploy the Cloudflare environment provider:

```bash
cd infra/cloudflare && npm install
npx wrangler secret put GATEWAY_TOKEN && npx wrangler deploy
```

Then paste the Worker URL and the token under **Environments → Providers → Cloudflare**.

## Extending

Everything is a plugin, registered in `harnessengine.config.ts`:

```ts
plugins: [
  (engine) => engine.harnesses.register(defineAiSdkHarness({ id: 'cursor', create: async (s) => (await import('@ai-sdk/harness-cursor')).createCursor(s), ... })),
  (engine) => engine.sandboxes.register(myDaytonaSandbox),   // implement SandboxPlugin (+ lifecycle)
  (engine) => engine.skillSources.register(mySkillsShSource),
]
```

Connector templates live in `src/core/connectors/catalog.ts`, model provider kinds in `src/core/settings/providers.ts`.

## What was verified

Tested end to end in development:

- The install script on a Linux host: npm install, agent enrollment, heartbeat metrics and detected tools.
- A project running on that server; listing its files over the command channel; saving a snapshot, deleting a file and restoring it.
- A local project cloned from a git repository, with the file manager showing branch and change badges.
- Connector tests against a real local MCP server (tools listed), plus clear errors for unreachable hosts.
- Per-agent MCP config conversion, encrypted secret storage, and the AG-UI event stream.
- The Cloudflare Worker passes the type checker.

Not verified here, because no credentials or network access were available:

- Real Claude Code, Codex, Copilot, OpenCode and Pi runs.
- Deploying the Cloudflare Worker.
- E2B, Vercel and AWS calls.
- Hosted MCP servers such as GitHub, Linear and Notion (their hosts were blocked by this environment's network policy).

**Known limits:**

- Single control-plane instance. The event bus and server command queues are in memory; move them to Redis or Postgres LISTEN/NOTIFY to scale out.
- No user accounts or authentication yet.

## Screenshots

| | |
| --- | --- |
| ![New project](docs/screenshots/02-new-project.png) | ![Conversation](docs/screenshots/03-conversation.png) |
| ![Files](docs/screenshots/04-files.png) | ![Project environment](docs/screenshots/05-project-environment.png) |
| ![Environments](docs/screenshots/06-environments.png) | ![Providers](docs/screenshots/07-environment-providers.png) |
| ![Servers](docs/screenshots/08-servers.png) | ![Connectors](docs/screenshots/09-connectors.png) |
| ![Model providers](docs/screenshots/10-settings-models.png) | ![Skills](docs/screenshots/12-skills.png) |

Regenerate them with `node scripts/screenshots.mjs` while the app is running.
