'use client';
import { useState } from 'react';
import { CheckIcon, CopyIcon, Loader2Icon, ShieldCheckIcon, TerminalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function AddServer() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ command: string; expiresInHours: number } | null>(null);
  const [copied, setCopied] = useState(false);

  async function generate() {
    setBusy(true);
    const res = await fetch('/api/servers/tokens', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    setResult(await res.json());
    setBusy(false);
  }

  return (
    <div className="rounded-xl border bg-card p-6 shadow-xs">
      <div className="flex items-center gap-2 font-semibold">
        <TerminalIcon className="size-4 text-primary" /> Add a server
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Works on any Linux VPS, cloud VM or staging box. The agent only makes outbound HTTPS calls to this dashboard – no open ports, no VPN.
      </p>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <div className="grid min-w-64 flex-1 gap-1.5">
          <Label htmlFor="srv">Server name</Label>
          <Input id="srv" value={name} onChange={(e) => setName(e.target.value)} placeholder="staging-eu-1" />
        </div>
        <Button onClick={generate} disabled={busy}>
          {busy && <Loader2Icon className="animate-spin" />} Generate install command
        </Button>
      </div>
      {result && (
        <div className="mt-5 grid gap-3">
          <div className="text-sm font-medium">Run this on your server:</div>
          <div className="flex items-start gap-2 rounded-lg bg-brand-900 p-4 font-mono text-[13px] leading-relaxed text-blue-50">
            <span className="flex-1 break-all">{result.command}</span>
            <button
              className="shrink-0 rounded p-1 text-blue-200 hover:bg-white/10"
              onClick={() => {
                navigator.clipboard.writeText(result.command);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
            </button>
          </div>
          <ul className="grid gap-1.5 text-sm text-muted-foreground">
            <li className="flex gap-2"><ShieldCheckIcon className="mt-0.5 size-4 text-success" /> One-time token, valid for {result.expiresInHours} hours.</li>
            <li className="flex gap-2"><ShieldCheckIcon className="mt-0.5 size-4 text-success" /> Installs Node.js if needed, the agent under /opt/harnessengine-agent and a systemd service.</li>
            <li className="flex gap-2"><ShieldCheckIcon className="mt-0.5 size-4 text-success" /> Add <code className="rounded bg-muted px-1">--with-clis</code> to also install Claude Code, Codex, Copilot and OpenCode.</li>
          </ul>
        </div>
      )}
    </div>
  );
}
