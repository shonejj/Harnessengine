/**
 * Bring-your-own server: the customer runs our install script on their VPS,
 * the agent connects back, and each project gets a workspace folder there.
 * Agent turns execute on the server itself (execution: 'node').
 */
import { openNodeWorkspace, splitNodeRef } from '@/core/plugins/sandboxes/server-session';
import type { SandboxPlugin } from '@/core/types';

const LIFECYCLE_MS = 15 * 60_000;

export const serverSandbox: SandboxPlugin = {
  id: 'server',
  name: 'Your servers',
  tagline: 'Bring your own VPS or staging box. We install a small agent and drive it from here.',
  description:
    'Install the Harnessengine agent on any Linux server with one command. It connects out to this dashboard (no inbound ports), runs the agents locally and reports health.',
  kind: 'server',
  execution: 'node',
  isolation: 'Workspace folder on your server',
  fields: [],
  status: () => ({ ready: true }),
  async create({ sandboxId, nodeId }, _c, ctx) {
    if (!nodeId) throw new Error('Pick which server this project should run on');
    return openNodeWorkspace(ctx, nodeId, sandboxId);
  },
  async resume({ sandboxId }, _c, ctx) {
    const { nodeId, workspace } = splitNodeRef(sandboxId);
    return openNodeWorkspace(ctx, nodeId, workspace);
  },
  lifecycle: {
    snapshot: (id, _c, ctx, name) => {
      const { nodeId, workspace } = splitNodeRef(id);
      return ctx.sendToNode(nodeId, 'workspace.snapshot', { workspace, name }, LIFECYCLE_MS);
    },
    restore: async (id, _c, ctx, snapshotId) => {
      const { nodeId, workspace } = splitNodeRef(id);
      await ctx.sendToNode(nodeId, 'workspace.restore', { workspace, snapshotId }, LIFECYCLE_MS);
    },
    destroy: async (id, _c, ctx) => {
      const { nodeId, workspace } = splitNodeRef(id);
      await ctx.sendToNode(nodeId, 'workspace.destroy', { workspace }, LIFECYCLE_MS);
    },
  },
};
