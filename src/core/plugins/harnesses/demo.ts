/**
 * Offline "demo" harness: no model, no API key. It exercises the *real*
 * pipeline – sandbox acquisition, skill mounting, command execution, file
 * writes, event streaming and persistence – with a scripted agent so the
 * platform can be tried end to end before any credentials are configured.
 */
import type { AgentSkill, HarnessPlugin, RunEvent, SandboxSession } from '@/core/types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function* say(text: string, signal: AbortSignal): AsyncGenerator<RunEvent> {
  for (const chunk of text.match(/.{1,24}(\s|$)|\S+/g) ?? [text]) {
    if (signal.aborted) return;
    yield { type: 'text', text: chunk };
    await sleep(12);
  }
}

let callSeq = 0;
async function* bash(
  sandbox: SandboxSession,
  command: string,
): AsyncGenerator<RunEvent, string> {
  const toolCallId = `demo-${++callSeq}`;
  yield { type: 'tool-call', toolCallId, toolName: 'Bash', input: { command } };
  const res = await sandbox.run({ command });
  const output = (res.stdout + res.stderr).trim();
  yield {
    type: 'tool-result',
    toolCallId,
    toolName: 'Bash',
    output: output || `(exit ${res.exitCode})`,
    isError: res.exitCode !== 0,
  };
  return output;
}

async function* writeFile(
  sandbox: SandboxSession,
  path: string,
  content: string,
): AsyncGenerator<RunEvent> {
  const toolCallId = `demo-${++callSeq}`;
  yield { type: 'tool-call', toolCallId, toolName: 'Write', input: { path, bytes: content.length } };
  await sandbox.writeTextFile({ path, content });
  yield { type: 'tool-result', toolCallId, toolName: 'Write', output: `wrote ${path}` };
  yield { type: 'file-change', path, change: 'created' };
}

function skillFile(skill: AgentSkill) {
  return `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.content}\n`;
}

function planFor(prompt: string, skills: AgentSkill[]): string {
  const has = (n: string) => skills.some((s) => s.name.toLowerCase().includes(n));
  const lines = [`# Plan`, ``, `> ${prompt}`, ``];
  if (has('brainstorm') || has('superpowers') || has('writing-plans'))
    lines.push('- [superpowers] Brainstorm → write plan → execute in small verified steps');
  if (has('karpathy')) lines.push('- [karpathy] Think before coding; state assumptions; keep it simple; verify');
  if (has('ponytail')) lines.push('- [ponytail] Climb the laziness ladder: delete > reuse > config > one line > new code');
  if (has('test-driven') || has('tdd')) lines.push('- [tdd] Red → green → refactor for every behaviour change');
  if (has('taste') || has('frontend-design')) lines.push('- [taste] Pick an art direction first; spacing, type scale, restraint');
  if (has('caveman')) lines.push('- [caveman] Talk short. Keep facts. Drop fluff.');
  lines.push('', '## Steps', '1. Inspect workspace', '2. Scaffold smallest working thing', '3. Verify', '');
  return lines.join('\n');
}

function scaffoldFor(prompt: string): { path: string; content: string } {
  const title = prompt.replace(/[^\w\s-]/g, '').trim().slice(0, 60) || 'Project';
  if (/\b(html|page|landing|site|web|ui)\b/i.test(prompt)) {
    return {
      path: 'index.html',
      content: `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>\n<style>body{font-family:system-ui;margin:0;display:grid;place-items:center;min-height:100vh;background:#0b0d12;color:#e7e9ee}h1{font-weight:600;letter-spacing:-.02em}</style></head>\n<body><main><h1>${title}</h1><p>Scaffolded by the Harnessengine demo harness.</p></main></body>\n</html>\n`,
    };
  }
  return {
    path: 'main.ts',
    content: `// ${title}\nexport function main() {\n  console.log('hello from ${title.replace(/'/g, '')}');\n}\n\nmain();\n`,
  };
}

export const demoHarness: HarnessPlugin = {
  id: 'demo',
  name: 'Demo (offline)',
  vendor: 'Harnessengine',
  description:
    'Scripted agent with no model calls. Runs real commands and file writes in the sandbox so the whole pipeline can be tested without API keys.',
  tagline: 'Try the platform without any API keys. Runs a scripted walkthrough.',
  runtimeLocation: 'simulated',
  credentials: [],
  models: ['scripted'],
  defaultModel: 'scripted',
  capabilities: {
    customTools: false,
    customSkills: true,
    structuredOutput: false,
    toolApproval: false,
    imageInput: false,
  },
  status: () => ({ ready: true }),
  async *run(ctx) {
    const signal = ctx.abortSignal;
    yield { type: 'status', status: 'provisioning', message: 'Acquiring sandbox' };
    const sandbox = await ctx.acquireSandbox({});
    yield { type: 'status', status: 'sandbox-ready', message: sandbox.description };
    yield { type: 'status', status: 'running' };

    yield* say(`Starting on: "${ctx.prompt}". `, signal);
    yield* say(
      ctx.skills.length
        ? `Mounting ${ctx.skills.length} skill${ctx.skills.length > 1 ? 's' : ''} into .agents/skills first.\n\n`
        : 'No skills attached; going in plain.\n\n',
      signal,
    );

    for (const skill of ctx.skills) {
      await sandbox.writeTextFile({
        path: `.agents/skills/${skill.name}/SKILL.md`,
        content: skillFile(skill),
      });
      for (const f of skill.files ?? []) {
        await sandbox.writeTextFile({ path: `.agents/skills/${skill.name}/${f.path}`, content: f.content });
      }
      yield { type: 'skill', name: skill.name, action: 'mounted' };
    }

    yield { type: 'reasoning', text: 'Inspect the workspace before touching anything.' };
    yield* bash(sandbox, 'pwd && uname -sm && ls -A');

    yield* say('Writing a plan shaped by the active skills.\n\n', signal);
    yield* writeFile(sandbox, 'PLAN.md', planFor(ctx.prompt, ctx.skills));

    // Respect a template's starter app; only scaffold into an empty workspace.
    const starter = (await sandbox.run({ command: 'ls -A | grep -vxE "PLAN.md|AGENTS.md|.git|.agents" | head -1' })).stdout.trim();
    const file = scaffoldFor(ctx.prompt);
    if (!starter) {
      yield* say(`Scaffolding the smallest thing that works: \`${file.path}\`.\n\n`, signal);
      yield* writeFile(sandbox, file.path, file.content);
    } else {
      yield* say('The workspace already has a starter app; reading the stack notes.\n\n', signal);
      yield* bash(sandbox, 'cat AGENTS.md 2>/dev/null; git log --oneline -3 2>/dev/null');
    }

    yield* bash(sandbox, 'git status --short 2>/dev/null; find . -type f -not -path "*/node_modules/*" -not -path "./.git/*" -not -path "./.venv/*" -not -path "*/obj/*" -not -path "*/bin/*" | sort | head -40');

    yield* say(
      `Done. Workspace has PLAN.md${starter ? '' : ` and ${file.path}`}` +
        (ctx.skills.length ? `, plus ${ctx.skills.map((s) => s.name).join(', ')} under .agents/skills.` : '.') +
        '\n\nSwitch this project to Claude Code, Codex or Copilot to run a real agent in the same sandbox.',
      signal,
    );
    yield { type: 'usage', inputTokens: 0, outputTokens: 0, costUsd: 0 };
    yield { type: 'finish', reason: 'stop' };
  },
};
