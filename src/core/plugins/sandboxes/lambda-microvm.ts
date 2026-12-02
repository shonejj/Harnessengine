/**
 * AWS Lambda MicroVMs: one Firecracker microVM per project, run by AWS.
 *
 * Two providers share this module, one per image (infra/lambda-microvm):
 *   lambda-microvm         agent image – Claude Code and the other harness CLIs
 *   lambda-microvm-docker  app image   – the same, plus Docker and Docker Compose
 *
 * Both images run `sandbox-agent.mjs` on port 8080, the HTTP API from
 * ./http-session.ts. Every request goes to the MicroVM's HTTPS endpoint with
 * a short-lived `X-aws-proxy-auth` token (CreateMicrovmAuthToken, max 60 min,
 * refreshed here) and `X-aws-proxy-port` to pick the port inside the VM, so
 * harness bridges on other ports are reached the same way.
 *
 * Lifecycle: stop = SuspendMicrovm (memory and disk kept; any request resumes
 * it), start = ResumeMicrovm, destroy = TerminateMicrovm. Lambda has no API to
 * snapshot a running MicroVM, so snapshot/restore are not offered. A MicroVM
 * lives at most 8 hours; after that `resume` fails and the pool creates a new
 * one from the image (a fresh workspace, provisioned again).
 */
import type { SandboxConfig, SandboxPlugin, SandboxSession } from '@/core/types';
import { apiJson, createHttpSession, type SandboxApi } from './http-session';

/** Port sandbox-agent.mjs listens on (also Lambda's default ingress port). */
const AGENT_PORT = 8080;
const CWD = '/workspace';
/** Lambda's upper limit for maximumDurationInSeconds. */
const MAX_LIFETIME_SEC = 8 * 60 * 60;

async function aws(c: SandboxConfig) {
  const sdk = await import('@aws-sdk/client-lambda-microvms');
  const client = new sdk.LambdaMicrovmsClient({
    region: c.region || process.env.AWS_REGION || 'us-east-1',
    // Without keys the SDK's default chain is used (instance role, profile, SSO).
    credentials: c.accessKeyId ? { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } : undefined,
  });
  return { sdk, client };
}
type Aws = Awaited<ReturnType<typeof aws>>;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(signal.reason ?? new Error('aborted'))), { once: true });
  });

/** Poll until the MicroVM is RUNNING (resuming it if it is suspended). */
async function waitRunning({ sdk, client }: Aws, id: string, signal?: AbortSignal) {
  const deadline = Date.now() + 3 * 60_000;
  let resumed = false;
  for (;;) {
    const vm = await client.send(new sdk.GetMicrovmCommand({ microvmIdentifier: id }), { abortSignal: signal });
    switch (vm.state) {
      case 'RUNNING':
        return vm;
      case 'TERMINATING':
      case 'TERMINATED':
        throw new Error(`MicroVM ${id} has ended${vm.stateReason ? `: ${vm.stateReason}` : ''}`);
      case 'SUSPENDED':
        if (!resumed) {
          await client.send(new sdk.ResumeMicrovmCommand({ microvmIdentifier: id }), { abortSignal: signal });
          resumed = true;
        }
        break;
    }
    if (Date.now() > deadline) throw new Error(`MicroVM ${id} is still ${vm.state} after 3 minutes`);
    await sleep(1000, signal);
  }
}

/** Connection to one MicroVM: endpoint plus a cached auth token. */
class Microvm {
  private token?: { value: string; until: number };

  constructor(
    readonly aws: Aws,
    readonly id: string,
    private readonly endpoint: string,
  ) {}

  private async auth() {
    if (this.token && this.token.until > Date.now() + 5 * 60_000) return this.token.value;
    const { sdk, client } = this.aws;
    const res = await client.send(
      new sdk.CreateMicrovmAuthTokenCommand({ microvmIdentifier: this.id, expirationInMinutes: 60, allowedPorts: [{ allPorts: {} }] }),
    );
    const value = res.authToken?.['X-aws-proxy-auth'];
    if (!value) throw new Error(`Lambda returned no auth token for MicroVM ${this.id}`);
    this.token = { value, until: Date.now() + 60 * 60_000 };
    return value;
  }

  async headers(port: number): Promise<Record<string, string>> {
    return { 'X-aws-proxy-auth': await this.auth(), 'X-aws-proxy-port': String(port) };
  }

  url(path = '', protocol: 'http' | 'https' | 'ws' = 'https') {
    const base = /^https?:\/\//.test(this.endpoint) ? this.endpoint : `https://${this.endpoint}`;
    const u = new URL(base);
    u.pathname = u.pathname.replace(/\/$/, '') + path;
    if (protocol === 'ws') u.protocol = u.protocol === 'http:' ? 'ws:' : 'wss:';
    return u;
  }

  /** The sandbox-agent API (see ./http-session.ts). */
  api: SandboxApi = async (path, init = {}) => {
    const { query, ...rest } = init;
    const u = this.url(path);
    for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
    return fetch(u, { ...rest, headers: { ...(await this.headers(AGENT_PORT)), ...(rest.headers ?? {}) } });
  };

  /** Wait until sandbox-agent answers (it starts with the VM, so this is usually immediate). */
  async ready(signal?: AbortSignal) {
    let last = '';
    for (let i = 0; i < 60; i++) {
      try {
        const res = await this.api('/health', { signal });
        if (res.ok) return (await res.json()) as { cwd?: string };
        last = `${res.status} ${await res.text()}`;
      } catch (e: any) {
        if (signal?.aborted) throw e;
        last = String(e?.message ?? e);
      }
      await sleep(1000, signal);
    }
    throw new Error(`The agent inside MicroVM ${this.id} did not answer: ${last}`);
  }
}

function session(vm: Microvm, cwd: string, docker: boolean): SandboxSession {
  return createHttpSession(vm.api, {
    id: vm.id,
    cwd,
    ports: [AGENT_PORT],
    description: [
      `AWS Lambda MicroVM ${vm.id} (Firecracker, isolated per project). Working directory: ${cwd}.`,
      `Harness CLIs (claude, codex, copilot, opencode) are preinstalled.`,
      docker ? 'Docker and Docker Compose are available (`docker compose up -d`).' : '',
      `Port ${AGENT_PORT} is used by the sandbox agent: run apps on other ports.`,
      'The VM lives at most 8 hours: commit and push work you want to keep.',
    ]
      .filter(Boolean)
      .join('\n'),
    // The auth token already covers every port.
    exposePort: async () => {},
    portEndpoint: async (port, protocol) => ({ url: vm.url('', protocol).toString(), headers: await vm.headers(port) }),
    stop: () => suspend(vm.aws, vm.id),
    destroy: () => terminate(vm.aws, vm.id),
  });
}

const gone = (e: any) => {
  if (e?.name === 'ResourceNotFoundException') return undefined;
  throw e;
};

/** Suspend unless it is already suspended or gone (both idempotent, as the session contract asks). */
async function suspend({ sdk, client }: Aws, id: string) {
  const vm = await client.send(new sdk.GetMicrovmCommand({ microvmIdentifier: id })).catch(gone);
  if (vm?.state !== 'RUNNING' && vm?.state !== 'PENDING') return;
  await client.send(new sdk.SuspendMicrovmCommand({ microvmIdentifier: id }));
}

async function terminate({ sdk, client }: Aws, id: string) {
  const vm = await client.send(new sdk.GetMicrovmCommand({ microvmIdentifier: id })).catch(gone);
  if (!vm || vm.state === 'TERMINATED' || vm.state === 'TERMINATING') return;
  await client.send(new sdk.TerminateMicrovmCommand({ microvmIdentifier: id })).catch(gone);
}

function lambdaMicrovmPlugin(v: {
  id: string;
  name: string;
  tagline: string;
  description: string;
  imageEnv: string;
  imagePlaceholder: string;
  docker: boolean;
}): SandboxPlugin {
  return {
    id: v.id,
    name: v.name,
    tagline: v.tagline,
    description: v.description,
    kind: 'microvm',
    isolation: 'Firecracker microVM (AWS Lambda)',
    stopLabel: 'Pause',
    fields: [
      { name: 'region', label: 'Region', placeholder: 'us-east-1', env: 'AWS_REGION' },
      {
        name: 'image',
        label: 'MicroVM image',
        placeholder: v.imagePlaceholder,
        env: v.imageEnv,
        help: 'Name or ARN printed by `npm run microvm:build` (infra/lambda-microvm).',
      },
      {
        name: 'accessKeyId',
        label: 'Access key ID',
        secret: true,
        optional: true,
        env: 'AWS_ACCESS_KEY_ID',
        help: 'Leave empty to use this server’s AWS credentials (instance role or profile).',
      },
      { name: 'secretAccessKey', label: 'Secret access key', secret: true, optional: true, env: 'AWS_SECRET_ACCESS_KEY' },
      { name: 'executionRoleArn', label: 'Execution role ARN', optional: true, help: 'IAM role the VM itself may use. Leave empty for none.' },
      { name: 'idleMinutes', label: 'Pause when idle (minutes)', optional: true, placeholder: '15', help: 'Any request wakes it again.' },
    ],
    status(c) {
      if (!c.image) return { ready: false, reason: 'Build the MicroVM images and enter the image name' };
      if (c.accessKeyId && !c.secretAccessKey) return { ready: false, reason: 'Add the secret access key' };
      return { ready: true };
    },
    async create({ sandboxId, env, bootstrap, abortSignal }, c) {
      const a = await aws(c);
      const idle = Math.max(1, Number(c.idleMinutes) || 15) * 60;
      const run = await a.client.send(
        new a.sdk.RunMicrovmCommand({
          imageIdentifier: c.image,
          executionRoleArn: c.executionRoleArn || undefined,
          maximumDurationInSeconds: MAX_LIFETIME_SEC,
          idlePolicy: { maxIdleDurationSeconds: idle, suspendedDurationSeconds: MAX_LIFETIME_SEC, autoResumeEnabled: true },
        }),
        { abortSignal },
      );
      const id = run.microvmId!;
      try {
        const live = await waitRunning(a, id, abortSignal);
        const vm = new Microvm(a, id, live.endpoint ?? run.endpoint!);
        const info = await vm.ready(abortSignal);
        // Env (agent credentials, connector tokens) is held by the agent and
        // applied to every command; Lambda only takes env at image build time.
        await apiJson(vm.api, '/env', { method: 'POST', body: JSON.stringify({ env: { ...env, HE_SANDBOX_ID: sandboxId } }) });
        const s = session(vm, info.cwd ?? CWD, v.docker);
        if (bootstrap) await bootstrap.prepare({ session: s, abortSignal });
        return Object.assign(s, { meta: { externalId: id, resumeId: id, fresh: true } });
      } catch (e) {
        // Never leave a billed VM running when it could not be set up.
        await a.client.send(new a.sdk.TerminateMicrovmCommand({ microvmIdentifier: id })).catch(() => {});
        throw e;
      }
    },
    // `sandboxId` is the MicroVM id (meta.resumeId): Lambda MicroVMs cannot be named or tagged.
    async resume({ sandboxId, abortSignal }, c) {
      const a = await aws(c);
      const live = await waitRunning(a, sandboxId, abortSignal);
      const vm = new Microvm(a, sandboxId, live.endpoint!);
      const info = await vm.ready(abortSignal);
      return Object.assign(session(vm, info.cwd ?? CWD, v.docker), { meta: { externalId: sandboxId, resumeId: sandboxId } });
    },
    lifecycle: {
      async stop(id, c) {
        await suspend(await aws(c), id);
      },
      async start(id, c) {
        await waitRunning(await aws(c), id);
      },
      async destroy(id, c) {
        await terminate(await aws(c), id);
      },
    },
  };
}

export const lambdaMicrovmSandbox = lambdaMicrovmPlugin({
  id: 'lambda-microvm',
  name: 'AWS Lambda MicroVM',
  tagline: 'A Firecracker microVM per project on AWS Lambda. Pauses when idle, wakes on the next request.',
  description:
    'Runs each project in its own Lambda MicroVM with Claude Code and the other agent CLIs preinstalled. Pausing keeps memory and files. No servers to manage; build the image once with `npm run microvm:build`.',
  imageEnv: 'LAMBDA_MICROVM_IMAGE',
  imagePlaceholder: 'harnessengine-agent',
  docker: false,
});

export const lambdaMicrovmDockerSandbox = lambdaMicrovmPlugin({
  id: 'lambda-microvm-docker',
  name: 'AWS Lambda MicroVM + Docker',
  tagline: 'Lambda MicroVM with Docker and Docker Compose, for running and testing apps.',
  description:
    'Like AWS Lambda MicroVM, but the image also runs a Docker daemon inside the VM, so `docker compose up` works for the project’s services. Build the image once with `npm run microvm:build`.',
  imageEnv: 'LAMBDA_MICROVM_DOCKER_IMAGE',
  imagePlaceholder: 'harnessengine-docker',
  docker: true,
});
