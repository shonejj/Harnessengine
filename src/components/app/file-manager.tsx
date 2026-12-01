'use client';
/**
 * Working-tree file manager: shows only the project's working tree (git
 * tracked + untracked-not-ignored files, or all files outside .git /
 * node_modules), with change badges, preview, download, upload and delete.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloadIcon, FileIcon, GitBranchIcon, RefreshCwIcon, SearchIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import type { BundledLanguage } from 'shiki';
import { FileTree, FileTreeFile, FileTreeFolder } from '@/components/ai-elements/file-tree';
import { CodeBlock, CodeBlockCopyButton } from '@/components/ai-elements/code-block';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, Pill } from '@/components/app/common';
import { cn } from '@/lib/utils';

type Entry = { path: string; status: 'added' | 'modified' | 'deleted' | null };
type Listing = { live: boolean; root?: string; git?: boolean; branch?: string | null; files: Entry[] };
type Node = { name: string; path: string; children?: Map<string, Node>; entry?: Entry };

const LANG: Record<string, BundledLanguage> = {
  ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'jsx', mjs: 'javascript', json: 'json', md: 'markdown', html: 'html',
  css: 'css', py: 'python', go: 'go', rs: 'rust', sh: 'bash', yml: 'yaml', yaml: 'yaml', toml: 'toml', sql: 'sql', java: 'java',
  rb: 'ruby', php: 'php', swift: 'swift', kt: 'kotlin', c: 'c', cpp: 'cpp', h: 'c', vue: 'vue', svelte: 'svelte', dockerfile: 'docker',
};
const langOf = (p: string): BundledLanguage => LANG[p.split('.').pop()?.toLowerCase() ?? ''] ?? LANG[p.split('/').pop()?.toLowerCase() ?? ''] ?? ('text' as BundledLanguage);

function buildTree(entries: Entry[]): Node {
  const root: Node = { name: '', path: '', children: new Map() };
  for (const e of entries) {
    const parts = e.path.split('/');
    let cur = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (i === parts.length - 1) cur.children!.set(part, { name: part, path, entry: e });
      else {
        if (!cur.children!.has(part)) cur.children!.set(part, { name: part, path, children: new Map() });
        cur = cur.children!.get(part)!;
      }
    });
  }
  return root;
}

const BADGE = { added: ['A', 'text-success'], modified: ['M', 'text-warning'], deleted: ['D', 'text-destructive'] } as const;

function renderNodes(node: Node): React.ReactNode[] {
  const kids = [...(node.children?.values() ?? [])].sort((a, b) => (!!b.children === !!a.children ? a.name.localeCompare(b.name) : b.children ? 1 : -1));
  return kids.map((k) =>
    k.children ? (
      <FileTreeFolder key={k.path} path={k.path} name={k.name}>
        {renderNodes(k)}
      </FileTreeFolder>
    ) : (
      <FileTreeFile key={k.path} path={k.path} name={k.name}>
        <FileIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{k.name}</span>
        {k.entry?.status && <span className={cn('ml-auto pl-2 text-[10px] font-bold', BADGE[k.entry.status][1])}>{BADGE[k.entry.status][0]}</span>}
      </FileTreeFile>
    ),
  );
}

export function FileManager({ projectId, refreshKey }: { projectId: string; refreshKey?: number }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [selected, setSelected] = useState<string | undefined>();
  const [preview, setPreview] = useState<{ path: string; content: string | null; binary: boolean; size: number } | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const upload = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setBusy(true);
    const res = await fetch(`/api/projects/${projectId}/files`);
    if (res.ok) setListing(await res.json());
    setBusy(false);
  }, [projectId]);
  useEffect(() => void load(), [load, refreshKey]);

  const open = useCallback(
    async (path: string) => {
      setSelected(path);
      const res = await fetch(`/api/projects/${projectId}/files?path=${encodeURIComponent(path)}`);
      if (res.ok) setPreview(await res.json());
    },
    [projectId],
  );

  const filtered = useMemo(() => (listing?.files ?? []).filter((f) => !q || f.path.toLowerCase().includes(q.toLowerCase())), [listing, q]);
  const tree = useMemo(() => buildTree(filtered), [filtered]);
  const expanded = useMemo(() => {
    const s = new Set<string>();
    for (const f of filtered.slice(0, 200)) {
      const parts = f.path.split('/');
      for (let i = 1; i < parts.length; i++) s.add(parts.slice(0, i).join('/'));
    }
    return s;
  }, [filtered]);
  const changed = (listing?.files ?? []).filter((f) => f.status).length;

  async function onUpload(files: FileList | null) {
    if (!files?.length) return;
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append('file', f);
    const dir = selected?.includes('/') ? selected.slice(0, selected.lastIndexOf('/')) : '';
    fd.append('dir', dir);
    await fetch(`/api/projects/${projectId}/files`, { method: 'POST', body: fd });
    await load();
  }

  async function remove(path: string) {
    if (!confirm(`Delete ${path}?`)) return;
    await fetch(`/api/projects/${projectId}/files?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
    setPreview(null);
    setSelected(undefined);
    await load();
  }

  if (listing && !listing.live) {
    return (
      <EmptyState icon={<FileIcon className="size-5" />} title="No environment yet">
        Files appear here once the agent starts working on this project.
      </EmptyState>
    );
  }

  return (
    <div className="grid h-full min-h-0 gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col rounded-xl border bg-card shadow-xs">
        <div className="flex items-center gap-2 border-b p-3">
          {listing?.git ? (
            <Pill tone="blue">
              <GitBranchIcon className="size-3" /> {listing.branch}
            </Pill>
          ) : (
            <Pill>Working tree</Pill>
          )}
          {changed > 0 && <Pill tone="amber">{changed} changed</Pill>}
          <div className="ml-auto flex gap-1">
            <Button size="icon" variant="ghost" className="size-8" title="Upload files" onClick={() => upload.current?.click()}>
              <UploadIcon />
            </Button>
            <Button size="icon" variant="ghost" className="size-8" title="Refresh" onClick={load}>
              <RefreshCwIcon className={cn(busy && 'animate-spin')} />
            </Button>
          </div>
          <input ref={upload} type="file" multiple hidden onChange={(e) => onUpload(e.target.files)} />
        </div>
        <div className="relative border-b p-3">
          <SearchIcon className="absolute top-1/2 left-5.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter files" className="pl-8" />
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-auto p-1">
          {filtered.length ? (
            <FileTree key={q} defaultExpanded={expanded} selectedPath={selected} onSelect={open} className="border-0 bg-transparent">
              {renderNodes(tree)}
            </FileTree>
          ) : (
            <div className="p-6 text-center text-sm text-muted-foreground">{listing ? 'No files' : 'Loading…'}</div>
          )}
        </div>
        <div className="border-t px-3 py-2 text-xs text-muted-foreground">
          {listing?.files.length ?? 0} files · {listing?.git ? 'git working tree' : 'workspace'}
        </div>
      </div>

      <div className="flex min-h-0 flex-col rounded-xl border bg-card shadow-xs">
        {preview ? (
          <>
            <div className="flex items-center gap-2 border-b px-4 py-2.5">
              <FileIcon className="size-4 text-muted-foreground" />
              <span className="truncate font-mono text-sm">{preview.path}</span>
              <span className="text-xs text-muted-foreground">{(preview.size / 1024).toFixed(1)} KB</span>
              <div className="ml-auto flex gap-1">
                <Button size="sm" variant="outline" asChild>
                  <a href={`/api/projects/${projectId}/files?path=${encodeURIComponent(preview.path)}&download=1`}>
                    <DownloadIcon /> Download
                  </a>
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => remove(preview.path)}>
                  <Trash2Icon />
                </Button>
              </div>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-auto">
              {preview.binary ? (
                <div className="p-10 text-center text-sm text-muted-foreground">Binary file – use Download to open it.</div>
              ) : (
                <CodeBlock code={preview.content ?? ''} language={langOf(preview.path)} showLineNumbers className="rounded-none border-0">
                  <CodeBlockCopyButton />
                </CodeBlock>
              )}
            </div>
          </>
        ) : (
          <div className="grid flex-1 place-items-center p-10 text-sm text-muted-foreground">Select a file to preview it.</div>
        )}
      </div>
    </div>
  );
}
