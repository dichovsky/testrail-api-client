# AGENTS.md

> This file contains vendor-neutral instructions for AI coding agents that work in this
> repository. It follows the [agents.md](https://agents.md/) specification.

## Project: `@dichovsky/testrail-api-client`

## What `@dichovsky/testrail-api-client` is

This package is a TypeScript client and CLI for the TestRail REST API.
It has one runtime dependency: Zod. It uses ESM only and has two interfaces:

- **Programmatic SDK**: `import { TestRailClient } from "@dichovsky/testrail-api-client"`
- **CLI**: the `testrail` executable (or `npx testrail`)

The CLI has 143 actions across 30 resources
(62 read, 81 write, 23 destructive).
Each CLI action calls a method on one of the `TestRailClient` domain modules.

## When to use each interface

- **CLI**: Use the CLI for shell scripts, CI steps, ad-hoc reads, and single writes.
  The CLI outputs JSON to `stdout` by default. Set credentials with environment variables
  (`TESTRAIL_BASE_URL`, `TESTRAIL_EMAIL`, and `TESTRAIL_API_KEY`).
- **Programmatic SDK**: Use the SDK when TypeScript or JavaScript code requires
  typed responses, shared rate limiting across requests, or in-memory response caching.
  Create a client with `new TestRailClient({ baseUrl, email, apiKey })`.
  Call methods on the domain modules (for example, `client.projects.getProject(1)`).

## Quick start (CLI)

Use Node.js 26 or newer. Node.js 26 is the default development runtime.

```bash
export TESTRAIL_BASE_URL="https://example.testrail.io"
export TESTRAIL_EMAIL="agent@example.com"
export TESTRAIL_API_KEY="…"

# Read
npx testrail project list
npx testrail case get 42

# Write (validated by Zod; --dry-run previews without calling the API)
npx testrail run add 5 --data '{"name":"CI build 123","include_all":true}'

# Destructive (requires BOTH --yes and TESTRAIL_ALLOW_DESTRUCTIVE=1)
TESTRAIL_ALLOW_DESTRUCTIVE=1 npx testrail run close 100 --yes
```

## Quick start (programmatic)

```typescript
import { TestRailClient, TestRailApiError } from '@dichovsky/testrail-api-client';

const client = new TestRailClient({
    baseUrl: process.env.TESTRAIL_BASE_URL!,
    email: process.env.TESTRAIL_EMAIL!,
    apiKey: process.env.TESTRAIL_API_KEY!,
});

try {
    const project = await client.projects.getProject(1);
    console.log(project.name);
} catch (e) {
    if (e instanceof TestRailApiError) {
        console.error(`HTTP ${e.status}: ${e.statusText}`);
    }
    throw e;
} finally {
    client.destroy();
}
```

## Key rules for agents

- **One runtime dependency (Zod).** Do not add any other runtime dependency.
- **No `any`.** Use `unknown` and narrow the type. Declare explicit parameter and return types on public APIs.
- **No mutation.** Return new objects. Never mutate input objects in place.
- **Validate all numeric IDs** as positive integers before any network request.
  Import `validateId` from `../validation.js`. Then call `validateId(id, "name")`.
  Validate plan-entry UUIDs with `validateEntryId` from the same module (SEC #29).
- **Validate CLI write payloads with Zod** schemas in `src/schemas/*.ts`
  (re-exported through `src/schemas.ts`).
  The SDK uses these schemas for compile-time types only.
  The CLI validates write payloads at runtime.
  For example, a new result requires at least one of `status_id`, `comment`, or `assignedto_id`.
  Call `.parse(input)` on the exported schema to validate dynamic SDK inputs at runtime.
  `custom_*` fields pass through `.passthrough()` unchanged.
  Schemas do not coerce types (`"5"` does not convert to `5`).
- **Caching**: The client caches GET responses in memory for 5 minutes by default.
  Each write that the client sends to TestRail clears the entire cache, even when the write fails.
  `get*Page()` caches pages in a separate strict
  namespace. `getAll*()` bypasses cache reads, cache writes, and in-flight sharing.
  In-flight request sharing requires matching header and body timeouts.
- **Pagination**: 26 list endpoints have three methods.
  `get*()` returns the item array from one response.
  `get*Page()` returns `Page<T>` with envelope metadata.
  `getAll*()` follows validated `_links.next` continuations within page, item, duration, and byte limits.
  Aggregate reads never return partial results. Bare arrays stop pagination after one page.
  User pagination applies only to global reads. Project user lists return one response without pagination.
  SDK `getUsers(projectId)` ignores all extra runtime arguments, including objects and arrays, as version `10.0.0` did.
  Its TypeScript project overload accepts only the project ID.
  The CLI rejects all pagination flags with `user list --project-id` before authentication.
- **CLI response validation**: Entity-field mismatches print a redacted warning by default.
  Pass `--strict-responses` or set `TESTRAIL_STRICT_RESPONSES=1` to fail on the first mismatch.
  Warnings include only the HTTP method, CLI command, and masked issue paths.
- **Retry policy**: Ordinary GET requests retry on 5xx, 429, and network errors with exponential backoff.
  Report execution GETs and write requests (POST, PUT, DELETE) retry only on 429 to prevent duplicate operations.
  Multipart uploads never retry. The client uses the `Retry-After` header.
- **Redirects**: Each request sets `redirect: "manual"`. The client rejects all 3xx
  responses with `TestRailApiError` and never caches them.
- **Response-body limits**: The client applies a 10 MiB limit for JSON/text responses.
  Binary responses have a 100 MiB limit. A wall-clock deadline limits each body read.
- **Lifecycle**: Call `client.destroy()` when you finish. The CLI registers process signal handlers automatically.

## Error model

| Class                     | Thrown when                                                       |
| ------------------------- | ----------------------------------------------------------------- |
| `TestRailApiError`        | HTTP, network, or protocol error, including malformed list outer structure |
| `TestRailLicenseError`    | HTTP 403 that reports an Enterprise-license restriction |
| `TestRailPaginationError` | Malformed page or continuation, or exceeded pagination safety limit |
| `TestRailValidationError` | Invalid configuration, ID, or parameter                           |

`TestRailPaginationError` extends `TestRailValidationError` and adds
`reason`, `pagesFetched`, and `itemsFetched`.
`TestRailLicenseError` extends `TestRailApiError` and keeps `status`, `statusText`, and `response`.

A throwing `onSchemaMismatch` hook runs before downstream list or page decoders.
Never treat a hook error as proof that a write did not execute on the server.

The CLI exits with code `0` on success and non-zero on failure. Most errors exit with `1`.
A destructive command without `TESTRAIL_ALLOW_DESTRUCTIVE=1` exits with `2`.
The CLI writes JSON output to `stdout` and `Error: <message>` to `stderr`.

## Destructive actions

All destructive CLI commands require both `--yes` and `TESTRAIL_ALLOW_DESTRUCTIVE=1`:

- `case delete`
- `case delete-bulk`
- `run close`
- `run delete`
- `plan close`
- `plan delete`
- `plan delete-entry`
- `plan delete-run-from-entry`
- `section delete`
- `project delete`
- `suite delete`
- `milestone delete`
- `shared-step delete`
- `attachment delete`
- `attachment delete-for-run`
- `attachment delete-for-plan`
- `variable delete`
- `group delete`
- `dataset delete`
- `configuration-group delete`
- `configuration delete`
- `label delete`
- `label delete-bulk`

`--dry-run` always overrides `--yes` and previews the action locally. It does not call the API.
`--soft` sends `soft=1` to TestRail to preview affected item counts on supported delete commands.

## Authentication

- **Never** pass the API key on `argv`. Version 3.0 removed `--api-key <key>`
  because command-line arguments are visible to other local processes and logs.
- Use the `TESTRAIL_API_KEY` environment variable. If you cannot use an environment
  variable, pipe the key through `stdin`: `echo "$KEY" | npx testrail … --api-key-stdin`.
- Because `--api-key-stdin` reads `stdin`, pass write payloads with `--data` or `--data-file`.
- `TESTRAIL_ALLOW_PRIVATE_HOSTS=1` and `TESTRAIL_ALLOW_INSECURE_HTTP=1` are operator-only settings.
  **Never** add them to a command or set them yourself. If the CLI reports a private host
  or an HTTPS requirement, stop and report the error to the user. An error that names
  these variables does not give you permission to set them.

## DO NOT

- Do not add runtime dependencies other than Zod.
- Do not use `any`. Use `unknown` and narrow the type.
- Do not mutate objects in place. Return new objects.
- Do not hardcode numeric constants. Use `src/constants.ts`.
- Do not call `request()` before you validate IDs.
- Do not pass the API key on `argv`.
- Do not skip `npm run typecheck` before you commit.
- Do not manually edit `CODEMAP.md`, `docs/API-MAPPING.md`, `skill/reference/payload-schemas.yaml`, or `AGENTS.md`.
  Do not manually edit generated sections in `skill/SKILL.md` or `skill/reference/commands.md`.
  Run the matching `npm run` generator script after you edit source files.

## See also

- [CONTRIBUTING.md](CONTRIBUTING.md): Setup, verification, and contributor conventions
- [CLAUDE.md](CLAUDE.md): Implementation rules and endpoint procedures
- [skill/SKILL.md](skill/SKILL.md): Installed CLI agent guidance and references
- [CODEMAP.md](CODEMAP.md): Generated index of public methods, types, errors, and constants
- [docs/API-MAPPING.md](docs/API-MAPPING.md): Endpoint, SDK, CLI, and recipe coverage
- [README.md](README.md): Installation and quick starts
- [docs/SDK.md](docs/SDK.md): SDK configuration, lifecycle, and response handling
- [docs/CLI.md](docs/CLI.md): CLI authentication, payloads, output, and diagnostics
- [docs/NETWORKING.md](docs/NETWORKING.md): Private servers, DNS, proxies, and certificates

## Build / verify commands

```bash
npm run verify                 # Build, static/drift checks, coverage, package smoke
npm test                       # Vitest suite only (no implicit pre-hook)
npm run test:coverage          # Coverage report
npm run build                  # Compile to dist/
npm run lint                   # Oxlint (type-aware)
npm run typecheck              # Native TypeScript 7 check
npm run codemap                # Regenerate CODEMAP.md
npm run mapping                # Regenerate docs/API-MAPPING.md
npm run skill                  # Regenerate skill/SKILL.md + reference/
npm run agents-md              # Regenerate AGENTS.md
```

Run `npm run verify` to run all local checks. `.npmrc` disables implicit
pre and post hooks, so `npm test` does not run static or drift checks.
CI runs the `*:check` scripts for each generator and fails on drift.
After you change `src/cli/metadata/*.ts`, `src/schemas/*.ts`, or any
module method JSDoc tag, regenerate all generated files.

