import type { Dispatch, SetStateAction } from 'react';
import type { DemoWorkspace } from '@/lib/demo-crm-data';
import type { CommandMutation } from '@/lib/command-crm/repository';

export type CommandViewProps = {
  workspace: DemoWorkspace;
  setWorkspace: Dispatch<SetStateAction<DemoWorkspace>>;
  demoEnabled: boolean;
  isOwner: boolean;
  displayName: string;
  liveData: boolean;
  mutate: (mutation: CommandMutation) => Promise<void>;
};
