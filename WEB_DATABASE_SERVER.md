# Local web frontend/backend using the server database

Verified on 2026-12-16:

```text
Browser http://localhost:8080
  -> frontend Nginx /api/v1
  -> backend http://backend:3000
  -> PostgreSQL 100.104.98.76:5432/tourism_db (public web schema)
```

The frontend never receives PostgreSQL credentials or opens a database connection.
AI database and Qdrant/OSRM settings are independent and were not changed.

## Private settings

Configure root `.env` with `WEB_DATABASE_HOST`, `WEB_DATABASE_PORT`,
`WEB_DATABASE_NAME`, `WEB_DATABASE_USER`, and `WEB_DATABASE_PASSWORD`.
Use `compose.web-server.yml` **last** to override the default Docker `postgres`
hostname. Do not change `AI_DATABASE_URL` for a web-only database switch.

Direct local backend runs use `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`,
`DATABASE_USER`, `DATABASE_PASSWORD` in ignored `be/.env`.
`SETTINGS_ENCRYPTION_KEY` must match the key used by the server's encrypted
`platform_settings`; the prior local key did not match. The existing matching
root-env key was verified and applied locally without altering server records.
Other authentication/signing keys remain independent; changing databases may
require signing in again with an account that exists in the server database.

## Existing machine runtime

The existing backend image and its working Redis, AI endpoint, mail and service
keys were preserved in an ignored runtime override. To recreate only this backend:

```powershell
docker compose -f compose.yml -f outputs/web-server-cutover/runtime.override.json -f compose.web-server.yml up -d --no-deps --no-build backend
```

For another machine, supply its normal backend environment instead of copying
the private runtime override. Never commit `.env`, `be/.env` or runtime exports.
Keep `compose.web-server.yml` last when combining additional Compose files.

No server migrations, schema synchronization, account creation or data migration
were executed during this switch. Preserve server backup/administration policies.
The old local PostgreSQL volumes remain intact for rollback.

## Checks performed

- Backend health: HTTP 200; Docker health: healthy.
- Through frontend proxy: places HTTP 200, total 6,323; hotel list HTTP 200,
  total 126 returned by its public filters (not all physical hotel rows).
- Place details through frontend proxy: HTTP 200.
- AI readiness unchanged: ready, pending_index=0.
- Login, writes, bookings, external mail and payment flows were not exercised.
  Read-only HTTP checks do not prove those integrations are configured for this machine.

Local cutover records: `outputs/web-server-cutover/` (ignored by Git).
