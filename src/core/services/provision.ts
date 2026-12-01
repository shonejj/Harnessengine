/**
 * Provisioning: turn a fresh environment into a ready-to-code workspace.
 *
 *   1. clone the project's repository (if any)
 *   2. make sure the template's SDK is installed (pre-baked images skip this)
 *   3. scaffold the starter app into an empty workspace
 *   4. write AGENTS.md with build/run/test notes for every agent
 *   5. commit a git baseline so the file manager can show the agent's changes
 *
 * Every step is streamed to the conversation as a "Setup" tool call, and works
 * the same on every provider because it only uses `session.run` + file ops.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import type { RunEvent, SandboxSession, TemplatePlugin } from '@/core/types';

type Project = typeof schema.projects.$inferSelect;

export async function projectTemplate(project: Pick<Project, 'templateId' | 'templateVersion'>) {
  const engine = await getEngine();
  const template = engine.templates.find(project.templateId) ?? engine.templates.get('blank');
  const version = project.templateVersion ?? template.versions.find((v) => v.default)?.id ?? template.versions[0].id;
  return { template, version, label: template.versions.find((v) => v.id === version)?.label ?? version };
}

export function agentNotes(template: TemplatePlugin, version: string) {
  return `This project uses ${template.name}. ${template.notes(version)} See AGENTS.md.`;
}

export async function provisionWorkspace(
  session: SandboxSession,
  project: Project,
  emit: (e: RunEvent) => Promise<void>,
  secrets: { githubToken?: string } = {},
) {
  if (project.provisionedAt) return;
  const { template, version, label } = await projectTemplate(project);
  const env = template.env?.(version);
  let n = 0;

  const step = async (title: string, command: string, opts: { optional?: boolean; mask?: string } = {}) => {
    const toolCallId = `setup-${project.id.slice(0, 8)}-${++n}`;
    const shown = opts.mask ? command.replaceAll(opts.mask, '***') : command;
    await emit({ type: 'tool-call', toolCallId, toolName: 'Setup', input: { title, command: shown } });
    const r = await session.run({ command, env });
    let out = `${r.stdout}${r.stderr}`.trim().slice(-4000);
    if (opts.mask) out = out.replaceAll(opts.mask, '***');
    await emit({ type: 'tool-result', toolCallId, toolName: 'Setup', output: out || 'done', isError: r.exitCode !== 0 });
    if (r.exitCode !== 0 && !opts.optional) throw new Error(`${title} failed: ${out.slice(-300) || `exit ${r.exitCode}`}`);
    return r;
  };

  await emit({ type: 'status', status: 'provisioning', message: `Setting up ${template.name} · ${label}` });

  // 1. Code
  if (project.repoUrl) {
    const token = secrets.githubToken;
    const url =
      token && project.repoUrl.startsWith('https://github.com/')
        ? project.repoUrl.replace('https://', `https://x-access-token:${token}@`)
        : project.repoUrl;
    await step('Cloning the repository', `test -d .git || git clone --depth 50 ${JSON.stringify(url)} .`, { mask: token });
  }

  // 2. SDK (pre-baked images already pass the check)
  const has = await session.run({ command: template.check(version), env });
  if (has.exitCode !== 0) {
    if (!template.install) throw new Error(`${template.name} needs ${template.stack}, which this environment does not have`);
    await step(`Installing ${template.stack} ${version}`, template.install(version));
  }
  await step(`Checking the ${template.stack} toolchain`, template.check(version));

  // 3. Starter app
  if (!project.repoUrl && template.scaffold) {
    const listing = await session.run({ command: 'ls -A' });
    const empty = listing.stdout.split('\n').filter((f) => f && !['.git', '.agents'].includes(f)).length === 0;
    if (empty) await step(`Creating the ${template.name} starter`, template.scaffold(version));
  }

  // 4. Agent notes
  if (!(await session.stat({ path: 'AGENTS.md' }))) {
    await session.writeTextFile({
      path: 'AGENTS.md',
      content: `# Working on this project\n\n- Stack: ${template.name} (${label})\n- ${template.notes(version)}\n- Keep changes small and run the tests before finishing.\n`,
    });
    await emit({ type: 'file-change', path: 'AGENTS.md', change: 'created' });
  }

  // 5. Git baseline (agent skill mounts stay out of history)
  await step(
    'Saving a starting point in git',
    [
      // Only ever commit to a repository rooted at the workspace itself.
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
