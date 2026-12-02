import type { HandlerContext } from '../handler-context.js';
import { parseId } from '../ids.js';
import { getPaginatedRequestOptions, outputPaginated, getPageRequestOptions } from '../pagination.js';
import { parseOptionalView } from '../filters.js';

export async function handleSuiteGet(ctx: HandlerContext): Promise<void> {
    const id = parseId(ctx.args.pathParams[0], 'suite id');
    ctx.out(await ctx.client.suites.getSuite(id));
}

export async function handleSuiteList(ctx: HandlerContext): Promise<void> {
    const pid = parseId(ctx.args.projectId, '--project-id');
    const view = parseOptionalView(ctx.args.view);
    const filters = { ...(view !== undefined && { view }) };
    const pageOptions = { ...filters, ...getPageRequestOptions(ctx.pagination) };
    const hasOptions = Object.keys(pageOptions).length > 0;
    await outputPaginated(ctx, {
        items: () => (hasOptions ? ctx.client.suites.getSuites(pid, pageOptions) : ctx.client.suites.getSuites(pid)),
        page: () => ctx.client.suites.getSuitesPage(pid, pageOptions),
        all: () => ctx.client.suites.getAllSuites(pid, { ...filters, ...getPaginatedRequestOptions(ctx.pagination) }),
    });
}
