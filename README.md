# Sonora

A public converter for authorized originals and a single-owner streaming library. Start at **/** to upload, preview, edit cover and tags, convert, then download or save. **/library** unlocks your collection. Return to the converter after unlocking to save a pending export. Paste a single YouTube, Music, Shorts or youtu.be link, then select Download MP3 or Download MP4 in the preview. Use this only for media you are permitted to download. The backend processes public, non-live videos up to four hours and 512 MiB. Some public videos and networks may be refused by YouTube. No cookies or login credentials are used. If retrieval fails, retry or provide an authorized original.

## Local development

Use Node 24 or newer, npm, and FFmpeg plus FFprobe on PATH if the bundled development binaries are unavailable. Start in a fresh checkout.

```sh
npm ci
mkdir -p .data
cp -n .env.example .env
chmod 600 .env
bash -c 'read -rsp "Library password (12–512 characters): " pw; printf "%s" "$pw" | node scripts/password.mjs'
# Python 3.12 with venv is recommended. Docker includes this environment.
python3.12 -m venv .data/youtube-env
.data/youtube-env/bin/python -m pip install 'yt-dlp[default]==2026.12.12'
npm run db
```

Keep the database running. In another terminal run the following.

```sh
npm run init-db
npm run worker
```

In a third terminal run `npm run dev -- -H 127.0.0.1`. Open http://localhost:3000 using that exact origin. The local PGlite socket server is for testing on a trusted computer only. It stores data in .data/db. Files live in .data/files. Keep .data and .env private. For a normal PostgreSQL instance set DATABASE_URL and run `node --env-file=.env node_modules/prisma/build/index.js migrate deploy` instead of running db and init-db. Use one schema setup method per database.

To rotate the password, rerun the password command, restart web and revoke sessions with the following SQL. The password script writes a base64-encoded Argon2id hash to OWNER_HASH.

```sql
DELETE FROM "Entry" WHERE "key" LIKE 'session:%';
```

## Vercel production

The hosted deployment uses Next.js on Vercel, Neon PostgreSQL, a private Vercel Blob store and one temporary Vercel Sandbox per inspection or conversion. Leave API_ORIGIN unset in this configuration. Connect DATABASE_URL and BLOB_READ_WRITE_TOKEN in production. Initialize the empty database with scripts/dev-db.mjs, then set sensitive OWNER_HASH, LINK_SECRET and CRON_SECRET values. Deploy with the Vercel CLI from a clean checkout. No always-on worker or local machine is needed for this configuration.

Media over 4 MB uses a short-lived, single-path direct upload token. The sandbox receives the requested file and processing code. Temporary job access expires after an hour, and a daily cron removes stale data. Vercel jobs have a 300-second request budget and a 260-second sandbox timeout, so large conversions can time out before reaching the general input size cap. Sandbox, compute, database, storage and transfer quotas apply. Monitor usage before sharing widely. Direct URLs still require an explicit DIRECT_HOSTS allowlist.

## Docker deployment

1. Create a private deployment directory, copy the environment template, configure the password as above and set POSTGRES_PASSWORD to a fresh URL-safe random value. Set LINK_SECRET to an independent random secret, for example the output of `openssl rand -hex 32`. Set APP_ORIGIN to your public HTTPS origin without a trailing slash. Use separate secrets in each environment.
2. Run `docker compose up -d --build` on a Docker host. Compose initializes PostgreSQL on first volume creation, runs Next.js on loopback port 3000 and starts a constrained worker with shared media storage. Apply subsequent SQL migrations in order before upgrading. Back up both volumes and test restores. For managed PostgreSQL remove the db service, its dependency and DATABASE_URL override, then use your provider's TLS connection string and run migrations before starting.
3. For R2 or S3, use a private bucket. Set S3_BUCKET, S3_ENDPOINT (for R2 use https://ACCOUNT_ID.r2.cloudflarestorage.com), AWS_REGION (auto for R2), AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY for both processes. Restrict credentials to this bucket and the required object operations. Leave the bucket empty in the configuration for filesystem mode. Changing storage backends requires migrating existing objects. Provide writable scratch space on both services.
4. Point a Cloudflare A or AAAA record at the VPS. Terminate TLS using a reverse proxy such as Caddy with `music.example.com { reverse_proxy 127.0.0.1:3000 }` split across three lines. Forward Origin, Range and cookies. Bypass all caching and redact URL paths and query strings for /api. Set upload and timeout limits deliberately at each hop. Use strict TLS if proxying through Cloudflare. Choose DNS-only when the proxy upload ceiling is too low.
5. For a Vercel frontend, deploy this repository with the Next.js preset and set API_ORIGIN at build time to the HTTPS origin of the Docker web service. Leave API_ORIGIN unset on Docker. Set the backend APP_ORIGIN to the Vercel custom domain, attach the domain in Vercel and copy its DNS records into Cloudflare. The beforeFiles rewrite proxies /api to the backend. Test cookies, large uploads, range responses and timeouts through the deployed proxy. Prefer the single-origin VPS configuration if proxy limits interfere. The worker must run continuously outside the frontend.
6. Before opening public access, isolate untrusted media processing, patch codecs and dependencies, restrict egress to required storage/database services, add per-IP limits and connection caps at the edge, monitor disk, database and queue growth, and run load and security tests. DIRECT_HOSTS defaults to empty. Allow only comma-separated exact public HTTPS hosts under your control with trustworthy DNS and authorized files. Redirects are rejected. Block private and metadata networks at egress. Keep local storage outside public/.

## Behavior and limits

- One worker processes one job at a time. PostgreSQL holds job state, throttles, hashed sessions and a versioned JSON library document. This simplifies a personal deployment. Competing library edits can require a refresh. Large collections would benefit from normalized indexing. Jobs expire after one hour, with cleanup by the running worker. Cancelled jobs expire after 30 seconds. Treat job IDs and signed links as secrets. Private copies receive fresh IDs and require a live session on every request.
- Sessions expire after 12 hours or 30 days with Remember enabled. HTTPS origins enable Secure cookies. Login attempts are limited globally to six per minute. Input is capped at 512 MiB and four hours. Covers are capped at 10 MiB. QUOTA_MB counts primary saved exports. Reserve additional space for covers, separate listening audio, incomplete writes and temporary files. Audit orphaned objects after interruptions.
- MP3, M4A, FLAC and MP4 support attached artwork here. Raw AAC and WebM exports omit covers. Raw AAC lacks portable tags. FFmpeg reads embedded tags and uses an available embedded picture or video frame. You can supply your own cover. Edits in the collection affect library display. To change the embedded file tags, edit before exporting. The browser download manager reports transfer progress. Processing percentages come from FFmpeg.
- The player uses native audio, video, range streaming and Media Session. Videos with sound get an independent M4A listening copy. Autoplay, background audio, AirPlay, lock-screen controls and picture-in-picture depend on the OS and browser. The service worker caches an offline fallback and icons only. No private audio is cached for offline use.
- On iPhone use Safari → Share → Add to Home Screen. On Android use the Chrome menu → Install app. Use the browser install control on desktop.

## YouTube worker

The Next API accepts a validated video ID and an MP3 or MP4 choice. The Node worker runs scripts/download_video.py without a shell in a per-job directory and uses the existing FFmpeg exporter, signed downloads and expiration. Set YOUTUBE_PYTHON to an absolute interpreter path if using another Python environment. Allow outbound HTTPS to YouTube and its media and thumbnail hosts. Review download permissions, network restrictions and resource limits before allowing public traffic. Run `node tests/youtube.mjs VIDEO_ID` with a permitted public video to verify the browser downloads and inspect both outputs with FFprobe.

## Checks

Run `npm run check`, `npm run lint`, and `npm run build`. With the local app and worker running, use an **empty disposable test library**. The integration tests write and delete test tracks and playlists. Supply the test password via standard input.

```sh
npx playwright install chromium
node tests/browser.mjs
bash -c 'read -rsp "Test password: " pw; printf "%s" "$pw" | node tests/integration.mjs && printf "%s" "$pw" | node tests/playback.mjs'
```

Automated checks cover conversion, tags and covers, signed download validation, sessions, ranges, playlists, duplicate detection, navigation during audio playback, mobile layout widths, keyboard focus and axe checks on public and login screens. Manually verify the deployed network, object storage, real device playback, installed PWA, assistive technologies and external YouTube responses before release.

## Download with the Mac helper

Run `npm run mac-helper` from the checkout after local setup. Keep that terminal open. In a browser on the same Mac, open [Sonora](https://sonora.sthaarekh.com.np), unlock Library, return to Downloader, paste a permitted public YouTube link and select **Use Mac helper** in the preview. Choose MP3 or MP4 and allow local network access if prompted. Press Control-C in the terminal to stop the helper.

The helper listens on 127.0.0.1:48931 and accepts requests from the production origin only. Each job requires a single-use ticket issued by the unlocked library and valid for 60 seconds. The helper checks the ticket with Sonora, then runs local yt-dlp without browser cookies. The file goes directly to the browser and is not saved to the cloud library. A matching file already saved in the library uses the private library download instead. Public downloads without the helper still run in Vercel and may be refused by YouTube. Restricted videos are unsupported.

For local development, use `npm run mac-helper -- --dev` with the app at http://127.0.0.1:3137 and APP_ORIGIN set to that exact origin. Use the same browser and Mac for the site and helper. The browser tests accept the library password on standard input when run with `node tests/youtube.mjs VIDEO_ID ORIGIN --mac` or `node tests/helper-auth.mjs ORIGIN`.
