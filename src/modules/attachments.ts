import { z } from 'zod';
import { TestRailClientCore } from '../client-core.js';
import { HTTP_OK_STATUS } from '../constants.js';
import type { Attachment, UploadFileInput } from '../types.js';
import { AttachmentSchema, DeleteAttachmentsResponseSchema, type DeleteAttachmentsResponse } from '../schemas.js';
import { TestRailApiError, TestRailValidationError } from '../errors.js';
import type { RequestBody } from '../http-pipeline-types.js';
import { validateId, validateEntryId, validateAttachmentId } from '../validation.js';
import type { CursorPaginationOptions, Page, PaginatedRequestOptions } from '../pagination.js';
import { listOf, unwrapList } from './list.js';
import { createPaginatedListExecutor } from './paginated-list.js';
import { withMultipartUpload } from '../upload-lifetime.js';

/**
 * Optional pagination parameters. TestRail documents these parameters for
 * case-, run-, and plan-scoped attachment lists. The test-scoped method keeps
 * its historical support for these options, even though the current upstream
 * documentation does not include them.
 */
export interface GetAttachmentsOptions {
    /** Maximum number of attachments to return (TestRail's server default is 250). */
    limit?: number;
    /** Pagination offset (TestRail's server default is 0). */
    offset?: number;
}

/**
 * Pagination controls for the case-, run-, and plan-scoped attachment lists,
 * which also document cursor pagination (TestRail 10.10+).
 */
export interface GetCursorAttachmentsOptions extends GetAttachmentsOptions, CursorPaginationOptions {}

export type GetAllAttachmentsOptions = PaginatedRequestOptions & CursorPaginationOptions;

/** Options for the attachment delete methods. */
export interface DeleteAttachmentsOptions {
    /**
     * `true` also deletes attachments of closed or archived runs and plans.
     * The user needs the Delete Attachments permission and the Delete
     * Attachments in Closed/Archived Runs permission; administrators are not
     * exempt. TestRail defaults to `false`. Requires TestRail 10.9 or later.
     */
    deleteAttachmentsFromClosed?: boolean;
}

/** Build the optional JSON body. Without the option, the request has no body, as before TestRail 10.9. */
function deleteAttachmentsBody(options: DeleteAttachmentsOptions | undefined): { body?: RequestBody } {
    const fromClosed = options?.deleteAttachmentsFromClosed;
    if (fromClosed === undefined) return {};
    if (typeof fromClosed !== 'boolean') {
        throw new TestRailValidationError('deleteAttachmentsFromClosed must be a boolean');
    }
    return { body: { kind: 'json', data: { delete_attachments_from_closed: fromClosed } } };
}

/**
 * TestRail 10.10 answers a refused attachment delete, for example on a closed
 * run without `deleteAttachmentsFromClosed`, with HTTP 200 and an `error` body.
 * It deletes nothing, so the client reports a failure.
 */
function rejectRefusedDelete<T>(response: T, operation: string): T {
    const error: unknown = (response as { error?: unknown } | null | undefined)?.error;
    if (typeof error === 'string') {
        // The server text can name instance data, and the CLI prints the
        // message. It stays in `response` only.
        throw new TestRailApiError(
            HTTP_OK_STATUS,
            `${operation} was refused by TestRail and deleted nothing; the server reason is in the error response`,
            response,
        );
    }
    return response;
}

// The refusal body is a documented outcome here, not a schema mismatch. Thus,
// a strict mismatch hook does not hide the refusal as an indeterminate write.
const BULK_DELETE_OUTCOME_SCHEMA = z.union([
    DeleteAttachmentsResponseSchema,
    z.object({ error: z.string() }).passthrough(),
]);

type AttachmentPaginationArgs =
    | { readonly operation: 'get_attachments_for_case'; readonly caseId: number }
    | { readonly operation: 'get_attachments_for_run'; readonly runId: number }
    | { readonly operation: 'get_attachments_for_plan'; readonly planId: number }
    | { readonly operation: 'get_attachments_for_test'; readonly testId: number };

export const ATTACHMENTS_PAGINATION = createPaginatedListExecutor<
    AttachmentPaginationArgs,
    GetCursorAttachmentsOptions,
    GetAllAttachmentsOptions,
    Attachment
>({
    operations: [
        'get_attachments_for_case',
        'get_attachments_for_plan',
        'get_attachments_for_run',
        { operation: 'get_attachments_for_test', registered: false },
    ],
    collectionKey: 'attachments',
    itemSchema: AttachmentSchema,
    response: 'envelope',
    requestControls: true,
    cursor: true,
    prepare: (args) => {
        switch (args.operation) {
            case 'get_attachments_for_case':
                validateId(args.caseId, 'caseId');
                return { operation: args.operation, pathParameters: [args.caseId] };
            case 'get_attachments_for_run':
                validateId(args.runId, 'runId');
                return { operation: args.operation, pathParameters: [args.runId] };
            case 'get_attachments_for_plan':
                validateId(args.planId, 'planId');
                return { operation: args.operation, pathParameters: [args.planId] };
            case 'get_attachments_for_test':
                validateId(args.testId, 'testId');
                return { operation: args.operation, pathParameters: [args.testId] };
        }
    },
});

export class AttachmentModule {
    constructor(private readonly client: TestRailClientCore) {}

    /** @testrail GET get_attachments_for_case/{case_id} */
    async getAttachmentsForCase(caseId: number, options?: GetCursorAttachmentsOptions): Promise<Attachment[]> {
        return ATTACHMENTS_PAGINATION.items(this.client, { operation: 'get_attachments_for_case', caseId }, options);
    }

    /** Fetch one normalized case-attachment page. */
    async getAttachmentsForCasePage(caseId: number, options?: GetCursorAttachmentsOptions): Promise<Page<Attachment>> {
        return ATTACHMENTS_PAGINATION.page(this.client, { operation: 'get_attachments_for_case', caseId }, options);
    }

    /** Fetch all case-attachment pages. Explicit aggregate safety limits apply. */
    async getAllAttachmentsForCase(caseId: number, options?: GetAllAttachmentsOptions): Promise<Attachment[]> {
        return ATTACHMENTS_PAGINATION.all(this.client, { operation: 'get_attachments_for_case', caseId }, options);
    }

    /** @testrail GET get_attachments_for_run/{run_id} */
    async getAttachmentsForRun(runId: number, options?: GetCursorAttachmentsOptions): Promise<Attachment[]> {
        return ATTACHMENTS_PAGINATION.items(this.client, { operation: 'get_attachments_for_run', runId }, options);
    }

    /** Fetch one normalized run-attachment page. */
    async getAttachmentsForRunPage(runId: number, options?: GetCursorAttachmentsOptions): Promise<Page<Attachment>> {
        return ATTACHMENTS_PAGINATION.page(this.client, { operation: 'get_attachments_for_run', runId }, options);
    }

    /** Fetch all run-attachment pages. Explicit aggregate safety limits apply. */
    async getAllAttachmentsForRun(runId: number, options?: GetAllAttachmentsOptions): Promise<Attachment[]> {
        return ATTACHMENTS_PAGINATION.all(this.client, { operation: 'get_attachments_for_run', runId }, options);
    }

    /** @testrail GET get_attachments_for_test/{test_id} */
    async getAttachmentsForTest(testId: number, options?: GetAttachmentsOptions): Promise<Attachment[]> {
        // Test attachments document no cursor pagination: pass only limit and offset.
        const controls: GetAttachmentsOptions = {
            ...(options?.limit !== undefined && { limit: options.limit }),
            ...(options?.offset !== undefined && { offset: options.offset }),
        };
        return ATTACHMENTS_PAGINATION.items(this.client, { operation: 'get_attachments_for_test', testId }, controls);
    }

    /** @testrail GET get_attachments_for_plan/{plan_id} */
    async getAttachmentsForPlan(planId: number, options?: GetCursorAttachmentsOptions): Promise<Attachment[]> {
        return ATTACHMENTS_PAGINATION.items(this.client, { operation: 'get_attachments_for_plan', planId }, options);
    }

    /** Fetch one normalized plan-attachment page. */
    async getAttachmentsForPlanPage(planId: number, options?: GetCursorAttachmentsOptions): Promise<Page<Attachment>> {
        return ATTACHMENTS_PAGINATION.page(this.client, { operation: 'get_attachments_for_plan', planId }, options);
    }

    /** Fetch all plan-attachment pages. Explicit aggregate safety limits apply. */
    async getAllAttachmentsForPlan(planId: number, options?: GetAllAttachmentsOptions): Promise<Attachment[]> {
        return ATTACHMENTS_PAGINATION.all(this.client, { operation: 'get_attachments_for_plan', planId }, options);
    }

    /**
     * `entryId` is the GUID of the test plan entry (for example
     * `"3933d74b-…"`), as `getPlan(...).entries[].id` returns it. It is NOT a
     * numeric ID. The `{plan_id}/{entry_id}` path matches the plan-entry
     * endpoints (`updatePlanEntry`, `deletePlanEntry`). TestRail rejects a
     * numeric `entry_id` for this endpoint with HTTP 400 "Field :entry_id is
     * not a valid test plan entry". The TestRail Attachments documentation
     * incorrectly gives its type as `integer`.
     *
     * @testrail GET get_attachments_for_plan_entry/{plan_id}/{entry_id}
     */
    async getAttachmentsForPlanEntry(planId: number, entryId: string): Promise<Attachment[]> {
        validateId(planId, 'planId');
        validateEntryId(entryId);
        const raw = await this.client.request<Attachment[] | { attachments?: Attachment[] | null }>({
            method: 'GET',
            endpoint: `get_attachments_for_plan_entry/${planId}/${entryId}`,
            // Live-instance audit: get_attachments_for_plan_entry returns a BARE
            // top-level array; accept both shapes (mirrors getSharedSteps) and unwrap.
            schema: listOf('attachments', AttachmentSchema),
        });
        return unwrapList('attachments', raw);
    }

    /** @testrail GET get_attachment/{attachment_id} */
    async getAttachment(attachmentId: number | string): Promise<ArrayBuffer> {
        validateAttachmentId(attachmentId);
        return this.client.request<ArrayBuffer>({
            method: 'GET',
            endpoint: `get_attachment/${attachmentId}`,
            responseKind: 'binary',
        });
    }

    /** @testrail POST add_attachment_to_case/{case_id} */
    async addAttachmentToCase(caseId: number, file: UploadFileInput, filename: string): Promise<Attachment> {
        return withMultipartUpload({ kind: 'multipart', file, filename }, (body) => {
            validateId(caseId, 'caseId');
            return this.client.request<Attachment>({
                method: 'POST',
                endpoint: `add_attachment_to_case/${caseId}`,
                body,
            });
        });
    }

    /** @testrail POST add_attachment_to_result/{result_id} */
    async addAttachmentToResult(resultId: number, file: UploadFileInput, filename: string): Promise<Attachment> {
        return withMultipartUpload({ kind: 'multipart', file, filename }, (body) => {
            validateId(resultId, 'resultId');
            return this.client.request<Attachment>({
                method: 'POST',
                endpoint: `add_attachment_to_result/${resultId}`,
                body,
            });
        });
    }

    /** @testrail POST add_attachment_to_run/{run_id} */
    async addAttachmentToRun(runId: number, file: UploadFileInput, filename: string): Promise<Attachment> {
        return withMultipartUpload({ kind: 'multipart', file, filename }, (body) => {
            validateId(runId, 'runId');
            return this.client.request<Attachment>({
                method: 'POST',
                endpoint: `add_attachment_to_run/${runId}`,
                body,
            });
        });
    }

    /** @testrail POST add_attachment_to_plan/{plan_id} */
    async addAttachmentToPlan(planId: number, file: UploadFileInput, filename: string): Promise<Attachment> {
        return withMultipartUpload({ kind: 'multipart', file, filename }, (body) => {
            validateId(planId, 'planId');
            return this.client.request<Attachment>({
                method: 'POST',
                endpoint: `add_attachment_to_plan/${planId}`,
                body,
            });
        });
    }

    /**
     * `entryId` is the GUID of the test plan entry (see {@link getAttachmentsForPlanEntry}),
     * not a numeric ID. TestRail rejects a numeric value with HTTP 400.
     *
     * @testrail POST add_attachment_to_plan_entry/{plan_id}/{entry_id}
     */
    async addAttachmentToPlanEntry(
        planId: number,
        entryId: string,
        file: UploadFileInput,
        filename: string,
    ): Promise<Attachment> {
        return withMultipartUpload({ kind: 'multipart', file, filename }, (body) => {
            validateId(planId, 'planId');
            validateEntryId(entryId);
            return this.client.request<Attachment>({
                method: 'POST',
                endpoint: `add_attachment_to_plan_entry/${planId}/${entryId}`,
                body,
            });
        });
    }

    /** @testrail POST delete_attachment/{attachment_id} */
    async deleteAttachment(attachmentId: number | string, options?: DeleteAttachmentsOptions): Promise<void> {
        validateAttachmentId(attachmentId);
        const response = await this.client.request<unknown>({
            method: 'POST',
            endpoint: `delete_attachment/${attachmentId}`,
            ...deleteAttachmentsBody(options),
        });
        rejectRefusedDelete(response, 'delete_attachment');
    }

    /**
     * Delete all attachments of a run, including the attachments of its tests
     * and results. Returns the number of deleted attachments. Requires
     * TestRail 10.9 or later.
     * @testrail POST delete_attachments_for_run/{run_id}
     */
    async deleteAttachmentsForRun(
        runId: number,
        options?: DeleteAttachmentsOptions,
    ): Promise<DeleteAttachmentsResponse> {
        validateId(runId, 'runId');
        const response = await this.client.request<unknown>({
            method: 'POST',
            endpoint: `delete_attachments_for_run/${runId}`,
            schema: BULK_DELETE_OUTCOME_SCHEMA,
            ...deleteAttachmentsBody(options),
        });
        return rejectRefusedDelete(response, 'delete_attachments_for_run') as DeleteAttachmentsResponse;
    }

    /**
     * Delete all attachments of a plan, including the attachments of its runs,
     * tests, and results. Returns the number of deleted attachments. Requires
     * TestRail 10.9 or later.
     * @testrail POST delete_attachments_for_plan/{plan_id}
     */
    async deleteAttachmentsForPlan(
        planId: number,
        options?: DeleteAttachmentsOptions,
    ): Promise<DeleteAttachmentsResponse> {
        validateId(planId, 'planId');
        const response = await this.client.request<unknown>({
            method: 'POST',
            endpoint: `delete_attachments_for_plan/${planId}`,
            schema: BULK_DELETE_OUTCOME_SCHEMA,
            ...deleteAttachmentsBody(options),
        });
        return rejectRefusedDelete(response, 'delete_attachments_for_plan') as DeleteAttachmentsResponse;
    }
}
