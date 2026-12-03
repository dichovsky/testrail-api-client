import { TestRailClientCore } from '../client-core.js';
import type { ListViewOptions, Suite, SoftDeleteOptions, CompactView, FullRows } from '../types.js';
import { SuiteCompactSchema, SuiteSchema, SoftDeletePreviewSchema, type SuiteCompact } from '../schemas.js';
import type { AddSuitePayload, SoftDeletePreview, UpdateSuitePayload } from '../schemas.js';
import { validateId } from '../validation.js';
import { buildEndpoint } from '../url.js';
import type { CursorPaginationOptions, Page, PaginatedRequestOptions } from '../pagination.js';
import { createPaginatedListExecutor, prepareProjection } from './paginated-list.js';

export interface GetSuitesOptions extends CursorPaginationOptions {
    limit?: number;
    offset?: number;
}

export type GetAllSuitesOptions = Omit<GetSuitesOptions, 'limit' | 'offset'> & PaginatedRequestOptions;

export const SUITES_PAGINATION = createPaginatedListExecutor<
    { readonly projectId: number },
    GetSuitesOptions & ListViewOptions,
    GetAllSuitesOptions & ListViewOptions,
    Suite
>({
    operations: ['get_suites'],
    collectionKey: 'suites',
    itemSchema: SuiteSchema,
    compactItemSchema: SuiteCompactSchema,
    response: 'envelope',
    requestControls: true,
    cursor: true,
    prepare: ({ projectId }, options) => {
        validateId(projectId, 'projectId');
        const { query, projection } = prepareProjection(options, { view: true });
        return { operation: 'get_suites', pathParameters: [projectId], query, projection };
    },
});

export class SuiteModule {
    constructor(private readonly client: TestRailClientCore) {}

    /**
     * Get a suite by ID.
     * @throws {TestRailValidationError} When suiteId is invalid
     * @throws {TestRailApiError} When the API request fails
     * @testrail GET get_suite/{suite_id}
     */
    async getSuite(suiteId: number): Promise<Suite> {
        validateId(suiteId, 'suiteId');
        return this.client.request<Suite>({
            method: 'GET',
            endpoint: `get_suite/${suiteId}`,
            schema: SuiteSchema,
        });
    }

    /**
     * Get the suites from one TestRail response for a project.
     * @throws {TestRailValidationError} When projectId is invalid
     * @throws {TestRailApiError} When the API request fails
     * @testrail GET get_suites/{project_id}
     */
    async getSuites(projectId: number, options: GetSuitesOptions & CompactView): Promise<SuiteCompact[]>;
    async getSuites(projectId: number, options?: GetSuitesOptions & FullRows): Promise<Suite[]>;
    async getSuites(projectId: number, options: GetSuitesOptions & ListViewOptions): Promise<(Suite | SuiteCompact)[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getSuites(projectId: number, options?: GetSuitesOptions): Promise<Suite[]>;
    async getSuites(
        projectId: number,
        options?: GetSuitesOptions & ListViewOptions,
    ): Promise<Suite[] | SuiteCompact[]> {
        return SUITES_PAGINATION.items(this.client, { projectId }, options);
    }

    /** Get one response page. When TestRail sends pagination metadata, the method keeps it. */
    async getSuitesPage(projectId: number, options: GetSuitesOptions & CompactView): Promise<Page<SuiteCompact>>;
    async getSuitesPage(projectId: number, options?: GetSuitesOptions & FullRows): Promise<Page<Suite>>;
    async getSuitesPage(
        projectId: number,
        options: GetSuitesOptions & ListViewOptions,
    ): Promise<Page<Suite | SuiteCompact>>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getSuitesPage(projectId: number, options?: GetSuitesOptions): Promise<Page<Suite>>;
    async getSuitesPage(
        projectId: number,
        options?: GetSuitesOptions & ListViewOptions,
    ): Promise<Page<Suite | SuiteCompact>> {
        return SUITES_PAGINATION.page(this.client, { projectId }, options);
    }

    /** Get all suites. The configured pagination safety limits apply. */
    async getAllSuites(projectId: number, options: GetAllSuitesOptions & CompactView): Promise<SuiteCompact[]>;
    async getAllSuites(projectId: number, options?: GetAllSuitesOptions & FullRows): Promise<Suite[]>;
    async getAllSuites(
        projectId: number,
        options: GetAllSuitesOptions & ListViewOptions,
    ): Promise<(Suite | SuiteCompact)[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getAllSuites(projectId: number, options?: GetAllSuitesOptions): Promise<Suite[]>;
    async getAllSuites(
        projectId: number,
        options?: GetAllSuitesOptions & ListViewOptions,
    ): Promise<Suite[] | SuiteCompact[]> {
        return SUITES_PAGINATION.all(this.client, { projectId }, options);
    }

    /**
     * Add a suite to a project.
     * @throws {TestRailValidationError} When projectId is invalid
     * @throws {TestRailApiError} When the API request fails
     * @testrail POST add_suite/{project_id}
     */
    async addSuite(projectId: number, payload: AddSuitePayload): Promise<Suite> {
        validateId(projectId, 'projectId');
        return this.client.request<Suite>({
            method: 'POST',
            endpoint: `add_suite/${projectId}`,
            schema: SuiteSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /**
     * Update a suite.
     * @throws {TestRailValidationError} When suiteId is invalid
     * @throws {TestRailApiError} When the API request fails
     * @testrail POST update_suite/{suite_id}
     */
    async updateSuite(suiteId: number, payload: UpdateSuitePayload): Promise<Suite> {
        validateId(suiteId, 'suiteId');
        return this.client.request<Suite>({
            method: 'POST',
            endpoint: `update_suite/${suiteId}`,
            schema: SuiteSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /**
     * Delete a suite and all of its contents (sections, cases, runs, plans).
     * Pass `{ soft: true }` to request the TestRail server-side preview
     * (`soft=1`). The client still sends the request, but TestRail deletes no
     * data. TestRail returns counts of affected entities. Soft mode requires
     * TestRail 6.5 or later.
     *
     * @throws {TestRailValidationError} When suiteId is invalid
     * @throws {TestRailApiError} When the API request fails
     * @testrail POST delete_suite/{suite_id}
     */
    async deleteSuite(suiteId: number, options: SoftDeleteOptions & { soft: true }): Promise<SoftDeletePreview>;
    async deleteSuite(suiteId: number, options?: SoftDeleteOptions & { soft?: false }): Promise<void>;
    // General overload: dynamic boolean `soft` → union return.
    async deleteSuite(suiteId: number, options: SoftDeleteOptions): Promise<void | SoftDeletePreview>;
    async deleteSuite(suiteId: number, options?: SoftDeleteOptions): Promise<void | SoftDeletePreview> {
        validateId(suiteId, 'suiteId');
        const soft = options?.soft === true;
        const endpoint = buildEndpoint(`delete_suite/${suiteId}`, {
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
