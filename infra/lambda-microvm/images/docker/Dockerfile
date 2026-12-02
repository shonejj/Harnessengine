# Harnessengine Docker image for AWS Lambda MicroVMs: everything in the agent
# image, plus a Docker daemon and Docker Compose running inside the VM, so a
# project can `docker compose up` its services. Containers are nested inside
# the MicroVM; nothing is shared with other VMs or the host.
#
# Needs the image built with additionalOsCapabilities ["ALL"] (the build
# script sets it for this image). Build it with `npm run microvm:build`.
ARG BASE_IMAGE=public.ecr.aws/lambda/microvms:al2023-minimal
FROM ${BASE_IMAGE}

# Docker Engine (dockerd, containerd, runc) and iptables come from the
# Amazon Linux 2023 repositories.
RUN set -eux; \
    pm=$(command -v dnf || command -v microdnf); \
    $pm install -y \
      bash ca-certificates curl-minimal docker findutils gcc gcc-c++ git gzip iproute iptables-nft jq \
      less make openssh-clients procps-ng python3 python3-pip shadow-utils tar unzip which xz; \
    $pm clean all

# Docker Compose and Buildx CLI plugins, pinned and checksum-verified.
ARG COMPOSE_VERSION=v5.7.1
ARG BUILDX_VERSION=v0.39.0
RUN set -eux; \
    case "$(uname -m)" in aarch64) arch=arm64 ;; x86_64) arch=amd64 ;; *) exit 1 ;; esac; \
    plugins=/usr/local/lib/docker/cli-plugins; mkdir -p "$plugins"; \
    compose=https://github.com/docker/compose/releases/download/$COMPOSE_VERSION/docker-compose-linux-$(uname -m); \
    curl -fsSL "$compose" -o "$plugins/docker-compose"; \
    echo "$(curl -fsSL "$compose.sha256" | awk '{print $1}')  $plugins/docker-compose" | sha256sum -c -; \
    buildx=https://github.com/docker/buildx/releases/download/$BUILDX_VERSION; \
    curl -fsSL "$buildx/buildx-$BUILDX_VERSION.linux-$arch" -o "$plugins/docker-buildx"; \
    echo "$(curl -fsSL "$buildx/checksums.txt" | awk -v f="buildx-$BUILDX_VERSION.linux-$arch" '$2 == "*"f || $2 == f {print $1}')  $plugins/docker-buildx" \
      | sha256sum -c -; \
    chmod +x "$plugins/docker-compose" "$plugins/docker-buildx"; \
    docker compose version; docker buildx version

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

RUN npm install -g --no-audit --no-fund \
      @anthropic-ai/claude-code @openai/codex @github/copilot opencode-ai skills pnpm@10 \
 && npm cache clean --force

COPY sandbox-agent.mjs /opt/harnessengine/sandbox-agent.mjs
COPY start.sh /opt/harnessengine/start.sh
RUN chmod +x /opt/harnessengine/start.sh

ENV IS_SANDBOX=1 \
    HOME=/root \
    HE_WORKDIR=/workspace \
    HE_AGENT_PORT=8080
RUN mkdir -p /workspace
WORKDIR /workspace
EXPOSE 8080
# Starts containerd and dockerd, waits for Docker, then runs sandbox-agent.
# Lambda snapshots the VM with the daemon already up, so it is ready on resume.
CMD ["/opt/harnessengine/start.sh"]
