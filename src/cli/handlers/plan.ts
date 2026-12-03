import type { HandlerContext } from '../handler-context.js';
import { parseId } from '../ids.js';
import { getPaginatedRequestOptions, outputPaginated, getPageRequestOptions } from '../pagination.js';
import {
    parseOptionalBoolean,
    parseOptionalId,
    parseOptionalIdList,
    parseOptionalSingleRef,
    parseListView,
    parseOptionalTimestamp,
} from '../filters.js';

export async function handlePlanGet(ctx: HandlerContext): Promise<void> {
    const id = parseId(ctx.args.pathParams[0], 'plan_id');
    ctx.out(await ctx.client.plans.getPlan(id));
}

export async function handlePlanList(ctx: HandlerContext): Promise<void> {
    const pid = parseId(ctx.args.projectId, '--project-id');
    const createdAfter = parseOptionalId(ctx.args.createdAfter, '--created-after');
    const createdBefore = parseOptionalId(ctx.args.createdBefore, '--created-before');
    const createdBy = parseOptionalIdList(ctx.args.createdBy, '--created-by');
    const isCompleted = parseOptionalBoolean(ctx.args.isCompleted, '--is-completed');
    const milestoneId = parseOptionalIdList(ctx.args.milestoneId, '--milestone-id');
    const refs = parseOptionalSingleRef(ctx.args.refs);
    const updatedAfter = parseOptionalTimestamp(ctx.args.updatedAfter, '--updated-after');
    const filters = {
        ...(createdAfter !== undefined && { createdAfter }),
        ...(createdBefore !== undefined && { createdBefore }),
        ...(createdBy !== undefined && { createdBy }),
        ...(isCompleted !== undefined && { isCompleted }),
        ...(milestoneId !== undefined && { milestoneId }),
        ...(refs !== undefined && { refs }),
        ...(updatedAfter !== undefined && { updatedAfter }),
        ...parseListView(ctx.args),
    };
    const pageOptions = {
        ...filters,
        ...getPageRequestOptions(ctx.pagination),
    };
    await outputPaginated(ctx, {
        items: () => ctx.client.plans.getPlans(pid, pageOptions),
        page: () => ctx.client.plans.getPlansPage(pid, pageOptions),
        all: () =>
            ctx.client.plans.getAllPlans(pid, {
                ...filters,
                ...getPaginatedRequestOptions(ctx.pagination),
            }),
    });
}
