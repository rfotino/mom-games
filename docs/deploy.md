# Publish Mom Games over SSH

Mom Games can run under a domain root or a subdirectory. The host needs Linux, Python 3, an SSH account with write access to the destination’s parent directory, and an HTTPS static server that follows symlinks and serves `sw.js` with a JavaScript MIME type. Set up the SSH host key and key-based authentication in advance. On the build machine, use Node 24, Python 3.8 or newer, and `npm ci`.

```sh
cp -n .env.example .env
chmod 600 .env
```

Edit the repository-root `.env` to point at your host. Use one literal `KEY=value` per line, without shell quoting. Exported environment variables override file values.

| Setting | Value |
| --- | --- |
| `PARLOR_SSH_HOST` | SSH host, `user@host` or SSH config alias |
| `PARLOR_REMOTE_DIR` | Absolute path for the **new** site inside an existing, writable web directory, such as `/var/www/games/parlor` |
| `PARLOR_PUBLIC_URL` | Canonical HTTPS URL serving that directory, such as `https://games.example.net/parlor/` |
| `PARLOR_SSH_PORT` | Optional SSH port. Omit to use the SSH client configuration. |
| `PARLOR_SSH_KEY` | Optional local private key **file path**. `~/` is supported. Omit to use the configured identity or agent. |

The destination’s parent must exist and resolve without symlinks. The final name must be unused on the first deployment. Subsequent deployments recognize the symlink and release store created by this tool. Choose a different name if the target already holds a site.

```sh
npm run deploy -- --dry-run
npm run deploy
```

Both commands type-check the current checkout, build in a temporary folder under `artifacts/`, and validate every production file against the generated offline inventory and service worker. The dry run finishes there. Deploy uploads the inventory-listed files, the inventory, and the service worker. It then requests the start URL and every released file over HTTPS and verifies their SHA-256 digests, plus the service worker’s MIME type. Cache-Control mismatches produce a grouped warning by default. Pass `--strict-cache` to make the cache policy a required check. A failed HTTPS verification after activation leaves the uploaded release live and reports the failing check.

To publish or verify exact bytes from a previous build, point at its distribution directory. This also supports rolling back to a retained build.

```sh
npm run deploy -- --dist path/to/build/dist
npm run deploy -- --verify --dist path/to/build/dist
```

## Updates and offline clients

The deployer creates an adjacent `.NAME.parlor-releases/` store and atomically switches the `NAME` symlink after validating the upload. A lock serializes concurrent deployments to that site. Published files have mode `0644` and public directories `0755`. Content-hashed chunks under `assets/` remain reachable across upgrades and rollbacks, so a tab opened before a release can still load its code. Each release adds disk usage. Keep prior builds locally if you want to verify or republish their exact bytes.

The service worker validates the complete new cache before activation. Fresh visits use the current release. A game already open stays on its loaded code until the player navigates away from that table or chooses **Update now**. The previous files also remain available to offline tabs during the transition.

## Set up family rooms and nginx

The room service needs Linux with a systemd user session and Node 18 or later at `/usr/bin/node`. From the checkout, run `npm run deploy:rooms -- --private-only` to install it under the SSH account and check its loopback health endpoint. On the server, an administrator can use `sudo loginctl enable-linger USERNAME` to keep it running after logout. Room data lives in that account’s private `~/.local/state/parlor-rooms/` directory.

On the build machine, print the nginx locations for your URL and deploy directory:

```sh
python3 tools/hosting/nginx_config.py
```

Review the output and add it inside the site's existing HTTPS `server` block. If the block already handles any of those locations, merge the settings there. On a dedicated domain the generated `location ^~ /` serves the game at the root. On a shared domain, set a subdirectory in `PARLOR_PUBLIC_URL` to keep the other apps at their own paths. The nginx worker needs read access to the published directory and its release symlink.

Validate with `sudo nginx -t` on the host, then reload nginx. From the checkout, run `npm run deploy` to publish the static site and `npm run deploy:rooms -- --verify` to verify the room service through HTTPS. For subsequent updates use `npm run deploy:rooms` when the backend changes and `npm run deploy -- --strict-cache` to publish the frontend and check its cache headers.
