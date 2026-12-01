'use client';
import { ConfigForm, postSettings, type FormField } from '@/components/app/config-form';

export function AgentAccountForm({ harnessId, fields }: { harnessId: string; fields: FormField[] }) {
  return <ConfigForm fields={fields} submitLabel="Save credentials" onSave={(values) => postSettings({ action: 'agent.save', harnessId, values })} />;
}

export function GeneralForm({ publicUrl, workspaceName }: { publicUrl: string; workspaceName: string }) {
  return (
    <ConfigForm
      columns={1}
      fields={[
        { name: 'workspaceName', label: 'Workspace name', value: workspaceName, placeholder: 'Acme Engineering' },
        {
          name: 'publicUrl',
          label: 'Public URL of this dashboard',
          value: publicUrl,
          placeholder: 'https://harness.acme.com',
          help: 'Used in server install commands and by cloud VMs to connect back. Leave empty to use the address in your browser.',
        },
      ]}
      onSave={(values) => postSettings({ action: 'general', ...values })}
    />
  );
}
