import type { HandlerContext } from '../handler-context.js';
import type { GetCasesCountOptions } from '../../modules/cases.js';
import { IdParseError, parseId, parseIdList } from '../ids.js';
import {
    parseOptionalId,
    parseOptionalIdList,
    parseOptionalRefs,
    parseListProjection,
    parseOptionalTimestamp,
} from '../filters.js';
import { getPaginatedRequestOptions, outputPaginated, getPageRequestOptions } from '../pagination.js';

export async function handleCaseGet(ctx: HandlerContext): Promise<void> {
    const id = parseId(ctx.args.pathParams[0], 'case id');
    ctx.out(await ctx.client.cases.getCase(id));
}

/** Parse the `get_cases` filters that `case list` and `case count` share. */
function parseCaseFilters(ctx: HandlerContext): GetCasesCountOptions {
    const suiteId = parseOptionalId(ctx.args.suiteId, '--suite-id');
    const sectionId = parseOptionalId(ctx.args.sectionId, '--section-id');
    const typeId = parseOptionalIdList(ctx.args.typeId, '--type-id');
    const priorityId = parseOptionalIdList(ctx.args.priorityId, '--priority-id');
    const templateId = parseOptionalIdList(ctx.args.templateId, '--template-id');
    const milestoneId = parseOptionalIdList(ctx.args.milestoneId, '--milestone-id');
    const createdAfter = parseOptionalId(ctx.args.createdAfter, '--created-after');
    const createdBefore = parseOptionalId(ctx.args.createdBefore, '--created-before');
    const createdBy = parseOptionalIdList(ctx.args.createdBy, '--created-by');
    const updatedAfter = parseOptionalTimestamp(ctx.args.updatedAfter, '--updated-after');
    const updatedBefore = parseOptionalId(ctx.args.updatedBefore, '--updated-before');
    const updatedBy = parseOptionalIdList(ctx.args.updatedBy, '--updated-by');
    const labelId = parseOptionalIdList(ctx.args.labelId, '--label-id');
    const statusId = parseOptionalIdList(ctx.args.statusId, '--status-id');
    const assignedtoId = parseOptionalIdList(ctx.args.assignedtoId, '--assignedto-id');
    const refs = parseOptionalRefs(ctx.args.refs);
    return {
        ...(suiteId !== undefined && { suiteId }),
        ...(sectionId !== undefined && { sectionId }),
        ...(typeId !== undefined && { typeId }),
        ...(priorityId !== undefined && { priorityId }),
        ...(templateId !== undefined && { templateId }),
        ...(milestoneId !== undefined && { milestoneId }),
        ...(createdAfter !== undefined && { createdAfter }),
        ...(createdBefore !== undefined && { createdBefore }),
        ...(createdBy !== undefined && { createdBy }),
        ...(ctx.args.filter !== undefined && { filter: ctx.args.filter }),
        ...(updatedAfter !== undefined && { updatedAfter }),
        ...(updatedBefore !== undefined && { updatedBefore }),
        ...(updatedBy !== undefined && { updatedBy }),
        ...(labelId !== undefined && { labelId }),
        ...(statusId !== undefined && { statusId }),
        ...(assignedtoId !== undefined && { assignedtoId }),
        ...(refs !== undefined && { refs }),
    };
}

export async function handleCaseList(ctx: HandlerContext): Promise<void> {
    const pid = parseId(ctx.args.projectId, '--project-id');
    const filters = { ...parseCaseFilters(ctx), ...parseListProjection(ctx.args) };
    const pageOptions = {
        ...filters,
        ...getPageRequestOptions(ctx.pagination),
    };
    await outputPaginated(ctx, {
        items: () => ctx.client.cases.getCases(pid, pageOptions),
        page: () => ctx.client.cases.getCasesPage(pid, pageOptions),
        all: () =>
            ctx.client.cases.getAllCases(pid, {
                ...filters,
                ...getPaginatedRequestOptions(ctx.pagination),
            }),
    });
}

export async function handleCaseCount(ctx: HandlerContext): Promise<void> {
    const pid = parseId(ctx.args.projectId, '--project-id');
    ctx.out(await ctx.client.cases.getCasesCount(pid, parseCaseFilters(ctx)));
}

export async function handleCaseTitles(ctx: HandlerContext): Promise<void> {
    const caseIds = parseIdList(ctx.args.pathParams[0], 'case_ids');
    if (caseIds === undefined) {
        throw new IdParseError('case_ids must be a comma-separated list of positive integers (got: none)');
    }
    ctx.out(await ctx.client.cases.getCaseTitles(caseIds));
}

export async function handleCaseHistory(ctx: HandlerContext): Promise<void> {
    const id = parseId(ctx.args.pathParams[0], 'case id');
    const pageOptions = {
        ...getPageRequestOptions(ctx.pagination),
    };
    await outputPaginated(ctx, {
        items: () => ctx.client.cases.getHistoryForCase(id, pageOptions),
        page: () => ctx.client.cases.getHistoryForCasePage(id, pageOptions),
        all: () => ctx.client.cases.getAllHistoryForCase(id, getPaginatedRequestOptions(ctx.pagination)),
    });
}
