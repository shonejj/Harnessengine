/**
 * Provisioning: turn a fresh environment into a ready-to-code workspace.
 *
 *   1. clone the project's repository (if any)
 *   2. make sure the template's SDK is installed (pre-baked images skip this)
 *   3. scaffold the starter app into an empty workspace (template projects only)
 *   4. write AGENTS.md with build/run/test notes for every agent
 *   5. commit a git baseline so the file manager can show the agent's changes
 *
 * Runs once per environment: the sandbox pool clears `provisioned_at` whenever
 * it creates a sandbox or the provider reports a clean boot. Every step is
 * streamed to the conversation as a "Setup" tool call and uses only
 * `session.run` + file operations, so it behaves the same on every provider.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import type { RunEvent, SandboxSession, TemplatePlugin } from '@/core/types';

type Project = typeof schema.projects.$inferSelect;

/** Single-quote a value for bash. */
export const shq = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;

export async function projectTemplate(project: Pick<Project, 'templateId' | 'templateVersion'>) {
  const engine = await getEngine();
  const template = engine.templates.find(project.templateId) ?? engine.templates.get('blank');
  const known = template.versions.find((v) => v.id === project.templateVersion);
  const version = known?.id ?? template.versions.find((v) => v.default)?.id ?? template.versions[0].id;
  return { template, version, label: template.versions.find((v) => v.id === version)?.label ?? version };
}

export function agentNotes(template: TemplatePlugin, version: string) {
  return `This project uses ${template.name}. ${template.notes(version)} See AGENTS.md.`;
}

/** Git auth for one command via env (never written to .git/config or snapshots). */
function gitAuthEnv(repoUrl: string, token?: string): Record<string, string> {
  if (!token || !repoUrl.startsWith('https://github.com/')) return {};
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    GIT_TERMINAL_PROMPT: '0',
  };
}

export async function provisionWorkspace(
  session: SandboxSession,
  project: Project,
  emit: (e: RunEvent) => Promise<void>,
  opts: { githubToken?: string; signal?: AbortSignal } = {},
) {
  if (project.provisionedAt) return;
  const { template, version, label } = await projectTemplate(project);
  const baseEnv = template.env?.(version) ?? {};
  let n = 0;

  const step = async (title: string, command: string, o: { optional?: boolean; env?: Record<string, string>; onFail?: string } = {}) => {
    opts.signal?.throwIfAborted();
    const toolCallId = `setup-${project.id.slice(0, 8)}-${Date.now().toString(36)}-${++n}`;
    await emit({ type: 'tool-call', toolCallId, toolName: 'Setup', input: { title, command } });
    const r = await session.run({ command, env: { ...baseEnv, ...o.env }, abortSignal: opts.signal });
    const out = `${r.stdout}${r.stderr}`.trim().slice(-4000);
    await emit({ type: 'tool-result', toolCallId, toolName: 'Setup', output: out || 'done', isError: r.exitCode !== 0 });
    if (r.exitCode !== 0 && !o.optional) {
      if (o.onFail) await Promise.resolve(session.run({ command: o.onFail })).catch(() => {});
      throw new Error(`${title} failed: ${out.slice(-300) || `exit ${r.exitCode}`}`);
    }
    return r;
  };

  await emit({ type: 'status', status: 'provisioning', message: `Setting up ${template.name} · ${label}` });

  // 1. Code
  if (project.repoUrl) {
    await step('Cloning the repository', `test -d .git || git clone --depth 50 ${shq(project.repoUrl)} .`, {
      env: gitAuthEnv(project.repoUrl, opts.githubToken),
    });
  }

  // 2. SDK (pre-baked images already pass the check)
  const has = await session.run({ command: template.check(version), env: baseEnv, abortSignal: opts.signal });
  if (has.exitCode !== 0) {
    if (!template.install) throw new Error(`${template.name} needs ${template.stack}, which this environment does not have`);
    await step(`Installing ${template.stack} ${version}`, template.install(version));
  }
  await step(`Checking the ${template.stack} toolchain`, template.check(version));

  // 3. Starter app (a failed scaffold is wiped so the next attempt starts clean)
  if (!project.repoUrl && template.scaffold) {
    const listing = await session.run({ command: 'ls -A' });
    const empty = listing.stdout.split('\n').filter((f) => f && !['.git', '.agents'].includes(f)).length === 0;
    if (empty) {
      await step(`Creating the ${template.name} starter`, template.scaffold(version), {
        onFail: 'find . -mindepth 1 -maxdepth 1 ! -name .git ! -name .agents -exec rm -rf {} +',
      });
    }
  }

  // 4. Agent notes
  if (!(await session.stat({ path: 'AGENTS.md' }))) {
    await session.writeTextFile({
      path: 'AGENTS.md',
      content: `# Working on this project\n\n- Stack: ${template.name} (${label})\n- ${template.notes(version)}\n- Keep changes small and run the tests before finishing.\n`,
    });
    await emit({ type: 'file-change', path: 'AGENTS.md', change: 'created' });
  }

  // 5. Git baseline in a repository rooted at the workspace (never an enclosing one)
  await step(
    'Saving a starting point in git',
    [
      '[ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ] || git init -q -b main',
      'mkdir -p .git/info && (grep -qs "^.agents/" .git/info/exclude || echo ".agents/" >> .git/info/exclude)',
      'git add -A',
      'git -c user.name=Harnessengine -c user.email=agent@harnessengine.local commit -qm "Project setup" || true',
    ].join(' && '),
    { optional: true },
  );

  await db.update(schema.projects).set({ provisionedAt: new Date() }).where(eq(schema.projects.id, project.id));
  project.provisionedAt = new Date();
}
