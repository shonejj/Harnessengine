# Harnessengine

Run AI coding agents (Claude Code, Codex, GitHub Copilot, OpenCode, Pi) in ready-to-code, isolated environments, in the cloud or on your own servers, and manage everything from one dashboard.

A project is a task stream with:

- **a starting point**: a ready-made template (.NET, Node.js, Python, Go, or a blank workspace) with the SDK installed for you, or your own Git repository;
- **an environment**: a Docker container, a tiny VM (Cloudflare, E2B, Vercel Sandbox, AWS Lambda MicroVMs, Amazon EC2), a workspace on **one of your own servers**, or a folder on this machine;
- **an agent** connected to any **model provider**, including your own OpenAI- or Anthropic-compatible gateway;
- **skills** (Superpowers, Karpathy guidelines, Ponytail, Caveman, Taste, …), suggested from the task text;
- **connectors** (GitHub, Linear, Notion, Sentry, Supabase, Postgres, a browser, or any MCP server).

Built with Next.js 15, Postgres (Drizzle), the [Vercel AI SDK harness layer](https://ai-sdk.dev/docs/ai-sdk-harnesses/overview) (`HarnessAgent` with the `@ai-sdk/harness-*` adapters) and [AI Elements](https://github.com/vercel/ai-elements) for the agent UI.

![Projects](docs/screenshots/01-projects.png)

The current app is the **admin console**. The user-facing platform (sign-up, organizations, roles, plans and credits, bring-your-own or managed) is planned on top of the same core; see [docs/ROADMAP.md](docs/ROADMAP.md). The core design is documented in [docs/designs/architecture.md](docs/designs/architecture.md).

## Pages

| Group | Page | What it does |
| --- | --- | --- |
| Workspace | **Projects** | Every project with its agent, where it runs, its status and recent tasks. |
| | **New project** | Describe the task, then choose a starting point (template and version, or Git import), an agent, an environment, skills and connectors. |
| | **Project › Conversation** | Live agent output (AI Elements): setup steps, messages, reasoning, tool calls and changed files. Runs continue if the browser closes. |
| | **Project › Files** | Working-tree file manager: git working tree with A/M/D badges and branch, highlighted preview, upload, download and delete. |
| | **Project › Environment** | CPU, memory, disk and uptime; stop/start, snapshot, restore and delete; activity log. |
| | **Project › Settings** | Agent, model provider, standing instructions, skills, connectors; delete the project and its environment. |
| | **Skills** | Skill finder over the curated catalog and live GitHub search. |
| Admin | **Environments** | Monitoring across providers, provider setup (credentials encrypted) and the lifecycle audit log. |
| | **Servers** | One-line install command for your own VPS or staging server; health, tools found and running tasks. |
| | **Connectors** | MCP catalog plus custom HTTP or command servers; **Test** connects and lists the server's tools. |
| | **Agents** | What each agent supports and which model providers it can use. |
| | **Settings** | Model providers, agent account tokens and general settings. |

## Project layout

```
harnessengine.config.ts        register plugins here (agents, environments, templates, skill sources)
src/core/types.ts              every plugin contract
src/core/engine.ts             registries + config loading
src/core/plugins/
  harnesses/                   Claude Code, Codex, Copilot, OpenCode, Pi (via HarnessAgent) + offline demo
  sandboxes/                   docker, cloudflare, e2b, vercel, lambda-microvm, aws, server, local
  templates/                   blank, node, python, dotnet, go
  skills/  connectors/         skill sources, connector catalog
src/core/services/             projects, runs, provisioning, environments, servers (nodes), settings, skills
src/agent/main.ts              the server agent (bundled and served by the dashboard)
src/app/                       pages + API routes (thin, call services)
src/components/                ui (shadcn), ai-elements (Vercel AI Elements), app (screens)
infra/cloudflare/              Worker + Container gateway for Cloudflare microVMs
infra/lambda-microvm/          AWS Lambda MicroVM images (agent, agent + Docker) and the in-VM sandbox agent
scripts/e2e.mjs                click-through test of every page action
```

## How a run works

1. **Credentials** come from the agent's account tokens, then the project's (or the default) model provider, then server env. Connectors add MCP servers and env such as `GITHUB_TOKEN`. Each is converted into the agent's native MCP format.
2. **Environment**: one per project, created or resumed by its provider. Container providers start from the template's pre-baked image (for example `mcr.microsoft.com/dotnet/sdk:8.0` plus Node.js and pnpm for the agent bridge).
3. **Provisioning** happens once per project, and each step appears in the conversation:
   - clone the repository;
   - check the SDK and install it if it's missing;
   - scaffold the starter app;
   - write `AGENTS.md`;
   - commit a git baseline.
4. **Agent turn** through `HarnessAgent` with skills, instructions and the project's notes. On your servers the agent runs on the server itself; the dashboard sends the job over the outbound-only command channel.
5. **Events** are normalized, stored in Postgres, streamed to the browser over SSE, and also exposed as AG-UI at `POST /api/projects/:id/agui`.

Local and server workspaces run every process with a private `HOME`, an allow-listed environment and a git ceiling, so agents never see the dashboard's secrets or the host's logins, and never touch an enclosing repository. Docker and the VM providers are the isolation options.

## Run it

```bash
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:setup          # create tables + install the curated skills
npm run dev               # http://localhost:3000
```

The **Demo (offline)** agent with **This machine** or **Docker** works without API keys. Then:

- add a model provider in **Settings** (or set `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`);
- for Docker, make sure the daemon is reachable. On hosts behind a TLS-inspecting proxy, set the network mode to `host`; the host's `NODE_EXTRA_CA_CERTS` is trusted inside the images automatically;
- for Cloudflare: `cd infra/cloudflare && npm install && npx wrangler secret put GATEWAY_TOKEN && npx wrangler deploy`, then paste the URL and token under **Environments → Providers**;
- for AWS Lambda MicroVMs: `npm run microvm:build -- --bucket <bucket> --role <build-role-arn>`, then enter the region and image name (see [infra/lambda-microvm](infra/lambda-microvm/README.md));
- for your own servers: **Servers → Generate install command**, and run it on the server.

## Extending

Every plugin kind is a plain object listed in `harnessengine.config.ts`:

```ts
export default defineConfig({
  harnesses: [...builtinHarnesses, myAgent],          // HarnessPlugin, usually defineAiSdkHarness({...})
  sandboxes: [...builtinSandboxes, myKubernetesPods], // SandboxPlugin (+ optional lifecycle, execution: 'node')
  templates: [...builtinTemplates, myRailsTemplate],  // TemplatePlugin: image, install, check, scaffold, notes
  skillSources: [curatedSource, githubSource],
  connectors: [...builtinConnectors, myInternalApi],  // ConnectorTemplate → MCP server
});
```

Plugins import only `src/core/types.ts`, and services hand them platform capabilities through `PlatformContext`. That keeps the config bundleable into the server agent, so a custom agent also runs on your servers. The design document has the full table of required and optional members per kind. UI primitives in `src/components/ui` are plain shadcn components and can be swapped as a set.

## Verification

- `npm run typecheck` and `npm run build`
- The design was reviewed with the Elephant-Goldfish process: four fresh reviewer agents checked the document against the code. Findings and their resolutions are in `docs/designs/reviews/`.
- `node scripts/e2e.mjs` clicks through every page action: create from template, follow-up, files (filter, upload, download, delete), snapshot and restore, project settings, provider config, server install command, connectors (with a local MCP server set via `E2E_MCP_URL`), skills, model providers, agent tokens and general settings. It fails on console errors or failed requests.
- **Templates**:
  - on This machine: Node, Python, Go and .NET all provisioned;
  - in Docker: .NET 8 from Microsoft's SDK image, with the starter app building;
  - on a self-hosted server: Python.
- **Agents through `HarnessAgent`**:
  - Claude Code (This machine and Docker), Pi and OpenCode run up to the model call and stop only on the dummy key;
  - Copilot reaches ACP authentication;
  - Codex bootstraps, but this test network blocks `api.openai.com`.
- **Lambda MicroVMs**:
  - verified against a fake Lambda MicroVMs service, through the real AWS SDK: create, files, commands, ports, pause, resume, delete;
  - `sandbox-agent.mjs` and the Docker image's `start.sh` verified: Docker Compose ran through the agent with nested containers;
  - not verified: the image builds themselves, because this network blocks the Amazon Linux package mirrors.
- **Not verified here:** real model output (no keys), deploying the Cloudflare Worker, and E2B, Vercel, AWS and Lambda MicroVM calls against AWS itself.

## Screenshots

Regenerate them with `node scripts/screenshots.mjs` while the app is running.

| | |
| --- | --- |
| ![New project](docs/screenshots/02-new-project.png) | ![Conversation](docs/screenshots/03-conversation.png) |
| ![Files](docs/screenshots/04-files.png) | ![Project environment](docs/screenshots/05-project-environment.png) |
| ![Environments](docs/screenshots/06-environments.png) | ![Providers](docs/screenshots/07-environment-providers.png) |
| ![Servers](docs/screenshots/08-servers.png) | ![Connectors](docs/screenshots/09-connectors.png) |
| ![Model providers](docs/screenshots/10-settings-models.png) | ![Skills](docs/screenshots/12-skills.png) |
