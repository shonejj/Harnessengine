/**
 * Amazon EC2: launches a small VM per project that installs the Harnessengine
 * agent on boot (EC2 user-data) and enrolls itself as a server. From then on
 * it is driven exactly like a bring-your-own server; stop/start/snapshot map
 * to EC2 StopInstances / StartInstances / CreateImage.
 */
import { openNodeWorkspace, splitNodeRef } from '@/core/plugins/sandboxes/server-session';
import type { SandboxConfig, SandboxPlugin } from '@/core/types';

async function ec2(c: SandboxConfig) {
  const sdk = await import('@aws-sdk/client-ec2');
  const client = new sdk.EC2Client({
    region: c.region || 'us-east-1',
    credentials: c.accessKeyId ? { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } : undefined,
  });
  return { sdk, client };
}

export const awsSandbox: SandboxPlugin = {
  id: 'aws',
  name: 'Amazon EC2',
  tagline: 'A dedicated EC2 VM per project in your own AWS account.',
  description:
    'Launches an EC2 instance per project that installs the Harnessengine agent on boot and connects back. Stop, start and AMI snapshots are handled from here.',
  kind: 'microvm',
  // The VM runs our agent, so turns execute on it like on your own servers.
  execution: 'node',
  isolation: 'EC2 VM in your account',
  fields: [
    { name: 'region', label: 'Region', placeholder: 'us-east-1', env: 'AWS_REGION' },
    { name: 'accessKeyId', label: 'Access key ID', secret: true, env: 'AWS_ACCESS_KEY_ID' },
    { name: 'secretAccessKey', label: 'Secret access key', secret: true, env: 'AWS_SECRET_ACCESS_KEY' },
    { name: 'imageId', label: 'AMI (Ubuntu 24.04)', placeholder: 'ami-…' },
    { name: 'instanceType', label: 'Instance type', optional: true, placeholder: 't3.medium' },
    { name: 'subnetId', label: 'Subnet ID', optional: true },
    { name: 'securityGroupId', label: 'Security group ID', optional: true, help: 'Only outbound HTTPS is required.' },
    { name: 'controlPlaneUrl', label: 'This dashboard’s public URL', placeholder: 'https://harness.example.com', env: 'PUBLIC_URL' },
  ],
  status(c) {
    if (!c.accessKeyId || !c.secretAccessKey) return { ready: false, reason: 'Add AWS access keys' };
    if (!c.imageId) return { ready: false, reason: 'Choose an AMI' };
    if (!c.controlPlaneUrl) return { ready: false, reason: 'Set the dashboard’s public URL so VMs can call home' };
    return { ready: true };
  },
  async create({ sandboxId, abortSignal }, c, ctx) {
    const enrollment = await ctx.enrollNode(`aws-${sandboxId}`);
    const userData = `#!/bin/bash\ncurl -fsSL ${c.controlPlaneUrl}/install.sh | bash -s -- --token ${enrollment.token} --name ${sandboxId} --with-clis\n`;

    const { sdk, client } = await ec2(c);
    const out = await client.send(
      new sdk.RunInstancesCommand({
        ImageId: c.imageId,
        InstanceType: (c.instanceType || 't3.medium') as any,
        MinCount: 1,
        MaxCount: 1,
        SubnetId: c.subnetId || undefined,
        SecurityGroupIds: c.securityGroupId ? [c.securityGroupId] : undefined,
        UserData: Buffer.from(userData).toString('base64'),
        TagSpecifications: [{ ResourceType: 'instance', Tags: [{ Key: 'Name', Value: sandboxId }, { Key: 'harnessengine', Value: 'true' }] }],
      }),
    );
    const instanceId = out.Instances?.[0]?.InstanceId;
    if (!instanceId) throw new Error('EC2 did not return an instance id');

    try {
      // The VM boots, installs the agent and enrolls (≈1–3 minutes).
      const nodeId = await enrollment.waitForNode(abortSignal);
      const session = await openNodeWorkspace(ctx, nodeId, sandboxId);
      return Object.assign(session, { meta: { externalId: instanceId, nodeId } });
    } catch (e) {
      // Never leave a paid VM running when it could not join.
      await client.send(new sdk.TerminateInstancesCommand({ InstanceIds: [instanceId] })).catch(() => {});
      throw e;
    }
  },
  async resume({ sandboxId }, _c, ctx) {
    const { nodeId, workspace } = splitNodeRef(sandboxId);
    return openNodeWorkspace(ctx, nodeId, workspace);
  },
  lifecycle: {
    async stop(id, c) {
      const { sdk, client } = await ec2(c);
      await client.send(new sdk.StopInstancesCommand({ InstanceIds: [id] }));
    },
    async start(id, c) {
      const { sdk, client } = await ec2(c);
      await client.send(new sdk.StartInstancesCommand({ InstanceIds: [id] }));
    },
    async snapshot(id, c, _ctx, name) {
      const { sdk, client } = await ec2(c);
      const res = await client.send(new sdk.CreateImageCommand({ InstanceId: id, Name: `${name}-${Date.now()}`, NoReboot: true }));
      return { id: res.ImageId!, name, createdAt: new Date().toISOString() };
    },
    async destroy(id, c) {
      const { sdk, client } = await ec2(c);
      await client.send(new sdk.TerminateInstancesCommand({ InstanceIds: [id] }));
    },
  },
};
