# Goldfish review of `architecture.md` – consolidated report and resolution

Process: Elephant-Goldfish Model (google/elephant-goldfish-model). Four fresh
reviewer agents ran with no conversation history. Each had one EGM persona and
document standard, and read only the design document and the code:

- Zoom-out (YAGNI / architecture)
- Design critic (failure modes)
- Structural (module boundaries)
- Codebase details (document vs code)

Resolution values: **FIX** (changed in code and docs), **DOC** (documented as a
known risk with a mitigation), **DECLINE** (with reason).

## 🔴 Blockers

| # | Finding (reviewers) | Resolution |
| --- | --- | --- |
| 1 | A recreated sandbox is never provisioned, because `provisioned_at` is per project and is not cleared on destroy, on a failed resume, or when a Cloudflare container restarts (critic, details) | **FIX**: the sandbox pool clears `provisioned_at` and `resume_state` whenever it creates a sandbox instead of resuming one, or when the provider reports a fresh boot. Destroy clears both. |
| 2 | AWS writes a second `environments` row with the wrong id and leaks the instance on enroll timeout or cancel (details, critic) | **FIX**: one code path records environments (the pool). The AWS plugin terminates the instance if enrollment fails or is aborted. |
| 3 | E2B lifecycle used our session key instead of the E2B sandbox id (details) | **FIX**: the environment's external id is the provider's `session.id`. |
| 4 | Cloudflare port proxy drops the method and body (`{...request}` copies nothing) (details) | **FIX**: build the request with `new Request(target, request)`. |
| 5 | The server agent ignores harnesses registered in config (zoom-out) | **FIX**: the agent builds the engine from `harnessengine.config.ts`. Plugins no longer import services or the database, so the config bundles cleanly. |
| 6 | Adding a harness needs edits to id-keyed maps: model providers, account fields, MCP format, OpenRouter special case (zoom-out) | **FIX**: these are now optional `HarnessPlugin` members (`modelProviders`, `accountFields`, `formatMcp`, `providerEnv`). |
| 7 | Two execution paths chosen by `plugin.id === 'aws'` / `kind === 'server'`, an undeclared session contract (`lifecycleId`, `nodeId`) and duplicated bookkeeping (zoom-out, structural) | **FIX**: `SandboxPlugin.execution: 'control-plane' \| 'node'` and a declared `SandboxMeta` (`externalId`, `nodeId`, `fresh`). `runs.ts` branches only on `execution`. |
| 8 | No Alternatives section, no Risks section (critic, structural) | **FIX**: both added to the design document. |

## 🟡 Majors

| # | Finding | Resolution |
| --- | --- | --- |
| 9 | Shell injection through `repoUrl`; `templateVersion` interpolated unchecked into scripts and the Dockerfile `FROM` line | **FIX**: single-quote shell escaping; `repoUrl` scheme allowlist (https, http, ssh, git); the version must be one the template declares. |
| 10 | GitHub token ends up in `.git/config` and in snapshots | **FIX**: the clone authenticates through `GIT_CONFIG_*` environment variables (an `http.extraHeader`), so nothing is written to disk. |
| 11 | Two runs can start on one project; cancel unlocks while the agent or provisioning still runs; a stale run can overwrite resume state | **FIX**: the lock is taken synchronously; cancel keeps the lock until the agent's stream has closed (bounded at 60 s); provisioning gets the abort signal; resume state is saved only by an un-cancelled run. |
| 12 | Lifecycle actions, harness changes and project deletion race a running agent | **FIX**: refused while a task is running ("Stop the running task first"). |
| 13 | Runs hang after a control-plane restart or a server agent disconnect | **FIX**: on boot, orphaned live runs are marked failed; a server run fails if its server stays offline past the online window. Durable command queue: **DOC** (roadmap: Redis or Postgres LISTEN/NOTIFY). |
| 14 | Server-path provisioning limited to 60 s per command | **FIX**: provisioning commands allow 20 minutes. |
| 15 | Restore deletes the workspace before validating the snapshot; snapshot paths not sanitized on the agent | **FIX**: the snapshot id must be one recorded on the environment; local and agent restores extract into a temp folder and then swap; paths are sanitized. |
| 16 | Server agent events can be reordered or dropped (unserialized flushes) | **FIX**: flushes are chained, and the result is posted after the last flush. |
| 17 | Half-failed scaffold is never retried | **FIX**: a failed scaffold cleans the workspace (keeping `.git`), so the retry starts fresh. |
| 18 | Cloudflare `destroy` ignores HTTP failures; container stop or idle wipes the disk | **FIX**: destroy checks the response; the worker reports a fresh boot, and the pool then re-provisions. |
| 19 | Secrets are readable by agent processes; `local` can read `.data/secret.key` | **DOC** (threat model) + **FIX**: `local` is disabled in production unless `ALLOW_LOCAL_SANDBOX=1`. Credential brokering through provider request transforms is on the roadmap. |
| 20 | UI hard-codes plugin ids (`server`, `local`, `demo`, `e2b`) | **FIX**: the UI uses `kind`, `runtimeLocation` and `SandboxPlugin.stopLabel`. |
| 21 | Routes hold logic (model providers, files, connectors, servers, poll) | **FIX**: moved into services; routes only parse and call. |
| 22 | Connectors are not registered like the other plugins | **FIX**: `engine.connectors` registry, configured in `harnessengine.config.ts`. |
| 23 | "template" means two things (harness bootstrap vs project stack) | **FIX**: `SandboxAcquireOptions.bootstrap` (harness) vs `stack` (project template). |
| 24 | Layout section incomplete; no dependency rule; no extension checklist; constants not stated | **FIX**: document rewritten. |

## 🟢 Nits

| # | Finding | Resolution |
| --- | --- | --- |
| 25 | `cli`, `Registry.unregister`, two registration mechanisms | **FIX**: removed; config arrays are the single registration path. |
| 26 | Stale header comment in `types.ts` | **FIX** |
| 27 | Commands are not bound to the node that received them; an enrollment token can be claimed twice | **FIX**: results and events are accepted only from the target node; the token is claimed with a conditional update. |
| 28 | Server workspace destroy leaves the HOME folder and snapshots behind | **FIX** |
| 29 | `provisioning` status never reaches `runs.status` | **FIX**: status events from provisioning go through `setStatus`. |
| 30 | Wrong `root` reported for server workspaces | **FIX**: the root is taken from the agent's `workspace.ensure` reply. |
| 31 | Rename `/agents` to `/harnesses` | **DECLINE**: "Agents" is the plain-language term used throughout the UI; the code calls them harnesses, and the design document maps the two terms. |
