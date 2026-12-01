/**
 * A sandbox session backed by a workspace folder on a self-hosted server,
 * driven through the platform's control channel. Used for provisioning, the
 * file manager and lifecycle; agent turns themselves run *on* the server.
 */
import type { PlatformContext, SandboxSession } from '@/core/types';

const FILE_OP_MS = 60_000;
/** Provisioning steps (SDK installs, large clones) can take a while. */
const EXEC_MS = 20 * 60_000;

export function createNodeSession(ctx: PlatformContext, nodeId: string, workspace: string, root: string): SandboxSession {
  const call = <R>(type: string, payload: Record<string, unknown>, timeoutMs = FILE_OP_MS) =>
    ctx.sendToNode<R>(nodeId, type, { workspace, ...payload }, timeoutMs);

  const readBinaryFile = async ({ path }: { path: string }) => {
    const r = await call<{ data: string } | null>('fs.read', { path });
    return r ? Uint8Array.from(Buffer.from(r.data, 'base64')) : null;
  };
  const writeBinaryFile = async ({ path, content }: { path: string; content: Uint8Array }) => {
    await call('fs.write', { path, data: Buffer.from(content).toString('base64') });
  };
  const unsupported = (what: string) => async () => {
    throw new Error(`${what} is not available over the server control channel`);
  };

  const base: ReturnType<SandboxSession['restricted']> = {
    description: `Workspace ${workspace} on your server (${root}).`,
    run: ({ command, workingDirectory, env }) => call('exec', { command, cwd: workingDirectory, env }, EXEC_MS),
    spawn: unsupported('spawn') as any,
    readFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? (new Response(bytes).body as ReadableStream<Uint8Array>) : null;
    },
    readBinaryFile,
    readTextFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    writeFile: async ({ path, content }) => writeBinaryFile({ path, content: new Uint8Array(await new Response(content).arrayBuffer()) }),
    writeBinaryFile,
    writeTextFile: ({ path, content }) => writeBinaryFile({ path, content: new TextEncoder().encode(content) }),
    stat: ({ path }) => call('fs.stat', { path }),
    listDirectory: ({ path }) => call('fs.list', { path }),
    deleteFile: ({ path }) => call('fs.delete', { path }),
  };

  return {
    ...base,
    id: `${nodeId}/${workspace}`,
    defaultWorkingDirectory: root,
    ports: [],
    restricted: () => base,
    getPortEndpoint: unsupported('port forwarding') as any,
    getPortUrl: unsupported('port forwarding') as any,
    stop: async () => {},
    destroy: async () => {
      await call('workspace.destroy', {});
    },
  };
}

/** `nodeId/workspace` ⇄ parts. */
export const splitNodeRef = (ref: string) => {
  const i = ref.indexOf('/');
  return { nodeId: ref.slice(0, i), workspace: ref.slice(i + 1) };
};

/** Make sure the workspace exists on the server and open a session on it. */
export async function openNodeWorkspace(ctx: PlatformContext, nodeId: string, workspace: string) {
  const { path } = await ctx.sendToNode<{ path: string }>(nodeId, 'workspace.ensure', { workspace }, FILE_OP_MS);
  return Object.assign(createNodeSession(ctx, nodeId, workspace, path), { meta: { nodeId } });
}
