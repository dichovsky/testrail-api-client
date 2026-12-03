import {
    MAX_PAGINATION_LIMIT,
    MAX_TIMEOUT_MS,
    MAX_UPDATED_AFTER_SECONDS,
    MIN_UPDATED_AFTER_SECONDS,
} from './constants.js';
import { TestRailValidationError } from './errors.js';

/**
 * RFC 4122 UUID pattern for TestRail plan-entry IDs (SEC #29).
 *
 * Exported so `src/cli/ids.ts` can parse-and-validate string CLI input against
 * the same rule the programmatic `validateEntryId` enforces, without having to
 * keep a parallel copy in sync. Accepting arbitrary strings here would let
 * path-traversal sequences (e.g. `../../admin`) be injected into the URL.
 */
export const ENTRY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates a request timeout in milliseconds: a positive, finite number no
 * greater than {@link MAX_TIMEOUT_MS} (5 minutes). `Number.isFinite` rejects
 * NaN/±Infinity, which range-only comparisons silently pass (typeof NaN ===
 * 'number' and every comparison with NaN is false) — a NaN timeout aborts every
 * request after ~1 ms and throws a misleading "after NaNms" 408 (#237).
 *
 * Single source of truth shared by the client constructor (`config.timeout`)
 * and {@link TestRailClient.withTimeout} so both reject identically.
 * @throws {TestRailValidationError} When the value is not a positive number ≤ 5 minutes
 */
export function validateTimeout(ms: number): void {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > MAX_TIMEOUT_MS) {
        throw new TestRailValidationError('timeout must be a positive number not exceeding 5 minutes');
    }
}

/**
 * Validates that an ID is a positive integer.
 * @throws {TestRailValidationError} When ID is invalid
 */
export function validateId(id: number, name: string): void {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
        throw new TestRailValidationError(`${name} must be a positive integer`);
    }
}

/**
 * Validates a body-carried ID list: a non-empty array of positive integers.
 * @throws {TestRailValidationError} When the list is not an array, is empty, or holds an invalid ID
 */
export function validateIdList(ids: readonly number[], name: string): void {
    if (!Array.isArray(ids) || ids.length === 0) {
        throw new TestRailValidationError(`${name} must contain at least one positive integer`);
    }
    // `entries()` visits holes as `undefined`, which validateId rejects;
    // `forEach` would skip them and let a sparse list reach the wire as null.
    for (const [index, id] of (ids as readonly unknown[]).entries()) validateId(id as number, `${name}[${index}]`);
}

/**
 * Validates an optional Unix-timestamp list filter (seconds): a non-negative
 * safe integer, inside `range` when the endpoint documents one. `undefined`
 * and `null` mean the filter was not supplied.
 * @throws {TestRailValidationError} When a supplied value is not a non-negative integer, or is outside `range`
 */
export function validateTimestamp(
    value: number | null | undefined,
    name: string,
    range?: { readonly min: number; readonly max: number },
): void {
    if (value === undefined || value === null) return;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new TestRailValidationError(`${name} must be a non-negative integer Unix timestamp`);
    }
    if (range !== undefined && (value < range.min || value > range.max)) {
        throw new TestRailValidationError(
            `${name} must be a Unix timestamp in seconds from ${range.min} to ${range.max}`,
        );
    }
}

/** The documented `updated_after` range of `get_runs` and `get_milestones`. */
export const UPDATED_AFTER_RANGE = { min: MIN_UPDATED_AFTER_SECONDS, max: MAX_UPDATED_AFTER_SECONDS } as const;

/**
 * Validates that an entry ID is a well-formed UUID string.
 * TestRail plan-entry IDs are RFC 4122 UUIDs; accepting arbitrary strings
 * allows path-traversal sequences (e.g. `../../admin`) to be injected into
 * the URL (SEC #29).
 * @throws {TestRailValidationError} When entryId is not a UUID string
 */
export function validateEntryId(entryId: string): void {
    if (!ENTRY_ID_RE.test(entryId)) {
        throw new TestRailValidationError('entryId must be a UUID string (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)');
    }
}

/**
 * Validates that an attachment ID is either a positive integer or a
 * well-formed RFC 4122 UUID string (TestRail 7.1+ attachment IDs are UUIDs;
 * older / Cloud instances use integers). Accepting arbitrary strings would
 * allow path-traversal sequences (e.g. `../../admin`) to be injected into
 * the URL — only the regex-checked UUID form is accepted for strings.
 *
 * No `.trim()` is applied deliberately — mirrors `validateEntryId` (strict
 * programmatic contract). CLI parsers (`parseAttachmentId` / `parseEntryId`)
 * trim argv input before calling here; callers that skip trim get a rejection.
 * @throws {TestRailValidationError} When the value is neither a positive integer nor a UUID string
 */
export function validateAttachmentId(id: number | string): void {
    const ok =
        (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) ||
        (typeof id === 'string' && ENTRY_ID_RE.test(id));
    if (!ok) {
        throw new TestRailValidationError('attachmentId must be a positive integer or a UUID string');
    }
}

/**
 * Validates optional pagination parameters.
 *
 * `limit` must be a positive integer no greater than {@link MAX_PAGINATION_LIMIT}
 * (500 on TestRail 10.10 and later; earlier servers reject values above 250
 * with HTTP 400). `offset` must be a non-negative integer.
 * @throws {TestRailValidationError} When limit is not a positive integer ≤ 500, or offset is not a non-negative integer
 */
export function validatePaginationParams(limit?: number, offset?: number): void {
    if (limit !== undefined) {
        if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) {
            throw new TestRailValidationError('limit must be a positive integer');
        }
        if (limit > MAX_PAGINATION_LIMIT) {
            throw new TestRailValidationError(`limit must not exceed ${MAX_PAGINATION_LIMIT}`);
        }
    }
    if (offset !== undefined) {
        if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
            throw new TestRailValidationError('offset must be a non-negative integer');
        }
    }
}
