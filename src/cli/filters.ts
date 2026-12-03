import { FIELD_NAME_PATTERN } from '../constants.js';
import { IdParseError, parseId, parseIdList } from './ids.js';

/** Parse an optional positive integer flag without silently dropping bad input. */
export function parseOptionalId(raw: string | undefined, name: string): number | undefined {
    return raw === undefined ? undefined : parseId(raw, name);
}

/**
 * Parse an optional Unix-timestamp filter in seconds: a canonical non-negative
 * integer, so a watermark at the epoch is valid. The SDK applies the range
 * that each endpoint documents.
 */
export function parseOptionalTimestamp(raw: string | undefined, name: string): number | undefined {
    if (raw === undefined) return undefined;
    const value = /^(?:0|[1-9]\d*)$/.test(raw) ? Number(raw) : Number.NaN;
    if (!Number.isSafeInteger(value)) {
        throw new IdParseError(
            `${name} must be a non-negative integer Unix timestamp (got: ${raw === '' ? '(empty)' : raw})`,
        );
    }
    return value;
}

/** Parse an optional comma-separated positive-integer list. */
export function parseOptionalIdList(raw: string | undefined, name: string): number[] | undefined {
    return parseIdList(raw, name);
}

/** Parse TestRail's boolean list-filter spelling. */
export function parseOptionalBoolean(raw: string | undefined, name: string): boolean | undefined {
    if (raw === undefined) return undefined;
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    throw new IdParseError(`${name} must be true, false, 1, or 0 (got: ${raw === '' ? '(empty)' : raw})`);
}

/**
 * Parse a comma-separated external-reference filter. A single token preserves
 * the legacy scalar `refs` query parameter; multiple tokens select TestRail
 * 10.7's repeated `refs[]` representation.
 */
export function parseOptionalRefs(raw: string | undefined, name = '--refs'): string | readonly string[] | undefined {
    if (raw === undefined) return undefined;
    const refs = raw.split(',').map((value) => value.trim());
    if (refs.some((value) => value === '')) {
        throw new IdParseError(`${name} must be a comma-separated list of non-empty references`);
    }
    return refs.length === 1 ? refs[0] : refs;
}

/** Parse a single external-reference filter, rejecting empty or list values. */
export function parseOptionalSingleRef(raw: string | undefined, name = '--refs'): string | undefined {
    const refs = parseOptionalRefs(raw, name);
    if (refs !== undefined && typeof refs !== 'string') {
        throw new IdParseError(`${name} accepts exactly one reference`);
    }
    return refs;
}

/** Parse the TestRail 10.10 `--view` list option. */
export function parseOptionalView(raw: string | undefined): 'compact' | 'full' | undefined {
    if (raw === undefined) return undefined;
    if (raw === 'compact' || raw === 'full') return raw;
    throw new IdParseError(`--view must be compact or full (got: ${raw === '' ? '(empty)' : raw})`);
}

/** Parse the TestRail 10.8 `--fields` list option: comma-separated field names. */
export function parseOptionalFields(raw: string | undefined): string[] | undefined {
    if (raw === undefined) return undefined;
    const fields = raw.split(',').map((value) => value.trim());
    if (fields.some((value) => !FIELD_NAME_PATTERN.test(value))) {
        throw new IdParseError('--fields must be a comma-separated list of field names, for example id,title');
    }
    return fields;
}

/** Parse `--view` for list actions whose endpoint documents only the compact view. */
export function parseListView(args: { readonly view?: string }): { view?: 'compact' | 'full' } {
    const view = parseOptionalView(args.view);
    return view === undefined ? {} : { view };
}

/** Parse `--fields` for list actions whose endpoint documents only field selection. */
export function parseListFields(args: { readonly fields?: string }): { fields?: string[] } {
    const fields = parseOptionalFields(args.fields);
    return fields === undefined ? {} : { fields };
}

/**
 * Parse `--view` and `--fields`. The invocation contract admits each flag only
 * on the list actions whose endpoint documents it.
 */
export function parseListProjection(args: { readonly view?: string; readonly fields?: string }): {
    view?: 'compact' | 'full';
    fields?: string[];
} {
    return { ...parseListView(args), ...parseListFields(args) };
}
