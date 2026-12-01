# Harnessengine core architecture

Status: implemented (this document describes the code as built).

## Goal

A user describes a task. The platform gives an AI coding agent (a **harness**:
Claude Code, Codex, GitHub Copilot, OpenCode, Pi) a ready-to-code, isolated
environment (a **sandbox**) for that project, with the right stack (a
**template**), playbooks (**skills**) and tool access (**connectors**). The user
watches the agent work, browses the files and keeps chatting. Everything the
platform can do is configured by an admin; the end-user product (sign-up,
organizations, billing) comes later and reuses this core unchanged (see
[ROADMAP](../ROADMAP.md)).

Non-goals for this core: multi-tenant authentication, billing, horizontal
scaling of the control plane.

## Concepts

| Concept | What it is | Contract |
| --- | --- | --- |
| Harness | An agent runtime, driven through the Vercel AI SDK `HarnessAgent` | `HarnessPlugin` in [types.ts](../../src/core/types.ts) |
| Sandbox provider | Where a project's environment lives (container, microVM, server, folder) | `SandboxPlugin`, which returns an AI SDK `HarnessV1NetworkSandboxSession` |
| Template | A stack: SDK image or install script, starter app, notes for the agent | `TemplatePlugin` |
| Skill source | Where skills are found (curated catalog, GitHub) | `SkillSource` |
| Connector | An MCP server (and optional env vars such as `GITHUB_TOKEN`) | `ConnectorTemplate` in [plugins/connectors](../../src/core/plugins/connectors/index.ts) |
| Project | One task stream: harness + sandbox provider + template + skills + connectors | `projects` table in [schema.ts](../../src/db/schema.ts) |
| Environment | The live sandbox of a project, with lifecycle state and snapshots | `environments` table |
| Server (node) | A customer machine running our agent, connected out to the control plane | `nodes` table, [agent](../../src/agent/main.ts) |

Plugins are plain objects registered in [harnessengine.config.ts](../../harnessengine.config.ts) through
the registries in [engine.ts](../../src/core/engine.ts). Adding a harness, sandbox
(for example Kubernetes) or template means implementing one interface and
registering it; nothing else changes.

## Code layout

```
src/core/types.ts            all plugin contracts
src/core/engine.ts           registries + config loading
src/core/plugins/<kind>/     built-in plugins (harnesses, sandboxes, templates, skills, connectors)
src/core/services/           application logic (projects, runs, provisioning, environments, nodes, settings)
src/agent/main.ts            the server agent (bundled with esbuild, served by the control plane)
src/app/                     Next.js pages + API routes (thin; call services)
src/components/{ui,ai-elements,app}   shadcn primitives, Vercel AI Elements, app components
```

## Run lifecycle

`POST /api/projects/:id/runs` → [runs.ts](../../src/core/services/runs.ts) `startRun`:

1. Resolve credentials for the harness: agent account secrets, then the
   project's or default model provider, then process env
   ([credentials.ts](../../src/core/services/settings/credentials.ts)). Add
   connector env and MCP servers ([connectors.ts](../../src/core/services/connectors.ts)).
   Refuse to start if the harness reports not ready.
2. Pick the execution path:
   - **Control-plane path** (cloud providers, Docker, this machine): `harness.run`
     executes here. When the harness asks for its sandbox, the
     [sandbox pool](../../src/core/services/sandbox-pool.ts) creates or resumes
     one per project (passing the template so container providers use its
     image) and records it in `environments`; then
     [provisioning](../../src/core/services/provision.ts) runs.
   - **Server path** (provider `server`, or `aws` once its VM has enrolled): the
     control plane provisions the workspace over the
     [command channel](../../src/core/services/nodes/channel.ts), then sends a
     `run` command; the agent on the server executes the same harness plugin
     against a local session and streams events back.
3. Every event is normalized to `RunEvent`, persisted to `run_events` (text
   deltas coalesced) and published on the in-process bus; the UI follows over
   SSE (`/api/projects/:id/events`) and replays history on reload. An AG-UI
   endpoint (`/api/projects/:id/agui`) maps the same events to AG-UI.
4. A run ends `completed`, `failed` (exception, or an error event without a
   clean finish) or `cancelled`. Cancel stops waiting immediately, even if the
   agent hangs.

## Provisioning

Runs once per project (`projects.provisioned_at`), using only `session.run` and
file operations, so it behaves the same on every provider:

1. Clone `repoUrl` (token masked) if the project imports a repository.
2. Run the template's `check`; if it fails, run `install` (official installer,
   distro package as fallback), then `check` again.
3. Scaffold the starter app when the workspace is empty.
4. Write `AGENTS.md` (stack, build/run/test) and add the same notes to the
   agent instructions.
5. Commit a git baseline in a repository rooted at the workspace (never an
   enclosing one), with `.agents/` excluded.

Each step appears in the conversation as a "Setup" tool call with its output.

## Sandbox providers

| Provider | Isolation | How processes run | Lifecycle |
| --- | --- | --- | --- |
| docker | container per project, from `harnessengine/<template>:<version>-<recipe hash>` (template image + Node.js + pnpm + trusted extra CA) | `docker exec` | stop, start, snapshot (`docker commit`), restore, delete |
| cloudflare | Container VM per project behind a Durable Object ([infra/cloudflare](../../infra/cloudflare/src/index.ts)) | Worker HTTP API, WebSocket port proxy | stop, start, snapshot, restore, delete |
| e2b / vercel | Firecracker microVM, official AI SDK adapters | adapter | e2b: pause/resume, snapshot, delete; vercel: stop, start, delete |
| aws | EC2 VM that installs our agent via user-data, then behaves as a server | server channel | stop, start, AMI snapshot, terminate |
| server | workspace folder on a customer server | agent (`bash -lc` via `execFile`) | snapshot, restore, delete (tarballs) |
| local | folder on the control-plane host | [local-session.ts](../../src/core/plugins/sandboxes/local-session.ts) | snapshot, restore, delete |

Local and server workspaces run every process with a private `HOME`, an
allow-listed environment (no dashboard secrets) and `GIT_CEILING_DIRECTORIES`,
so agents can neither read the host's logins nor touch an enclosing git
repository. This is leak prevention, not a security boundary; Docker and the VM
providers are the isolation options.

Bridge-backed harnesses (Claude Code, Codex, OpenCode) start a bridge inside the
sandbox and connect to it through `getPortEndpoint`; every provider implements
it.

## Self-hosted servers

`install.sh` (served by the control plane) installs Node.js if missing, the
agent bundle and its npm dependencies, and a systemd service. The agent enrolls
with a one-time token (`enrollment_tokens`, hashed), then long-polls
`/api/agent/poll` (outbound HTTPS only), executes commands (`exec`, `fs.*`,
`workspace.*`, `run`, `cancel`) and posts results/events. Heartbeats carry CPU,
memory, disk and detected tools.

## Security model (current)

- Secrets (model keys, connector tokens, provider credentials) are AES-256-GCM
  encrypted at rest with `HE_SECRET_KEY` and never sent to the browser.
- Agent credentials are passed to the adapter explicitly (`auth: {ENV: value}`).
- No user authentication yet: the dashboard must not be exposed publicly
  before the roadmap's accounts work.

## Detailed Implementation Plan

Implemented. Verification performed:

1. Templates: Node, Python, Go and .NET provisioned on `local`; .NET
   provisioned in `docker` from `mcr.microsoft.com/dotnet/sdk:8.0` (SDK 8.0.428,
   starter builds); Python provisioned on a self-hosted server.
2. Harnesses through `HarnessAgent`: Claude Code (local and Docker), Pi and
   OpenCode reach the model API and fail only on the dummy key; Copilot reaches
   ACP authentication; Codex bootstraps but cannot reach `api.openai.com` here.
3. UI: `scripts/e2e.mjs` exercises every page action (25 checks) with no
   console errors or failed requests.
4. Not verifiable here: real model output (no keys), Cloudflare deployment,
   E2B, Vercel and AWS calls.
