# TestRail 10.7.0 API compatibility audit

Audit date: **2026-09-02**  
Target: **TestRail 10.7.0 (Default 1021)**

This document records sources, counting methods, corrections, and unclear documentation for TestRail 10.7.0 compatibility. It
supplements the generated endpoint matrix in [`API-MAPPING.md`](API-MAPPING.md).
That matrix remains the primary reference for exact method, CLI action, and
recipe mappings.

This document is a snapshot of the audit date. Later TestRail releases changed
the upstream documentation. [Known gaps](#known-gaps-against-testrail-108-1010-checked-2026-11-21) lists the differences found on 2026-11-21.

TestRail does not publish a versioned OpenAPI specification for 10.7.0.
Therefore, this client targets the cumulative official Help Center reference. It
also uses TestRail release notes and the official `gurock/trcli` source code
when the Help Center omits an operation or contradicts itself.

## Official sources

The audit used these primary TestRail sources:

- [Current API reference](https://support.testrail.com/hc/en-us/sections/7077185274644-API-reference):
  27 reference articles that list 125 operations on the audit date.
- Release notes for
  [10.7.0](https://support.testrail.com/hc/en-us/articles/52231138481684-TestRail-10-7-0-Default-1021),
  [10.6.1](https://support.testrail.com/hc/en-us/articles/51202137678228-TestRail-10-6-1-Default-1001),
  [10.5.1](https://support.testrail.com/hc/en-us/articles/50194016906900-TestRail-10-5-1-Default-1001), and
  [10.4.1](https://support.testrail.com/hc/en-us/articles/49356250602388-TestRail-10-4-1-Default-1004):
  cumulative API changes that are missing from the main reference index.
- [TestRail 7.0 release notes](https://support.testrail.com/hc/en-us/articles/16952601525908-TestRail-7-0-Default):
  these notes describe `add_cases` as an updated endpoint, which disproves the
  old 7.5+ client gate.
- [BDD commands reference](https://support.testrail.com/hc/en-us/articles/45582376878100-Behaviour-Driven-Development-BDD-commands-reference):
  documentation for `update_bdd`.
- Official TRCLI source code for
  [`get_test` with `with_data`](https://github.com/gurock/trcli/blob/v1.15.2/trcli/api/test_handler.py)
  and [label routes](https://github.com/gurock/trcli/blob/v1.15.2/trcli/api/label_manager.py):
  used where the Help Center index is incomplete or imprecise.

The field and filter comparison also checked the official articles for
[Tests](https://support.testrail.com/hc/en-us/articles/7077990441108-Tests),
[Results](https://support.testrail.com/hc/en-us/articles/7077819312404-Results),
[Users](https://support.testrail.com/hc/en-us/articles/7077978310292-Users),
[Datasets](https://support.testrail.com/hc/en-us/articles/7077300491540-Datasets),
[Plans](https://support.testrail.com/hc/en-us/articles/7077711537684-Plans), and
[Shared Steps](https://support.testrail.com/hc/en-us/articles/7077919815572-Shared-Steps).

## Inventory result

On the audit date, the reference listed 125 operations. Release notes and auxiliary
official references added eight operations, for a total of **133 unique
HTTP-verb/path operations**. The eight additional operations were `get_bdds`,
`update_bdd`, `get_case_titles`, `add_cases`, `add_label`, `delete_label`,
`delete_labels`, and `get_version`. The reference has since added `add_cases` and
nine newer operations; see [Known gaps](#known-gaps-against-testrail-108-1010-checked-2026-11-21).

The repository provides:

- **133 endpoint-bound public client methods**: exact route and verb parity,
  with no missing, extra, or obsolete endpoint methods.
- **48 pagination projection helpers**: `get*Page()` and `getAll*()` for 24
  registered list endpoints, for **181 public domain methods** in total.
- **134 CLI actions**: every endpoint-bound method has a CLI action. The extra
  action is `run watch`, which polls the same `get_run` endpoint as `run get`.
  The `--page` and `--all` flags expose the pagination helpers and their safety
  bounds.
- A generated SKILL command table, complete option reference, payload schema
  index, and manual recipes for the CLI surface.

The audit counts unique `(HTTP verb, path)` pairs rather than method names,
helpers, or CLI workflows. Consequently, the count does not treat pagination
helpers or `run watch` as separate TestRail endpoints.

## Missing, incorrect, and obsolete result

- **Missing routes:** none for TestRail 10.7.0. All 133 cumulative 10.7 operations
  have a public client method, CLI action, and SKILL entry. Nine operations from
  later TestRail releases are missing; see [Known gaps](#known-gaps-against-testrail-108-1010-checked-2026-11-21).
- **Extra or obsolete routes:** none. No official 10.7 source marks any of the
  133 operations as obsolete or deprecated. The client defines no unverified
  route or verb pairs.
- **Incorrect contracts:** the audit found and fixed the field, filter, payload,
  and provenance defects listed below. Removed items such as user
  `password`/`language`, `update_plan.assignedto_id`, the unused `--case-id`
  flag, and the `add_cases` 7.5 gate were client defects, not obsolete TestRail
  endpoints.
- **Client deprecations:** retained `snake_case` option aliases and legacy
  positional overloads are client compatibility shims. They do not represent
  server-side deprecations.

## Corrections made by this audit

- Results list filters now match each endpoint. The client supports
  `defects_filter` where documented and removes run-only creator and time
  filters from the other result routes. CLI `--page` and `--all` modes preserve
  these filters. TestRail 10.8 later documented `created_by` on `get_results` and
  `get_results_for_case`; see [Known gaps](#known-gaps-against-testrail-108-1010-checked-2026-11-21).
- Shared-step lists now expose the documented created, updated, user, and
  reference filters. Shared-step deletion now supports the `keep_in_cases`
  request field through `--keep-in-cases`.
- Project and milestone lists now expose `is_completed` and `is_started` and
  keep those filters across paginated requests. TestRail 5.3+ documents
  milestone hierarchy and start fields. Only `update_milestone` can set
  `is_started`, while list requests can filter by it.
- `get_test` now accepts the `with_data=0|1` query parameter. When `with_data`
  is `1`, the client normalizes TestRail's `{ test, results, attachments }`
  wrapper into a single test object with `results` and `attachments` arrays. The
  CLI exposes this option as `--with-data 1`.
- `get_users` now supports its optional project path parameter and no longer
  declares unsupported pagination. TestRail 10.10 later documented `get_users` as
  paginated; see [Known gaps](#known-gaps-against-testrail-108-1010-checked-2026-11-21). The `--user-email` flag is separate from the
  authentication `--email` flag. User create and update payloads match the
  documented fields. Only `name` and `email` are required on creation, and the
  schemas omit `password` and `language`.
- The schemas for case-field configuration, dataset variable maps, plan-entry
  payloads, and project access assignments (`default_role_id`, `groups`, and
  `users`) now match their conditional 10.7 shapes. Project user assignments
  accept either `id` or `user_id`, but not both at the same time.
- `update_plan` no longer includes the undocumented `assignedto_id` field. A
  plan-entry `suite_id` is now optional because single-suite projects do not
  require it. Run and plan-entry response schemas now include the nullable
  `dataset_id` field.
- The unused `--case-id` CLI flag was removed. The generated option registry now
  keeps CLI help and the SKILL option reference synchronized.
- The inaccurate `add_cases` 7.5+ version gate was removed. The CLI still
  accepts a JSON array, while the client module sends and parses the
  `{ cases: [...] }` wire envelope. If a write response has an unknown shape,
  the client fails with an indeterminate-outcome error.

## Documented ambiguities that require a 10.7 live probe

The client does not guess fields or types where official sources conflict:

- The [TestRail 7.3 release notes](https://support.testrail.com/hc/en-us/articles/16921552763924-TestRail-7-3-Default)
  mention case assignee, status, and comment fields, plus an approvals-enabled
  project field. However, the current Cases and Projects articles omit the exact
  wire names and types.
- The Plans article shows `due_date` in an example but lists `due_on` in the field table.
  It states that `update_plan` reuses `add_plan` fields, without a separate update table.
- The Users article shows `get_current_user/{user_id}`, whereas the endpoint
  name, description, and official TRCLI call `get_current_user` without an ID.
- The `copy_cases_to_section` article marks `case_ids` as optional, even though
  the operation requires target case IDs.
- The `add_result` table marks `status_id` as optional, while the text requires
  at least one of status, comment, or assignee. A later update resolved this:
  the current Results article states this rule for `add_results` and
  `add_results_for_cases`. Therefore, every add-result schema makes `status_id`
  optional and requires at least one of `status_id`, `comment`, or
  `assignedto_id` per result.
- Project update documentation mentions `users` and `groups` support, but it
  omits a full request table and shows conflicting `id` and `user_id` examples.
- Shared-step write tables list fields that appear copied from list-filter
  tables. The client models only verified write fields.
- Official TRCLI defines the exact `get_test?with_data=1` wrapper structure,
  which the Help Center article omits.
- The Case Fields article omits `is_indexed`. The 10.6 release notes describe UI
  indexing, but they do not define a stable API request contract. The client
  keeps `is_indexed` as an unverified passthrough-compatible field.
- Attachment wrapper and pagination descriptions conflict, especially for test
  attachments. Do not change aggregation behavior without testing against a live
  instance that has more than 250 attachments.
- Several reference tables contain clear type or name errors. For example,
  `edit_result.status_id` is listed as a boolean, `update_tests` lists a
  singular `test_id`, and the `add_variable` example includes an `id` field. The
  client keeps the verified integer, array, and name-only contracts.

## Intentional wire-shape tolerances

Live TestRail responses sometimes differ from the documentation. Therefore, list
decoders accept both documented pagination envelopes and legacy bare arrays,
while `--page` and `--all` modes still validate continuation links. Observed
differences include a bare array from `get_shared_step_history`, integer `0`/`1`
values for `mfa_required` instead of a boolean, and `is_untested` documented on
the wrong endpoint. In addition, a standard TestRail Cloud probe returned no
rate-limit headers, so the client retains `Retry-After` handling for throttled
responses.

These tolerances do not add new API operations. When a non-idempotent bulk write
returns an unrecognized 2xx response, the client throws an indeterminate-outcome
error so callers do not repeat a completed write.

## Verification contract

Generated-artifact checks verify the codemap, API mapping, CLI and SKILL docs,
and `AGENTS.md`. `npm run verify` runs the build, the TypeScript check, oxlint,
every drift check, the coverage suite, and the package smoke test. The repository
enforces 99% coverage for statements, lines, and functions and 98% for branches,
which exceeds the 95% compatibility target.

## Known gaps against TestRail 10.8-10.10 (checked 2026-11-21)

This section compares the client with the upstream documentation on 2026-11-21.
[TestRail 10.8-10.10 update (2026-12-02)](#testrail-108-1010-update-2026-12-02) closes most of these gaps.
The sources were the API reference (27 articles, 135 operations), the
"Introduction to the TestRail API" article, and the release notes after 10.7.0.
Those notes cover Cloud 10.7.1 through 10.10.2 and Server 10.7.1 through 10.9.0.
No TestRail 10.8, 10.9, or 10.10 server was contacted. The statements about
server behavior are not verified on a live instance.

### Missing operations

The reference documents nine operations that the endpoint inventory, SDK, CLI,
and skill do not provide:

| Resource    | Operations                                                  |
| ----------- | ----------------------------------------------------------- |
| Attachments | `delete_attachments_for_plan`, `delete_attachments_for_run` |
| BDDs        | `get_bdds_count`                                            |
| Cases       | `get_cases_count`                                           |
| Plans       | `rerun_plan`                                                |
| Results     | `get_test_states_for_run`, `update_results`                 |
| Runs        | `add_cases_to_run`, `rerun_run`                             |

The 10.8.0 release notes introduce `update_results`. The 10.9.0 release notes
introduce `get_cases_count`, `get_bdds_count`, and the operations for rerunning
tests, updating runs, and reading current test states.
`client.request()` can send these operations, but it supplies no typed method or
response schema for them.

The reference now documents `add_cases`. It states that `add_cases` requires
TestRail 10.4 or later and accepts a maximum of 500 cases per request. Seven
inventory operations remain outside the reference: `add_label`, `delete_label`,
`delete_labels`, `get_bdds`, `get_case_titles`, `get_version`, and `update_bdd`.

### Page size and cursor pagination

TestRail 10.10 accepts a `limit` from 1 through 500. The default page size stays
at 250. TestRail 10.10 also adds cursor pagination (`use_cursor` and `cursor`).
The introduction article also documents a compact view (`view=compact`) for
several list endpoints.

- The client rejects a `limit` or `pageSize` above 250 before it sends a request.
- `get*Page()` and `getAll*()` reject a response envelope whose `limit` exceeds 250. They also reject a cursor page that has no `offset`. Both cases throw
  `TestRailPaginationError` with the reason `invalid_page`.
- The client has no option for cursor pagination or the compact view.

Offset pagination with the default page size is unchanged upstream, so
`getAll*()` continues to work with a page size of 250 or less.

### List filters

The reference documents these filters for TestRail 10.8 or 10.9. The client does
not send them:

| Endpoint                              | Filters that the client does not send                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `get_cases`                           | `fields`, `status_id`, `assignedto_id`                                                           |
| `get_runs`                            | `fields`, `status_id`, `label_id`, `priority_id`, `assignedto_id`, `updated_after`, `updated_by` |
| `get_milestones`                      | `updated_after`, `updated_by`                                                                    |
| `get_results`, `get_results_for_case` | `fields`, `assignedto_id`, `created_by`, `updated_by`                                            |
| `get_results_for_run`                 | `fields`, `assignedto_id`, `updated_by`                                                          |

`results.getResults()` and `results.getResultsForCase()` do not send `createdBy`.
Only `results.getResultsForRun()` sends `created_by`.
`delete_attachment` also documents `delete_attachments_from_closed` for TestRail
10.9. `attachments.deleteAttachment()` sends no request body.

The upstream sources conflict for three more filters, so the client does not
model them. The release notes list `updated_after` for `get_plans` and for the
BDD routes, but the reference does not. The Tests article lists `assigned_to_id`
under `get_test`, not `get_tests`.

### Response fields

The reference documents these fields for TestRail 10.9:

- Cases: `is_ai_automated`, `is_ai_generated`, and `version`.
- Runs: `version`. The `add_run` request also accepts `version`.

The `Case` and `Run` types do not declare these fields, so typed access does not
compile. The values stay in the returned objects at runtime. Write payload types
accept `version` because payload schemas keep unknown fields.

### User list pagination

The "Introduction to the TestRail API" article and the 10.10.1 release notes list
`get_users` as a paginated endpoint. The Users article still shows a bare array
without `limit` or `offset`. These sources conflict.

`users.getUsers()` sends one request and returns the items of that response. The
client has no `getUsersPage()` or `getAllUsers()` method. If TestRail 10.10
paginates `get_users`, `getUsers()` can return only the first 250 users. This
behavior is not verified on a live server.

A later change adds `getUsersPage()` and `getAllUsers()` for global users. See
[Global user pagination: implementation check (2026-11-23)](#global-user-pagination-implementation-check-2026-11-23).

## User list pagination: live check (2026-11-23)

A later read-only check used one TestRail `10.10.2.1002` instance and the
published `10.0.0` client. The check covered the global user list and one
project. It did not change server data.

### Global users

`get_users` returned an envelope with `offset`, `limit`, `size`, `_links`, and
`users`. The endpoint applied the requested `limit` and `offset` values.

| Request                                       | Returned users   | Next page |
| --------------------------------------------- | ---------------- | --------- |
| Default request                               | 172              | No        |
| `limit=1&offset=0`                            | 1                | Yes       |
| `limit=1&offset=1`                            | 1 different user | Yes       |
| `limit=100&offset=0`                          | 100              | Yes       |
| Supplied continuation: `limit=100&offset=100` | 72               | No        |

The continuation check used the client's existing continuation parser. It
rebuilt the global endpoint from validated controls, without using the link's
host or path. The two pages contained 172 distinct users, with no duplicates.

The default `users.getUsers()` call returned the same 172 users. No omitted
users were observed because this instance had fewer users than the default
page size of 250. The check confirms global pagination, but does not directly
test a default response with more than 250 users.

The published `10.0.0` client exposes only one response through `getUsers()`. A separate
offline replay confirmed that it discards a supplied `_links.next` and does
not request the next page. There is no `getUsersPage()` or `getAllUsers()`
method in that release, and `user list --all` exits with an unsupported-option error.

### Project users

The project endpoint behaved differently. The default request returned 14
users with `limit: 250`, `size: 14`, and `_links.next: null`.

Requests with `limit=1&offset=0` and `limit=1&offset=1` returned the same 14
users. Both responses reported `limit: 1` and `size: 14`, and neither supplied
a next-page link. The response offset reflected the requested offset.

The existing strict page decoder rejects this `size > limit` response with
`TestRailPaginationError` and reason `invalid_page`. Global pagination controls
must not be assumed to work on the project endpoint.

### Limits of this check

These results describe one instance, one account, and one project. The check
did not test cursor pagination, older servers, or projects with more than 250
users. Project membership rules can also exclude users from project results.

The saved evidence contains counts and page metadata only. User names, email
addresses, user IDs, the instance URL, and credentials were not saved. User ID
sets were compared in memory.

## Global user pagination: implementation check (2026-11-23)

The unreleased source adds global user pagination to the SDK and CLI.
Global `getUsers(undefined, options)` accepts pagination controls.
`getUsersPage()` and `getAllUsers()` keep strict validation.
The client still limits requested pages to 250 items and does not support
cursor pagination.

Project user reads keep their single-response behavior without pagination.
The SDK's `getUsers(projectId)` ignores all extra runtime arguments, including
objects and arrays, as version `10.0.0` did.
This keeps bound project readers compatible with `Promise.then()`, which
supplies the previous result as an extra argument.
The TypeScript project overload accepts only the project ID.
The CLI rejects all pagination flags with `user list --project-id` before
authentication.

A read-only check used the same instance after the implementation:

| Check                                                                                  | Result                                                 |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| SDK `getUsers(undefined, { limit: 1, offset: 1 })`                                     | One user, matching the second user from the first page |
| SDK `getUsersPage({ limit: 100, offset: 0 })`                                          | 100 users and a next-page link                         |
| SDK `getAllUsers({ pageSize: 100, maxPages: 5, maxItems: 500, maxDurationMs: 60000 })` | 172 distinct users across two pages                    |
| CLI global `--page` and `--all`, with strict response validation                       | Same users as the SDK; no response mismatches          |
| SDK and CLI project reads                                                              | Same 14 users as the published `10.0.0` client         |

The project response caused an advisory schema warning in both client versions.
Default CLI reads succeeded with identical warnings. Strict CLI reads failed
with identical errors and no output. This existing behavior was preserved.

The check saved counts and page metadata only. User records and credentials
were not saved. Older servers and projects with more than 250 users remain
outside this live check.

## TestRail 10.8-10.10 update (2026-12-02)

This update adds the TestRail 10.8, 10.9, and 10.10 API changes to the client.
The sources were the release notes through 10.10.3 and the Results, Runs, Plans, Cases, Attachments, BDDs, and Milestones reference articles.
They also included the "Introduction to the TestRail API" article.
On TestRail Cloud, 10.10.2 and 10.10.3 are hotfix releases. Their release notes contain no REST API changes.
On TestRail Server, the 10.10 API changes (500-row pages, cursor pagination, and compact responses) arrive with 10.10.2 (`10.10.2.1002`), as its Server release notes state.

### Added

- **Nine operations**, each with an SDK method, a CLI command, and a skill recipe. The inventory now has 142 operations; the CLI has 143 actions.

    | Operation                     | SDK method                                   | CLI command                  |
    | ----------------------------- | -------------------------------------------- | ---------------------------- |
    | `update_results/{run_id}`     | `results.updateResults()`                    | `result update-bulk`         |
    | `get_test_states_for_run`     | `results.getTestStatesForRun()` (+ page/all) | `result test-states`         |
    | `rerun_run`                   | `runs.rerunRun()`                            | `run rerun`                  |
    | `rerun_plan`                  | `plans.rerunPlan()`                          | `plan rerun`                 |
    | `add_cases_to_run`            | `runs.addCasesToRun()`                       | `run add-cases`              |
    | `get_cases_count`             | `cases.getCasesCount()`                      | `case count`                 |
    | `get_bdds_count`              | `bdd.getBddsCount()`                         | `bdd count`                  |
    | `delete_attachments_for_run`  | `attachments.deleteAttachmentsForRun()`      | `attachment delete-for-run`  |
    | `delete_attachments_for_plan` | `attachments.deleteAttachmentsForPlan()`     | `attachment delete-for-plan` |

- **List filters** from the reference tables: case `status_id` and `assignedto_id`; run `assignedto_id`, `updated_after`, and `updated_by`; milestone `updated_after` and `updated_by` (one user ID); and result `assignedto_id` and `created_by`.
- **Release-note filters:** `updated_after` on plans, BDDs, and the three result lists. The release notes document these filters, but the reference tables do not. The client sends them only when the caller sets them.
- **Response fields:** case `version`, `is_ai_generated`, and `is_ai_automated`; run `version` and `updated_by`. Write payloads accept `version` on cases and runs.
- **`delete_attachments_from_closed`** as the JSON body field of the three attachment delete operations.
- **Page size 500.** `MAX_PAGINATION_LIMIT` is 500. The default page size stays 250, so that aggregates also work on earlier servers.
- **Cursor pagination** on the 19 registered endpoints that the introduction article lists and that accept request controls. The inventory marks them with `"cursor": true`.
- **Compact view** (`view`) on the seven documented endpoints, with compact row schemas, and **field selection** (`fields`) on cases, runs, and the three result lists.

### Decisions on conflicting sources

- `update_results`: the reference shows no path parameter, names the array `result` in its table, and documents a partial-success `{ updated, failed }` response.
  The checked 10.10.2 instance contradicts all three. It requires `run_id` in the path, rejects `result` and requires `results`, and returns the updated results as a list.
  It also rejected the whole batch with HTTP 400 for an unknown or foreign result ID and for an Untested status. The client follows the server: `updateResults(runId, payload)` returns `Result[]`.
  The client does not promise atomicity: other errors or servers can apply part of a batch, so callers read the affected results before they retry.
  A successful response that is not a list causes an indeterminate-outcome `TestRailApiError`, as for `add_cases`.
- Attachment deletes: on a closed run without `delete_attachments_from_closed`, the checked instance answers `delete_attachment` and `delete_attachments_for_run` with HTTP 200 and an `error` body, and deletes nothing.
  The reference does not document this response. The three delete methods throw `TestRailApiError` for it.
- Case `version`: the reference documents a string. The checked 10.10.2 instance returned an integer on all 500 sampled cases. The schema accepts both.
- `use_cursor`: the introduction says "Set to `true`". The checked instance rejected `use_cursor=true` as "not a valid boolean" and accepted `use_cursor=1`. The client sends `1`.
- Milestone `updated_by` accepts one user ID. The other `updated_by` filters accept a list.
- Run `status_id`, `label_id`, and `priority_id`, and result `updated_by`, stay unmodeled. The reference documents them for 10.8, but the checked 10.10.2 instance rejects each one with HTTP 400 "Filter '<name>' is not supported for <endpoint>".
- `get_tests` `assigned_to_id` stays unmodeled. The Tests article lists the filter under `get_test`, not `get_tests`.

### Live check (2026-12-02)

A read-only check used one TestRail `10.10.2` instance. It sent only GET requests and saved counts, keys, and value types. It saved no records, instance URL, or credentials.

| Check                                                 | Result                                                                                                               |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `limit=500` and `limit=501`                           | 500 rows; HTTP 400 "Field :limit is too large (maximum 500)."                                                        |
| `use_cursor=1` on cases, runs, projects               | Envelope without `offset`; `_links.next` with `limit` and a 60-character `cursor`                                    |
| Three cursor pages of runs                            | Distinct IDs in descending order                                                                                     |
| A cursor request without `limit`                      | The server used `limit=250`                                                                                          |
| `offset` with `use_cursor`                            | HTTP 400 "Field :cursor cannot be combined with the offset parameter."                                               |
| An invalid cursor                                     | HTTP 400 "Field :cursor is not a valid pagination cursor."                                                           |
| `use_cursor=1` on `get_labels`                        | Ordinary offset envelope: the endpoint ignores cursor pagination                                                     |
| `view=compact`                                        | Exactly the documented compact fields on cases, runs, milestones, sections, and suites                               |
| `view=bogus`                                          | HTTP 400                                                                                                             |
| `fields=id,title`                                     | Rows with only `id` and `title`; the next link keeps `fields`                                                        |
| `get_cases_count`, `get_bdds_count`                   | `{ count, pages, requests }`; `pages` follows a supplied `limit`                                                     |
| `get_test_states_for_run`                             | `results` envelope with full result rows, in offset and cursor modes                                                 |
| Run `status_id`, `label_id`, `priority_id`            | HTTP 400 "Filter '<name>' is not supported for get_runs"                                                             |
| Run `assignedto_id`, `updated_after`, `updated_by`    | Accepted                                                                                                             |
| Result `updated_by` on all three routes               | HTTP 400 "Filter 'updated_by' is not supported for <endpoint>"                                                       |
| Result `assignedto_id`, `created_by`, `updated_after` | Accepted on all three routes                                                                                         |
| Plan and BDD `updated_after`                          | Accepted                                                                                                             |
| Compact `get_results_for_run`                         | The documented fields and an undocumented `case_id`                                                                  |
| Smoke test of the built client                        | Cursor and offset aggregates of 725 cases agree; compact, field-selection, and count reads report no schema mismatch |

### Live write check (2026-12-03)

A second check sent write operations to the same instance. All writes stayed in throwaway projects. Each project was deleted after the check.
The check saved status codes, server error messages, response keys, value types, and counts. It saved no records, instance URL, or credentials.

| Check                                                              | Result                                                                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `update_results` without a path parameter                          | HTTP 400 "Field :run_id is a required field." (also with `run_id` in the body)                               |
| `update_results/{run_id}` with valid entries                       | HTTP 200; list of the updated result rows; the new values round-trip                                         |
| `update_results/{run_id}` with one unknown or foreign result       | HTTP 400 "...contains one or more invalid results..."; no entry applied                                      |
| `update_results/{run_id}` with status Untested, or empty `results` | HTTP 400                                                                                                     |
| `update_results/{run_id}` with the key `result`                    | HTTP 400 "Field :results cannot be empty"                                                                    |
| `add_cases_to_run`                                                 | The run, with one test for each distinct case ID                                                             |
| `rerun_run` without a body, and with `status_ids` and `name`       | A new run that copies all tests, or only the tests with the given status                                     |
| `rerun_run` on a closed run                                        | A new run                                                                                                    |
| `rerun_run` on a run of a plan                                     | HTTP 403 "...Please use API endpoints for test plan entries."                                                |
| `rerun_plan` without a body, and with `name`                       | A new plan with the same entries                                                                             |
| `delete_attachments_for_run`, `delete_attachments_for_plan`        | `{ deleted_count }`; the plan count includes the attachments of its runs                                     |
| Attachment deletes on a closed run without the flag                | HTTP 200 with an `error` body; nothing deleted                                                               |
| Attachment deletes on a closed run with the flag                   | Single delete: HTTP 200 without a body. Run delete: `{ deleted_count }`                                      |
| `delete_project`                                                   | HTTP 200; the project stays readable. A second call: HTTP 400 "This project is already queued for deletion." |
| `get_attachments_for_run` after one upload                         | Two rows for the one upload (`size: 2`)                                                                      |
| Schema check of all responses                                      | No mismatch other than the refused-delete `error` body                                                       |

### Remaining gaps

- Datasets, groups, roles, and variables keep response-driven pagination. The introduction now lists them under offset and cursor pagination, but the client sends no request controls to them.
- The introduction lists `get_attachments_for_section`, `get_all_runs`, and `get_all_suites`. No reference article documents their paths or parameters.
- The count methods do not send `limit`, although the checked instance used it to compute `pages`.
- `get_attachments_for_run` can list one upload as two rows. The client returns the rows as the server sends them.
