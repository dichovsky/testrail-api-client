import type { HandlerContext } from '../handler-context.js';
import type { GetResultsForRunOptions, GetResultsOptions } from '../../types.js';
import { parseId, parseIdList } from '../ids.js';
import {
    parseOptionalId,
    parseOptionalIdList,
    parseListFields,
    parseListProjection,
    parseOptionalTimestamp,
} from '../filters.js';
import { getPageRequestOptions, getPaginatedRequestOptions, outputPaginated } from '../pagination.js';

export async function handleResultList(ctx: HandlerContext): Promise<void> {
    const rid = parseId(ctx.args.runId, '--run-id');
    const filters = buildResultForRunFilters(ctx);
    const pageOptions = { ...filters, ...getPageRequestOptions(ctx.pagination) };
    await outputPaginated(ctx, {
        items: () => ctx.client.results.getResultsForRun(rid, pageOptions),
        page: () => ctx.client.results.getResultsForRunPage(rid, pageOptions),
        all: () =>
            ctx.client.results.getAllResultsForRun(rid, {
                ...filters,
                ...getPaginatedRequestOptions(ctx.pagination),
            }),
    });
}

/**
 * Parse the TestRail 10.8 filters that all three result-list endpoints share.
 */
function buildSharedResultFilters(
    ctx: HandlerContext,
): Pick<GetResultsOptions, 'assignedtoId' | 'createdBy' | 'updatedAfter'> {
    const assignedtoId = parseOptionalIdList(ctx.args.assignedtoId, '--assignedto-id');
    const createdBy = parseOptionalIdList(ctx.args.createdBy, '--created-by');
    const updatedAfter = parseOptionalTimestamp(ctx.args.updatedAfter, '--updated-after');
    return {
        ...(assignedtoId !== undefined && { assignedtoId }),
        ...(createdBy !== undefined && { createdBy }),
        ...(updatedAfter !== undefined && { updatedAfter }),
    };
}

/**
 * Build the shared `GetResultsOptions` filters from CLI args. Used by both
 * `result list-for-test` and `result list-for-case` so flag shape stays
 * uniform across the two per-id read endpoints.
 *
 * `status_id` and `defects_filter` are supported by all three result-list
 * endpoints. `get_results_for_run` additionally supports created-date filters.
 */
function buildResultFilters(ctx: HandlerContext): Omit<GetResultsOptions, 'limit' | 'offset'> {
    const statusId = parseIdList(ctx.args.statusId, '--status-id');
    const defectsFilter = ctx.args.defectsFilter;
    return {
        ...(statusId !== undefined && { status_id: statusId }),
        ...(defectsFilter !== undefined && { defects_filter: defectsFilter }),
        ...buildSharedResultFilters(ctx),
        ...parseListFields(ctx.args),
    };
}

function buildResultForRunFilters(ctx: HandlerContext): Omit<GetResultsForRunOptions, 'limit' | 'offset'> {
    const statusId = parseIdList(ctx.args.statusId, '--status-id');
    const defectsFilter = ctx.args.defectsFilter;
    const createdAfter = parseOptionalId(ctx.args.createdAfter, '--created-after');
    const createdBefore = parseOptionalId(ctx.args.createdBefore, '--created-before');
    return {
        ...(createdAfter !== undefined && { createdAfter }),
        ...(createdBefore !== undefined && { createdBefore }),
        ...(statusId !== undefined && { statusId }),
        ...(defectsFilter !== undefined && { defectsFilter }),
        ...buildSharedResultFilters(ctx),
        ...parseListProjection(ctx.args),
    };
}

export async function handleResultListForTest(ctx: HandlerContext): Promise<void> {
    const testId = parseId(ctx.args.pathParams[0], 'test id');
    const filters = buildResultFilters(ctx);
    const pageOptions: GetResultsOptions = { ...filters, ...getPageRequestOptions(ctx.pagination) };
    await outputPaginated(ctx, {
        items: () => ctx.client.results.getResults(testId, pageOptions),
        page: () => ctx.client.results.getResultsPage(testId, pageOptions),
        all: () =>
            ctx.client.results.getAllResults(testId, {
                ...filters,
                ...getPaginatedRequestOptions(ctx.pagination),
            }),
    });
}

export async function handleResultListForCase(ctx: HandlerContext): Promise<void> {
    const runId = parseId(ctx.args.pathParams[0], 'run id');
    const caseId = parseId(ctx.args.pathParams[1], 'case id');
    const filters = buildResultFilters(ctx);
    const pageOptions: GetResultsOptions = { ...filters, ...getPageRequestOptions(ctx.pagination) };
    await outputPaginated(ctx, {
        items: () => ctx.client.results.getResultsForCase(runId, caseId, pageOptions),
        page: () => ctx.client.results.getResultsForCasePage(runId, caseId, pageOptions),
        all: () =>
            ctx.client.results.getAllResultsForCase(runId, caseId, {
                ...filters,
                ...getPaginatedRequestOptions(ctx.pagination),
            }),
    });
}

export async function handleResultTestStates(ctx: HandlerContext): Promise<void> {
    const rid = parseId(ctx.args.runId, '--run-id');
    const pageOptions = getPageRequestOptions(ctx.pagination);
    await outputPaginated(ctx, {
        items: () => ctx.client.results.getTestStatesForRun(rid, pageOptions),
        page: () => ctx.client.results.getTestStatesForRunPage(rid, pageOptions),
        all: () => ctx.client.results.getAllTestStatesForRun(rid, getPaginatedRequestOptions(ctx.pagination)),
    });
}
