import type { Dispatch, SetStateAction } from 'react';
import type { CommandWorkspace } from '@/lib/command-crm/types';
import type { CommandMutation } from '@/lib/command-crm/repository';

export type CommandViewProps = {
  workspace: CommandWorkspace;
  setWorkspace: Dispatch<SetStateAction<CommandWorkspace>>;
  demoEnabled: boolean;
  isOwner: boolean;
  displayName: string;
  liveData: boolean;
  mutate: (mutation: CommandMutation) => Promise<void>;
  blandWebhookConfigured?: boolean;
  blandDialingConfigured?: boolean;
};
