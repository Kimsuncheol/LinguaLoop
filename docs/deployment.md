# Firebase Hosting deployment

## Topology

Firebase Hosting serves the Vue PWA from `frontend/dist`. Requests matching `/api` or `/api/**` go to the Cloud Run service `lingualoop-api` in `asia-east1`; all other routes fall back to `index.html`. API rewrites precede SPA fallback. The service keeps the original `/api` path. Hosting pins the backend revision with `pinTag` for coordinated rollbacks.

Flask uses the `__session` cookie because Firebase Hosting strips other incoming cookies from requests to Cloud Run. API responses set `Cache-Control: no-store`. Static hashed assets are immutable; HTML and the service worker revalidate.

Cloud Run requires a billing-enabled Firebase project (Blaze). The frontend and backend must be in the same project. The selected Firebase project is `lingualoop-kr-2026` (display name: LinguaLoop), recorded in `.firebaserc`. Use Node 22.12+ (`nvm use` in `frontend/` if available), Firebase CLI, and gcloud CLI.

## Selected project

- Firebase project: `lingualoop-kr-2026` (LinguaLoop).
- Public origin: `https://lingualoop-kr-2026.web.app`.
- Cloud Run and Firestore region: `asia-east1`.
- Runtime account: `lingualoop-api@lingualoop-kr-2026.iam.gserviceaccount.com`.
- Session signing key: Secret Manager `lingualoop-session-key`, version 1.
- Backend revision: `lingualoop-api-00001-2kl`.
- Hosting and Firestore rules deployed successfully.
- Public smoke checks passed: landing page, SPA fallback, API health, anonymous session, manifest, service worker, logout CSRF, and secure `__session` cookie deletion.
- Kakao, Notion, and Drive credentials still need configuration. Kakao login currently returns `503 kakao_not_configured`.

## Project preparation

Use an explicit project ID on every deployment command. Do not use the machine's unrelated gcloud default project.

1. Select/create the intended Firebase project and enable billing.
2. Enable Cloud Run, Cloud Build, Artifact Registry, Firestore, and Secret Manager APIs.
3. Create Firestore in the intended location if it does not already exist.
4. Create a dedicated Cloud Run runtime service account with `roles/datastore.user`. Cloud Run's attached identity supplies Firebase Application Default Credentials; do not upload a Firebase service account key.
5. Store a strong Flask signing key in Secret Manager as `lingualoop-session-key`. Grant the runtime service account Secret Accessor on that secret. Store Kakao credentials in separate secrets (`lingualoop-kakao-key` and `lingualoop-kakao-secret`) and grant the same scoped access when ready.

## Runtime configuration

Create the gitignored `backend/deploy.env.yaml`, replacing `YOUR_PROJECT_ID`:

```yaml
APP_ENV: production
FIREBASE_PROJECT_ID: YOUR_PROJECT_ID
FRONTEND_URL: https://YOUR_PROJECT_ID.web.app
KAKAO_REDIRECT_URI: https://YOUR_PROJECT_ID.web.app/api/auth/kakao/callback
NOTION_VERSION: '2025-09-03'
```

Register that exact callback URI in Kakao Developers. For a custom domain or non-default Hosting site, use its origin for both URLs. The initial backend can serve health/session endpoints with only the signing secret; Kakao login returns 503 until Kakao credentials are configured.

To enable Google sign-in, configure the audience and branding in [Google Auth Platform](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) and create a **Web application** OAuth client. Register `https://lingualoop-kr-2026.web.app/api/auth/google/callback` as the exact production redirect URI. For local development, register `http://localhost:5173/api/auth/google/callback` on a separate development client.

Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_REDIRECT_URI` on Cloud Run using `--update-env-vars`. Store the client secret in Secret Manager, grant the runtime account access to it, and set `GOOGLE_OAUTH_CLIENT_SECRET` using `--update-secrets`. Deploy the backend before Hosting so the rewrite pins the revision with the new configuration. The sign-in page shows Google after all three settings are present. Google and Kakao identities currently have separate user records.

Set `NOTION_TOKEN` through Secret Manager when enabling Notion. Drive's current adapter expects a separate credential file: mount its secret at a file path and set `GOOGLE_DRIVE_CREDENTIALS` to that path. No integration credentials belong in the image or frontend build.

## Deploy backend, then frontend

From the repository root, after provisioning the runtime account and session secret:

```sh
CLOUDSDK_METRICS_ENVIRONMENT=datacloud.codex gcloud run deploy lingualoop-api \
  --project YOUR_PROJECT_ID \
  --region asia-east1 \
  --source backend \
  --service-account lingualoop-api@YOUR_PROJECT_ID.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 0 \
  --max-instances 3 \
  --env-vars-file backend/deploy.env.yaml \
  --set-secrets SECRET_KEY=lingualoop-session-key:1
```

Use the actual immutable secret version number. When enabling Kakao, include its configured secret versions in the same `--set-secrets` mapping. Cloud Run is publicly invocable to support Hosting rewrites; Flask must enforce all application authentication/authorization. The build service account needs `roles/run.builder` on the project. This project uses the default build account `477056818023-compute@developer.gserviceaccount.com`; the runtime identity remains the separate `lingualoop-api` account.

```sh
npm --prefix frontend ci
firebase deploy --only hosting --project YOUR_PROJECT_ID
```

The Hosting predeploy hook runs the frontend build. Run Firebase CLI under Node 22.12+ as well. Deploy Firestore rules separately after reviewing impact on the target database:

```sh
firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
```

## Verification

- Visit `https://YOUR_PROJECT_ID.web.app` and a nested SPA path.
- `/api/health` must return JSON with `status: ok`, not the SPA HTML.
- `/api/auth/me` must return 401 before signing in.
- After configuring Kakao, verify login sets the secure HttpOnly `__session` cookie, writes the account in the configured database, and returns to the Hosting origin.
- Verify logout clears the session.
- Check the production manifest, service worker, and installation on a supported device. Auth and APIs require a network.

References: [Hosting with Cloud Run](https://firebase.google.com/docs/hosting/cloud-run), [Hosting session-cookie behavior](https://firebase.google.com/docs/hosting/manage-cache#using_cookies).

## Shared scraper connections

The lesson library uses these server-only origins:

```text
ENGLISH_SCRAPER_API_URL=https://english-scrapper.onrender.com
JAPANESE_SCRAPER_API_URL=https://japanese-scraper.onrender.com
CHINESE_SCRAPER_API_URL=https://chinese-scrapper-6qssyur7la-du.a.run.app
```

Keep existing runtime configuration and Secret Manager references when updating
an existing service. Add these with `--update-env-vars`, rather than replacing
all environment variables or secrets. Optional provider Bearer credentials use
`ENGLISH_SCRAPER_API_TOKEN`, `JAPANESE_SCRAPER_API_TOKEN`, and `CHINESE_SCRAPER_API_TOKEN` through Secret Manager;
the documented public read-only APIs currently require neither. Never use
scraper ingestion/trigger tokens for read-only requests.

After deploying Cloud Run, deploy Hosting and verify both list and detail routes
reject signed-out access, health remains OK, and the new release manifest is
served. Authenticated provider/UI checks require a valid Kakao session. Cold
external services may need a retry; their availability is independent of Flask
health. No scraping or provider database writes occur in LinguaLoop.

## PostgreSQL

Use PostgreSQL 16 on Cloud SQL in `asia-east1` in `lingualoop-kr-2026`.
Attach the Cloud SQL instance to Cloud Run and grant the runtime account
`roles/cloudsql.client`. Store the connection string in Secret Manager and
reference it as `DATABASE_URL`. For a Unix socket, use a libpq connection
string such as `dbname=lingualoop user=lingualoop password=PASSWORD host=/cloudsql/PROJECT:REGION:INSTANCE`.

Before sending traffic to a PostgreSQL-enabled revision, run
`flask --app app:create_app init-postgres --import-firestore` in an environment
with access to both databases. A Cloud Run job can use the backend image,
Cloud SQL attachment, Secret Manager settings, and runtime service account.
Set `FIREBASE_PROJECT_ID=lingualoop-kr-2026` for the import. Schema setup and
profile imports can be retried. The import preserves newer SQL login records.
Rerun the import after switching Hosting to capture profiles written during
the cutover. Keep Firestore data available during verification.

Verify the public site and API after deployment, then sign in with each
configured OAuth provider and verify that PostgreSQL records the login.

### Import lesson expressions

Apply the updated schema with `flask --app app:create_app init-postgres`,
then run `flask --app app:create_app import-lessons` using the same PostgreSQL
connection and feed configuration as the API. The Cloud Run import job can
repeat both steps. To retry one feed locally, pass `--language en`, `--language ja`,
or `--language zh` to `import-lessons`. A completed page stays committed if a
later page fails. Reruns update matching lessons by language and upstream ID.
Dialogue and translation are imported as complete text blocks to preserve
the source formatting. The app reads expression lists and lesson details from PostgreSQL for all
three languages. Apply the schema and import all three
languages before routing traffic to a revision that reads the PostgreSQL
catalog. Rerun the import job to refresh both lists and lesson details.

### Generate lesson audio

The playback API serves stored Kokoro clips first. For a cache miss, it uses
Cloud Text-to-Speech standard voices with the Cloud Run runtime identity and
stores the resulting MP3 in PostgreSQL. Enable `texttospeech.googleapis.com`
in the production project. Local playback of uncached clips uses Application
Default Credentials with access to that API. Only original-language text
from the stored lesson is sent for synthesis.


Run `init-postgres` before the first audio release. After importing or editing
lessons, run `flask --app app:create_app generate-lesson-audio` from the
backend directory in a Python 3.12 environment with both `requirements.txt`
and `requirements-audio.txt` installed. This CPU batch worker downloads Kokoro's
Apache-2.0 model and voices from Hugging Face. Run `python -m unidic download`
once in the audio environment before generating Japanese clips. Keep the
regular API image on `requirements.txt`.

The worker accepts repeated `--language` flags and an optional `--limit` on
new clips per language. Reruns skip audio for identical text and generate new
clips when the source text changes. The API serves the current expression and
all original-language examples or dialogue turns as authenticated MP3
responses. Clips are reused for individual turns and full example playback. Korean translation, meaning, and pronunciation-guide fields are
excluded. In the audio environment, run `import-lessons --with-audio` to generate
clips automatically after the catalog refresh.
