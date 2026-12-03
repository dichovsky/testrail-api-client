import { TestRailClientCore } from '../client-core.js';
import { serializeIdFilter } from '../utils.js';
import type {
    Run,
    GetRunsOptions,
    SoftDeleteOptions,
    FieldSelection,
    CompactView,
    FullRows,
    ListViewOptions,
    FieldSelectionOptions,
} from '../types.js';
import type {
    AddCasesToRunPayload,
    AddRunPayload,
    RerunRunPayload,
    UpdateRunPayload,
    SoftDeletePreview,
} from '../schemas.js';
import { RunCompactSchema, RunSchema, SoftDeletePreviewSchema, type RunCompact } from '../schemas.js';
import { UPDATED_AFTER_RANGE, validateId, validateIdList, validateTimestamp } from '../validation.js';
import { buildEndpoint } from '../url.js';
import type { Page, PaginatedRequestOptions } from '../pagination.js';
import { createPaginatedListExecutor, prepareProjection } from './paginated-list.js';

export type GetAllRunsOptions = Omit<GetRunsOptions, 'limit' | 'offset'> & PaginatedRequestOptions;

export const RUNS_PAGINATION = createPaginatedListExecutor<
    { readonly projectId: number },
    GetRunsOptions & ListViewOptions & FieldSelectionOptions,
    GetAllRunsOptions & ListViewOptions & FieldSelectionOptions,
    Run
>({
    operations: ['get_runs'],
    collectionKey: 'runs',
    itemSchema: RunSchema,
    compactItemSchema: RunCompactSchema,
    response: 'envelope',
    requestControls: true,
    cursor: true,
    prepare: ({ projectId }, options) => {
        validateId(projectId, 'projectId');
        const { query: projectionQuery, projection } = prepareProjection(options, { view: true, fields: true });
        const {
            createdAfter,
            createdBefore,
            createdBy,
            includePlanRuns,
            isCompleted,
            milestoneId,
            refs,
            refsFilter,
            suiteId,
            assignedtoId,
            updatedAfter,
            updatedBy,
        } = options ?? {};
        validateTimestamp(createdAfter, 'createdAfter');
        validateTimestamp(createdBefore, 'createdBefore');
        validateTimestamp(updatedAfter, 'updatedAfter', UPDATED_AFTER_RANGE);
        return {
            operation: 'get_runs',
            pathParameters: [projectId],
            query: {
                created_after: createdAfter,
                created_before: createdBefore,
                created_by: serializeIdFilter(createdBy, 'createdBy'),
                include_plan_runs: includePlanRuns !== undefined ? (includePlanRuns ? 1 : 0) : undefined,
                is_completed: isCompleted !== undefined ? (isCompleted ? 1 : 0) : undefined,
                milestone_id: serializeIdFilter(milestoneId, 'milestoneId'),
                refs: refs ?? refsFilter,
                refs_filter: refs === undefined ? refsFilter : undefined,
                suite_id: serializeIdFilter(suiteId, 'suiteId'),
                assignedto_id: serializeIdFilter(assignedtoId, 'assignedtoId'),
                updated_after: updatedAfter,
                updated_by: serializeIdFilter(updatedBy, 'updatedBy'),
                ...projectionQuery,
            },
            projection,
        };
    },
});

export class RunModule {
    constructor(private readonly client: TestRailClientCore) {}

    /** @testrail GET get_run/{run_id} */
    async getRun(runId: number): Promise<Run> {
        validateId(runId, 'runId');
        return this.client.request<Run>({ method: 'GET', endpoint: `get_run/${runId}`, schema: RunSchema });
    }

    /** @testrail GET get_runs/{project_id} */
    async getRuns(projectId: number, options: GetRunsOptions & FieldSelection): Promise<Partial<Run>[]>;
    async getRuns(projectId: number, options: GetRunsOptions & CompactView): Promise<RunCompact[]>;
    async getRuns(projectId: number, options?: GetRunsOptions & FullRows): Promise<Run[]>;
    async getRuns(
        projectId: number,
        options: GetRunsOptions & (ListViewOptions | FieldSelectionOptions),
    ): Promise<Partial<Run>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getRuns(projectId: number, options?: GetRunsOptions): Promise<Run[]>;
    async getRuns(
        projectId: number,
        options?: GetRunsOptions & ListViewOptions & FieldSelectionOptions,
    ): Promise<Run[] | RunCompact[] | Partial<Run>[]> {
        return RUNS_PAGINATION.items(this.client, { projectId }, options);
    }

    /** Get one response page. When TestRail sends pagination metadata, the method keeps it. */
    async getRunsPage(projectId: number, options: GetRunsOptions & FieldSelection): Promise<Page<Partial<Run>>>;
    async getRunsPage(projectId: number, options: GetRunsOptions & CompactView): Promise<Page<RunCompact>>;
    async getRunsPage(projectId: number, options?: GetRunsOptions & FullRows): Promise<Page<Run>>;
    async getRunsPage(
        projectId: number,
        options: GetRunsOptions & (ListViewOptions | FieldSelectionOptions),
    ): Promise<Page<Partial<Run>>>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getRunsPage(projectId: number, options?: GetRunsOptions): Promise<Page<Run>>;
    async getRunsPage(
        projectId: number,
        options?: GetRunsOptions & ListViewOptions & FieldSelectionOptions,
    ): Promise<Page<Run | RunCompact | Partial<Run>>> {
        return RUNS_PAGINATION.page(this.client, { projectId }, options);
    }

    /** Get all runs. The configured pagination safety limits apply. */
    async getAllRuns(projectId: number, options: GetAllRunsOptions & FieldSelection): Promise<Partial<Run>[]>;
    async getAllRuns(projectId: number, options: GetAllRunsOptions & CompactView): Promise<RunCompact[]>;
    async getAllRuns(projectId: number, options?: GetAllRunsOptions & FullRows): Promise<Run[]>;
    async getAllRuns(
        projectId: number,
        options: GetAllRunsOptions & (ListViewOptions | FieldSelectionOptions),
    ): Promise<Partial<Run>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getAllRuns(projectId: number, options?: GetAllRunsOptions): Promise<Run[]>;
    async getAllRuns(
        projectId: number,
        options?: GetAllRunsOptions & ListViewOptions & FieldSelectionOptions,
    ): Promise<Run[] | RunCompact[] | Partial<Run>[]> {
        return RUNS_PAGINATION.all(this.client, { projectId }, options);
    }

    /** @testrail POST add_run/{project_id} */
    async addRun(projectId: number, payload: AddRunPayload): Promise<Run> {
        validateId(projectId, 'projectId');
        return this.client.request<Run>({
            method: 'POST',
            endpoint: `add_run/${projectId}`,
            schema: RunSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST update_run/{run_id} */
    async updateRun(runId: number, payload: UpdateRunPayload): Promise<Run> {
        validateId(runId, 'runId');
        return this.client.request<Run>({
            method: 'POST',
            endpoint: `update_run/${runId}`,
            schema: RunSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /**
     * Create a new run from an existing run, like the Rerun button in the
     * TestRail UI. TestRail does not change the source run. Without a payload,
     * the new run copies all cases, the name, and the milestone. TestRail
     * rejects a run that belongs to a test plan; use `plans.rerunPlan()`.
     * Requires TestRail 10.9 or later.
     * @testrail POST rerun_run/{run_id}
     */
    async rerunRun(runId: number, payload: RerunRunPayload = {}): Promise<Run> {
        validateId(runId, 'runId');
        const { milestone_id: milestoneId, status_ids: statusIds } = payload ?? {};
        // `null` is the documented "no milestone" value.
        if (milestoneId !== undefined && milestoneId !== null) validateId(milestoneId, 'milestoneId');
        if (statusIds !== undefined && !(Array.isArray(statusIds) && statusIds.length === 0)) {
            validateIdList(statusIds, 'statusIds');
        }
        return this.client.request<Run>({
            method: 'POST',
            endpoint: `rerun_run/${runId}`,
            schema: RunSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /**
     * Append cases to the case selection of an existing run. Unlike
     * `updateRun()`, this method does not replace the selection. TestRail
     * removes duplicate IDs and returns the updated run. A run that uses
     * dynamic filters changes to a static selection. Requires TestRail 10.9 or
     * later.
     * @testrail POST add_cases_to_run/{run_id}
     */
    async addCasesToRun(runId: number, payload: AddCasesToRunPayload): Promise<Run> {
        validateId(runId, 'runId');
        validateIdList((payload as { case_ids?: number[] } | undefined)?.case_ids as number[], 'caseIds');
        return this.client.request<Run>({
            method: 'POST',
            endpoint: `add_cases_to_run/${runId}`,
            schema: RunSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST close_run/{run_id} */
    async closeRun(runId: number): Promise<Run> {
        validateId(runId, 'runId');
        return this.client.request<Run>({
            method: 'POST',
            endpoint: `close_run/${runId}`,
            schema: RunSchema,
        });
    }

    /**
     * Delete a test run and all associated test results. Pass
     * `{ soft: true }` to request the TestRail server-side preview
     * (`soft=1`). The client still sends the request, but TestRail deletes no
     * data. TestRail returns counts of affected entities. Soft mode requires
     * TestRail 6.5 or later.
     *
     * @testrail POST delete_run/{run_id}
     */
    async deleteRun(runId: number, options: SoftDeleteOptions & { soft: true }): Promise<SoftDeletePreview>;
    async deleteRun(runId: number, options?: SoftDeleteOptions & { soft?: false }): Promise<void>;
    // General overload: accepts a `SoftDeleteOptions` variable with a
    // boolean `soft` computed at runtime; returns the union.
    async deleteRun(runId: number, options: SoftDeleteOptions): Promise<void | SoftDeletePreview>;
    async deleteRun(runId: number, options?: SoftDeleteOptions): Promise<void | SoftDeletePreview> {
        validateId(runId, 'runId');
        const soft = options?.soft === true;
        const endpoint = buildEndpoint(`delete_run/${runId}`, {
            ...(soft && { soft: 1 }),
        });
        const result = await this.client.request<SoftDeletePreview>({
            method: 'POST',
            endpoint,
            ...(soft && { schema: SoftDeletePreviewSchema }),
        });
        if (soft) return result;
    }
}
