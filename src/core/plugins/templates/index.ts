/**
 * Built-in project templates. A template prepares an environment for a stack:
 *
 *  - `image`   pre-baked container image (Docker / Cloudflare) with the SDK,
 *  - `install` idempotent script that installs the SDK on a VM or server,
 *  - `check`   prints the SDK version (proves the toolchain works),
 *  - `scaffold` creates a starter app in an empty workspace,
 *  - `notes`   written to AGENTS.md so every agent knows how to build/run.
 *
 * Scripts run as the sandbox user with `bash -lc`. SDKs installed into $HOME
 * are put on PATH through ~/.profile and ~/.bashrc so agent shells find them.
 */
import type { TemplatePlugin } from '@/core/types';

/** Append an `export PATH=…` line to the login + interactive shell profiles once. */
const addToPath = (dir: string) =>
  `for f in "$HOME/.profile" "$HOME/.bashrc"; do grep -qs '${dir}' "$f" || echo 'export PATH="${dir}:$PATH"' >> "$f"; done; export PATH="${dir}:$PATH"`;

const SUDO = 'SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo -n"';

const blank: TemplatePlugin = {
  id: 'blank',
  name: 'Blank workspace',
  tagline: 'An empty folder with git. Bring your own repo or let the agent decide the stack.',
  stack: 'Any',
  logo: '∅',
  versions: [{ id: 'latest', label: 'Latest' }],
  image: () => 'node:22-bookworm',
  check: () => 'git --version',
  notes: () => 'Empty workspace. Choose the simplest stack that fits the task and document how to run it in README.md.',
};

const node: TemplatePlugin = {
  id: 'node',
  name: 'Node.js + TypeScript',
  tagline: 'A minimal TypeScript web server with tests, ready to extend into an API or full-stack app.',
  stack: 'Node.js',
  logo: 'JS',
  versions: [
    { id: '22', label: 'Node 22 LTS', default: true },
    { id: '24', label: 'Node 24' },
  ],
  image: (v) => `node:${v}-bookworm`,
  install: () => `command -v node >/dev/null || { ${SUDO}; curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash - && $SUDO apt-get install -y nodejs; }`,
  check: () => 'node --version && npm --version',
  scaffold: () =>
    [
      'npm init -y >/dev/null',
      'npm pkg set type=module scripts.dev="tsx watch src/server.ts" scripts.start="tsx src/server.ts" scripts.test="node --test --import tsx"',
      'npm install --no-audit --no-fund --loglevel=error tsx typescript @types/node',
      'mkdir -p src',
      `cat > src/server.ts <<'EOF'
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 3000);
createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true }));
}).listen(port, () => console.log(\`listening on :\${port}\`));
EOF`,
      `printf 'node_modules\\n' > .gitignore`,
    ].join('\n'),
  notes: (v) => `Node.js ${v} + TypeScript. Install: npm install. Run: npm run dev (port 3000). Test: npm test.`,
};

const python: TemplatePlugin = {
  id: 'python',
  name: 'Python + FastAPI',
  tagline: 'A FastAPI service in a virtual environment with pytest.',
  stack: 'Python',
  logo: 'PY',
  versions: [
    { id: '3.12', label: 'Python 3.12', default: true },
    { id: '3.13', label: 'Python 3.13' },
  ],
  image: (v) => `python:${v}-bookworm`,
  install: () => `python3 -m venv --help >/dev/null 2>&1 || { ${SUDO}; $SUDO apt-get update -qq && $SUDO apt-get install -y -qq python3 python3-venv python3-pip; }`,
  check: () => 'python3 --version',
  scaffold: () =>
    [
      'python3 -m venv .venv',
      '.venv/bin/pip install --quiet fastapi uvicorn pytest httpx',
      '.venv/bin/pip freeze > requirements.txt',
      'mkdir -p app tests',
      `cat > app/main.py <<'EOF'
from fastapi import FastAPI

app = FastAPI()


@app.get("/health")
def health() -> dict:
    return {"ok": True}
EOF`,
      `cat > tests/test_health.py <<'EOF'
from fastapi.testclient import TestClient

from app.main import app


def test_health():
    assert TestClient(app).get("/health").json() == {"ok": True}
EOF`,
      'touch app/__init__.py tests/__init__.py',
      `printf '.venv\\n__pycache__\\n' > .gitignore`,
    ].join('\n'),
  notes: (v) =>
    `Python ${v} + FastAPI. Use the virtualenv: .venv/bin/python, .venv/bin/pip. Run: .venv/bin/uvicorn app.main:app --reload. Test: .venv/bin/pytest.`,
};

const dotnet: TemplatePlugin = {
  id: 'dotnet',
  name: '.NET Web API',
  tagline: 'An ASP.NET Core minimal API with the .NET SDK installed automatically.',
  stack: '.NET',
  logo: '.N',
  versions: [
    { id: '8.0', label: '.NET 8 (LTS)', default: true },
    { id: '9.0', label: '.NET 9' },
    { id: '10.0', label: '.NET 10 (LTS)' },
  ],
  image: (v) => `mcr.microsoft.com/dotnet/sdk:${v}`,
  // Official user-space installer first; distro package as a fallback.
  install: (v) =>
    [
      `if ! dotnet --list-sdks 2>/dev/null | grep -q '^${v.split('.')[0]}\\.'; then`,
      `  if curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh 2>/dev/null; then`,
      `    bash /tmp/dotnet-install.sh --channel ${v} --install-dir "$HOME/.dotnet"`,
      `  else ${SUDO}; $SUDO apt-get update -qq && $SUDO apt-get install -y -qq dotnet-sdk-${v}; fi`,
      'fi',
      `[ -d "$HOME/.dotnet" ] && { ${addToPath('$HOME/.dotnet')}; grep -qs DOTNET_ROOT "$HOME/.profile" || echo 'export DOTNET_ROOT="$HOME/.dotnet"' >> "$HOME/.profile"; } || true`,
    ].join('\n'),
  check: () => 'export PATH="$HOME/.dotnet:$PATH"; dotnet --version',
  scaffold: () =>
    [
      'export PATH="$HOME/.dotnet:$PATH" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1',
      'dotnet new webapi --name App --output . --force >/dev/null',
      'dotnet new gitignore >/dev/null 2>&1 || true',
      'dotnet build --nologo -v q',
    ].join('\n'),
  notes: (v) => `.NET ${v} ASP.NET Core Web API (App.csproj). Build: dotnet build. Run: dotnet run. Test: dotnet test. The SDK is on PATH (also at ~/.dotnet when installed per user).`,
  env: () => ({ DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' }),
};

const go: TemplatePlugin = {
  id: 'go',
  name: 'Go HTTP service',
  tagline: 'A small Go web service using only the standard library.',
  stack: 'Go',
  logo: 'GO',
  versions: [
    { id: '1.23', label: 'Go 1.23', default: true },
    { id: '1.24', label: 'Go 1.24' },
  ],
  image: (v) => `golang:${v}-bookworm`,
  install: (v) =>
    [
      'if ! command -v go >/dev/null; then',
      `  if curl -fsSL "https://go.dev/dl/go${v}.0.linux-$(dpkg --print-architecture 2>/dev/null || echo amd64).tar.gz" -o /tmp/go.tgz 2>/dev/null; then`,
      '    mkdir -p "$HOME/.local" && tar -C "$HOME/.local" -xzf /tmp/go.tgz',
      `  else ${SUDO}; $SUDO apt-get update -qq && $SUDO apt-get install -y -qq golang-go; fi`,
      'fi',
      `[ -d "$HOME/.local/go" ] && { ${addToPath('$HOME/.local/go/bin')}; } || true`,
    ].join('\n'),
  check: () => 'export PATH="$HOME/.local/go/bin:$PATH"; go version',
  scaffold: () =>
    [
      'export PATH="$HOME/.local/go/bin:$PATH"',
      'go mod init app >/dev/null 2>&1',
      `cat > main.go <<'EOF'
package main

import (
	"encoding/json"
	"log"
	"net/http"
)

func main() {
	http.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		json.NewEncoder(w).Encode(map[string]bool{"ok": true})
	})
	log.Println("listening on :8080")
	log.Fatal(http.ListenAndServe(":8080", nil))
}
EOF`,
      'go build ./...',
      `printf 'app\\n' > .gitignore`,
    ].join('\n'),
  notes: (v) => `Go ${v} (module "app"). Build: go build ./... Run: go run . (port 8080). Test: go test ./...`,
};

export const builtinTemplates: TemplatePlugin[] = [blank, node, python, dotnet, go];
