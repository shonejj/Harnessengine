'use client';
import { useRouter } from 'next/navigation';
import { Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function RemoveServer({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <Button
      size="sm"
      variant="ghost"
      className="text-muted-foreground hover:text-destructive"
      onClick={async () => {
        if (!confirm(`Remove ${name}? The agent on that machine will stop receiving work.`)) return;
        await fetch(`/api/servers/${id}`, { method: 'DELETE' });
        router.refresh();
      }}
    >
      <Trash2Icon /> Remove
    </Button>
  );
}
