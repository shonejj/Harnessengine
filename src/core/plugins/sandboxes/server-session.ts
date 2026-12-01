/**
 * A sandbox session backed by a workspace directory on a self-hosted server,
 * driven through the control channel. Used for the file manager, metrics
 * and lifecycle; agent turns themselves run *on* the server (see runOnNode).
 */
import type { SandboxSession } from '@/core/types';
import { sendCommand } from '@/core/services/nodes/channel';

const T = 60_000;

export function createNodeSession(nodeId: string, workspace: string, cwd = `~/workspaces/${workspace}`): SandboxSession {
  const call = <R>(type: string, payload: Record<string, unknown>) =>
    sendCommand<R>(nodeId, type, { workspace, ...payload }, { timeoutMs: T }).result;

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
    description: `Self-hosted server workspace "${workspace}".`,
    run: ({ command, workingDirectory, env }) => call('exec', { command, cwd: workingDirectory, env }),
    spawn: unsupported('spawn') as any,
    readFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? new Response(bytes).body! : null;
    },
    readBinaryFile,
    readTextFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    writeFile: async ({ path, content }) =>
      writeBinaryFile({ path, content: new Uint8Array(await new Response(content).arrayBuffer()) }),
    writeBinaryFile,
    writeTextFile: ({ path, content }) => writeBinaryFile({ path, content: new TextEncoder().encode(content) }),
    stat: ({ path }) => call('fs.stat', { path }),
    listDirectory: ({ path }) => call('fs.list', { path }),
    deleteFile: ({ path }) => call('fs.delete', { path }),
  };

  return {
    ...base,
    id: `${nodeId}/${workspace}`,
    defaultWorkingDirectory: cwd,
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
