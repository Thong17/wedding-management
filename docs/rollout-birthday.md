# Releasing birthday events safely (backup, rollout, rollback)

This release adds a **Birthday** event type with its own e-invite: one honoree, birthday wording, the Party frame
designs and a cake emblem. Live wedding events are not changed by it:

- **The database change only adds a column.** `Event.event_type` is added with a default of `wedding`, stored as a
  database default as well. On PostgreSQL 16 this is instant: no table rewrite and no long lock. Every existing
  event becomes a wedding, and no row is touched.
- **Invitations are unchanged.** Stored designs keep `template: "classic"`, so published wedding invites render
  exactly as before, at the same links. Birthday wording and designs apply only to birthday events.
- **Older phones and app builds keep working.** Events cached offline, or sent by an older app, have no
  `event_type`. They are read as weddings.

Commands below use the shared-droplet setup (`docker-compose.droplet.yml`, with services `wedding-db` and
`wedding-api`). On the standalone setup (`docker-compose.prod.yml`), use `docker compose -f docker-compose.prod.yml`
with services `db` and `backend` instead.

---

## A. Before the release (on your computer)

### 1. Keep a copy of the version running now

Releases are pushed as `:latest`, which replaces the previous image. Tag the current one first, so there is
something to roll back to:

```powershell
docker pull thonggee/wedding-api:latest
docker tag  thonggee/wedding-api:latest thonggee/wedding-api:pre-birthday
docker push thonggee/wedding-api:pre-birthday

docker pull thonggee/wedding-web:latest
docker tag  thonggee/wedding-web:latest thonggee/wedding-web:pre-birthday
docker push thonggee/wedding-web:pre-birthday
```

From now on, `npm run dockerRelease` also pushes each release under its version (`package.json`, e.g. `:1.0.1`)
and its git commit, e.g. `:a1b2c3d`. Any
earlier release can then be brought back the same way.

### 2. Rehearse on a copy of production

1. Download last night's backup:
   `scp root@<droplet-ip>:/opt/wedding-management/backups/db-<latest>.sql.gz .`
2. Load it into a throwaway local Postgres:
   ```powershell
   docker run -d --name rehearsal -e POSTGRES_PASSWORD=x -e POSTGRES_DB=wedding -p 5433:5432 postgres:16-alpine
   # wait a few seconds for it to start, then:
   wsl sh -c "gunzip -c db-<latest>.sql.gz | docker exec -i rehearsal psql -U postgres -d wedding"
   ```
3. Point the new backend at it and migrate, in the same PowerShell window:
   ```powershell
   $env:POSTGRES_DB='wedding'; $env:POSTGRES_USER='postgres'; $env:POSTGRES_PASSWORD='x'
   $env:POSTGRES_HOST='localhost'; $env:POSTGRES_PORT='5433'
   backend\.venv\Scripts\python backend\manage.py migrate
   backend\.venv\Scripts\python backend\manage.py check
   ```
4. In that window, run the app (`.\dev.ps1`) and open 3 or 4 real published invites (`/e-invite/<slug>`). Photos
   stay on the server, so they won't load locally, but the wording, names, frames and colours must match the live
   site. Then create a test birthday event and check its invite.
5. Remove the rehearsal database: `docker rm -f rehearsal`.

### 3. Push the release

```powershell
git push origin main
npm run dockerRelease
```

---

## B. Release (on the droplet)

Pick a quiet time. **Never release on a day an event is running its gift desk.**

1. **Make a fresh backup and check it:**
   ```bash
   cd /opt/wedding-management
   sh deploy/backup.sh
   ls -lh backups | tail -4        # the new db-… and files-… must not be empty
   ```
   Copy it off the droplet, from your computer:
   `scp root@<droplet-ip>:/opt/wedding-management/backups/db-<stamp>.sql.gz .`
   Optionally take a DigitalOcean snapshot as well (Droplet → Snapshots).

2. **Deploy:**
   ```bash
   sh deploy/update.sh
   ```
   It backs up again, pulls the new images and restarts. The migration runs as the backend starts.

3. **Check, within the first 10 minutes:**
   - `docker compose logs --tail=100 wedding-api` shows `Applying events.0007_event_type... OK` and no errors.
   - Log in and open an existing wedding event. The guest list, the gift desk and the report work, and guests
     still show their bride/groom side.
   - Open 2 or 3 live invitation links on a phone. Nothing has changed.
   - Create a test **Birthday** event, open its e-invite and preview it, then delete the event.

4. Keep an eye on the logs and on messages from customers for the next hour.

---

## C. If something goes wrong

### Option 1: roll back the app and keep all data (use this first)

Data saved since the release (guests, gifts, invite edits) is kept.

```bash
cd /opt/wedding-management
# in .env, add or change:
#   API_IMAGE=thonggee/wedding-api:pre-birthday
#   WEB_IMAGE=thonggee/wedding-web:pre-birthday
docker compose up -d
docker compose ps
```

- Leave the new `event_type` column in place. The old app doesn't know about it, and the database fills in
  `wedding` for anything the old app saves.
- Birthday events created in the meantime show as weddings until the new version is deployed again.
- Phones that already loaded the new app switch back the next time they open it online. Until then, what they
  send still works with the old server.
- To return to the new version later, remove the two lines from `.env` and run `docker compose up -d`.

### Option 2: restore the backup (last resort)

**This discards everything saved after the backup was taken: gifts recorded, guests added, invite edits.** Use it
only if data is actually damaged, and tell the event owners first.

```bash
cd /opt/wedding-management
gunzip -t backups/db-<stamp>.sql.gz && echo backup OK   # check the backup reads before emptying anything
docker compose stop wedding-api
# Empty the database first: the dump does not drop tables, so restoring on top of them fails half-way.
docker compose exec -T wedding-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"'
gunzip -c backups/db-<stamp>.sql.gz | docker compose exec -T wedding-db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
# Run the version the backup came from (Option 1's two .env lines), then:
docker compose up -d
```

This release doesn't touch uploads (photos, songs, documents), so the `files-…` backup normally doesn't need
restoring.
