/**
 * Working-tree file manager over any sandbox session: list (git working tree
 * with change badges), read, upload, delete.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { peekProjectSandbox } from '@/core/services/sandbox-pool';

const LIST = `if [ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ]; then
  echo "__GIT__ $(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
  git ls-files -co --exclude-standard
  echo "__STATUS__"
  git status --porcelain=v1 -uall
else
  find . -type f -not -path './.git/*' -not -path '*/node_modules/*' | sed 's|^./||' | sort | head -3000
fi`;

/** Agent skill mounts and dependencies are not part of the working tree view. */
const HIDDEN = (p: string) => p.startsWith('.agents/') || p.startsWith('node_modules/') || p.includes('/node_modules/');
/** Workspace-relative paths only. */
export const isSafePath = (p: string | null | undefined): p is string => !!p && !p.includes('..') && !p.startsWith('/');

export type FileStatus = 'added' | 'modified' | 'deleted' | null;

export async function projectWorkspace(projectId: string) {
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  if (!project) return { found: false as const };
  return { found: true as const, sandbox: await peekProjectSandbox(project) };
}

export async function listWorkingTree(projectId: string) {
  const ws = await projectWorkspace(projectId);
  if (!ws.found) return null;
  if (!ws.sandbox) return { live: false, files: [] as Array<{ path: string; status: FileStatus }> };
  const res = await ws.sandbox.run({ command: LIST });
  const lines = res.stdout.split('\n').filter(Boolean);
  let branch: string | null = null;
  const status = new Map<string, FileStatus>();
  let files: string[] = lines;
  if (lines[0]?.startsWith('__GIT__')) {
    branch = lines[0].slice(8).trim() || null;
    const split = lines.indexOf('__STATUS__');
    files = lines.slice(1, split);
    for (const l of lines.slice(split + 1)) {
      const code = l.slice(0, 2).trim();
      const file = l.slice(3).split(' -> ').pop()!;
      status.set(file, code === '??' || code.includes('A') ? 'added' : code.includes('D') ? 'deleted' : 'modified');
    }
  }
  return {
    live: true,
    root: ws.sandbox.defaultWorkingDirectory,
    git: branch !== null,
    branch,
    files: [...new Set(files)].filter((f) => !HIDDEN(f)).map((f) => ({ path: f, status: status.get(f) ?? null })),
  };
}

export async function readWorkspaceFile(projectId: string, path: string) {
  const ws = await projectWorkspace(projectId);
  if (!ws.found || !ws.sandbox || !isSafePath(path)) return null;
  return ws.sandbox.readBinaryFile({ path });
}

export async function uploadWorkspaceFiles(projectId: string, dir: string, files: File[]) {
  const ws = await projectWorkspace(projectId);
  if (!ws.found) throw new Error('Project not found');
  if (!ws.sandbox) throw new Error('Start the project once before uploading files');
  const base = dir.replace(/^\/+|\/+$/g, '');
  const uploaded: string[] = [];
  for (const f of files) {
    const path = base ? `${base}/${f.name}` : f.name;
    if (!isSafePath(path)) continue;
    await ws.sandbox.writeBinaryFile({ path, content: new Uint8Array(await f.arrayBuffer()) });
    uploaded.push(path);
  }
  return uploaded;
}

export async function deleteWorkspaceFile(projectId: string, path: string) {
  const ws = await projectWorkspace(projectId);
  if (!ws.found || !ws.sandbox || !isSafePath(path)) return false;
  return ws.sandbox.deleteFile({ path });
}
