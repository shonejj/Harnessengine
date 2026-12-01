'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckIcon, Loader2Icon, LockIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type FormField = {
  name: string;
  label: string;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
  help?: string;
  value?: string;
  isSet?: boolean;
  hint?: string;
};

/** Generic settings form: secret fields are write-only and show a masked hint. */
export function ConfigForm({
  fields,
  onSave,
  submitLabel = 'Save',
  columns = 2,
}: {
  fields: FormField[];
  onSave: (values: Record<string, string>) => Promise<string | void>;
  submitLabel?: string;
  columns?: 1 | 2;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(fields.filter((f) => !f.secret).map((f) => [f.name, f.value ?? ''])));
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('saving');
    setError(null);
    const err = await onSave(values);
    if (err) {
      setError(err);
      setState('idle');
      return;
    }
    setState('saved');
    setValues((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !fields.find((f) => f.name === k)?.secret)));
    router.refresh();
    setTimeout(() => setState('idle'), 1800);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className={columns === 2 ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'}>
        {fields.map((f) => (
          <div key={f.name} className="grid content-start gap-1.5">
            <Label htmlFor={f.name} className="flex items-center gap-1.5">
              {f.secret && <LockIcon className="size-3 text-muted-foreground" />}
              {f.label}
              {f.optional && <span className="font-normal text-muted-foreground">(optional)</span>}
            </Label>
            <Input
              id={f.name}
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              value={values[f.name] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              placeholder={f.secret && f.isSet ? `Saved ${f.hint ?? '••••'} – type to replace` : f.placeholder}
            />
            {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
          </div>
        ))}
      </div>
      {error && <div className="rounded-md bg-danger-soft px-3 py-2 text-sm text-destructive">{error}</div>}
      <div>
        <Button type="submit" disabled={state === 'saving'}>
          {state === 'saving' ? <Loader2Icon className="animate-spin" /> : state === 'saved' ? <CheckIcon /> : null}
          {state === 'saved' ? 'Saved' : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export async function postSettings(body: Record<string, unknown>): Promise<string | void> {
  const res = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) return (await res.json()).error ?? 'Could not save';
}
