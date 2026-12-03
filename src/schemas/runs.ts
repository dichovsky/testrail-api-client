import { z } from 'zod';
import { zObject, type KnownResponse } from './common.js';
import { DynamicFiltersPayloadSchema } from './metadata.js';

// ── Run Schema ────────────────────────────────────────────────────────────────

export const RunSchema = zObject({
    id: z.number(),
    suite_id: z.number(),
    name: z.string(),
    description: z.string().nullish(),
    milestone_id: z.number().nullish(),
    assignedto_id: z.number().nullish(),
    include_all: z.boolean(),
    is_completed: z.boolean(),
    completed_on: z.number().nullish(),
    config: z.string().nullish(),
    config_ids: z.array(z.number()).nullish(),
    passed_count: z.number(),
    blocked_count: z.number(),
    untested_count: z.number(),
    retest_count: z.number(),
    failed_count: z.number(),
    custom_status1_count: z.number().nullish(),
    custom_status2_count: z.number().nullish(),
    custom_status3_count: z.number().nullish(),
    custom_status4_count: z.number().nullish(),
    custom_status5_count: z.number().nullish(),
    custom_status6_count: z.number().nullish(),
    custom_status7_count: z.number().nullish(),
    project_id: z.number(),
    plan_id: z.number().nullish(),
    created_on: z.number(),
    created_by: z.number(),
    refs: z.string().nullish(),
    url: z.string(),
    // SPEC #2.1.5 — TestRail timestamp fields. `updated_on` requires TestRail 6.5.2+;
    // `start_on` / `due_on` are ungated in the docs but emit only when set. `.nullish()`
    // per field — the inferred type is `number | null | undefined` (omitted vs explicit
    // null vs typed Unix timestamp).
    start_on: z.number().nullish(),
    due_on: z.number().nullish(),
    updated_on: z.number().nullish(),
    // Plan-entry context fields. NOT documented on the `get_run` response in the
    // current TestRail API reference; observed on runs returned inside `get_plan`
    // entries where each run carries the parent entry's GUID (string, matching
    // `PlanEntrySchema.id`) and the run's index within that entry. Standalone runs
    // returned by `get_run` / `get_runs` omit both keys. `.nullish()` is the only
    // safe modelling.
    entry_id: z.string().nullish(),
    entry_index: z.number().nullish(),
    // Live-instance audit (R-EXTRA): the server emits these on `get_run` /
    // `get_runs` but they were previously unmodeled. `is_archived` was observed
    // as a boolean and `archived_on` as `null` (epoch when set, by analogy to
    // `completed_on`). `dynamic_filters` has appeared on the wire, but its
    // response shape has not been captured. Keep it deliberately wide instead
    // of reusing the stricter caller-supplied payload schema: TestRail response
    // shapes can differ from their corresponding request bodies.
    // All three remain `.nullish()` for older servers and unset selections.
    is_archived: z.boolean().nullish(),
    archived_on: z.number().nullish(),
    dynamic_filters: z.unknown().nullish(),
    // Dataset selected for this run. Present in TestRail 10.7's documented
    // get_run/get_runs and nested plan-entry response examples.
    dataset_id: z.number().nullish(),
    // TestRail 10.9+: the version or build that was tested.
    version: z.string().nullish(),
    // Observed on TestRail 10.10.2 `get_run` / `get_runs` responses. The
    // TestRail 10.8+ `updated_by` list filter matches this field.
    updated_by: z.number().nullish(),
});

// Row of the TestRail 10.10 compact view (`view=compact`) of `get_runs`. The
// field list matches the documentation and a 10.10.2 response.
export const RunCompactSchema = zObject({
    id: z.number(),
    name: z.string(),
    suite_id: z.number().nullish(),
    is_completed: z.boolean(),
    milestone_id: z.number().nullish(),
    passed_count: z.number(),
    failed_count: z.number(),
    untested_count: z.number(),
    updated_on: z.number().nullish(),
});

export type RunCompact = KnownResponse<typeof RunCompactSchema>;

// ── Run write payloads ────────────────────────────────────────────────────────

export const AddRunPayloadSchema = zObject({
    name: z.string(),
    suite_id: z.number().optional(),
    description: z.string().optional(),
    milestone_id: z.number().optional(),
    assignedto_id: z.number().optional(),
    include_all: z.boolean().optional(),
    case_ids: z.array(z.number()).optional(),
    refs: z.string().optional(),
    start_on: z.number().optional(),
    due_on: z.number().optional(),
    dynamic_filters: DynamicFiltersPayloadSchema.optional(),
    // TestRail 10.9+: the version or build to test, for example "1.0 RC1".
    version: z.string().optional(),
});

export type AddRunPayload = z.infer<typeof AddRunPayloadSchema>;

export const UpdateRunPayloadSchema = zObject({
    name: z.string().optional(),
    description: z.string().optional(),
    milestone_id: z.number().optional(),
    assignedto_id: z.number().optional(),
    include_all: z.boolean().optional(),
    case_ids: z.array(z.number()).optional(),
    refs: z.string().optional(),
    start_on: z.number().optional(),
    due_on: z.number().optional(),
    dynamic_filters: DynamicFiltersPayloadSchema.optional(),
    // TestRail 10.9+. `update_run` accepts the `add_run` fields except `suite_id`.
    version: z.string().optional(),
});

export type UpdateRunPayload = z.infer<typeof UpdateRunPayloadSchema>;

// ── Rerun and append cases (TestRail 10.9+) ──────────────────────────────────

// `rerun_run` creates a new run from an existing run. All fields are optional;
// `{}` copies all cases with the same name and milestone. `milestone_id: null`
// creates the run without a milestone.
export const RerunRunPayloadSchema = zObject({
    name: z.string().optional(),
    milestone_id: z.number().int().positive().nullable().optional(),
    status_ids: z.array(z.number().int().positive()).optional(),
    copy_assignees: z.boolean().optional(),
    copy_ai_priority: z.boolean().optional(),
});

export type RerunRunPayload = z.infer<typeof RerunRunPayloadSchema>;

// `add_cases_to_run` appends cases to the selection of an existing run.
// TestRail removes duplicate IDs.
export const AddCasesToRunPayloadSchema = zObject({
    case_ids: z.array(z.number().int().positive()).min(1),
});

export type AddCasesToRunPayload = z.infer<typeof AddCasesToRunPayloadSchema>;
