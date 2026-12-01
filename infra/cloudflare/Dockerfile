# Harnessengine sandbox image: a small Linux VM with every supported harness CLI.
# The `sandbox-shim` helper from the official image powers @cloudflare/sandbox's
# Files API (structured file reads/writes with real errno codes).
FROM docker.io/cloudflare/sandbox:1.0.3 AS shim

FROM node:24-bookworm-slim
COPY --from=shim /usr/local/bin/sandbox-shim /usr/local/bin/sandbox-shim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ripgrep curl ca-certificates python3 build-essential \
 && rm -rf /var/lib/apt/lists/*

# Harness CLIs. The AI SDK adapters also self-install their bridge on first use
# (via the sandbox template), so this layer is a warm cache, not a requirement.
RUN npm install -g @anthropic-ai/claude-code @openai/codex @github/copilot opencode-ai skills \
 && npm cache clean --force

RUN useradd -m -s /bin/bash agent && mkdir -p /workspace && chown agent:agent /workspace
ENV HOME=/home/agent
WORKDIR /workspace
USER agent
CMD ["sleep", "infinity"]
