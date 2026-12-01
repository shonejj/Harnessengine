# Harnessengine

A web UI on top of agent harnesses. Each project is a **session** with its own **sandbox (microVM)**, its own **harness** (Claude Code, Codex, GitHub Copilot, OpenCode, Pi, …) and its own set of **skills** (Superpowers, Karpathy, Ponytail, Caveman, Taste, …). The UI never talks to a harness directly. It goes through three plugin registries, so adding a new harness, sandbox or skill source is one file plus one line of config.

Built with Next.js 15, Postgres (Drizzle), and the [AI SDK harness layer](https://ai-sdk.dev/docs/ai-sdk-harnesses/overview) (`HarnessAgent` with the `@ai-sdk/harness-*` adapters).

![Project session](docs/screenshots/02-project-session.png)

## Architecture

```
 Browser ──► Next.js UI + API routes
               │
               ├── core/engine ── Registry<HarnessPlugin>   claude-code · codex · github-copilot · opencode · pi · demo
               │                 Registry<SandboxPlugin>   cloudflare (microVM) · vercel (Firecracker) · local
               │                 Registry<SkillSource>     curated · github
               │
               ├── core/runner ── project → sandbox pool (1 VM per project session)
               │                          → HarnessAgent(harness, skills, instructions)
               │                          → normalized RunEvents → Postgres run_events + live SSE
               │
               └── Postgres ──── projects · skills · project_skills · runs · run_events

 Cloudflare Worker (infra/cloudflare) ──► Durable Object "Sandbox" ──► Container VM per project
     HTTP: exec / spawn / files / ports (+ WebSocket proxy for harness bridges)
```

* **Harnesses** (`src/core/harnesses`): each adapter-backed harness is metadata plus a lazy `import()` of its `@ai-sdk/harness-*` package. `ai-sdk.ts` is the only code that talks to `HarnessAgent`. It gets the sandbox template, acquires the project's sandbox, mounts skills, streams the turn and saves the resume state for the next turn.
* **Sandboxes** (`src/core/sandboxes`): every provider returns an AI SDK `HarnessV1NetworkSandboxSession`, so any harness runs in any sandbox.
  * `cloudflare`: a host-side client for the gateway Worker in `infra/cloudflare`. Each project session gets one Cloudflare Container (a lightweight VM behind a Durable Object) with the harness CLIs preinstalled. It stops itself when idle. Bridge ports are proxied through the Worker, WebSockets included.
  * `vercel`: Firecracker microVMs via `@ai-sdk/sandbox-vercel`.
  * `local`: a directory per project under `.data/workspaces`. No isolation; for development only.
* **Skills** (`src/core/skills`): the **skill finder** sends a query to every registered `SkillSource` and merges the results. It also recommends skills from the task prompt as you type it, using each catalog entry's trigger words. Installed skills are stored in Postgres and passed to `HarnessAgent({ skills })`, so the same bundle works for every harness.
* **Demo harness**: a scripted agent that needs no API key. It exercises the real pipeline: sandbox, skill mounting, real shell commands and file writes, event log and live stream.

## Curated skills

| Skill | Source |
| --- | --- |
| brainstorming, writing-plans, test-driven-development, systematic-debugging, verification-before-completion | [obra/superpowers](https://github.com/obra/superpowers) |
| karpathy-guidelines | [forrestchang/andrej-karpathy-skills](https://github.com/forrestchang/andrej-karpathy-skills) |
| ponytail | [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) |
| caveman | [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman) |
| design-taste-frontend (Taste) | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) |
| frontend-design | [anthropics/skills](https://github.com/anthropics/skills) |
| find-skills | [vercel-labs/skills](https://github.com/vercel-labs/skills) |

Each SKILL.md is fetched live from GitHub when you install it (`npm run db:seed` installs them all). Only the SKILL.md file is fetched for now; extra reference files in a skill folder are not.

## Run it

```bash
cp .env.example .env              # DEFAULT_SANDBOX=local and DEFAULT_HARNESS=demo work with no keys
docker compose up -d postgres     # or any Postgres 16
npm install
npm run db:setup                  # drizzle-kit push + install curated skills
npm run dev                       # http://localhost:3000
```

To run a real agent, set its credential in `.env`: `ANTHROPIC_API_KEY` for Claude Code, `OPENAI_API_KEY` for Codex, `GITHUB_TOKEN` for Copilot, or `AI_GATEWAY_API_KEY`. The harness then shows as ready. Bridge-backed harnesses (Claude Code, Codex, OpenCode) need a network sandbox: Cloudflare or Vercel.

### Cloudflare microVM sandboxes

```bash
cd infra/cloudflare
npm install
npx wrangler secret put GATEWAY_TOKEN
npx wrangler deploy
```

Then set `CLOUDFLARE_SANDBOX_URL` (the Worker URL) and `CLOUDFLARE_SANDBOX_TOKEN` (the same token) in the app's `.env`, plus `DEFAULT_SANDBOX=cloudflare`.

## Extending

```ts
// harnessengine.config.ts
export default defineConfig({
  harnesses: builtinHarnesses,
  sandboxes: builtinSandboxes,
  skillSources: [curatedSource, githubSource],
  plugins: [
    (engine) => engine.harnesses.register(defineAiSdkHarness({ id: 'cursor', load: () => import('@ai-sdk/harness-cursor').then(m => m.cursor), ... })),
    (engine) => engine.sandboxes.register(myFlyMachinesSandbox),
    (engine) => engine.skillSources.register(mySkillsShSource),
  ],
});
```

## Status

* Verified: Postgres schema, skill install from GitHub, skill finder (curated and live GitHub search), prompt-based recommendations, project creation, the demo harness end to end in the local sandbox (live SSE stream, file browser, follow-up turns), and a clean failure message when a harness has no credentials.
* Not verified yet: Claude Code, Codex, Copilot, OpenCode and Pi through `HarnessAgent` (no API keys were available; the adapters do load and build their sandbox templates), and the Cloudflare gateway Worker (it typechecks, but it hasn't been deployed). Vercel Sandbox is untested as well.
* Single-instance event bus (in-process EventEmitter). Swap `core/runner/bus.ts` for Postgres LISTEN/NOTIFY or Redis to run several app replicas.
* There is no authentication or per-user scoping yet. Add it before exposing the app.

## Screenshots

| | |
| --- | --- |
| ![New project](docs/screenshots/01-new-project.png) | ![Dashboard](docs/screenshots/03-dashboard.png) |
| ![Skill finder](docs/screenshots/04-skill-finder.png) | ![Registry](docs/screenshots/05-registry.png) |

Regenerate the screenshots with `node scripts/screenshots.mjs` while the app is running.
