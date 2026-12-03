import { MAX_PAGINATION_BYTES, MAX_PAGINATION_LIMIT, MAX_TIMEOUT_MS } from '../constants.js';
import {
    validatePaginationCursor,
    type CursorPaginationOptions,
    type PaginatedRequestOptions,
    type PaginationSafetyOptions,
} from '../pagination.js';
import type { RawCliPaginationArgs } from './flags.js';
import type { HandlerContext } from './handler-context.js';
import { paginationFor } from './metadata/paginated-endpoints.js';
import type { ActionSpec } from './metadata/types.js';

export type CliPaginationMode = 'items' | 'page' | 'all';

export interface CliPaginationOperations<T> {
    readonly items: () => Promise<T[]>;
    readonly page: () => Promise<unknown>;
    readonly all: () => Promise<T[]>;
}

export interface CliPaginationParsed {
    readonly mode: CliPaginationMode;
    readonly limit?: number;
    readonly offset?: number;
    readonly pageSize?: number;
    readonly startOffset?: number;
    readonly maxPages?: number;
    readonly maxItems?: number;
    readonly maxDurationMs?: number;
    readonly maxBytes?: number;
    /** Cursor mode (TestRail 10.10+): `--use-cursor`. Only with `--page` or `--all`. */
    readonly useCursor?: true;
    /** Cursor mode (TestRail 10.10+): `--cursor <cursor>`. Only with `--page` or `--all`. */
    readonly cursor?: string;
}

export type CliPaginationValidationResult =
    { readonly ok: true; readonly parsed: CliPaginationParsed } | { readonly ok: false; readonly error: string };

type ParsedPaginationAggregateProperty =
    'pageSize' | 'startOffset' | 'maxPages' | 'maxItems' | 'maxDurationMs' | 'maxBytes';

type ParsedPaginationArgs = Omit<CliPaginationParsed, 'mode' | 'useCursor' | 'cursor'>;

interface NumericFlag {
    readonly property: ParsedPaginationAggregateProperty;
    readonly flag: string;
    readonly allowZero: boolean;
    readonly maximum?: number;
}

const PAGE_SIZE_FLAG = {
    property: 'pageSize',
    flag: '--page-size',
    allowZero: false,
    maximum: MAX_PAGINATION_LIMIT,
} satisfies NumericFlag;
const START_OFFSET_FLAG = {
    property: 'startOffset',
    flag: '--start-offset',
    allowZero: true,
} satisfies NumericFlag;
const MAX_PAGES_FLAG = { property: 'maxPages', flag: '--max-pages', allowZero: false } satisfies NumericFlag;
const MAX_ITEMS_FLAG = { property: 'maxItems', flag: '--max-items', allowZero: false } satisfies NumericFlag;
const MAX_DURATION_FLAG = {
    property: 'maxDurationMs',
    flag: '--max-duration-ms',
    allowZero: false,
    maximum: MAX_TIMEOUT_MS,
} satisfies NumericFlag;
const MAX_BYTES_FLAG = {
    property: 'maxBytes',
    flag: '--max-bytes',
    allowZero: false,
    maximum: MAX_PAGINATION_BYTES,
} satisfies NumericFlag;

const NUMERIC_FLAGS: readonly NumericFlag[] = [
    PAGE_SIZE_FLAG,
    START_OFFSET_FLAG,
    MAX_PAGES_FLAG,
    MAX_ITEMS_FLAG,
    MAX_DURATION_FLAG,
    MAX_BYTES_FLAG,
];

function parseCanonicalInteger(raw: unknown, flag: string, allowZero: boolean, maximum?: number): number {
    if (typeof raw !== 'string') {
        throw new Error(`${flag} requires a value.`);
    }
    const pattern = allowZero ? /^(0|[1-9]\d*)$/ : /^[1-9]\d*$/;
    if (!pattern.test(raw)) {
        throw new Error(
            `${flag} must be ${
                allowZero ? 'a non-negative safe integer' : 'a positive safe integer'
            } (got: ${raw === '' ? '(empty)' : raw})`,
        );
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) throw new Error(`${flag} must be a safe integer (got: ${raw})`);
    if (maximum !== undefined && value > maximum) {
        throw new Error(`${flag} must not exceed ${maximum} (got: ${raw})`);
    }
    return value;
}

function parseOptional(args: RawCliPaginationArgs, definition: NumericFlag): number | undefined {
    const raw = args[definition.property];
    if (raw === undefined) return undefined;
    return parseCanonicalInteger(raw, definition.flag, definition.allowZero, definition.maximum);
}

/** Normalize validated argv pagination values for production dispatch and handler tests. */
export function parseCliPagination(args: RawCliPaginationArgs): CliPaginationParsed {
    const mode = getCliPaginationMode(args);
    // Items and page mode share one strict parser. `--all` takes neither flag
    // (validateCliPagination rejects the combination), so nothing is read.
    const limit =
        mode === 'all' || args.limit === undefined
            ? undefined
            : parseCanonicalInteger(args.limit, '--limit', false, MAX_PAGINATION_LIMIT);
    const offset =
        mode === 'all' || args.offset === undefined ? undefined : parseCanonicalInteger(args.offset, '--offset', true);
    const aggregate = NUMERIC_FLAGS.reduce<ParsedPaginationArgs>((parsed, definition) => {
        const value = parseOptional(args, definition);
        return value === undefined ? parsed : { ...parsed, [definition.property]: value };
    }, {});
    const cursor = parseCursorFlag(args.cursor);
    return {
        ...aggregate,
        ...(limit !== undefined && { limit }),
        ...(offset !== undefined && { offset }),
        ...(args.useCursor === true && { useCursor: true as const }),
        ...(cursor !== undefined && { cursor }),
        mode,
    };
}

function parseCursorFlag(raw: unknown): string | undefined {
    if (raw === undefined) return undefined;
    if (typeof raw !== 'string') throw new Error('--cursor requires a value.');
    try {
        validatePaginationCursor(raw, '--cursor');
    } catch {
        throw new Error('--cursor must be the nextCursor value of an earlier --page result.');
    }
    return raw;
}

/**
 * Validates pagination mode and flag compatibility before auth resolution or
 * client construction. Every numeric control uses strict canonical-integer
 * validation, the default-mode `--limit` / `--offset` included: a malformed
 * value is an error, never a parameter to omit.
 */
export function validateCliPagination(
    actionSpec: ActionSpec | undefined,
    args: RawCliPaginationArgs,
): CliPaginationValidationResult {
    for (const [property, flag] of [
        ['page', '--page'],
        ['all', '--all'],
        ['useCursor', '--use-cursor'],
    ] as const) {
        const value = args[property];
        if (value !== undefined && typeof value !== 'boolean') {
            return { ok: false, error: `${flag} does not accept a value.` };
        }
    }

    if (args.page === true && args.all === true) {
        return { ok: false, error: '--page and --all are mutually exclusive.' };
    }

    const mode = getCliPaginationMode(args);
    const aggregateDefinition = NUMERIC_FLAGS.find(({ property }) => args[property] !== undefined);
    if (aggregateDefinition !== undefined && mode !== 'all') {
        return {
            ok: false,
            error: `${aggregateDefinition.flag} is only valid together with --all.`,
        };
    }

    const contract = actionSpec === undefined ? undefined : paginationFor(actionSpec.apiEndpoint);

    if (mode !== 'items' && contract === undefined) {
        const command = actionSpec === undefined ? 'this action' : `${actionSpec.resource} ${actionSpec.action}`;
        return { ok: false, error: `${mode === 'page' ? '--page' : '--all'} is not supported by ${command}.` };
    }

    if (
        mode === 'items' &&
        actionSpec !== undefined &&
        contract === undefined &&
        actionSpec.itemsRequestControls !== true &&
        (args.limit !== undefined || args.offset !== undefined)
    ) {
        return {
            ok: false,
            error: `--limit and --offset are not supported by ${actionSpec.resource} ${actionSpec.action}.`,
        };
    }

    if (mode === 'all' && (args.limit !== undefined || args.offset !== undefined)) {
        return {
            ok: false,
            error: '--all cannot be combined with --limit or --offset; use --page-size and --start-offset.',
        };
    }

    // The invocation contract checks pagination flags before its capability
    // loop, so the cursor flags can reach this point on any paginated action.
    const cursorRequested = args.useCursor === true || args.cursor !== undefined;
    if (cursorRequested && contract?.cursor !== true) {
        const command = actionSpec === undefined ? 'this action' : `${actionSpec.resource} ${actionSpec.action}`;
        return {
            ok: false,
            error: `${args.useCursor === true ? '--use-cursor' : '--cursor'} is not supported by ${command}.`,
        };
    }
    if (cursorRequested && mode === 'items') {
        return { ok: false, error: '--use-cursor and --cursor are only valid together with --page or --all.' };
    }
    if (cursorRequested && (args.offset !== undefined || args.startOffset !== undefined)) {
        return {
            ok: false,
            error: '--use-cursor and --cursor cannot be combined with --offset or --start-offset.',
        };
    }

    const itemsModeLimitDeclared = actionSpec?.flags?.some(({ name }) => name === 'limit') === true;
    const itemsModeOffsetDeclared = actionSpec?.flags?.some(({ name }) => name === 'offset') === true;

    if (
        contract?.requestControls === false &&
        ((mode === 'items' &&
            ((args.limit !== undefined && !itemsModeLimitDeclared) ||
                (args.offset !== undefined && !itemsModeOffsetDeclared))) ||
            (mode === 'page' && (args.limit !== undefined || args.offset !== undefined)) ||
            (mode === 'all' && (args.pageSize !== undefined || args.startOffset !== undefined)))
    ) {
        return {
            ok: false,
            error: 'This endpoint does not document caller-controlled pagination; omit --limit, --offset, --page-size, and --start-offset.',
        };
    }

    try {
        return { ok: true, parsed: parseCliPagination(args) };
    } catch (error) {
        // Every throw in this block originates in parseCanonicalInteger() or parseCursorFlag().
        return { ok: false, error: (error as Error).message };
    }
}

export function getCliPaginationMode(args: Pick<RawCliPaginationArgs, 'page' | 'all'>): CliPaginationMode {
    if (args.page === true) return 'page';
    if (args.all === true) return 'all';
    return 'items';
}

/** Execute exactly one CLI pagination projection and emit only its final value. */
export async function outputPaginated<T>(
    ctx: Pick<HandlerContext, 'pagination' | 'out'>,
    operations: CliPaginationOperations<T>,
): Promise<void> {
    const mode = ctx.pagination.mode;
    const value =
        mode === 'page' ? await operations.page() : mode === 'all' ? await operations.all() : await operations.items();
    ctx.out(value);
}

/** Parse the bounded controls common to controlled and envelope-only endpoints. */
export function getPaginationSafetyOptions(pagination: CliPaginationParsed): PaginationSafetyOptions {
    return {
        ...(pagination.maxPages !== undefined && { maxPages: pagination.maxPages }),
        ...(pagination.maxItems !== undefined && { maxItems: pagination.maxItems }),
        ...(pagination.maxDurationMs !== undefined && { maxDurationMs: pagination.maxDurationMs }),
        ...(pagination.maxBytes !== undefined && { maxBytes: pagination.maxBytes }),
    };
}

/** Cursor controls (TestRail 10.10+). The CLI admits them only on cursor-capable endpoints. */
function getCursorOptions(pagination: CliPaginationParsed): CursorPaginationOptions {
    return {
        ...(pagination.useCursor === true && { useCursor: true }),
        ...(pagination.cursor !== undefined && { cursor: pagination.cursor }),
    };
}

/** Parse all-page controls for endpoints that document request limit/offset. */
export function getPaginatedRequestOptions(
    pagination: CliPaginationParsed,
): PaginatedRequestOptions & CursorPaginationOptions {
    return {
        ...(pagination.pageSize !== undefined && { pageSize: pagination.pageSize }),
        ...(pagination.startOffset !== undefined && { startOffset: pagination.startOffset }),
        ...getPaginationSafetyOptions(pagination),
        ...getCursorOptions(pagination),
    };
}

/** Parse the controls of one default-mode or `--page` request: limit, offset, and cursor. */
export function getPageRequestOptions(
    pagination: CliPaginationParsed,
): { limit?: number; offset?: number } & CursorPaginationOptions {
    return {
        ...(pagination.limit !== undefined && { limit: pagination.limit }),
        ...(pagination.offset !== undefined && { offset: pagination.offset }),
        ...getCursorOptions(pagination),
    };
}
