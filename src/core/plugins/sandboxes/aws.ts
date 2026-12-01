/**
 * Amazon EC2: launches a small VM per project that installs the Harnessengine
 * agent on boot (EC2 user-data) and enrolls itself as a server. From then on
 * it is driven exactly like a bring-your-own server; stop/start/snapshot map
 * to EC2 StopInstances / StartInstances / CreateImage.
 */
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { createNodeSession } from '@/core/plugins/sandboxes/server-session';
import { sendCommand } from '@/core/services/nodes/channel';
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
  async create({ sandboxId, abortSignal }, c) {
    const token = randomBytes(24).toString('base64url');
    const [enroll] = await db
      .insert(schema.enrollmentTokens)
      .values({
        name: `aws-${sandboxId}`,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 60_000),
      })
      .returning();
    const userData = `#!/bin/bash\ncurl -fsSL ${c.controlPlaneUrl}/install.sh | bash -s -- --token ${token} --name ${sandboxId} --with-clis\n`;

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

    // Wait for the VM to boot, install the agent and enroll (≈1–3 minutes).
    const deadline = Date.now() + 10 * 60_000;
    let nodeId: string | null = null;
    while (!nodeId && Date.now() < deadline) {
      abortSignal?.throwIfAborted();
      await new Promise((r) => setTimeout(r, 5000));
      const row = await db.query.enrollmentTokens.findFirst({ where: eq(schema.enrollmentTokens.id, enroll.id) });
      nodeId = row?.usedByNode ?? null;
    }
    if (!nodeId) throw new Error(`EC2 instance ${instanceId} did not connect back within 10 minutes`);
    await sendCommand(nodeId, 'workspace.ensure', { workspace: sandboxId }, { timeoutMs: 60_000 }).result;
    const session = createNodeSession(nodeId, sandboxId);
    return Object.assign(session, { lifecycleId: instanceId, nodeId });
  },
  async resume({ sandboxId }) {
    const i = sandboxId.indexOf('/');
    return createNodeSession(sandboxId.slice(0, i), sandboxId.slice(i + 1));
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
    async snapshot(id, c, name) {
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
