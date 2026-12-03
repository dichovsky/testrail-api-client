import type { HandlerContext } from '../handler-context.js';
import type { DeleteAttachmentsOptions } from '../../modules/attachments.js';
import { parseId, parseEntryId, parseAttachmentId } from '../ids.js';
import { setupUpload, uploadPayload } from '../upload.js';
import { executeDestructive } from '../destructive.js';

export async function handleAttachmentAddToCase(ctx: HandlerContext): Promise<void> {
    const caseId = parseId(ctx.args.pathParams[0], 'case_id');
    const upload = await setupUpload(ctx, 'attachment add-to-case', { caseId });
    if (upload === null) return;
    ctx.out(await ctx.client.attachments.addAttachmentToCase(caseId, uploadPayload(upload), upload.filename));
}

export async function handleAttachmentAddToResult(ctx: HandlerContext): Promise<void> {
    const resultId = parseId(ctx.args.pathParams[0], 'result_id');
    const upload = await setupUpload(ctx, 'attachment add-to-result', { resultId });
    if (upload === null) return;
    ctx.out(await ctx.client.attachments.addAttachmentToResult(resultId, uploadPayload(upload), upload.filename));
}

export async function handleAttachmentAddToRun(ctx: HandlerContext): Promise<void> {
    const runId = parseId(ctx.args.pathParams[0], 'run_id');
    const upload = await setupUpload(ctx, 'attachment add-to-run', { runId });
    if (upload === null) return;
    ctx.out(await ctx.client.attachments.addAttachmentToRun(runId, uploadPayload(upload), upload.filename));
}

export async function handleAttachmentAddToPlan(ctx: HandlerContext): Promise<void> {
    const planId = parseId(ctx.args.pathParams[0], 'plan_id');
    const upload = await setupUpload(ctx, 'attachment add-to-plan', { planId });
    if (upload === null) return;
    ctx.out(await ctx.client.attachments.addAttachmentToPlan(planId, uploadPayload(upload), upload.filename));
}

export async function handleAttachmentAddToPlanEntry(ctx: HandlerContext): Promise<void> {
    const planId = parseId(ctx.args.pathParams[0], 'plan_id');
    const entryId = parseEntryId(ctx.args.pathParams[1], 'entry_id');
    const upload = await setupUpload(ctx, 'attachment add-to-plan-entry', { planId, entryId });
    if (upload === null) return;
    ctx.out(
        await ctx.client.attachments.addAttachmentToPlanEntry(planId, entryId, uploadPayload(upload), upload.filename),
    );
}

/** `--from-closed` sends `delete_attachments_from_closed: true` (TestRail 10.9+). */
function deleteAttachmentsOptions(ctx: HandlerContext): DeleteAttachmentsOptions {
    return ctx.args.fromClosed === true ? { deleteAttachmentsFromClosed: true } : {};
}

/**
 * Destructive: deletes the attachment permanently. TestRail's
 * `delete_attachment` has no `soft=1` preview, so `--soft` is rejected.
 *
 * Hand-written rather than factory-created because `attachment_id` accepts
 * both positive integers (older/Cloud) and UUID strings (TestRail 7.1+);
 * `createDestructiveHandler` uses `parseId` (integer-only) for all path
 * params and cannot express this mixed type without bending the factory.
 */
export async function handleAttachmentDelete(ctx: HandlerContext): Promise<void> {
    const attachmentId = parseAttachmentId(ctx.args.pathParams[0], 'attachment_id');
    const options = deleteAttachmentsOptions(ctx);
    await executeDestructive(ctx, {
        preview: () => ({
            dryRun: true,
            action: 'attachment delete',
            attachmentId,
            ...options,
            destructive: true,
        }),
        call: () => ctx.client.attachments.deleteAttachment(attachmentId, options),
        formatResult: () => ({ attachmentId, deleted: true }),
    });
}

/**
 * The `deletedCount` output field of a bulk attachment delete. Advisory validation can
 * return any successful body, and the deletion has already happened, so a
 * body without a non-negative integer count omits the count instead of
 * failing. The SDK throws for a refusal body (`error`), so this function never
 * receives one.
 */
function deletedCount(result: unknown): { deletedCount?: unknown } {
    const count =
        typeof result === 'object' && result !== null
            ? (result as { deleted_count?: unknown }).deleted_count
            : undefined;
    // Omit the key, not only its value: table, csv, and yaml output list every own key.
    return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? { deletedCount: count } : {};
}

/** Delete all attachments of a run, its tests, and its results (TestRail 10.9+). */
export async function handleAttachmentDeleteForRun(ctx: HandlerContext): Promise<void> {
    const runId = parseId(ctx.args.pathParams[0], 'run_id');
    const options = deleteAttachmentsOptions(ctx);
    await executeDestructive(ctx, {
        preview: () => ({ dryRun: true, action: 'attachment delete-for-run', runId, ...options, destructive: true }),
        call: () => ctx.client.attachments.deleteAttachmentsForRun(runId, options),
        formatResult: (result) => ({ runId, deleted: true, ...deletedCount(result) }),
    });
}

/** Delete all attachments of a plan, its runs, tests, and results (TestRail 10.9+). */
export async function handleAttachmentDeleteForPlan(ctx: HandlerContext): Promise<void> {
    const planId = parseId(ctx.args.pathParams[0], 'plan_id');
    const options = deleteAttachmentsOptions(ctx);
    await executeDestructive(ctx, {
        preview: () => ({ dryRun: true, action: 'attachment delete-for-plan', planId, ...options, destructive: true }),
        call: () => ctx.client.attachments.deleteAttachmentsForPlan(planId, options),
        formatResult: (result) => ({ planId, deleted: true, ...deletedCount(result) }),
    });
}
