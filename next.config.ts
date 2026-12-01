import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Harness adapters spawn bridges, open WebSockets and touch the filesystem;
  // keep them out of the bundler and load them from node_modules at runtime.
  serverExternalPackages: [
    '@ai-sdk/harness',
    '@ai-sdk/harness-claude-code',
    '@ai-sdk/harness-codex',
    '@ai-sdk/harness-github-copilot',
    '@ai-sdk/harness-opencode',
    '@ai-sdk/harness-pi',
    '@ai-sdk/sandbox-vercel',
    '@ai-sdk/sandbox-just-bash',
    'ai-sdk-sandbox-local',
    'pg',
    'esbuild',
    'e2b',
    '@e2b/ai-sdk-sandbox',
    '@aws-sdk/client-ec2',
    '@modelcontextprotocol/sdk',
  ],
};

export default nextConfig;
