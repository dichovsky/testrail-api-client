import type { HandlerContext } from '../handler-context.js';
import { parseOptionalBoolean, parseOptionalId, parseListView, parseOptionalTimestamp } from '../filters.js';
import { parseId } from '../ids.js';
import { getPaginatedRequestOptions, outputPaginated, getPageRequestOptions } from '../pagination.js';

export async function handleMilestoneGet(ctx: HandlerContext): Promise<void> {
    const id = parseId(ctx.args.pathParams[0], 'milestone id');
    ctx.out(await ctx.client.milestones.getMilestone(id));
}

export async function handleMilestoneList(ctx: HandlerContext): Promise<void> {
    const pid = parseId(ctx.args.projectId, '--project-id');
    const isCompleted = parseOptionalBoolean(ctx.args.isCompleted, '--is-completed');
    const isStarted = parseOptionalBoolean(ctx.args.isStarted, '--is-started');
    const updatedAfter = parseOptionalTimestamp(ctx.args.updatedAfter, '--updated-after');
    const updatedBy = parseOptionalId(ctx.args.updatedBy, '--updated-by');
    const filters = {
        ...(isCompleted !== undefined && { isCompleted }),
        ...(isStarted !== undefined && { isStarted }),
        ...(updatedAfter !== undefined && { updatedAfter }),
        ...(updatedBy !== undefined && { updatedBy }),
        ...parseListView(ctx.args),
    };
    const pageOptions = {
        ...filters,
        ...getPageRequestOptions(ctx.pagination),
    };
    await outputPaginated(ctx, {
        items: () => ctx.client.milestones.getMilestones(pid, pageOptions),
        page: () => ctx.client.milestones.getMilestonesPage(pid, pageOptions),
        all: () =>
            ctx.client.milestones.getAllMilestones(pid, {
                ...filters,
                ...getPaginatedRequestOptions(ctx.pagination),
            }),
    });
}
