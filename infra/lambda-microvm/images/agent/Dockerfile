# Harnessengine agent image for AWS Lambda MicroVMs.
#
# One MicroVM per project: Claude Code and the other harness CLIs, Node.js,
# Python, git and a C toolchain, plus sandbox-agent.mjs, which the control
# plane drives over the MicroVM's HTTPS endpoint (port 8080).
#
# Lambda runs this Dockerfile, starts CMD, and snapshots the running VM;
# every MicroVM then starts from that snapshot. Build it with
# `npm run microvm:build` (scripts/microvm-images.ts), which zips this
# directory together with ../../sandbox-agent.mjs.
ARG BASE_IMAGE=public.ecr.aws/lambda/microvms:al2023-minimal
FROM ${BASE_IMAGE}

# The minimal base ships microdnf; fall back to dnf where present.
RUN set -eux; \
    pm=$(command -v dnf || command -v microdnf); \
    $pm install -y \
      bash ca-certificates curl-minimal findutils gcc gcc-c++ git gzip jq less make \
      openssh-clients procps-ng python3 python3-pip shadow-utils tar unzip which xz; \
    $pm clean all

# Node.js 22 (latest patch), checksum-verified, for the CLIs and agent bridges.
RUN set -eux; \
    case "$(uname -m)" in aarch64) arch=arm64 ;; x86_64) arch=x64 ;; *) exit 1 ;; esac; \
    base=https://nodejs.org/dist/latest-v22.x; \
    curl -fsSL "$base/SHASUMS256.txt" -o /tmp/SHASUMS256.txt; \
    file=$(awk -v a="linux-$arch.tar.xz" '$2 ~ a"$" {print $2}' /tmp/SHASUMS256.txt); \
    curl -fsSL "$base/$file" -o "/tmp/$file"; \
    (cd /tmp && grep " $file\$" SHASUMS256.txt | sha256sum -c -); \
    tar -xJf "/tmp/$file" -C /usr/local --strip-components=1 --no-same-owner; \
    rm -f "/tmp/$file" /tmp/SHASUMS256.txt; \
    node --version

# Harness CLIs. The AI SDK adapters also install their bridge on first use,
# so this layer is a warm cache, not a requirement.
RUN npm install -g --no-audit --no-fund \
      @anthropic-ai/claude-code @openai/codex @github/copilot opencode-ai skills pnpm@10 \
 && npm cache clean --force

COPY sandbox-agent.mjs /opt/harnessengine/sandbox-agent.mjs

# Commands run as root inside the VM (the VM is the isolation boundary);
# IS_SANDBOX lets Claude Code skip permission prompts as root.
ENV IS_SANDBOX=1 \
    HOME=/root \
    HE_WORKDIR=/workspace \
    HE_AGENT_PORT=8080
RUN mkdir -p /workspace
WORKDIR /workspace
EXPOSE 8080
CMD ["node", "/opt/harnessengine/sandbox-agent.mjs"]
