type Env = Record<string, string | undefined>;

export function buildThePersonEnabled(env: Env = process.env) {
  return env.BUILD_THE_PERSON_ENABLED === 'true';
}
