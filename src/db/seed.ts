/** Installs the curated skill catalog (fetched live from GitHub) into Postgres. */
import { curatedSource } from '../core/skills/sources/curated';
import { db, schema } from './index';

async function main() {
  const listings = await curatedSource.search('');
  for (const l of listings) {
    try {
      const skill = await curatedSource.resolve(l);
      const values = {
        name: skill.name,
        description: skill.description,
        content: skill.content,
        files: [],
        sourceId: l.sourceId,
        ref: l.ref,
        repo: l.repo ?? null,
        url: (skill as { sourceUrl?: string }).sourceUrl ?? l.url ?? null,
        tags: l.tags,
      };
      await db.insert(schema.skills).values(values).onConflictDoUpdate({ target: schema.skills.name, set: values });
      console.log(`✓ ${skill.name.padEnd(32)} ${l.repo}  (${(skill.content.length / 1024).toFixed(1)} KB)`);
    } catch (e) {
      console.warn(`✗ ${l.name}: ${(e as Error).message}`);
    }
  }
  process.exit(0);
}

main();
