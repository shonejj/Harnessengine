'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BlocksIcon,
  CloudIcon,
  FolderKanbanIcon,
  PlugIcon,
  ServerIcon,
  SettingsIcon,
  SparklesIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Projects', icon: FolderKanbanIcon, match: (p: string) => p === '/' || p.startsWith('/projects') },
  { href: '/environments', label: 'Environments', icon: CloudIcon },
  { href: '/servers', label: 'Your servers', icon: ServerIcon },
  { href: '/connectors', label: 'Connectors', icon: PlugIcon },
  { href: '/skills', label: 'Skills', icon: SparklesIcon },
  { href: '/agents', label: 'Agents', icon: BlocksIcon },
  { href: '/settings', label: 'Settings', icon: SettingsIcon },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <div className="hidden w-64 shrink-0 border-r bg-sidebar md:block">
    <aside className="sticky top-0 flex h-screen flex-col">
      <Link href="/" className="flex h-16 items-center gap-3 border-b px-5">
        <span className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground shadow-sm">
          H
        </span>
        <span className="leading-tight">
          <span className="block text-[15px] font-semibold tracking-tight">Harnessengine</span>
          <span className="block text-xs text-muted-foreground">AI agent workspace</span>
        </span>
      </Link>
      <nav className="flex flex-1 flex-col gap-0.5 p-3">
        {NAV.map((n) => {
          const active = n.match ? n.match(path) : path.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <n.icon className={cn('size-4', active ? 'text-primary' : '')} />
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="m-3 rounded-lg border bg-brand-50 p-4">
        <div className="text-sm font-semibold text-brand-900">Bring your own server</div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Run agents on your VPS or staging box and manage them from here.
        </p>
        <Link href="/servers" className="mt-2 inline-block text-xs font-semibold text-primary hover:underline">
          Add a server →
        </Link>
      </div>
    </aside>
    </div>
  );
}
