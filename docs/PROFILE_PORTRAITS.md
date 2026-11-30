# Profile portrait storage

Create a private Supabase Storage bucket named gitfolio-portraits. Set its upload limit to 5 MB or higher and allow image/webp. Keep public access off and grant no browser roles access to the bucket. GitFolio checks its own sessions and project ownership before serving draft images.

Set these variables in the root .env for local development or in the API and deployment worker settings for hosting.

| Variable | Value |
| --- | --- |
| SUPABASE_STORAGE_URL | HTTPS origin of your Supabase project |
| SUPABASE_STORAGE_SERVICE_ROLE_KEY | Supabase legacy service_role key, kept on the server |
| SUPABASE_PORTRAIT_BUCKET | Private bucket name, such as gitfolio-portraits |

Leave all three variables empty to run without uploads. GET /api/health/features reports whether upload storage is configured. API readiness still depends on PostgreSQL and Redis.

## Retention and recovery

GitFolio reserves a database row before writing an immutable object. An interrupted upload leaves a record for cleanup. A replacement or removal starts a seven-day grace period for the previous photo. The worker checks saved sections and snapshots of deployments that can still run before claiming a photo for deletion. Completed deployments serve their own committed copies. The worker retries incomplete object deletions, and a deleted project leaves its storage keys available for cleanup.

The deployment worker sweeps at startup and every ten minutes while storage and publishing are configured. A brief storage outage during generation delays the existing deployment so it can retry the same photo. After a terminal failure, publish again from the saved editor revision.
