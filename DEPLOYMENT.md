# Self-hosting and upgrades

## New installation

From the repository, Docker builds a runtime for Linux x86-64 or ARM64.

```sh
docker compose -f docker-compose.production.yml up --build -d
curl -fsS http://127.0.0.1:7777/api/health
```

Open [localhost:7777](http://localhost:7777) once `rendererReady` is true. The ARM64 image uses Debian Chromium, so pagination can differ from the x86-64 reference engine. An existing PDF keeps its bytes on either platform.

The Compose files bind port 7777 to loopback. Anyone reaching it gets full library access. See [access controls](SECURITY.md) before connecting another device. The service runs one writer and one Chromium render worker per library.

## Storage

| Container path | Named volume | Contents |
| --- | --- | --- |
| `/app/be/uploads` | `mbm-uploads` | Sources, document records, assets and `.studio/records.json` (layouts, local feedback and retry receipts) |
| `/app/be/generated` | `mbm-generated` | Job records, printable PDFs, booklet reading files and thumbnails |

Retain the Compose project name and both volume names. For bind mounts, retain the actual host paths. Include hidden files. Custom storage paths use `UPLOADS_DIR` and `GENERATED_DIR`. Give the runtime user write access to both and a writable temporary directory for Chromium. Client-side drafts and preferences stay in the browser.

## Test an upgrade

1. Record the running image digest, configuration, library IDs and checksums of a few kept PDFs. Take a consistent, protected backup of **both** volumes with writes stopped.
2. Restore to separate candidate directories. Use synthetic files for an empty smoke test. Never run two writers against the same mounts.
3. Build from the chosen source revision and start a candidate on a different loopback port.

```sh
sha=$(git rev-parse HEAD)
docker build --target runtime --build-arg MICROBOOK_REVISION="$sha" \
  --label org.opencontainers.image.revision="$sha" -t "microbook-maker:3-$sha" .
docker run -d --name microbook-candidate --init \
  -p 127.0.0.1:7780:7777 \
  --mount type=bind,src=/absolute/path/candidate/uploads,dst=/app/be/uploads \
  --mount type=bind,src=/absolute/path/candidate/generated,dst=/app/be/generated \
  "microbook-maker:3-$sha"
curl -fsS http://127.0.0.1:7780/api/health
docker logs microbook-candidate
```

Check History, book and version IDs, PDF checksums and booklet reading files. Import a test book, Apply, cancel and retry, download a PDF and reopen it after restart. Confirm that [a scripted proof](docs/AGENT_API.md) leaves the editor's applied version alone.

The compatibility reader retains historical exports and their source bytes. It reports missing or malformed records in the server logs. Queued jobs resume after restart. Interrupted jobs can be retried. The last completed version per mode and kept versions stay available.

## Switch and recover

Drain incoming work and stop the previous writer. If the old library changed during testing, back up both volumes again and verify a fresh copy. Route all hostnames to the same verified writer. For an already built local image or a published digest, set `MICROBOOK_IMAGE` explicitly.

```sh
MICROBOOK_IMAGE="microbook-maker:3-$sha" docker compose -f docker-compose.release.yml up -d
```

Check health, History and downloads through the actual entry point. Keep the old image and snapshot intact. If rollback is needed, stop writes, preserve any new books and versions, and reconcile them before restoring the prior configuration and matching storage. Avoid `docker compose down -v` because it deletes named volumes.

Publishing a source release, building a container and updating a running server are separate operations. See [release checks](docs/RELEASE_CHECKLIST.md) and [physical printing](docs/PRINT_REFINEMENTS.md).
