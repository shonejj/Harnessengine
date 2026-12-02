import { awsSandbox } from '@/core/plugins/sandboxes/aws';
import { cloudflareSandbox } from '@/core/plugins/sandboxes/cloudflare';
import { dockerSandbox } from '@/core/plugins/sandboxes/docker';
import { e2bSandbox } from '@/core/plugins/sandboxes/e2b';
import { lambdaMicrovmDockerSandbox, lambdaMicrovmSandbox } from '@/core/plugins/sandboxes/lambda-microvm';
import { localSandbox } from '@/core/plugins/sandboxes/local';
import { serverSandbox } from '@/core/plugins/sandboxes/server';
import { vercelSandbox } from '@/core/plugins/sandboxes/vercel';
import type { SandboxPlugin } from '@/core/types';

export const builtinSandboxes: SandboxPlugin[] = [
  cloudflareSandbox,
  e2bSandbox,
  vercelSandbox,
  lambdaMicrovmSandbox,
  lambdaMicrovmDockerSandbox,
  awsSandbox,
  dockerSandbox,
  serverSandbox,
  localSandbox,
];
