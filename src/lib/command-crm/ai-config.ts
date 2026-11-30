export type CommandAIConfig = { key: string; model: string };
export function parseCommandAIConfig(env: Record<string, string | undefined>): CommandAIConfig | null {
  const key = env.UPLINE_COMMAND_AI_API_KEY?.trim();
  const model = env.UPLINE_COMMAND_AI_MODEL?.trim();
  // This boundary is Preview-only. A generic OPENAI_API_KEY is deliberately
  // neither consulted nor accepted as a fallback.
  if (env.VERCEL_ENV !== 'preview' || env.UPLINE_COMMAND_AI_ENABLED !== 'true' || !key || !model || !/^[a-zA-Z0-9._-]{1,80}$/.test(model)) return null;
  return { key, model };
}
