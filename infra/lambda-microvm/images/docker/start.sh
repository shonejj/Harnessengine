#!/bin/bash
# Entry point of the Docker image: start the Docker daemon inside the MicroVM,
# then replace this shell with sandbox-agent.
set -u
logs=/var/log/harnessengine
mkdir -p "$logs"

# Lambda MicroVMs block outbound UDP by default, which breaks DNS inside nested
# containers. Point Docker at the VM's own resolver and ask containers to use
# DNS over TCP (`use-vc`; honoured by glibc images, not by musl/Alpine).
dns_args=(--dns-opt use-vc)
ns=$(awk '/^nameserver/ {print $2; exit}' /etc/resolv.conf 2>/dev/null)
case "$ns" in "" | 127.* | ::1) ;; *) dns_args+=(--dns "$ns") ;; esac

# Start containerd ourselves and point dockerd at it: avoids a version mismatch
# between dockerd and the containerd it would otherwise launch.
containerd >"$logs/containerd.log" 2>&1 &
for _ in $(seq 1 100); do [ -S /run/containerd/containerd.sock ] && break; sleep 0.1; done

dockerd --containerd=/run/containerd/containerd.sock "${dns_args[@]}" >"$logs/dockerd.log" 2>&1 &
for _ in $(seq 1 150); do docker info >/dev/null 2>&1 && break; sleep 0.2; done
docker info >/dev/null 2>&1 || echo "warning: dockerd is not up yet, see $logs/dockerd.log" >&2

exec node /opt/harnessengine/sandbox-agent.mjs
