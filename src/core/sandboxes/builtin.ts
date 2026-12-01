import { cloudflareSandbox } from './cloudflare';
import { localSandbox } from './local';
import { vercelSandbox } from './vercel';
import type { SandboxPlugin } from '../types';

export const builtinSandboxes: SandboxPlugin[] = [cloudflareSandbox, vercelSandbox, localSandbox];
