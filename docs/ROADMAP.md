# Roadmap

The current app is the **admin console**: it configures agents, model providers,
environments, servers, connectors, templates and skills, and runs projects.
Next comes the **user platform** on top of the same core. Users sign up, then
either bring their own keys and servers or pay to use ours, and simply create
projects and prompt.

Build order: make the core rock-solid first (now), then layer these on top
without changing the plugin contracts.

## Now: core (done in this iteration)

- [x] Agents run through the AI SDK harness layer (Claude Code, Codex, Copilot, OpenCode, Pi).
- [x] Environments with lifecycle and monitoring: Docker, Cloudflare, E2B, Vercel, AWS Lambda MicroVMs, EC2, your servers, this machine.
- [x] Project templates with SDKs provisioned automatically (.NET, Node.js, Python, Go, blank) or Git import.
- [x] Isolated local workspaces: a private HOME and a filtered environment per project.
- [x] Connectors (MCP), skills, encrypted credentials, custom model providers.

## Next: user platform

### 1. Accounts and organizations
- [ ] Sign-up and login (email plus OAuth with GitHub and Google).
- [ ] Every sign-up gets an **organization** (workspace). Projects, connectors, servers and keys belong to an organization.
- [ ] Split the UI into **Admin** (`/admin/*`, the platform operator) and **App** (`/`, organization members). The sidebar groups already mirror this.

### 2. Roles, policies and invites
- [ ] Roles: owner, admin, member, viewer.
- [ ] Policies per organization: allowed agents, environments, templates and connectors; maximum concurrent environments; idle timeout.
- [ ] Invite teammates by email; transfer ownership.

### 3. Bring your own, or managed
- [ ] **BYO mode**: the organization adds its own model keys, servers (install script) and cloud accounts.
- [ ] **Managed mode**: the organization uses the platform's providers. The admin decides which providers and templates are offered.

### 4. Plans, credits and billing
- [ ] Plans with included credits; a credit grant on sign-up.
- [ ] Metering: environment minutes per provider, model tokens per provider, storage.
- [ ] Usage page per organization; hard and soft limits.
- [ ] Payment provider integration (later).

### 5. Templates catalog
- [ ] Admin-managed templates (stack, versions, image, install script, starter repository).
- [ ] Organization-private templates (for example "our .NET microservice skeleton").
- [ ] More stacks: Java/Spring, Rails, Laravel/PHP, Rust, Flutter.

## Platform hardening (ongoing)
- [ ] Move the event bus and server command queue to Redis or Postgres LISTEN/NOTIFY so the control plane can scale out.
- [ ] Kubernetes environment provider (pod per project).
- [ ] Docker isolation inside self-hosted servers (the server agent runs each workspace in a container when Docker is present).
- [ ] Audit log for admin actions.
