---
name: pocketbase-development
description: Develop and maintain PocketBase projects, including collections, JavaScript migrations and hooks, API rules, client integrations, and realtime subscriptions.
---

# PocketBase development

Use this skill when implementing, debugging, or reviewing PocketBase features.

## Establish the project context

- Inspect the checked-in PocketBase binary version or changelog, existing migrations, hooks, generated types, and client dependencies before choosing an API or implementation pattern.
- PocketBase is still pre-v1.0 and may introduce breaking changes. Before upgrading, read the changelog and any manual migration instructions, then validate the upgrade against a backup or isolated copy of the data.
- Treat the project's installed version as authoritative. This workspace's changelog currently documents PocketBase v0.43.1; verify the binary and local types before relying on version-specific behavior.
- Check the available CLI syntax with the project's PocketBase executable and its help output instead of assuming commands from another version or operating system.
- Preserve the project's established file layout and naming. In this workspace, migrations are JavaScript files under `pb_migrations/`, and generated PocketBase runtime types are under `pb_data/types.d.ts`.

## Data model and migrations

- Make schema changes through versioned migrations, not direct edits to a live database or generated type declarations.
- Create each new migration from the project root with the PocketBase CLI, using the executable and syntax for the current operating system:

  PowerShell:
  ```powershell
  .\pocketbase.exe migrate create "nova_migracao"
  ```

  Linux/macOS:
  ```sh
  ./pocketbase migrate create "nova_migracao"
  ```

  Replace `nova_migracao` with a short, descriptive migration name. The binary may have a different name or extension on another platform. Do not create migration files manually.
- Each migration file should contain one `migrate(up, down)` call. Both callbacks receive a transactional `app`; use its methods (such as `app.save()` and `app.delete()`) to make changes. Returning those method calls is not required by the migration format.
- The `down` callback is optional, but provide it for changes that should be reversible and make it undo only the corresponding `up` changes. Follow neighboring migration conventions where they don't conflict with PocketBase's documented behavior.
- Once a migration has been applied in a shared or deployed environment, treat it as immutable: PocketBase tracks applied migration filenames and will not rerun an edited file. Make a correction in a new migration created after the latest one. Unapplied local drafts can still be revised.
- When adding a field to an existing collection, use `collection.fields.add(new TextField({...}))` or the matching field class, not a plain object. Keep field properties at the field's top level rather than copying older nested `options` syntax; confirm the current shape in the [collection operations docs](https://pocketbase.io/docs/js-collections/) and local types.
- Unapplied migrations run automatically on `serve` and can also be applied with `migrate up`. The prebuilt executable enables `--automigrate` by default, so collection changes made in the Dashboard or Web API generate migration files; verify this behavior before relying on it in a custom build.
- The default migration directory is `pb_migrations/`; it can be changed with `--migrationsDir`. Use `migrate collections` to generate a collection-configuration snapshot when one is needed. Its default import mode preserves collections and fields absent from the snapshot; review generated changes before enabling deletion of missing items.
- Commit migration files so schema changes can be reproduced across environments. `pb_data/` contains the embedded database and uploaded files; it should normally be excluded from version control and handled as persistent, backed-up application data.
- Use collection and field APIs supported by the installed version. Check existing migrations and `pb_data/types.d.ts` for local examples and available types.
- Keep migrations safe to apply and roll back. Avoid destructive data changes unless explicitly requested; preserve existing records when changing field shapes.
- Do not inspect or modify SQLite database files directly when a PocketBase migration or API can perform the operation safely.

## Server-side JavaScript, hooks, and routes

- For server-side JavaScript, use PocketBase's [JavaScript overview](https://pocketbase.io/docs/js-overview/), [JSVM API reference](https://pocketbase.io/jsvm/), and [event hooks documentation](https://pocketbase.io/docs/js-event-hooks/). Common globals include `$app`, `$apis`, `$os`, and `$security`; inspect the reference for the available objects, `core.RequestEvent` fields, method names, and signatures. Use `pb_data/types.d.ts` for version-matched editor hints.
- PocketBase hooks run in its embedded Goja JavaScript engine, not in Express, Node.js, or a browser. Do not write Express patterns such as `app.get()`, `req`/`res`, or Express middleware; do not assume Node/browser globals such as `window`, `fs`, `fetch`, or `Buffer` exist. Verify runtime support before using a package or API.
- Register application hooks with PocketBase's documented hook functions (for example, `onRecordAfterUpdateSuccess`). In hook handlers, `e.next()` continues the hook chain; throwing an error or not calling it stops the chain. Check the specific hook documentation to know what runs before versus after `e.next()`; do not copy hook-specific `e.next()` exceptions from another project or PocketBase version.
- Use the matching `*Request` record hooks when logic needs HTTP request context. Lower-level record model hooks can run outside an HTTP request and do not necessarily have request data.
- For custom HTTP routes and middleware, use PocketBase's `routerAdd()` and `routerUse()` APIs. Their handler receives a PocketBase request event (for example, `e.request` and `e.json(...)`), not Express `req`/`res`; use PocketBase middleware such as `$apis.requireAuth()` where appropriate.
- Handlers execute in isolated contexts; do not define a function or constant at the top level of a `.pb.js` file and expect it to be visible inside a hook or route handler.
- Shared hook code is supported: put reusable helpers in plain `.js` CommonJS modules under `pb_hooks/` (not in auto-loaded `.pb.js` files), export them with `module.exports`, and `require()` them from inside each handler using `__hooks` for an absolute path:

  ```js
  const shared = require(`${__hooks}/_shared.js`)
  ```

  Keep domain helpers pure where practical. PocketBase globals are available in the JSVM module context, but check the reference before depending on them. Required modules use a shared registry, so avoid mutable shared module state.

## API rules and validation

- Prefer PocketBase's built-in collections, auth, filters, and request lifecycle hooks over custom endpoints when they satisfy the requirement.
- Keep authorization in collection API rules and validate access for each operation. In PocketBase, a `null` rule is locked to superusers, while an empty rule is public; do not make a rule public as a shortcut.
- Validate and normalize untrusted input at the server boundary. Do not rely on client-side checks or expose secrets in hooks, migrations, or responses.
- Use typed project declarations where available. Do not edit generated `types.d.ts` to fix application code; regenerate it using the project's supported workflow if needed.
- Surface migration, hook, and request errors rather than silently ignoring them.

## Client integrations and realtime

- Use the PocketBase SDK version already present in the project; check its actual API before adding dependencies or hand-writing requests.
- For realtime updates, prefer PocketBase's supported subscription API. Confirm collection rules and authentication permit the intended subscription, handle reconnect/error behavior, and unsubscribe when the consumer is disposed.
- Keep event handlers narrow and safe to invoke more than once. Do not assume a realtime event replaces fetching the authoritative record when the UI needs current state.

## Verification

- Run the narrowest relevant checks available in the repository after changes.
- For schema changes, verify migration application and rollback against an isolated or backed-up data directory; never test destructive migrations on the only copy of user data. Check startup output for migration errors and confirm the applied migration history plus the expected schema/data—server startup alone is not proof that the migration succeeded.
- For access changes, verify both an authorized request and an unauthorized request.
- For realtime changes, verify subscription delivery and cleanup, including the relevant auth/rules setup.
- Report the exact checks run and any validation that could not be performed.
