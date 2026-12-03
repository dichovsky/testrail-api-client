import { z } from 'zod';
import { TestRailClientCore } from '../client-core.js';
import { HTTP_OK_STATUS } from '../constants.js';
import { TestRailApiError, TestRailValidationError } from '../errors.js';
import type { CursorPaginationOptions, Page, PaginatedRequestOptions } from '../pagination.js';
import type {
    AddResultPayload,
    AddResultsForCasesPayload,
    AddResultsPayload,
    EditResultPayload,
    UpdateResultsPayload,
} from '../schemas.js';
import { ResultCompactSchema, ResultSchema, type ResultCompact } from '../schemas.js';
import type {
    GetResultsForRunOptions,
    GetResultsOptions,
    Result,
    FieldSelection,
    CompactView,
    FullRows,
    ListViewOptions,
    FieldSelectionOptions,
} from '../types.js';
import { serializeIdFilter } from '../utils.js';
import { validateId, validateTimestamp } from '../validation.js';
import { createPaginatedListExecutor, prepareProjection } from './paginated-list.js';

export interface GetAllResultsOptions extends Omit<GetResultsOptions, 'limit' | 'offset'>, PaginatedRequestOptions {}

export interface GetAllResultsForRunOptions
    extends Omit<GetResultsForRunOptions, 'limit' | 'offset'>, PaginatedRequestOptions {}

/** Pagination controls for the TestRail 10.9+ `get_test_states_for_run` endpoint. It has no filters. */
export interface GetTestStatesForRunOptions extends CursorPaginationOptions {
    /** Maximum number of test states to return. */
    limit?: number;
    /** Pagination offset. */
    offset?: number;
}

export type GetAllTestStatesForRunOptions = Omit<GetTestStatesForRunOptions, 'limit' | 'offset'> &
    PaginatedRequestOptions;

interface ResultsPaginationArgs {
    readonly operation: 'get_results';
    readonly testId: number;
}

interface ResultsForCasePaginationArgs {
    readonly operation: 'get_results_for_case';
    readonly runId: number;
    readonly caseId: number;
}

interface ResultsForRunPaginationArgs {
    readonly operation: 'get_results_for_run';
    readonly runId: number;
}

type ResultPaginationArgs = ResultsPaginationArgs | ResultsForCasePaginationArgs | ResultsForRunPaginationArgs;

export const RESULTS_PAGINATION = createPaginatedListExecutor<
    ResultPaginationArgs,
    GetResultsForRunOptions & ListViewOptions & FieldSelectionOptions,
    GetAllResultsForRunOptions & ListViewOptions & FieldSelectionOptions,
    Result
>({
    operations: ['get_results', 'get_results_for_case', 'get_results_for_run'],
    collectionKey: 'results',
    itemSchema: ResultSchema,
    compactItemSchema: ResultCompactSchema,
    response: 'envelope',
    requestControls: true,
    cursor: true,
    prepare: (args, options) => {
        let pathParameters: readonly number[];
        switch (args.operation) {
            case 'get_results':
                validateId(args.testId, 'testId');
                pathParameters = [args.testId];
                break;
            case 'get_results_for_case':
                validateId(args.runId, 'runId');
                validateId(args.caseId, 'caseId');
                pathParameters = [args.runId, args.caseId];
                break;
            case 'get_results_for_run':
                validateId(args.runId, 'runId');
                pathParameters = [args.runId];
                break;
        }

        const includeCreatedFilters = args.operation === 'get_results_for_run';
        const createdAfter = includeCreatedFilters ? (options?.createdAfter ?? options?.created_after) : undefined;
        const createdBefore = includeCreatedFilters ? (options?.createdBefore ?? options?.created_before) : undefined;
        // TestRail 10.8 documents `created_by` on all three routes. The
        // snake_case alias stays limited to the run route, where it existed.
        const createdBy = options?.createdBy ?? (includeCreatedFilters ? options?.created_by : undefined);
        const statusId = options?.statusId ?? options?.status_id;
        validateTimestamp(createdAfter, 'createdAfter');
        validateTimestamp(createdBefore, 'createdBefore');
        const updatedAfter = options?.updatedAfter;
        validateTimestamp(updatedAfter, 'updatedAfter');
        // TestRail documents the compact view only for `get_results_for_run`.
        const { query: projectionQuery, projection } = prepareProjection(options, {
            view: includeCreatedFilters,
            fields: true,
        });

        return {
            operation: args.operation,
            pathParameters,
            query: {
                created_after: createdAfter,
                created_before: createdBefore,
                created_by: serializeIdFilter(createdBy, 'createdBy'),
                status_id: serializeIdFilter(statusId, 'statusId'),
                defects_filter: options?.defectsFilter ?? options?.defects_filter,
                assignedto_id: serializeIdFilter(options?.assignedtoId, 'assignedtoId'),
                updated_after: updatedAfter,
                ...projectionQuery,
            },
            projection,
        };
    },
});

export const TEST_STATES_PAGINATION = createPaginatedListExecutor<
    { readonly runId: number },
    GetTestStatesForRunOptions,
    GetAllTestStatesForRunOptions,
    Result
>({
    operations: ['get_test_states_for_run'],
    collectionKey: 'results',
    itemSchema: ResultSchema,
    response: 'envelope',
    requestControls: true,
    cursor: true,
    prepare: ({ runId }) => {
        validateId(runId, 'runId');
        return { operation: 'get_test_states_for_run', pathParameters: [runId] };
    },
});

export class ResultModule {
    constructor(private readonly client: TestRailClientCore) {}

    /** @testrail GET get_results/{test_id} */
    async getResults(testId: number, options: GetResultsOptions & FieldSelection): Promise<Partial<Result>[]>;
    async getResults(testId: number, options?: GetResultsOptions & FullRows): Promise<Result[]>;
    async getResults(testId: number, options: GetResultsOptions & FieldSelectionOptions): Promise<Partial<Result>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getResults(testId: number, options?: GetResultsOptions): Promise<Result[]>;
    async getResults(
        testId: number,
        options?: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Result[] | Partial<Result>[]> {
        return RESULTS_PAGINATION.items(this.client, { operation: 'get_results', testId }, options);
    }

    /** Fetch one normalized results-for-test page. */
    async getResultsPage(testId: number, options: GetResultsOptions & FieldSelection): Promise<Page<Partial<Result>>>;
    async getResultsPage(testId: number, options?: GetResultsOptions & FullRows): Promise<Page<Result>>;
    async getResultsPage(
        testId: number,
        options: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Page<Partial<Result>>>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getResultsPage(testId: number, options?: GetResultsOptions): Promise<Page<Result>>;
    async getResultsPage(
        testId: number,
        options?: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Page<Result | Partial<Result>>> {
        return RESULTS_PAGINATION.page(this.client, { operation: 'get_results', testId }, options);
    }

    /** Fetch all results-for-test pages. Explicit aggregate safety limits apply. */
    async getAllResults(testId: number, options: GetAllResultsOptions & FieldSelection): Promise<Partial<Result>[]>;
    async getAllResults(testId: number, options?: GetAllResultsOptions & FullRows): Promise<Result[]>;
    async getAllResults(
        testId: number,
        options: GetAllResultsOptions & FieldSelectionOptions,
    ): Promise<Partial<Result>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getAllResults(testId: number, options?: GetAllResultsOptions): Promise<Result[]>;
    async getAllResults(
        testId: number,
        options?: GetAllResultsOptions & FieldSelectionOptions,
    ): Promise<Result[] | Partial<Result>[]> {
        return RESULTS_PAGINATION.all(this.client, { operation: 'get_results', testId }, options);
    }

    /** @testrail GET get_results_for_case/{run_id}/{case_id} */
    async getResultsForCase(
        runId: number,
        caseId: number,
        options: GetResultsOptions & FieldSelection,
    ): Promise<Partial<Result>[]>;
    async getResultsForCase(runId: number, caseId: number, options?: GetResultsOptions & FullRows): Promise<Result[]>;
    async getResultsForCase(
        runId: number,
        caseId: number,
        options: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Partial<Result>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getResultsForCase(runId: number, caseId: number, options?: GetResultsOptions): Promise<Result[]>;
    async getResultsForCase(
        runId: number,
        caseId: number,
        options?: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Result[] | Partial<Result>[]> {
        return RESULTS_PAGINATION.items(this.client, { operation: 'get_results_for_case', runId, caseId }, options);
    }

    /** Fetch one normalized results-for-case page. */
    async getResultsForCasePage(
        runId: number,
        caseId: number,
        options: GetResultsOptions & FieldSelection,
    ): Promise<Page<Partial<Result>>>;
    async getResultsForCasePage(
        runId: number,
        caseId: number,
        options?: GetResultsOptions & FullRows,
    ): Promise<Page<Result>>;
    async getResultsForCasePage(
        runId: number,
        caseId: number,
        options: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Page<Partial<Result>>>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getResultsForCasePage(runId: number, caseId: number, options?: GetResultsOptions): Promise<Page<Result>>;
    async getResultsForCasePage(
        runId: number,
        caseId: number,
        options?: GetResultsOptions & FieldSelectionOptions,
    ): Promise<Page<Result | Partial<Result>>> {
        return RESULTS_PAGINATION.page(this.client, { operation: 'get_results_for_case', runId, caseId }, options);
    }

    /** Fetch all results-for-case pages. Explicit aggregate safety limits apply. */
    async getAllResultsForCase(
        runId: number,
        caseId: number,
        options: GetAllResultsOptions & FieldSelection,
    ): Promise<Partial<Result>[]>;
    async getAllResultsForCase(
        runId: number,
        caseId: number,
        options?: GetAllResultsOptions & FullRows,
    ): Promise<Result[]>;
    async getAllResultsForCase(
        runId: number,
        caseId: number,
        options: GetAllResultsOptions & FieldSelectionOptions,
    ): Promise<Partial<Result>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getAllResultsForCase(runId: number, caseId: number, options?: GetAllResultsOptions): Promise<Result[]>;
    async getAllResultsForCase(
        runId: number,
        caseId: number,
        options?: GetAllResultsOptions & FieldSelectionOptions,
    ): Promise<Result[] | Partial<Result>[]> {
        return RESULTS_PAGINATION.all(this.client, { operation: 'get_results_for_case', runId, caseId }, options);
    }

    /** @testrail GET get_results_for_run/{run_id} */
    async getResultsForRun(
        runId: number,
        options: GetResultsForRunOptions & FieldSelection,
    ): Promise<Partial<Result>[]>;
    async getResultsForRun(runId: number, options: GetResultsForRunOptions & CompactView): Promise<ResultCompact[]>;
    async getResultsForRun(runId: number, options?: GetResultsForRunOptions & FullRows): Promise<Result[]>;
    async getResultsForRun(
        runId: number,
        options: GetResultsForRunOptions & (ListViewOptions | FieldSelectionOptions),
    ): Promise<Partial<Result>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getResultsForRun(runId: number, options?: GetResultsForRunOptions): Promise<Result[]>;
    async getResultsForRun(
        runId: number,
        options?: GetResultsForRunOptions & ListViewOptions & FieldSelectionOptions,
    ): Promise<Result[] | ResultCompact[] | Partial<Result>[]> {
        return RESULTS_PAGINATION.items(this.client, { operation: 'get_results_for_run', runId }, options);
    }

    /** Fetch one normalized results-for-run page. */
    async getResultsForRunPage(
        runId: number,
        options: GetResultsForRunOptions & FieldSelection,
    ): Promise<Page<Partial<Result>>>;
    async getResultsForRunPage(
        runId: number,
        options: GetResultsForRunOptions & CompactView,
    ): Promise<Page<ResultCompact>>;
    async getResultsForRunPage(runId: number, options?: GetResultsForRunOptions & FullRows): Promise<Page<Result>>;
    async getResultsForRunPage(
        runId: number,
        options: GetResultsForRunOptions & (ListViewOptions | FieldSelectionOptions),
    ): Promise<Page<Partial<Result>>>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getResultsForRunPage(runId: number, options?: GetResultsForRunOptions): Promise<Page<Result>>;
    async getResultsForRunPage(
        runId: number,
        options?: GetResultsForRunOptions & ListViewOptions & FieldSelectionOptions,
    ): Promise<Page<Result | ResultCompact | Partial<Result>>> {
        return RESULTS_PAGINATION.page(this.client, { operation: 'get_results_for_run', runId }, options);
    }

    /** Fetch all results-for-run pages. Explicit aggregate safety limits apply. */
    async getAllResultsForRun(
        runId: number,
        options: GetAllResultsForRunOptions & FieldSelection,
    ): Promise<Partial<Result>[]>;
    async getAllResultsForRun(
        runId: number,
        options: GetAllResultsForRunOptions & CompactView,
    ): Promise<ResultCompact[]>;
    async getAllResultsForRun(runId: number, options?: GetAllResultsForRunOptions & FullRows): Promise<Result[]>;
    async getAllResultsForRun(
        runId: number,
        options: GetAllResultsForRunOptions & (ListViewOptions | FieldSelectionOptions),
    ): Promise<Partial<Result>[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getAllResultsForRun(runId: number, options?: GetAllResultsForRunOptions): Promise<Result[]>;
    async getAllResultsForRun(
        runId: number,
        options?: GetAllResultsForRunOptions & ListViewOptions & FieldSelectionOptions,
    ): Promise<Result[] | ResultCompact[] | Partial<Result>[]> {
        return RESULTS_PAGINATION.all(this.client, { operation: 'get_results_for_run', runId }, options);
    }

    /**
     * Get the latest result of each test in a run, without the result
     * history. Requires TestRail 10.9 or later.
     * @testrail GET get_test_states_for_run/{run_id}
     */
    async getTestStatesForRun(runId: number, options?: GetTestStatesForRunOptions): Promise<Result[]> {
        return TEST_STATES_PAGINATION.items(this.client, { runId }, options);
    }

    /** Fetch one normalized test-states page. */
    async getTestStatesForRunPage(runId: number, options?: GetTestStatesForRunOptions): Promise<Page<Result>> {
        return TEST_STATES_PAGINATION.page(this.client, { runId }, options);
    }

    /** Fetch all test-state pages. Explicit aggregate safety limits apply. */
    async getAllTestStatesForRun(runId: number, options?: GetAllTestStatesForRunOptions): Promise<Result[]> {
        return TEST_STATES_PAGINATION.all(this.client, { runId }, options);
    }

    /** @testrail POST add_result/{test_id} */
    async addResult(testId: number, payload: AddResultPayload): Promise<Result> {
        validateId(testId, 'testId');
        return this.client.request<Result>({
            method: 'POST',
            endpoint: `add_result/${testId}`,
            schema: ResultSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST add_result_for_case/{run_id}/{case_id} */
    async addResultForCase(runId: number, caseId: number, payload: AddResultPayload): Promise<Result> {
        validateId(runId, 'runId');
        validateId(caseId, 'caseId');
        return this.client.request<Result>({
            method: 'POST',
            endpoint: `add_result_for_case/${runId}/${caseId}`,
            schema: ResultSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST add_results_for_cases/{run_id} */
    async addResultsForCases(runId: number, payload: AddResultsForCasesPayload): Promise<Result[]> {
        validateId(runId, 'runId');
        return this.client.request<Result[]>({
            method: 'POST',
            endpoint: `add_results_for_cases/${runId}`,
            schema: z.array(ResultSchema),
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST add_results/{run_id} */
    async addResults(runId: number, payload: AddResultsPayload): Promise<Result[]> {
        validateId(runId, 'runId');
        return this.client.request<Result[]>({
            method: 'POST',
            endpoint: `add_results/${runId}`,
            schema: z.array(ResultSchema),
            body: { kind: 'json', data: payload },
        });
    }

    /**
     * Partially update an existing result (TestRail 10.4+).
     * @testrail POST edit_result/{result_id}
     */
    async editResult(resultId: number, payload: EditResultPayload): Promise<Result> {
        validateId(resultId, 'resultId');
        const fields: unknown = payload;
        // A JS caller can pass a string or an array, whose `Object.values` are
        // characters or elements; only a plain object carries result fields.
        if (
            typeof fields !== 'object' ||
            fields === null ||
            Array.isArray(fields) ||
            !Object.values(fields).some((value) => value !== undefined)
        ) {
            throw new TestRailValidationError('At least one result field is required');
        }
        return this.client.request<Result>({
            method: 'POST',
            endpoint: `edit_result/${resultId}`,
            schema: ResultSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /**
     * Update many existing results of one run in one request. Each entry
     * changes only the supplied fields, like `editResult()`. Returns the
     * updated results. Requires TestRail 10.8 or later.
     *
     * The TestRail reference documents partial success. A checked 10.10.2
     * server rejected the whole request with HTTP 400 for an unknown or
     * foreign result ID or an Untested status. Other errors and other server
     * versions can apply some entries, so read the affected results before
     * you retry a failed or uncertain batch.
     *
     * The TestRail reference omits `run_id` and documents a partial-success
     * response. TestRail 10.10 requires `run_id` in the path and returns the
     * updated results (live check, 2026-12-03).
     *
     * @throws {TestRailApiError} When a successful response is not a list. The
     * write outcome is indeterminate, and callers must not retry the write
     * blindly.
     *
     * @testrail POST update_results/{run_id}
     */
    async updateResults(runId: number, payload: UpdateResultsPayload): Promise<Result[]> {
        validateId(runId, 'runId');
        const results: unknown = (payload as { results?: unknown } | undefined)?.results;
        if (!Array.isArray(results) || results.length === 0) {
            throw new TestRailValidationError('results must contain at least one result update');
        }
        for (const [index, entry] of (results as readonly unknown[]).entries()) {
            validateId((entry as { result_id?: number } | undefined)?.result_id, `results[${index}].result_id`);
        }
        const raw = await this.client.request<unknown>({
            method: 'POST',
            endpoint: `update_results/${runId}`,
            schema: z.array(ResultSchema),
            body: { kind: 'json', data: payload },
        });
        // A non-list success body does not show which updates TestRail applied.
        if (!Array.isArray(raw)) {
            throw new TestRailApiError(
                HTTP_OK_STATUS,
                'update_results succeeded but returned an unrecognized response; write outcome is indeterminate',
                raw,
            );
        }
        return raw as Result[];
    }
}
