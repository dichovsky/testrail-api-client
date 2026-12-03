import {
    DEFAULT_MAX_PAGINATION_BYTES,
    DEFAULT_MAX_PAGINATION_DURATION_MS,
    DEFAULT_MAX_ITEMS,
    DEFAULT_MAX_PAGES,
    DEFAULT_PAGE_SIZE,
    MAX_PAGINATION_BYTES,
    MAX_CONTINUATION_LINK_LENGTH,
    MAX_PAGINATION_CURSOR_LENGTH,
    MAX_PAGINATION_LIMIT,
    MAX_TIMEOUT_MS,
    PAGINATION_CURSOR_PATTERN,
} from './constants.js';
import { isBudgetExpiry } from './request-budget.js';
import { TestRailPaginationError, TestRailValidationError } from './errors.js';

export interface PageLinks {
    next: string | null;
    prev: string | null;
}

/**
 * A normalized TestRail list response without invented legacy metadata.
 *
 * A `cursor` page comes only from a request with `useCursor` or `cursor`
 * (TestRail 10.10+). It has no offset. Pass its `nextCursor` as `cursor` to
 * get the next page; `null` marks the last page.
 */
export type Page<T> =
    | {
          kind: 'envelope';
          items: T[];
          offset: number;
          limit: number;
          size: number;
          _links: PageLinks;
      }
    | {
          kind: 'cursor';
          items: T[];
          limit: number;
          size: number;
          /** TestRail cursor pages are forward-only: `prev` is always `null`. */
          _links: { next: string | null; prev: null };
          nextCursor: string | null;
      }
    | {
          kind: 'legacy-array';
          items: T[];
          size: number;
      };

/** Pagination mode of one list request. */
export type PaginationMode = 'offset' | 'cursor';

export type PaginationErrorReason =
    'max_pages' | 'max_items' | 'max_duration' | 'max_bytes' | 'invalid_page' | 'invalid_continuation' | 'non_progress';

/** Bounds shared by all get-all methods, including envelope-only endpoints. */
export interface PaginationSafetyOptions {
    maxPages?: number;
    maxItems?: number;
    maxDurationMs?: number;
    maxBytes?: number;
}

/** Request controls exposed only by endpoints with documented limit/offset input. */
export interface PaginatedRequestOptions extends PaginationSafetyOptions {
    pageSize?: number;
    startOffset?: number;
}

/**
 * Cursor pagination controls (TestRail 10.10+), for the endpoints that
 * support cursor pagination. A cursor request cannot also send an offset.
 *
 * - On a single-page read, `useCursor: true` gets the first cursor page, and
 *   `cursor` gets the page after a previous `Page.nextCursor`. Send the same
 *   `limit` again with `cursor`: TestRail resets an omitted `limit` to 250.
 * - On a `getAll*()` read, `useCursor: true` follows cursors from the first
 *   page, and `cursor` continues from that cursor. TestRail keeps a cursor
 *   valid for 24 hours.
 */
export interface CursorPaginationOptions {
    useCursor?: boolean;
    cursor?: string;
}

/** Trusted values passed to a domain adapter for one component request. */
export interface PaginationRequest {
    readonly offset: number | undefined;
    readonly limit: number | undefined;
    /** Cursor mode: the validated cursor of the next page, or `undefined` for the first page. */
    readonly cursor?: string | undefined;
    /** Cursor mode: `true` on the first page, which has no cursor yet. */
    readonly useCursor?: boolean;
    /**
     * Always `'fresh-read'`. An aggregate must fetch each page. It must not
     * combine cached snapshots of different ages, or evict unrelated entries.
     */
    readonly intent: 'fresh-read';
    /** Absolute wall-clock deadline shared by all requests in one aggregate. */
    readonly deadlineAt: number;
}

export interface PaginationContinuation {
    readonly offset: number;
    readonly limit: number | undefined;
}

interface CollectionStats {
    readonly pagesFetched: number;
    readonly itemsFetched: number;
}

interface ControlledCollectionOptions<T> extends PaginatedRequestOptions, CursorPaginationOptions {
    readonly requestControls?: true;
    readonly fetchPage: (request: PaginationRequest) => Promise<Page<T>>;
    /** @internal Injectable monotonic-ish wall clock for deterministic tests. */
    readonly now?: () => number;
}

interface EnvelopeOnlyCollectionOptions<T> extends PaginationSafetyOptions {
    readonly requestControls: false;
    readonly pageSize?: never;
    readonly startOffset?: never;
    readonly useCursor?: never;
    readonly cursor?: never;
    readonly fetchPage: (request: PaginationRequest) => Promise<Page<T>>;
    /** @internal Injectable monotonic-ish wall clock for deterministic tests. */
    readonly now?: () => number;
}

export type CollectAllPagesOptions<T> = ControlledCollectionOptions<T> | EnvelopeOnlyCollectionOptions<T>;

interface ResolvedCollectionOptions {
    readonly requestControls: boolean;
    readonly pageSize: number | undefined;
    readonly startOffset: number | undefined;
    /** Cursor mode: `null` before the first page, otherwise the starting cursor. `undefined` in offset mode. */
    readonly startCursor: string | null | undefined;
    readonly maxPages: number;
    readonly maxItems: number;
    readonly maxDurationMs: number;
    readonly maxBytes: number;
}

const PAGINATION_METADATA_KEYS = ['offset', 'limit', 'size', '_links'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasPaginationMetadataSignature(value: unknown): boolean {
    return (
        isRecord(value) &&
        PAGINATION_METADATA_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(value, key)).length >= 2
    );
}

function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * Errors that the decoders in this module raised. The collector restates only
 * these with its progress counters; an error from a caller's schema hook
 * passes through unchanged.
 */
const decoderErrors = new WeakSet<TestRailPaginationError>();

function decoderError(reason: 'invalid_page' | 'invalid_continuation', message: string, stats: CollectionStats): never {
    const error = new TestRailPaginationError(reason, message, stats.pagesFetched, stats.itemsFetched);
    decoderErrors.add(error);
    throw error;
}

function invalidPage(message: string, stats: CollectionStats = { pagesFetched: 0, itemsFetched: 0 }): never {
    return decoderError('invalid_page', message, stats);
}

/** True for a non-empty, bounded cursor of visible ASCII characters. */
function isCursorToken(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length <= MAX_PAGINATION_CURSOR_LENGTH &&
        PAGINATION_CURSOR_PATTERN.test(value)
    );
}

/**
 * Validates a caller-supplied cursor before the client puts it in a request.
 * @throws {TestRailValidationError} When the cursor is empty, too long, or has a character other than visible ASCII
 */
export function validatePaginationCursor(cursor: unknown, name = 'cursor'): asserts cursor is string {
    if (!isCursorToken(cursor)) {
        throw new TestRailValidationError(
            `${name} must be a non-empty string of visible ASCII characters, with a maximum of ${MAX_PAGINATION_CURSOR_LENGTH}`,
        );
    }
}

function decodeEnvelope<T>(
    key: string,
    raw: Record<string, unknown>,
    stats?: CollectionStats,
    mode: PaginationMode = 'offset',
): Page<T> {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) {
        return invalidPage(`Pagination envelope is missing the "${key}" collection`, stats);
    }

    const collection = raw[key];
    if (collection !== null && !Array.isArray(collection)) {
        return invalidPage(`Pagination envelope field "${key}" must be an array or null`, stats);
    }
    // A cursor page has no offset. A server that ignores the cursor request
    // (TestRail before 10.10, or an endpoint without cursor support) sends an
    // ordinary offset envelope, which decodes as one.
    const cursorShape = mode === 'cursor' && !Object.prototype.hasOwnProperty.call(raw, 'offset');
    if (!cursorShape && !isNonNegativeInteger(raw['offset'])) {
        return invalidPage('Pagination envelope offset must be a non-negative safe integer', stats);
    }
    if (!isPositiveInteger(raw['limit']) || raw['limit'] > MAX_PAGINATION_LIMIT) {
        return invalidPage(`Pagination envelope limit must be an integer from 1 to ${MAX_PAGINATION_LIMIT}`, stats);
    }
    if (!isNonNegativeInteger(raw['size'])) {
        return invalidPage('Pagination envelope size must be a non-negative safe integer', stats);
    }
    if (raw['size'] > raw['limit']) {
        return invalidPage('Pagination envelope size must not exceed its limit', stats);
    }
    if (collection !== null && collection.length > raw['limit']) {
        return invalidPage(`Pagination envelope collection "${key}" must not exceed its limit`, stats);
    }

    const links = raw['_links'];
    if (!isRecord(links)) {
        return invalidPage('Pagination envelope _links must be an object', stats);
    }
    const next = links['next'];
    const prev = links['prev'];
    if (next !== null && typeof next !== 'string') {
        return invalidPage('Pagination envelope _links.next must be a string or null', stats);
    }
    if (prev !== null && typeof prev !== 'string') {
        return invalidPage('Pagination envelope _links.prev must be a string or null', stats);
    }

    if (cursorShape) {
        if (prev !== null) {
            return invalidPage('Pagination cursor envelope _links.prev must be null', stats);
        }
        return {
            kind: 'cursor',
            items: (collection ?? []) as T[],
            limit: raw['limit'],
            size: raw['size'],
            _links: { next, prev: null },
            nextCursor: next === null ? null : parseCursorContinuation(next, stats),
        };
    }
    return {
        kind: 'envelope',
        items: (collection ?? []) as T[],
        offset: raw['offset'] as number,
        limit: raw['limit'],
        size: raw['size'],
        _links: { next, prev },
    };
}

/**
 * Structurally decodes a list response after advisory Zod validation. The
 * function intentionally does not inspect entity rows. Thus, a row with a
 * schema mismatch stays usable. Pagination metadata and the outer collection
 * fail closed.
 */
export function decodePage<T>(
    key: string,
    raw: unknown,
    stats?: CollectionStats,
    mode: PaginationMode = 'offset',
): Page<T> {
    if (key.length === 0) {
        throw new TestRailValidationError('pagination collection key must not be empty');
    }
    if (Array.isArray(raw)) {
        return { kind: 'legacy-array', items: raw as T[], size: raw.length };
    }
    if (!isRecord(raw)) {
        return invalidPage('Paginated response must be an envelope or a legacy array', stats);
    }
    return decodeEnvelope<T>(key, raw, stats, mode);
}

/**
 * Decodes the case-history variant, which can wrap exactly one envelope in an
 * outer array. The function rejects multiple or mixed envelopes, because they
 * are ambiguous.
 */
export function decodeNestedPage<T>(
    key: string,
    raw: unknown,
    stats?: CollectionStats,
    mode: PaginationMode = 'offset',
): Page<T> {
    if (!Array.isArray(raw)) {
        return decodePage<T>(key, raw, stats, mode);
    }

    const values = raw as unknown[];
    const envelopeIndexes = values.flatMap((value, index) =>
        isRecord(value) && Object.prototype.hasOwnProperty.call(value, key) ? [index] : [],
    );
    if (envelopeIndexes.length === 0) {
        if (values.some(hasPaginationMetadataSignature)) {
            return invalidPage(
                `Nested pagination response contains a metadata signature but is missing the "${key}" collection`,
                stats,
            );
        }
        return { kind: 'legacy-array', items: raw as T[], size: raw.length };
    }
    if (raw.length !== 1 || envelopeIndexes.length !== 1) {
        return invalidPage('Nested pagination response must contain exactly one envelope and no entity rows', stats);
    }
    // The one-envelope cardinality check above proves this value is the record
    // that contributed the sole index.
    const envelope = values[0] as Record<string, unknown>;
    return decodeEnvelope<T>(key, envelope, stats, mode);
}

function parseCanonicalInteger(values: string[], name: string, allowZero: boolean, stats: CollectionStats): number {
    if (values.length !== 1) {
        return invalidContinuation(`Pagination continuation must contain exactly one ${name} parameter`, stats);
    }
    const [raw] = values;
    const canonicalPattern = allowZero ? /^(?:0|[1-9]\d*)$/ : /^[1-9]\d*$/;
    if (raw === undefined || !canonicalPattern.test(raw)) {
        return invalidContinuation(`Pagination continuation ${name} must be a decimal integer`, stats);
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < (allowZero ? 0 : 1)) {
        return invalidContinuation(`Pagination continuation ${name} is outside the supported range`, stats);
    }
    return parsed;
}

function invalidContinuation(message: string, stats: CollectionStats): never {
    return decoderError('invalid_continuation', message, stats);
}

/** Percent-decodes `text`, or returns `undefined` for a malformed encoding. */
function safeDecode(text: string): string | undefined {
    try {
        return decodeURIComponent(text);
    } catch {
        return undefined;
    }
}

/**
 * Reads the values of one control from a continuation link. TestRail emits
 * both conventional query links and path-style links such as
 * `/api/v2/get_cases/1&limit=250&offset=250`. The function reads both
 * locations, so that the callers can apply their exactly-once rules to the
 * combined values and cross-form duplicates cannot bypass them.
 */
function continuationValues(next: string, stats: CollectionStats): (name: string) => string[] {
    if (next.length === 0) {
        return invalidContinuation('Pagination continuation link must not be empty', stats);
    }
    // Splitting allocates per segment, so bound the input first.
    if (next.length > MAX_CONTINUATION_LINK_LENGTH) {
        return invalidContinuation(
            `Pagination continuation link must not exceed ${MAX_CONTINUATION_LINK_LENGTH} characters`,
            stats,
        );
    }
    // `new URL` silently removes tabs and newlines and trims outer control
    // characters and spaces, which would change an opaque cursor instead of
    // rejecting it. It percent-encodes an inner space, so that one is kept.
    if (/[\t\n\r]/.test(next) || next.charAt(0) <= ' ' || next.charAt(next.length - 1) <= ' ') {
        return invalidContinuation(
            'Pagination continuation link must not contain tabs or newlines, or start or end with a control character or space',
            stats,
        );
    }

    let url: URL;
    try {
        url = new URL(next, 'https://pagination.invalid/');
    } catch {
        return invalidContinuation('Pagination continuation link is not a valid URL reference', stats);
    }

    // Split the controls by hand: URLSearchParams applies form decoding, which
    // changes a literal `+` in an opaque cursor into a space. In a URL path or
    // query, RFC 3986 treats `+` as a literal character.
    const pathControlIndex = url.pathname.indexOf('&');
    const segments = [
        ...(pathControlIndex === -1 ? [] : url.pathname.slice(pathControlIndex + 1).split('&')),
        ...(url.search.length > 1 ? url.search.slice(1).split('&') : []),
    ];
    const controls = segments.map((segment) => {
        const separator = segment.indexOf('=');
        return separator === -1
            ? ([segment, ''] as const)
            : ([segment.slice(0, separator), segment.slice(separator + 1)] as const);
    });
    // Decode only the requested control. An echoed filter with a raw `%` must
    // not stop pagination, because the callers discard every other control.
    return (name) =>
        controls
            .filter(([key]) => safeDecode(key) === name)
            .map(
                ([, value]) =>
                    safeDecode(value) ??
                    invalidContinuation('Pagination continuation link has a malformed percent-encoding', stats),
            );
}

/**
 * Extracts only validated continuation controls. The function intentionally
 * discards the host and path that the server returns. Domain adapters rebuild
 * their known endpoint.
 */
export function parsePaginationContinuation(
    next: string,
    stats: CollectionStats = { pagesFetched: 0, itemsFetched: 0 },
): PaginationContinuation {
    const values = continuationValues(next, stats);
    const offset = parseCanonicalInteger(values('offset'), 'offset', true, stats);
    const limitValues = values('limit');
    const limit = limitValues.length === 0 ? undefined : parseCanonicalInteger(limitValues, 'limit', false, stats);
    if (limit !== undefined && limit > MAX_PAGINATION_LIMIT) {
        return invalidContinuation(`Pagination continuation limit must not exceed ${MAX_PAGINATION_LIMIT}`, stats);
    }
    return { offset, limit };
}

/**
 * Extracts only the validated cursor from a TestRail 10.10 cursor link. As with
 * {@link parsePaginationContinuation}, the function discards the host, the
 * path, and the other controls. The executor sends its own validated page size.
 */
export function parseCursorContinuation(
    next: string,
    stats: CollectionStats = { pagesFetched: 0, itemsFetched: 0 },
): string {
    const values = continuationValues(next, stats);
    if (values('offset').length > 0) {
        return invalidContinuation('Pagination cursor continuation must not contain an offset parameter', stats);
    }
    const cursors = values('cursor');
    if (cursors.length !== 1) {
        return invalidContinuation('Pagination cursor continuation must contain exactly one cursor parameter', stats);
    }
    const [cursor] = cursors;
    if (!isCursorToken(cursor)) {
        return invalidContinuation(
            `Pagination continuation cursor must be visible ASCII with a maximum of ${MAX_PAGINATION_CURSOR_LENGTH} characters`,
            stats,
        );
    }
    return cursor;
}

/**
 * A server that ignores a supplied cursor answers with a bare list of rows
 * from the start. The first `useCursor` page can still fall back to one.
 * @throws {TestRailPaginationError} With reason `invalid_page` when `sentCursor` is set and `page` is a bare list
 */
export function assertCursorHonored<T>(
    page: Page<T>,
    sentCursor: string | undefined,
    stats: CollectionStats = { pagesFetched: 0, itemsFetched: 0 },
): void {
    if (sentCursor !== undefined && page.kind === 'legacy-array') {
        invalidPage(
            'TestRail returned a list without cursor metadata for a cursor request; the server ignored the cursor',
            stats,
        );
    }
}

function validatePositiveBound(value: number, name: string, maximum?: number): void {
    if (!isPositiveInteger(value) || (maximum !== undefined && value > maximum)) {
        const suffix = maximum === undefined ? '' : ` not exceeding ${maximum}`;
        throw new TestRailValidationError(`${name} must be a positive integer${suffix}`);
    }
}

function defaultWhenUndefined<T>(value: T | undefined, fallback: T): T {
    if (value === undefined) return fallback;
    return value;
}

/**
 * Resolves the cursor controls of one request or aggregate.
 *
 * @returns `undefined` in offset mode, `null` for a first cursor page, or the validated starting cursor
 * @throws {TestRailValidationError} When a control is malformed, or cursor mode is combined with an offset
 */
export function resolveCursorStart(
    useCursor: unknown,
    cursor: unknown,
    offset: unknown,
    offsetName: string,
): string | null | undefined {
    if (useCursor !== undefined && typeof useCursor !== 'boolean') {
        throw new TestRailValidationError('useCursor must be a boolean');
    }
    if (cursor !== undefined) validatePaginationCursor(cursor);
    if (useCursor === false && cursor !== undefined) {
        throw new TestRailValidationError('cursor cannot be combined with useCursor: false');
    }
    if (useCursor !== true && cursor === undefined) return undefined;
    if (offset !== undefined) {
        throw new TestRailValidationError(`${offsetName} cannot be combined with useCursor or cursor`);
    }
    return cursor ?? null;
}

function resolveCollectionOptions<T>(options: CollectAllPagesOptions<T>): ResolvedCollectionOptions {
    const requestControls = options.requestControls !== false;
    const pageSize = requestControls ? defaultWhenUndefined(options.pageSize, DEFAULT_PAGE_SIZE) : undefined;
    const startCursor = requestControls
        ? resolveCursorStart(options.useCursor, options.cursor, options.startOffset, 'startOffset')
        : undefined;
    const startOffset =
        requestControls && startCursor === undefined ? defaultWhenUndefined(options.startOffset, 0) : undefined;
    const maxPages = defaultWhenUndefined(options.maxPages, DEFAULT_MAX_PAGES);
    const maxItems = defaultWhenUndefined(options.maxItems, DEFAULT_MAX_ITEMS);
    const maxDurationMs = defaultWhenUndefined(options.maxDurationMs, DEFAULT_MAX_PAGINATION_DURATION_MS);
    const maxBytes = defaultWhenUndefined(options.maxBytes, DEFAULT_MAX_PAGINATION_BYTES);

    if (pageSize !== undefined) validatePositiveBound(pageSize, 'pageSize', MAX_PAGINATION_LIMIT);
    if (startOffset !== undefined && !isNonNegativeInteger(startOffset)) {
        throw new TestRailValidationError('startOffset must be a non-negative safe integer');
    }
    validatePositiveBound(maxPages, 'maxPages');
    validatePositiveBound(maxItems, 'maxItems');
    validatePositiveBound(maxDurationMs, 'maxDurationMs', MAX_TIMEOUT_MS);
    validatePositiveBound(maxBytes, 'maxBytes', MAX_PAGINATION_BYTES);

    return { requestControls, pageSize, startOffset, startCursor, maxPages, maxItems, maxDurationMs, maxBytes };
}

function serializedByteLength(items: readonly unknown[], stats: CollectionStats): number {
    try {
        return new globalThis.TextEncoder().encode(JSON.stringify(items)).byteLength;
    } catch {
        return invalidPage('Page items could not be serialized for aggregate byte accounting', stats);
    }
}

function appendPageItems<T>(target: T[], pageItems: readonly T[]): void {
    pageItems.forEach((item) => target.push(item));
}

function policyError(
    reason: PaginationErrorReason,
    message: string,
    stats: CollectionStats,
    context: Readonly<Record<string, string | number | boolean | null>> = {},
): never {
    throw new TestRailPaginationError(reason, message, stats.pagesFetched, stats.itemsFetched, context);
}

/**
 * Sequentially collects a complete list within explicit limits on pages,
 * items, duration, and UTF-8 serialized bytes. The function does not return
 * partial entities and does not put them on errors. The function necessarily
 * treats a legacy bare array as one terminal page.
 */
export async function collectAllPages<T>(options: CollectAllPagesOptions<T>): Promise<T[]> {
    const resolved = resolveCollectionOptions(options);
    const now = options.now ?? Date.now;
    const deadlineAt = now() + resolved.maxDurationMs;
    const items: T[] = [];
    let pagesFetched = 0;
    let itemsFetched = 0;
    let bytesFetched = 0;
    let nextOffset = resolved.startOffset;
    let nextLimit = resolved.pageSize;
    let expectedOffset = resolved.startOffset ?? 0;
    const cursorMode = resolved.startCursor !== undefined;
    let nextCursor = resolved.startCursor ?? undefined;
    // A repeated cursor means that TestRail returns the same position again.
    // A longer cycle stops at maxPages.
    const seenCursors = new Set<string>(nextCursor === undefined ? [] : [nextCursor]);

    const collectNext = async (): Promise<T[]> => {
        const remainingTimeMs = Math.ceil(deadlineAt - now());
        const beforeStats = { pagesFetched, itemsFetched };
        if (remainingTimeMs <= 0) {
            return policyError('max_duration', 'Pagination aggregate exceeded maxDurationMs', beforeStats, {
                maxDurationMs: resolved.maxDurationMs,
            });
        }

        let page: Page<T>;
        try {
            page = await options.fetchPage({
                offset: nextOffset,
                limit: nextLimit,
                ...(cursorMode && { cursor: nextCursor, useCursor: nextCursor === undefined }),
                intent: 'fresh-read',
                deadlineAt,
            });
        } catch (error) {
            // Two ways to learn the allowance is gone, and the clock is the
            // weaker one. The budget below this call was created from
            // `deadlineAt`, so its expiry error IS this aggregate's
            // `max_duration` by construction — no clock reading can contradict
            // it. The wall-clock check stays for expiry observed some other
            // way, e.g. a page that failed for an unrelated reason after the
            // deadline had genuinely passed.
            if (isBudgetExpiry(error) || now() >= deadlineAt) {
                return policyError('max_duration', 'Pagination aggregate exceeded maxDurationMs', beforeStats, {
                    maxDurationMs: resolved.maxDurationMs,
                });
            }
            // Page decoding runs before the collector knows its progress, so a
            // decode error (including a cursor continuation, which the cursor
            // page decodes) carries zero counters. Restate it with real ones.
            if (
                error instanceof TestRailPaginationError &&
                decoderErrors.has(error) &&
                (error.pagesFetched !== beforeStats.pagesFetched || error.itemsFetched !== beforeStats.itemsFetched)
            ) {
                const validationPrefix = 'TestRail Validation Error: ';
                // TestRailPaginationError always inherits this prefix from
                // TestRailValidationError; strip it before reconstructing the
                // same error with corrected progress counters.
                const message = error.message.slice(validationPrefix.length);
                throw new TestRailPaginationError(
                    error.reason,
                    message,
                    beforeStats.pagesFetched,
                    beforeStats.itemsFetched,
                );
            }
            throw error;
        }

        pagesFetched += 1;
        itemsFetched += page.items.length;
        const stats = { pagesFetched, itemsFetched };
        if (now() >= deadlineAt) {
            return policyError('max_duration', 'Pagination aggregate exceeded maxDurationMs', stats, {
                maxDurationMs: resolved.maxDurationMs,
            });
        }

        assertCursorHonored(page, nextCursor, stats);
        if (cursorMode && page.kind === 'envelope') {
            return invalidPage(
                'TestRail returned an offset page for a cursor request; the endpoint or server does not support cursor pagination (TestRail 10.10+)',
                stats,
            );
        }

        if (page.kind === 'envelope' && page.offset !== expectedOffset) {
            return invalidPage(
                `Pagination response offset ${page.offset} does not match expected offset ${expectedOffset}`,
                stats,
            );
        }

        if (itemsFetched > resolved.maxItems) {
            return policyError('max_items', 'Pagination aggregate exceeded maxItems', stats, {
                maxItems: resolved.maxItems,
            });
        }

        const pageBytes = serializedByteLength(page.items, stats);
        bytesFetched += pageBytes;
        if (now() >= deadlineAt) {
            return policyError('max_duration', 'Pagination aggregate exceeded maxDurationMs', stats, {
                maxDurationMs: resolved.maxDurationMs,
            });
        }
        if (bytesFetched > resolved.maxBytes) {
            return policyError('max_bytes', 'Pagination aggregate exceeded maxBytes', stats, {
                maxBytes: resolved.maxBytes,
                bytesFetched,
            });
        }

        const next = page.kind === 'envelope' ? page._links.next : page.kind === 'cursor' ? page.nextCursor : null;
        if (next === null) {
            appendPageItems(items, page.items);
            if (now() >= deadlineAt) {
                return policyError('max_duration', 'Pagination aggregate exceeded maxDurationMs', stats, {
                    maxDurationMs: resolved.maxDurationMs,
                });
            }
            return items;
        }

        if (page.kind === 'cursor' && seenCursors.has(next)) {
            return policyError('non_progress', 'Pagination cursor repeats an earlier cursor', stats);
        }
        const continuation = page.kind === 'cursor' ? undefined : parsePaginationContinuation(next, stats);
        if (continuation !== undefined && page.kind === 'envelope' && continuation.offset <= page.offset) {
            return policyError('non_progress', 'Pagination continuation offset does not advance', stats, {
                offset: continuation.offset,
                currentOffset: page.offset,
            });
        }
        // Both offsets are non-negative safe integers and next > current here,
        // so subtraction stays safe even when addition at MAX_SAFE_INTEGER would not.
        if (
            continuation !== undefined &&
            page.kind === 'envelope' &&
            continuation.offset - page.offset < page.items.length
        ) {
            return policyError('non_progress', 'Pagination continuation overlaps the current page', stats, {
                offset: continuation.offset,
                currentOffset: page.offset,
                pageItems: page.items.length,
            });
        }
        if (pagesFetched >= resolved.maxPages) {
            return policyError('max_pages', 'Pagination continuation requires another page beyond maxPages', stats, {
                maxPages: resolved.maxPages,
            });
        }
        if (itemsFetched >= resolved.maxItems) {
            return policyError('max_items', 'Pagination continuation requires more items beyond maxItems', stats, {
                maxItems: resolved.maxItems,
            });
        }
        if (bytesFetched >= resolved.maxBytes) {
            return policyError('max_bytes', 'Pagination continuation requires more bytes beyond maxBytes', stats, {
                maxBytes: resolved.maxBytes,
                bytesFetched,
            });
        }

        appendPageItems(items, page.items);
        if (continuation === undefined) {
            seenCursors.add(next);
            nextCursor = next;
            return collectNext();
        }
        nextOffset = continuation.offset;
        expectedOffset = continuation.offset;
        nextLimit = resolved.requestControls ? resolved.pageSize : continuation.limit;
        return collectNext();
    };

    return collectNext();
}
