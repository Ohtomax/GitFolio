# Profile portraits

Use **Hero → Profile portrait** in the Monochrome / Online CV, Kinetic, or Obsidian editor. Choose **Upload photo** or **Replace**, enter a description for screen readers, and let autosave finish before publishing. Enter a public HTTP(S) image URL to switch to a linked image. **Remove** restores the template’s initials.

Uploads accept still JPG, PNG, and WebP files up to 5 MiB and 25 megapixels. GitFolio applies image orientation, strips metadata, and saves WebP with a longest edge of at most 1,200 pixels.

## Private Supabase Storage

1. Create a private bucket such as `gitfolio-portraits`. Allow `image/webp` and set the bucket upload limit to at least 5 MB. Keep browser roles out of the bucket. GitFolio uses its own sessions and project ownership checks to serve draft images. [Supabase bucket access](https://supabase.com/docs/guides/storage/buckets/fundamentals)
2. Set the three variables below in the root `.env` locally or in the API and deployment worker environment on the host.
3. Apply the Prisma migration with `npm run db:deploy` to the intended GitFolio database. Restart the API and deployment worker with the new environment. Confirm `GET /api/health/features` returns `portraitUploads: true`.

| Variable | Value |
| --- | --- |
| `SUPABASE_STORAGE_URL` | HTTPS origin of your Supabase project, for example `https://your-project.supabase.co` |
| `SUPABASE_STORAGE_SERVICE_ROLE_KEY` | Supabase legacy `service_role` key. Store it on the API and worker only. |
| `SUPABASE_PORTRAIT_BUCKET` | Private bucket name, for example `gitfolio-portraits` |

Leave all three variables empty to run without uploads. The editor still supports external image URLs and initials. API readiness still depends on PostgreSQL and Redis. If you host the frontend behind a reverse proxy, confirm it forwards the cookie and an upload up to 5 MiB on the existing same-origin `/api` route.

## Publishing and retention

Publishing copies the selected portrait captured in the queued editor revision into the generated site. Static and React output use an image path relative to the site, including on a GitHub Pages project site. Republish after replacing or removing a portrait to update the live site. GitHub commit history can retain an earlier public photo.

GitFolio reserves a database row before writing an immutable storage object. An interrupted upload leaves a record for cleanup. A replacement or removal starts a seven-day grace period for the previous photo. Before claiming an object for deletion, the worker checks saved sections and snapshots of deployments that can still run. Completed deployments serve their committed copies. The worker retries incomplete deletions, including objects whose deletion succeeded before the database acknowledgement. Deleting a project leaves its storage keys available for cleanup.

The deployment worker sweeps at startup and every ten minutes while storage and publishing are configured. It retries brief storage outages against the same queued portrait. After a terminal failure, publish again from the saved editor revision.

## Verification

The automated upload-to-publish and cleanup tests use a migrated PostgreSQL fixture database and controlled storage and GitHub responses. Set `GITFOLIO_TEST_PORTRAIT_DATABASE_URL` to a disposable database named `gitfolio_phase1_test_portraits` (or another name starting with `gitfolio_phase1_test_portrait`) to include these cases in `npm test` or `npm run beta:check`.

For a live integration check, use a disposable Supabase bucket, a GitHub OAuth account authorized for publishing, and a disposable GitHub Pages repository. Upload and save a test image, reload the editor, and verify it appears on the published project-site URL while signed out. Replace the image, republish, and confirm the first image path is gone from the current site. Remove the second image, republish, and confirm the initials display and the second path is gone. Check that a signed-out request to the draft preview fails and the Supabase bucket stays private.
