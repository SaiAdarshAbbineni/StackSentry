# StackSentry private offline candidate

Use a trusted Node.js 22.23.5 x64 installation. Verify the ZIP against its separately trusted SHA-256 digest before extraction. The archive is unsigned. Extract into a new private directory. No package installation is required.

Run `node apps/cli/dist/index.js --help` or `node apps/cli/dist/index.js scan <authorized-directory>`. Never execute the target application.

For the dashboard, create a token with `node tools/create-local-token.mjs <private-token-path>`. Set STACKSENTRY_TOKEN_FILE to that absolute path, STACKSENTRY_ALLOWED_ROOTS to a specific authorized directory and STACKSENTRY_DATABASE to a private SQLite path outside that root. Start `node apps/server/dist/main.js`. Connect to http://127.0.0.1:4318 with the token. Protect Windows directories with user-only ACLs. Keep Git review and external AI off unless specifically authorized.

Stop the service before upgrading. Resolve pending isolated transactions. Back up the entire private storage directory including SQLite sidecars while stopped. Keep the previous installation. Test migration on a separate copy. To roll back, stop the new instance, preserve its data separately and restore the previous directory and matching cold backup together. Changes after that backup will be unavailable in the restored copy. Never point an older binary at an upgraded database.

The inventory and file digests are in manifest.json. This local candidate is for evaluation only. Do not redistribute it.
