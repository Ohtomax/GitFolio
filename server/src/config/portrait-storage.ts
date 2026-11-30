import type { Environment } from './env.schema.js';

export function getPortraitStorageConfiguration(environment: Environment) {
  const { SUPABASE_STORAGE_URL: origin, SUPABASE_PORTRAIT_BUCKET: bucket,
    SUPABASE_STORAGE_SERVICE_ROLE_KEY: serviceRoleKey } = environment;
  return origin && bucket && serviceRoleKey ? { origin, bucket, serviceRoleKey } : null;
}
