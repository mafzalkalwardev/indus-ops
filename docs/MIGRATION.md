# Offline SSD migration

The bundle is a directory. It holds the voice map, the model manifest, a hardware snapshot, checksums, and, only when asked, one owner database the operator already has. It does not hold recordings, raw survey responses, credentials, `.env` files, or model weights. Those stay on encrypted storage the operator controls.

## Online machine

From a checkout that already has the lockfile:

```bash
bash indus-engine/scripts/bootstrap.sh --check
node --import tsx indus-engine/scripts/export-bundle.mjs /path/to/indus-offline-bundle
```

Set `INDUS_OWNER_DB` to an existing `owner.sqlite` only when that file should travel with the bundle. The exporter rejects names that look like recordings, survey responses, or secrets, and it rejects weight extensions.

Copy the bundle directory to the SSD. Copy the git checkout, or a `git archive` of the pinned commit, beside it if the other machine does not already have the source. Copy the npm cache only if that machine must install with `npm ci --offline`. This repository does not vendor `node_modules` or weights.

## Offline machine

```bash
bash indus-engine/scripts/install-offline.sh /path/to/indus-offline-bundle /path/to/indus-home
```

The installer checks every file named in the checksum list, including `owner.sqlite` when that file was exported. A database that is not in the list, or that is a symlink, is not restored. The destination path is resolved through symlinks before the write. `/opt/indus` and `/etc` are refused even when the path you named is a link into them. A checksum mismatch stops the import. Production is unchanged until a later deploy is approved and run on purpose.

After import, `data/voice-assignments.json` lists the 19 agents and `data/owner.sqlite` is present only when the bundle had one. Speech files are still absent until the operator copies the private model root separately.
