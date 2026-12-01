'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/', label: 'Projects', icon: '▦' },
  { href: '/skills', label: 'Skill Finder', icon: '✦' },
  { href: '/registry', label: 'Harnesses & Sandboxes', icon: '⧉' },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-panel/60 px-3 py-4 md:flex">
      <Link href="/" className="mb-6 flex items-center gap-2.5 px-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-accent to-accent-2 text-sm font-bold text-bg">
          H
        </span>
        <span className="leading-tight">
          <span className="block text-sm font-semibold">Harnessengine</span>
          <span className="block text-[11px] text-mute">agents · skills · microVMs</span>
        </span>
      </Link>
      <nav className="flex flex-col gap-0.5">
        {NAV.map((n) => {
          const active = n.href === '/' ? path === '/' || path.startsWith('/projects') : path.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition ${
                active ? 'bg-panel-2 text-fg' : 'text-dim hover:bg-panel-2/60 hover:text-fg'
              }`}
            >
              <span className="w-4 text-center text-mute">{n.icon}</span>
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto rounded-lg border border-line p-3 text-[11px] leading-relaxed text-mute">
        Powered by the <span className="text-dim">AI SDK HarnessAgent</span>. Each project runs in its own sandbox.
      </div>
    </aside>
  );
}
