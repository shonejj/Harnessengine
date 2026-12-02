# Harnessengine core architecture

Status: implemented. Reviewed with the Elephant-Goldfish process; findings and resolutions are in [reviews/2026-12-01-architecture-review.md](reviews/2026-12-01-architecture-review.md).

## Problem

Teams want to hand a task to an AI coding agent without setting anything up. The agent needs:

- an isolated machine with the right SDK;
- the project's code;
- good working habits (skills);
- access to the team's tools (connectors);
- a model to talk to.

The agents themselves (Claude Code, Codex, GitHub Copilot, OpenCode, Pi) and the places that can host them (containers, microVMs, a customer's own servers) keep multiplying.

## Goals and non-goals

Goals:

- One flow for every agent and every environment: create a project, prompt, watch, browse files, continue.
- Every project gets its own environment, provisioned from a template or a repository, and ready to code.
- Adding an agent, environment provider, template, skill source or connector means writing one plugin and listing it in `harnessengine.config.ts`.
- Customers can run agents on their own servers without opening inbound ports.

Non-goals for this core:

- Sign-up, organizations, roles and billing ([ROADMAP](../ROADMAP.md)).
- Horizontal scaling of the control plane.
- Hard isolation on the `local` provider.

## Concepts and naming

| Term (UI) | Code | Storage / routes |
| --- | --- | --- |
| Agent | `HarnessPlugin` ([types.ts](../../src/core/types.ts)), `plugins/harnesses` | `projects.harness_id`; page `/agents` |
| Environment provider | `SandboxPlugin`, `plugins/sandboxes` | settings `sandbox:<id>`; page `/environments?tab=providers` |
| Environment | the live sandbox of a project, `SandboxSession` + `SandboxMeta` | `environments`, `environment_events` |
| Template | `TemplatePlugin`, `plugins/templates` | `projects.template_id`, `template_version` |
| Skill / skill source | `AgentSkill`, `SkillSource`, `plugins/skills` | `skills`, `project_skills` |
| Connector | `ConnectorTemplate`, `plugins/connectors` | `connectors`, `project_connectors` |
| Model provider | `services/settings/model-providers.ts` | `model_providers` + encrypted `secrets` |
| Server (node) | the server agent [src/agent/main.ts](../../src/agent/main.ts); `services/nodes` | `nodes`, `enrollment_tokens`; `/api/agent/*`, page `/servers` |

"Agent" in the UI always means a harness. The process on a customer's server is the **server agent**.

## Layout and dependency rule

```
harnessengine.config.ts            the plugin lists (also bundled into the server agent)
src/core/types.ts                  every plugin contract + PlatformContext
src/core/engine.ts                 registries built from the config
src/core/plugins/<kind>/           built-in plugins: harnesses, sandboxes, templates, skills, connectors
src/core/services/                 application logic, the only code that touches the database:
  projects, runs, run-locks, provision, sandbox-pool, environments, files, connectors,
  bus (live events), platform (PlatformContext impl), recovery (boot), nodes/ (channel, enrollment),
  skills/ (finder, library), settings/ (secrets, model-providers, credentials, general, view)
src/agent/main.ts                  server agent (esbuild bundle served at /api/agent/bundle)
src/app/                           pages + API routes: parse input, call one service, return
src/components/{ui,ai-elements,app} shadcn primitives, Vercel AI Elements, screens
src/db/                            Drizzle schema, client, seed
infra/cloudflare/                  Worker + Container gateway for the Cloudflare provider
scripts/                           e2e click-through test, screenshots
```

Dependencies point one way: `app → services → plugins → types`.

- Plugins import only `types.ts` and their own SDKs.
- When a plugin needs platform capabilities (sending a command to a server, enrolling a VM), it receives them through `PlatformContext`.
- This is what lets the server agent bundle the same config without the database.

## Run lifecycle

`POST /api/projects/:id/runs` → `services/runs.ts`:

1. **Lock.** One run per project. The lock is taken synchronously in `run-locks.ts`, before any await.
2. **Resolve credentials.** In order:
   - the agent's account secrets;
   - the project's model provider, or the first configured provider the harness lists in `modelProviders`;
   - process env.

   Connectors add MCP servers, converted with the harness's `formatMcp`, plus env such as `GITHUB_TOKEN`. A harness that reports not ready fails the run immediately.
3. **Environment.** `sandbox-pool.ts` resumes the project's sandbox or creates one, passing:
   - the template as `stack`;
   - the harness bootstrap recipe as `bootstrap`.

   It records the environment using `meta.externalId ?? session.id`. A newly created sandbox, or one that reports `meta.fresh`, resets `provisioned_at` and the agent's resume state. Later turns resume by our `he-<project>` id, by `session.id` for `node` providers, or by `meta.resumeId` for providers that cannot name their sandboxes (Lambda MicroVMs).
4. **Provisioning** (below) runs if `provisioned_at` is empty.
5. **Execution**, chosen by the provider's declared `execution`:
   - `control-plane`: `harness.run` executes here against the session.
   - `node`: the turn is sent to the server in `meta.nodeId`, which runs the same harness plugin on its own local session and streams events back.
6. **Events.** Agent events become `RunEvent`s:
   - persisted to `run_events`, with text deltas coalesced every 400 ms or at paragraph ends;
   - published on the in-process bus;
   - streamed to the UI over SSE (`/api/projects/:id/events`), with history replayed on reload;
   - also exposed as AG-UI at `/api/projects/:id/agui`.
7. **End.** The run finishes as:
   - `completed`;
   - `failed`: an exception, or an error event without a clean finish;
   - `cancelled`.

   Cancel stops waiting immediately, but the project stays locked until the agent's stream has closed (at most 60 s). Only an uncancelled run may save resume state.

## Provisioning

Runs once per environment (`projects.provisioned_at`), using only `session.run` and file operations:

1. **Clone.** Clone `repoUrl` (https, ssh or git schemes only, single-quoted for the shell). GitHub authentication goes through `GIT_CONFIG_*` environment variables, so no token is written to disk.
2. **SDK.** Run the template's `check`. If it fails, run `install` and check again.
3. **Starter app.** Scaffold the starter into an empty workspace (template projects only). A failed scaffold is wiped so the next run starts clean.
4. **Notes.** Write `AGENTS.md` and append the same notes to the agent's instructions.
5. **Git baseline.** Commit a baseline in a repository rooted at the workspace, with `.agents/` excluded.

Each step appears in the conversation as a "Setup" tool call.

Template images: the Docker provider builds `harnessengine/<template>:<version>-<recipe hash>`. That image is the template's `image` (for example `mcr.microsoft.com/dotnet/sdk:8.0`) plus Node.js and pnpm 10 for agent bridges, and the host's extra CA if configured. Every other provider relies on `install`.

## Environment providers

| Provider | Isolation | Execution | Lifecycle |
| --- | --- | --- | --- |
| docker | container per project from the template image | control plane, via `docker exec` | stop, start, snapshot (`docker commit`), restore, delete |
| cloudflare | Container VM per project (Durable Object) | control plane, via the Worker API and WebSocket port proxy | stop, start, snapshot, restore, delete |
| e2b | Firecracker microVM | control plane, via the adapter | pause/resume (memory kept), snapshot, delete |
| vercel | Firecracker microVM | control plane, via the adapter | stop, start, delete |
| lambda-microvm, lambda-microvm-docker | Firecracker microVM on AWS Lambda; the second image also runs Docker inside the VM | control plane, via `sandbox-agent.mjs` on the MicroVM endpoint (same API as the Cloudflare gateway, `http-session.ts`) | pause/resume (memory kept), delete; no snapshots; 8-hour lifetime |
| aws | EC2 VM in the customer's account; installs the server agent through user-data | node | stop, start, AMI snapshot, terminate |
| server | workspace folder on a customer server | node | snapshot, restore, delete |
| local | folder on the control-plane host; disabled in production unless `ALLOW_LOCAL_SANDBOX=1` | control plane | snapshot, restore, delete |

On the `local` provider and on servers, every process runs with:

- a private `HOME`;
- an allow-listed environment;
- `GIT_CEILING_DIRECTORIES`;
- `IS_SANDBOX=1`.

Restore only accepts snapshots recorded on that environment. Archives are extracted into a staging folder before the workspace is swapped.

## Self-hosted servers

1. `install.sh` installs Node.js if missing, the server agent bundle and its npm dependencies, and a systemd service.
2. The server enrolls with a one-time token: hashed, valid for 24 h, claimed atomically.
3. It long-polls `/api/agent/poll`, using outbound HTTPS only.

Timing:

| What | Value |
| --- | --- |
| Long-poll wait | 20 s |
| A server counts as online if seen within | 45 s |
| File-operation commands time out after | 60 s |
| Provisioning and exec commands time out after | 20 min |
| Lifecycle commands time out after | 15 min |

Commands and events are accepted only from the server a command was sent to. Event batches are posted in order, and the result comes after the last batch. A run fails if its server goes offline.

## Alternatives considered

| Decision | Chosen | Rejected and why |
| --- | --- | --- |
| How to drive agents | Vercel AI SDK `HarnessAgent` with official adapters | Wrapping each CLI ourselves means a parser per CLI and breakage on every CLI release. The adapters already normalize streams, sessions, skills, MCP and auth. |
| Plugin mechanism | Plain objects listed in a typed config | A dynamic plugin loader (npm discovery, sandboxed plugins) is more machinery than a single-tenant admin console needs today. The config is code, so it is type-checked. |
| Server connectivity | Outbound HTTPS long-poll | A WebSocket from the server would need sticky connections through proxies and a WS server in Next.js. Inbound SSH or HTTP to the server would need firewall changes and key distribution. Long-poll works behind NAT with standard HTTPS. |
| Where server turns run | On the server, using the same harness plugins | Running the harness here and the shell remotely would put every file and exec call on a network round trip, and bridge-backed agents need a local port. |
| Templates | Pre-baked images where the provider builds images; install scripts elsewhere | Images only would rule out servers and VMs. Install scripts only would make container starts slow (around 1–2 min for .NET). |
| Live events | In-process bus + Postgres log + SSE | Redis or NATS is not needed for one instance. The log in Postgres means a reload replays history. Swapping the bus later is a one-file change. |
| One environment per project | Yes | Per-run environments lose installed dependencies and agent sessions. Shared environments leak state between projects. |

## Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Agent processes can read the credentials they run with (model keys, connector tokens) | A prompt-injected repository could exfiltrate keys | Keys are scoped per agent and project. Prefer providers with credential brokering (request transforms). Treat connected tokens as readable by the agent and use least-privilege tokens. |
| `local` runs agents as the dashboard's OS user | Agents could read `.data/secret.key` or the database | `local` is disabled in production by default. Use Docker or a VM provider for untrusted work. |
| Single control-plane instance (in-memory bus, sandbox pool, command queue, run locks) | No horizontal scaling; a restart interrupts live runs | On boot, interrupted runs are marked failed (`services/recovery.ts`). Moving the bus and queue to Redis or Postgres LISTEN/NOTIFY is on the roadmap. |
| A server goes offline mid-run | The run would hang | A watchdog fails the run once the server misses the online window. |
| Cloudflare containers lose their disk on stop or idle (20 min) | The workspace is gone | The Worker reports `created` on a clean boot, and the pool re-provisions. Snapshot before stopping to keep work. |
| EC2 VM fails to enroll | Paid VM left running | `create` terminates the instance on failure or abort. |
| No user authentication yet | Anyone who can reach the dashboard controls everything | Do not expose it publicly before the accounts work on the roadmap. |

## Extending

| Add a… | Implement | Required | Optional |
| --- | --- | --- | --- |
| Agent | `HarnessPlugin` (usually `defineAiSdkHarness`) | `id`, `name`, `vendor`, `description`, `tagline`, `runtimeLocation`, `credentials`, `models`, `capabilities`, `create` | `modelProviders`, `accountFields`, `providerEnv`, `formatMcp`, `defaultModel` |
| Environment provider | `SandboxPlugin` | `id`, `name`, `tagline`, `description`, `kind`, `isolation`, `fields`, `status`, `create` (returns a session; honor `bootstrap`; may use `stack.template.image`) | `execution`, `resume`, `lifecycle`, `stopLabel`, `meta` (`externalId`, `nodeId`, `fresh`, `resumeId`) |
| Template | `TemplatePlugin` | `id`, `name`, `tagline`, `stack`, `logo`, `versions`, `check`, `notes` | `image`, `install`, `scaffold`, `env` |
| Skill source | `SkillSource` | `search`, `resolve` | – |
| Connector | `ConnectorTemplate` | `id`, `name`, `category`, `description`, `logo`, `fields` | `mcp`, `env`, `docs` |

Then add it to the matching array in `harnessengine.config.ts`.

## Verification

- `npm run typecheck`, `npm run build`, and `node scripts/e2e.mjs` (every page action; fails on console errors or failed requests).
- **Templates:**
  - Node, Python, Go and .NET provisioned on `local`;
  - .NET 8 in Docker from Microsoft's SDK image, with the starter building;
  - Python on a self-hosted server.
- **Agents through `HarnessAgent` with a dummy key:**
  - Claude Code (`local` and Docker), Pi and OpenCode run up to the model call;
  - Copilot reaches ACP authentication;
  - Codex bootstraps, but `api.openai.com` is unreachable from the test network.
- **Not verifiable here:** real model output, a deployed Cloudflare Worker, and E2B, Vercel and AWS calls.
