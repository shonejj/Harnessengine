import Link from 'next/link';
import { cn } from '@/lib/utils';

export function LinkTabs({ current, tabs }: { current: string; tabs: Array<{ id: string; label: string }> }) {
  return (
    <div className="mb-6 flex gap-1 border-b">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={`?tab=${t.id}`}
          className={cn(
            '-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition',
            current === t.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
