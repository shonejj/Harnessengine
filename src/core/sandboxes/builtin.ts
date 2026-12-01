import { awsSandbox } from './aws';
import { cloudflareSandbox } from './cloudflare';
import { e2bSandbox } from './e2b';
import { localSandbox } from './local';
import { serverSandbox } from './server';
import { vercelSandbox } from './vercel';
import type { SandboxPlugin } from '../types';

export const builtinSandboxes: SandboxPlugin[] = [
  cloudflareSandbox,
  e2bSandbox,
  vercelSandbox,
  awsSandbox,
  serverSandbox,
  localSandbox,
];
