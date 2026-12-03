import { z } from 'zod';
import type { TestRailClientCore } from '../client-core.js';
import {
    assertCursorHonored,
    collectAllPages,
    decodeNestedPage,
    decodePage,
    resolveCursorStart,
    type Page,
    type PaginationMode,
    type PaginationRequest,
    type PaginationSafetyOptions,
} from '../pagination.js';
import { DEFAULT_PAGE_SIZE, FIELD_NAME_PATTERN } from '../constants.js';
import { buildEndpoint } from '../url.js';
import { validatePaginationParams } from '../validation.js';
import { TestRailValidationError } from '../errors.js';
import { listOf, listOfNested, pageSchemaFor, unwrapList, unwrapNestedList } from './list.js';
import {
    snapshotCursorPaginationOptions,
    snapshotPaginatedRequestOptions,
    snapshotPaginationSafetyOptions,
} from './pagination-options.js';

type QueryPrimitive = string | number;

/** Values that the TestRail query-string builder accepts after domain validation. */
export type PaginatedQueryValue = QueryPrimitive | readonly QueryPrimitive[] | undefined;

interface DirectPaginationOptions {
    readonly limit?: number;
    readonly offset?: number;
    readonly useCursor?: boolean;
    readonly cursor?: string;
}

interface DirectPaginationValues {
    readonly limit: number | undefined;
    readonly offset: number | undefined;
    /** Cursor mode only: the cursor to send, or `undefined` for a first page. */
    readonly cursor?: string | undefined;
    /** Cursor mode only: `true` sends `use_cursor=1`. */
    readonly useCursor?: boolean | undefined;
}

/**
 * The row shape that a prepared request selects. `compact` is the TestRail
 * 10.10 `view=compact` projection; `fields` is the TestRail 10.8 field
 * selection, which can return any subset of the full row.
 */
export type PaginatedProjection = 'full' | 'compact' | 'fields';

/**
 * A field-selected row has only the fields that the caller named. Every field
 * of the entity schema becomes optional, but a returned field keeps its type.
 */
function fieldSelectedRowSchema(itemSchema: z.ZodType): z.ZodType {
    return itemSchema instanceof z.ZodObject ? itemSchema.partial() : z.object({}).passthrough();
}

/** The `view` and `fields` query parameters of one list read, and the row shape that they select. */
export interface PreparedProjection {
    readonly query: { readonly view?: 'compact' | 'full'; readonly fields?: string };
    readonly projection: PaginatedProjection;
}

/**
 * Validates and serializes the TestRail 10.10 `view` and TestRail 10.8
 * `fields` list options. The function reads only the options that the
 * endpoint documents.
 * @throws {TestRailValidationError} When `view` is not `'compact'` or `'full'`, or `fields` is not a list of field names
 */
export function prepareProjection(
    options: { readonly view?: unknown; readonly fields?: unknown } | undefined,
    supported: { readonly view?: boolean; readonly fields?: boolean },
): PreparedProjection {
    const view = supported.view === true ? options?.view : undefined;
    const fields = supported.fields === true ? options?.fields : undefined;
    if (view !== undefined && view !== 'compact' && view !== 'full') {
        throw new TestRailValidationError("view must be 'compact' or 'full'");
    }
    // `Array.from` turns holes into `undefined`, which the check rejects;
    // `every` alone skips them and would emit an empty name.
    const names = Array.isArray(fields) ? Array.from(fields as readonly unknown[]) : undefined;
    if (
        fields !== undefined &&
        (names === undefined || !names.every((name) => typeof name === 'string' && FIELD_NAME_PATTERN.test(name)))
    ) {
        throw new TestRailValidationError('fields must be a list of field names (letters, digits, and underscores)');
    }
    const fieldList = names === undefined || names.length === 0 ? undefined : names.join(',');
    return {
        query: { ...(view !== undefined && { view }), ...(fieldList !== undefined && { fields: fieldList }) },
        projection: fieldList !== undefined ? 'fields' : view === 'compact' ? 'compact' : 'full',
    };
}

type EndpointOptions<Options extends DirectPaginationOptions> = Omit<Options, keyof DirectPaginationOptions>;

export type PaginatedOperationDeclaration =
    | string
    | {
          readonly operation: string;
          /** Keep legacy list reads on the executor, but do not claim a documented pagination registration. */
          readonly registered: false;
      };

/**
 * An endpoint request after the domain adapter has validated and normalized
 * the IDs, aliases, and filters. The executor constructs the path from the
 * declared operation and the validated numeric parameters. Thus, registration
 * and transport cannot silently name different operations.
 */
export interface PreparedPaginatedRequest {
    readonly operation: string;
    readonly pathParameters?: readonly number[];
    readonly query?: Readonly<Record<string, PaginatedQueryValue>>;
    /** The row shape of the response. Default: `full`. */
    readonly projection?: PaginatedProjection;
}

/** A prepared request after the executor copied and froze it. All fields are present. */
type PreparedRequestSnapshot = Required<PreparedPaginatedRequest>;

export interface PaginationRegistration {
    readonly operation: string;
    readonly response: 'envelope' | 'nested-envelope';
    readonly requestControls: boolean;
    readonly collectionKey: string;
    readonly cursor: boolean;
}

interface PaginatedListDescriptor<Args, ReadOptions extends DirectPaginationOptions, Item> {
    readonly operations: readonly [PaginatedOperationDeclaration, ...PaginatedOperationDeclaration[]];
    readonly collectionKey: string;
    readonly itemSchema: z.ZodType<Item>;
    readonly response: 'envelope' | 'nested-envelope';
    readonly requestControls: boolean;
    /**
     * `true` when TestRail 10.10 documents cursor pagination for the
     * operations. Only request-controlled endpoints can enable it.
     */
    readonly cursor?: boolean;
    /** Row schema of the TestRail 10.10 compact view, for endpoints that document one. */
    readonly compactItemSchema?: z.ZodType;
    /**
     * The domain adapter synchronously snapshots endpoint filters, validates
     * IDs, and selects one declared operation. The type does not include
     * pagination controls. Only the executor owns the pagination controls.
     */
    readonly prepare: (args: Args, options: EndpointOptions<ReadOptions> | undefined) => PreparedPaginatedRequest;
}

export interface PaginatedListExecutor<
    Args,
    ReadOptions extends DirectPaginationOptions,
    AllOptions extends ReadOptions & PaginationSafetyOptions,
    Item,
> {
    readonly registrations: readonly PaginationRegistration[];
    items(client: TestRailClientCore, args: Args, options?: ReadOptions): Promise<Item[]>;
    page(client: TestRailClientCore, args: Args, options?: ReadOptions): Promise<Page<Item>>;
    all(client: TestRailClientCore, args: Args, options?: AllOptions): Promise<Item[]>;
}

type PaginationTransport = Partial<Pick<PaginationRequest, 'intent' | 'deadlineAt'>> & {
    readonly pageProjection?: boolean;
};

function isQueryArray(value: PaginatedQueryValue): value is readonly QueryPrimitive[] {
    return Array.isArray(value);
}

interface ResolvedPaginatedOperation {
    readonly operation: string;
    readonly registered: boolean;
}

function resolveOperation(declaration: PaginatedOperationDeclaration): ResolvedPaginatedOperation {
    return typeof declaration === 'string'
        ? { operation: declaration, registered: true }
        : { operation: declaration.operation, registered: false };
}

function endpointOptions<Options extends DirectPaginationOptions>(
    options: Options | undefined,
): EndpointOptions<Options> | undefined {
    // This is deliberately a zero-work type projection. Enumerating or
    // spreading here would read unknown getters and direct limit/offset fields
    // on aggregate option objects before the executor can isolate them.
    return options;
}

function snapshotPreparedRequest(
    request: PreparedPaginatedRequest,
    allowedOperations: ReadonlySet<string>,
    compactSupported: boolean,
): PreparedRequestSnapshot {
    if (!allowedOperations.has(request.operation)) {
        throw new Error(`Pagination descriptor selected undeclared operation "${request.operation}"`);
    }
    const projection = request.projection ?? 'full';
    if (projection === 'compact' && !compactSupported) {
        throw new Error(`Pagination descriptor selected an undeclared compact view for "${request.operation}"`);
    }
    const query = Object.fromEntries(
        Object.entries(request.query ?? {}).map(([key, value]) => [key, isQueryArray(value) ? [...value] : value]),
    ) as Readonly<Record<string, PaginatedQueryValue>>;
    return Object.freeze({
        operation: request.operation,
        pathParameters: Object.freeze([...(request.pathParameters ?? [])]),
        query: Object.freeze(query),
        projection,
    });
}

function buildOperationPath(request: PreparedRequestSnapshot): string {
    return [request.operation, ...request.pathParameters.map(String)].join('/');
}

/**
 * Builds one deep pagination executor. Domain modules keep endpoint-specific
 * validation and query normalization in `prepare`. This module owns all
 * list/page/all transport invariants that the adapters share.
 */
export function createPaginatedListExecutor<
    Args,
    ReadOptions extends DirectPaginationOptions,
    AllOptions extends ReadOptions & PaginationSafetyOptions,
    Item,
>(
    descriptor: PaginatedListDescriptor<Args, ReadOptions, Item>,
): PaginatedListExecutor<Args, ReadOptions, AllOptions, Item> {
    const cursorSupported = descriptor.cursor === true && descriptor.requestControls;
    const rowSchemas: Readonly<Record<PaginatedProjection, z.ZodType>> = {
        full: descriptor.itemSchema,
        compact: descriptor.compactItemSchema ?? descriptor.itemSchema,
        fields: fieldSelectedRowSchema(descriptor.itemSchema),
    };
    const nested = descriptor.response === 'nested-envelope';
    // Build each schema once, on first use.
    const schemaCache = new Map<string, z.ZodType>();
    const schemaFor = (projection: PaginatedProjection, shape: 'list' | 'page', mode: PaginationMode): z.ZodType => {
        const cacheKey = `${projection}:${shape}:${mode}`;
        const cached = schemaCache.get(cacheKey);
        if (cached !== undefined) return cached;
        const row = rowSchemas[projection];
        const built =
            shape === 'list' && mode === 'offset'
                ? nested
                    ? listOfNested(descriptor.collectionKey, row)
                    : listOf(descriptor.collectionKey, row)
                : pageSchemaFor(descriptor.collectionKey, row, descriptor.response, mode);
        schemaCache.set(cacheKey, built);
        return built;
    };
    const operations = descriptor.operations.map(resolveOperation);
    const allowedOperations = new Set(operations.map(({ operation }) => operation));
    const registrations = Object.freeze(
        operations
            .filter(({ registered }) => registered)
            .map(({ operation }) =>
                Object.freeze({
                    operation,
                    response: descriptor.response,
                    requestControls: descriptor.requestControls,
                    collectionKey: descriptor.collectionKey,
                    cursor: cursorSupported,
                }),
            ),
    );

    const prepare = (args: Args, options: ReadOptions | undefined): PreparedRequestSnapshot =>
        snapshotPreparedRequest(
            descriptor.prepare(args, endpointOptions(options)),
            allowedOperations,
            descriptor.compactItemSchema !== undefined,
        );
    const unwrap = (raw: unknown): Item[] =>
        nested
            ? unwrapNestedList<Item>(descriptor.collectionKey, raw)
            : unwrapList<Item>(descriptor.collectionKey, raw);
    const decode = (raw: unknown, mode: PaginationMode): Page<Item> =>
        nested
            ? decodeNestedPage<Item>(descriptor.collectionKey, raw, undefined, mode)
            : decodePage<Item>(descriptor.collectionKey, raw, undefined, mode);

    const modeOf = (controls: DirectPaginationValues): PaginationMode =>
        controls.useCursor === true || controls.cursor !== undefined ? 'cursor' : 'offset';

    /** Snapshot and validate the direct controls of one single-response read. */
    const directControls = (options: ReadOptions | undefined): DirectPaginationValues => {
        const limit = options?.limit;
        const offset = options?.offset;
        if (!cursorSupported) return { limit, offset };
        const start = resolveCursorStart(options?.useCursor, options?.cursor, offset, 'offset');
        // A cursor read always sends a page size. A TestRail Server with API
        // pagination disabled otherwise returns every row in one response.
        return start === undefined
            ? { limit, offset }
            : { limit: limit ?? DEFAULT_PAGE_SIZE, offset, cursor: start ?? undefined, useCursor: start === null };
    };

    const request = async (
        client: TestRailClientCore,
        prepared: PreparedRequestSnapshot,
        controls: DirectPaginationValues,
        transport?: PaginationTransport,
    ): Promise<unknown> => {
        validatePaginationParams(controls.limit, controls.offset);
        const endpoint = buildEndpoint(buildOperationPath(prepared), {
            ...prepared.query,
            limit: controls.limit,
            offset: controls.offset,
            ...(controls.cursor !== undefined
                ? { cursor: controls.cursor }
                : controls.useCursor === true && { use_cursor: 1 }),
        });
        const pageProjection = transport?.pageProjection === true || transport?.intent !== undefined;
        return client.request<unknown>({
            method: 'GET',
            endpoint,
            schema: schemaFor(prepared.projection, pageProjection ? 'page' : 'list', modeOf(controls)),
            ...(pageProjection && { cacheVariant: 'page' as const }),
            ...(transport?.intent !== undefined && { intent: transport.intent }),
            ...(transport?.deadlineAt !== undefined && { deadlineAt: transport.deadlineAt }),
        });
    };

    return Object.freeze({
        registrations,
        async items(client: TestRailClientCore, args: Args, options?: ReadOptions): Promise<Item[]> {
            const prepared = prepare(args, options);
            const controls = directControls(options);
            const raw = await request(client, prepared, controls);
            if (controls.cursor !== undefined) assertCursorHonored(decode(raw, 'cursor'), controls.cursor);
            return unwrap(raw);
        },
        async page(client: TestRailClientCore, args: Args, options?: ReadOptions): Promise<Page<Item>> {
            const prepared = prepare(args, options);
            const controls = directControls(options);
            const page = decode(await request(client, prepared, controls, { pageProjection: true }), modeOf(controls));
            assertCursorHonored(page, controls.cursor);
            return page;
        },
        all(client: TestRailClientCore, args: Args, options?: AllOptions): Promise<Item[]> {
            const prepared = prepare(args, options);
            const fetchPage = async ({
                offset,
                limit,
                cursor,
                useCursor,
                intent,
                deadlineAt,
            }: PaginationRequest): Promise<Page<Item>> => {
                const controls: DirectPaginationValues = { limit, offset, cursor, useCursor };
                const raw = await request(client, prepared, controls, { intent, deadlineAt });
                return decode(raw, modeOf(controls));
            };

            if (descriptor.requestControls) {
                return collectAllPages<Item>({
                    ...snapshotPaginatedRequestOptions(options),
                    ...(cursorSupported && snapshotCursorPaginationOptions(options)),
                    requestControls: true,
                    fetchPage,
                });
            }
            return collectAllPages<Item>({
                ...snapshotPaginationSafetyOptions(options),
                requestControls: false,
                fetchPage,
            });
        },
    });
}
