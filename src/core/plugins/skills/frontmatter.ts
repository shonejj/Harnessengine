/** Minimal SKILL.md frontmatter parser (name, description, plus scalars). */
export function parseSkillMarkdown(markdown: string): {
  meta: Record<string, string>;
  body: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: markdown };
  const [, head, body] = match;
  const meta: Record<string, string> = {};
  const lines = head.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    let [, key, value] = m;
    if (/^[>|][-+]?$/.test(value)) {
      // folded / literal block scalar
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) parts.push(lines[++i].trim());
      value = parts.join(value.startsWith('>') ? ' ' : '\n');
    }
    meta[key] = value.replace(/^["']|["']$/g, '').trim();
  }
  return { meta, body: body.trim() };
}
