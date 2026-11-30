# Profile portrait storage

Create a private Supabase Storage bucket named gitfolio-portraits. Set its upload limit to 5 MB or higher and allow image/webp. Keep public access off and grant no browser roles access to the bucket. GitFolio checks its own sessions and project ownership before serving draft images.

Set these variables in the root .env for local development or in the API and deployment worker settings for hosting.

| Variable | Value |
| --- | --- |
| SUPABASE_STORAGE_URL | HTTPS origin of your Supabase project |
| SUPABASE_STORAGE_SERVICE_ROLE_KEY | Supabase legacy service_role key, kept on the server |
| SUPABASE_PORTRAIT_BUCKET | Private bucket name, such as gitfolio-portraits |

Leave all three variables empty to run without uploads. GET /api/health/features reports whether upload storage is configured. API readiness still depends on PostgreSQL and Redis.
