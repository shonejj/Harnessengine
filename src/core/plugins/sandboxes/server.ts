/**
 * Bring-your-own server: the customer runs our install script on their VPS,
 * the agent connects back, and each project gets a workspace folder there.
 * Agent turns execute on the server itself (see nodes/channel.ts).
 */
import { createNodeSession } from '@/core/plugins/sandboxes/server-session';
import { sendCommand } from '@/core/services/nodes/channel';
import type { SandboxPlugin } from '@/core/types';

const split = (externalId: string) => {
  const i = externalId.indexOf('/');
  return { nodeId: externalId.slice(0, i), workspace: externalId.slice(i + 1) };
};
const cmd = <T>(externalId: string, type: string, payload: object = {}) => {
  const { nodeId, workspace } = split(externalId);
  return sendCommand<T>(nodeId, type, { workspace, ...payload }, { timeoutMs: 120_000 }).result;
};

export const serverSandbox: SandboxPlugin = {
  id: 'server',
  name: 'Your servers',
  tagline: 'Bring your own VPS or staging box. We install a small agent and drive it from here.',
  description:
    'Install the Harnessengine agent on any Linux server with one command. It connects out to this dashboard (no inbound ports), runs the agents locally and reports health.',
  kind: 'server',
  isolation: 'Workspace folder on your server',
  fields: [],
  status: () => ({ ready: true }),
  async create({ sandboxId, nodeId }) {
    if (!nodeId) throw new Error('Pick which server this project should run on');
    await sendCommand(nodeId, 'workspace.ensure', { workspace: sandboxId }, { timeoutMs: 60_000 }).result;
    return createNodeSession(nodeId, sandboxId);
  },
  async resume({ sandboxId }) {
    const { nodeId, workspace } = split(sandboxId);
    return createNodeSession(nodeId, workspace);
  },
  lifecycle: {
    snapshot: (id, _c, name) => cmd(id, 'workspace.snapshot', { name }),
    restore: (id, _c, snapshotId) => cmd(id, 'workspace.restore', { snapshotId }),
    destroy: (id) => cmd(id, 'workspace.destroy'),
  },
};
