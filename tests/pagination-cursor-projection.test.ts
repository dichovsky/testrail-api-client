import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { TestRailPaginationError, TestRailValidationError, type TestRailClient } from '../src/client.js';
import { MAX_CONTINUATION_LINK_LENGTH, MAX_PAGINATION_CURSOR_LENGTH } from '../src/constants.js';
import {
    decodePage,
    parseCursorContinuation,
    parsePaginationContinuation,
    validatePaginationCursor,
} from '../src/pagination.js';
import type {
    Case,
    CaseCompact,
    FieldSelectionOptions,
    GetCasesOptions,
    GetPlansOptions,
    GetResultsForRunOptions,
    GetRunsOptions,
    ListViewOptions,
    Plan,
    PlanCompact,
    Result,
    Run,
    RunCompact,
} from '../src/index.js';
import type { SchemaMismatch } from '../src/types.js';
import { createClient, mockOk, MOCK_CASE, MOCK_RUN } from './helpers.js';

const mockFetch = vi.fn();
global.fetch = mockFetch;

const CURSOR_A = 'AAAB9GcqF2Q3vT_-x.y~z=';
const CURSOR_B = 'BBBB9GcqF2Q3vT';

function sentEndpoint(call = 0): string {
    const [url] = mockFetch.mock.calls[call] as [string];
    return decodeURIComponent(url.split('/api/v2/')[1] ?? '');
}

function cursorPage(key: string, items: unknown[], next: string | null, limit = 250): Record<string, unknown> {
    return { limit, size: items.length, _links: { next, prev: null }, [key]: items };
}

function offsetPage(key: string, items: unknown[], offset = 0): Record<string, unknown> {
    return { offset, limit: 250, size: items.length, _links: { next: null, prev: null }, [key]: items };
}

describe('cursor decoding and continuation', () => {
    it('decodes a cursor envelope and extracts the next cursor from a path-style link', () => {
        const page = decodePage(
            'cases',
            cursorPage('cases', [{ id: 1 }], `/api/v2/get_cases/3&limit=500&cursor=${encodeURIComponent(CURSOR_A)}`),
            undefined,
            'cursor',
        );
        expect(page).toEqual({
            kind: 'cursor',
            items: [{ id: 1 }],
            limit: 250,
            size: 1,
            _links: { next: `/api/v2/get_cases/3&limit=500&cursor=${encodeURIComponent(CURSOR_A)}`, prev: null },
            nextCursor: CURSOR_A,
        });
    });

    it('decodes the last cursor page, and an offset reply to a cursor request as an offset page', () => {
        expect(decodePage('runs', cursorPage('runs', [], null), undefined, 'cursor')).toMatchObject({
            kind: 'cursor',
            nextCursor: null,
        });
        // A null collection is an empty cursor page, as on offset pages.
        expect(decodePage('runs', { ...cursorPage('runs', [], null), runs: null }, undefined, 'cursor')).toMatchObject({
            kind: 'cursor',
            items: [],
        });
        expect(decodePage('runs', offsetPage('runs', []), undefined, 'cursor')).toMatchObject({ kind: 'envelope' });
        // Offset mode keeps requiring the offset.
        expect(() => decodePage('runs', cursorPage('runs', [], null))).toThrow(TestRailPaginationError);
    });

    it('keeps a literal plus in a cursor, and decodes a percent-encoded one', () => {
        expect(parseCursorContinuation('/api/v2/get_runs/1&limit=2&cursor=ab+cd/ef')).toBe('ab+cd/ef');
        expect(parseCursorContinuation('/api/v2/get_runs/1&cursor=ab%2Bcd')).toBe('ab+cd');
        expect(parseCursorContinuation('/x?cursor=a+b')).toBe('a+b');
    });

    it('rejects a continuation link with a malformed percent-encoding', () => {
        expect(() => parseCursorContinuation('/api/v2/get_runs/1&cursor=%E0%A4%A')).toThrow(
            expect.objectContaining({ reason: 'invalid_continuation' }) as Error,
        );
    });

    it('ignores a malformed percent-encoding outside the requested controls', () => {
        expect(parseCursorContinuation(`/api/v2/get_runs/1&filter=100%&cursor=${CURSOR_B}`)).toBe(CURSOR_B);
        expect(parsePaginationContinuation('/api/v2/get_cases/1&filter=100%&limit=250&offset=250')).toEqual({
            offset: 250,
            limit: 250,
        });
        expect(parsePaginationContinuation('/api/v2/get_cases/1&fil%ZZter=x&offset=0')).toEqual({
            offset: 0,
            limit: undefined,
        });
        expect(parsePaginationContinuation('/api/v2/get_cases/1&off%73et=5')).toEqual({ offset: 5, limit: undefined });
        expect(() => parsePaginationContinuation('/api/v2/get_cases/1&offset=%ZZ')).toThrow(
            expect.objectContaining({ reason: 'invalid_continuation' }) as Error,
        );
    });

    // `new URL` percent-encodes an inner space, so an echoed filter keeps working.
    it('accepts an inner space in an echoed filter', () => {
        expect(parsePaginationContinuation('/api/v2/get_cases/1&filter=login page&limit=250&offset=250')).toEqual({
            offset: 250,
            limit: 250,
        });
        expect(parseCursorContinuation(`/api/v2/get_runs/1&filter=a b&cursor=${CURSOR_B}`)).toBe(CURSOR_B);
    });

    it('accepts a query-style cursor link', () => {
        expect(parseCursorContinuation(`https://other.invalid/x?cursor=${CURSOR_B}&limit=2`)).toBe(CURSOR_B);
    });

    it.each([
        ['no cursor', '/api/v2/get_runs/1&limit=2'],
        ['two cursors', `/api/v2/get_runs/1&cursor=${CURSOR_A}?cursor=${CURSOR_B}`],
        ['an offset', `/api/v2/get_runs/1&cursor=${CURSOR_A}&offset=2`],
        ['a control character', '/api/v2/get_runs/1&cursor=a%0Ab'],
        ['an empty cursor', '/api/v2/get_runs/1&cursor='],
        ['an oversized cursor', `/api/v2/get_runs/1&cursor=${'a'.repeat(MAX_PAGINATION_CURSOR_LENGTH + 1)}`],
        ['an empty link', ''],
        // `new URL` would silently drop the tab and trim the space.
        ['a raw tab inside the cursor', '/api/v2/get_runs/1&cursor=a\tb'],
        ['a trailing space after the cursor', `/api/v2/get_runs/1&cursor=${CURSOR_B} `],
        ['an oversized link', `/api/v2/get_runs/1&cursor=${CURSOR_B}&f=${'a'.repeat(MAX_CONTINUATION_LINK_LENGTH)}`],
    ])('rejects a cursor link with %s', (_name, link) => {
        expect(() => parseCursorContinuation(link)).toThrow(
            expect.objectContaining({ reason: 'invalid_continuation' }) as Error,
        );
    });

    it('rejects a cursor page with a previous link, because cursor pages are forward-only', () => {
        expect(() =>
            decodePage(
                'runs',
                { ...cursorPage('runs', [], null), _links: { next: null, prev: '/x' } },
                undefined,
                'cursor',
            ),
        ).toThrow(expect.objectContaining({ reason: 'invalid_page' }) as Error);
    });

    it('rejects a cursor page whose next link has no cursor', () => {
        expect(() =>
            decodePage('runs', cursorPage('runs', [], '/api/v2/get_runs/1&limit=2'), undefined, 'cursor'),
        ).toThrow(expect.objectContaining({ reason: 'invalid_continuation' }) as Error);
    });

    it('validates caller-supplied cursors', () => {
        expect(() => validatePaginationCursor(CURSOR_A)).not.toThrow();
        for (const bad of ['', 'a b', 7, null, 'x'.repeat(MAX_PAGINATION_CURSOR_LENGTH + 1)]) {
            expect(() => validatePaginationCursor(bad)).toThrow(TestRailValidationError);
        }
    });
});

describe('cursor pagination through the SDK', () => {
    let client: TestRailClient;
    let mismatches: SchemaMismatch[];

    beforeEach(() => {
        mockFetch.mockReset();
        mismatches = [];
        client = createClient({ onSchemaMismatch: (mismatch) => void mismatches.push(mismatch) });
    });

    afterEach(() => {
        client.destroy();
    });

    it('requests a first cursor page without an offset and returns its next cursor', async () => {
        mockFetch.mockResolvedValueOnce(
            mockOk(cursorPage('runs', [MOCK_RUN], `/api/v2/get_runs/1&limit=2&cursor=${CURSOR_A}`, 2)),
        );
        const page = await client.runs.getRunsPage(1, { useCursor: true, limit: 2 });
        expect(sentEndpoint()).toBe('get_runs/1&limit=2&use_cursor=1');
        expect(page).toMatchObject({ kind: 'cursor', items: [MOCK_RUN], nextCursor: CURSOR_A });
        expect(mismatches).toEqual([]);
    });

    it('sends a supplied cursor instead of use_cursor, and returns items in default mode', async () => {
        mockFetch.mockResolvedValueOnce(mockOk(cursorPage('cases', [MOCK_CASE], null)));
        await expect(client.cases.getCases(1, { cursor: CURSOR_B, useCursor: true })).resolves.toEqual([MOCK_CASE]);
        // A cursor read always sends a page size; see the next test.
        expect(sentEndpoint()).toBe(`get_cases/1&limit=250&cursor=${CURSOR_B}`);
        expect(mismatches).toEqual([]);
    });

    it.each([
        ['offset with useCursor', (c: TestRailClient) => c.runs.getRuns(1, { useCursor: true, offset: 0 })],
        ['offset with cursor', (c: TestRailClient) => c.runs.getRunsPage(1, { cursor: CURSOR_A, offset: 5 })],
        ['a non-boolean useCursor', (c: TestRailClient) => c.runs.getRuns(1, { useCursor: 'yes' as never })],
        ['a malformed cursor', (c: TestRailClient) => c.runs.getRuns(1, { cursor: 'a b' })],
        [
            'startOffset with useCursor',
            (c: TestRailClient) => c.runs.getAllRuns(1, { useCursor: true, startOffset: 0 }),
        ],
        ['a malformed aggregate cursor', (c: TestRailClient) => c.runs.getAllRuns(1, { cursor: '' })],
        [
            'a cursor with useCursor: false',
            (c: TestRailClient) => c.runs.getRuns(1, { useCursor: false, cursor: CURSOR_A }),
        ],
        [
            'an aggregate cursor with useCursor: false',
            (c: TestRailClient) => c.runs.getAllRuns(1, { useCursor: false, cursor: CURSOR_A }),
        ],
    ])('rejects %s before any request', async (_name, call) => {
        await expect(call(client)).rejects.toThrow(TestRailValidationError);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('follows cursors in an aggregate and resends the page size on each request', async () => {
        mockFetch
            .mockResolvedValueOnce(mockOk(cursorPage('runs', [{ ...MOCK_RUN, id: 3 }], `/x&cursor=${CURSOR_A}`, 1)))
            .mockResolvedValueOnce(mockOk(cursorPage('runs', [{ ...MOCK_RUN, id: 2 }], `/x&cursor=${CURSOR_B}`, 1)))
            .mockResolvedValueOnce(mockOk(cursorPage('runs', [{ ...MOCK_RUN, id: 1 }], null, 1)));
        const runs = await client.runs.getAllRuns(1, { useCursor: true, pageSize: 1, isCompleted: false });
        expect(runs.map(({ id }) => id)).toEqual([3, 2, 1]);
        expect(sentEndpoint(0)).toBe('get_runs/1&is_completed=0&limit=1&use_cursor=1');
        expect(sentEndpoint(1)).toBe(`get_runs/1&is_completed=0&limit=1&cursor=${CURSOR_A}`);
        expect(sentEndpoint(2)).toBe(`get_runs/1&is_completed=0&limit=1&cursor=${CURSOR_B}`);
    });

    // A TestRail Server with API pagination disabled returns every row when
    // the request has no limit, which a cursor page cannot hold.
    it('sends the default page size on a cursor page read without a limit', async () => {
        mockFetch.mockResolvedValueOnce(mockOk(cursorPage('cases', [], null)));
        await client.cases.getCasesPage(1, { useCursor: true });
        expect(sentEndpoint()).toBe('get_cases/1&limit=250&use_cursor=1');
    });

    it('starts an aggregate from a supplied cursor', async () => {
        mockFetch.mockResolvedValueOnce(mockOk(cursorPage('users', [], null)));
        await expect(client.users.getAllUsers({ cursor: CURSOR_A })).resolves.toEqual([]);
        expect(sentEndpoint()).toBe(`get_users&limit=250&cursor=${CURSOR_A}`);
    });

    it('fails when the server answers a cursor aggregate with offset pages', async () => {
        mockFetch.mockResolvedValueOnce(mockOk(offsetPage('runs', [MOCK_RUN])));
        await expect(client.runs.getAllRuns(1, { useCursor: true })).rejects.toMatchObject({
            reason: 'invalid_page',
            message: expect.stringContaining('does not support cursor pagination') as string,
        });
    });

    it('stops a cursor aggregate that repeats a cursor, and one that exceeds maxPages', async () => {
        mockFetch
            .mockResolvedValueOnce(mockOk(cursorPage('cases', [MOCK_CASE], `/x&cursor=${CURSOR_A}`)))
            .mockResolvedValueOnce(mockOk(cursorPage('cases', [MOCK_CASE], `/x&cursor=${CURSOR_A}`)));
        await expect(client.cases.getAllCases(1, { useCursor: true })).rejects.toMatchObject({
            reason: 'non_progress',
        });

        mockFetch.mockReset();
        mockFetch.mockResolvedValueOnce(mockOk(cursorPage('cases', [MOCK_CASE], `/x&cursor=${CURSOR_B}`)));
        await expect(client.cases.getAllCases(1, { cursor: CURSOR_A, maxPages: 1 })).rejects.toMatchObject({
            reason: 'max_pages',
        });
    });

    it('follows cursors through the nested case-history envelope', async () => {
        const entry = { id: 1, user_id: 1, type_id: 6, created_on: 1, changes: [] };
        mockFetch
            .mockResolvedValueOnce(mockOk([cursorPage('history', [entry], `/x&cursor=${CURSOR_A}`)]))
            .mockResolvedValueOnce(mockOk([cursorPage('history', [{ ...entry, id: 2 }], null)]));
        const history = await client.cases.getAllHistoryForCase(7, { useCursor: true, pageSize: 1 });
        expect(history.map(({ id }) => id)).toEqual([1, 2]);
        expect(sentEndpoint(0)).toBe('get_history_for_case/7&limit=1&use_cursor=1');
        expect(sentEndpoint(1)).toBe(`get_history_for_case/7&limit=1&cursor=${CURSOR_A}`);
        expect(mismatches).toEqual([]);
    });

    it('reports the real progress when a later cursor link is invalid', async () => {
        mockFetch
            .mockResolvedValueOnce(mockOk(cursorPage('runs', [MOCK_RUN, MOCK_RUN], `/x&cursor=${CURSOR_A}`)))
            .mockResolvedValueOnce(mockOk(cursorPage('runs', [MOCK_RUN], `/x&cursor=${CURSOR_B}&offset=7`)));
        await expect(client.runs.getAllRuns(1, { useCursor: true })).rejects.toMatchObject({
            reason: 'invalid_continuation',
            pagesFetched: 1,
            itemsFetched: 2,
        });
    });

    it('treats a bare array as the last page of a cursor aggregate', async () => {
        mockFetch.mockResolvedValueOnce(mockOk([MOCK_CASE]));
        await expect(client.cases.getAllCases(1, { useCursor: true })).resolves.toEqual([MOCK_CASE]);
    });

    // A server that ignores the cursor answers with rows from the start.
    it('rejects a bare array for a direct read that sent a cursor token', async () => {
        mockFetch.mockResolvedValueOnce(mockOk([MOCK_CASE])).mockResolvedValueOnce(mockOk([MOCK_CASE]));
        await expect(client.cases.getCasesPage(1, { cursor: CURSOR_A })).rejects.toMatchObject({
            reason: 'invalid_page',
        });
        await expect(client.cases.getCases(1, { cursor: CURSOR_A })).rejects.toMatchObject({ reason: 'invalid_page' });

        // The first useCursor page can still fall back to a bare list.
        mockFetch.mockResolvedValueOnce(mockOk([MOCK_CASE]));
        await expect(client.cases.getCasesPage(1, { useCursor: true })).resolves.toMatchObject({
            kind: 'legacy-array',
        });
    });

    it('rejects a bare array for a request that sent a cursor token', async () => {
        mockFetch.mockResolvedValueOnce(mockOk([MOCK_CASE]));
        await expect(client.cases.getAllCases(1, { cursor: CURSOR_A })).rejects.toMatchObject({
            reason: 'invalid_page',
            pagesFetched: 1,
        });

        mockFetch.mockReset();
        mockFetch
            .mockResolvedValueOnce(mockOk(cursorPage('cases', [MOCK_CASE], `/x&cursor=${CURSOR_B}`)))
            .mockResolvedValueOnce(mockOk([MOCK_CASE]));
        await expect(client.cases.getAllCases(1, { useCursor: true })).rejects.toMatchObject({
            reason: 'invalid_page',
            pagesFetched: 2,
        });
    });

    it('does not send cursor controls to endpoints without documented cursor pagination', async () => {
        mockFetch.mockImplementation(() => Promise.resolve(mockOk({ ...offsetPage('labels', []) })));
        await client.labels.getLabels(1, { useCursor: true } as never);
        expect(sentEndpoint(0)).toBe('get_labels/1');

        mockFetch.mockImplementation(() => Promise.resolve(mockOk({ attachments: [] })));
        await client.attachments.getAttachmentsForTest(9, { limit: 5, useCursor: true } as never);
        expect(sentEndpoint(1)).toBe('get_attachments_for_test/9&limit=5');
    });
});

describe('compact view and field selection', () => {
    let client: TestRailClient;
    let mismatches: SchemaMismatch[];

    beforeEach(() => {
        mockFetch.mockReset();
        mismatches = [];
        client = createClient({ onSchemaMismatch: (mismatch) => void mismatches.push(mismatch) });
    });

    afterEach(() => {
        client.destroy();
    });

    const compactCase = { id: 1, title: 'T', section_id: 2, suite_id: 3, priority_id: 4, type_id: 5, updated_on: 6 };

    it('validates compact rows against the compact schema, not the full schema', async () => {
        mockFetch.mockResolvedValueOnce(mockOk(offsetPage('cases', [compactCase])));
        await expect(client.cases.getCases(1, { view: 'compact', suiteId: 3 })).resolves.toEqual([compactCase]);
        expect(sentEndpoint()).toBe('get_cases/1&suite_id=3&view=compact');
        expect(mismatches).toEqual([]);

        // A compact row without its title still reports a mismatch.
        mockFetch.mockResolvedValueOnce(mockOk(offsetPage('cases', [{ id: 9 }])));
        await client.cases.getCases(1, { view: 'compact', limit: 1 });
        expect(mismatches).toHaveLength(1);
    });

    it('accepts partial rows for a field selection, on pages and aggregates', async () => {
        mockFetch
            .mockResolvedValueOnce(mockOk(offsetPage('runs', [{ id: 1, name: 'A' }])))
            .mockResolvedValueOnce(mockOk(offsetPage('runs', [{ id: 1 }])));
        await client.runs.getRunsPage(1, { fields: ['id', 'name'] });
        await client.runs.getAllRuns(1, { fields: ['id'] });
        expect(sentEndpoint(0)).toBe('get_runs/1&fields=id,name');
        expect(sentEndpoint(1)).toBe('get_runs/1&fields=id&limit=250&offset=0');
        expect(mismatches).toEqual([]);
    });

    it('keeps the entity type of each returned field in a field selection', async () => {
        mockFetch
            .mockResolvedValueOnce(mockOk(offsetPage('cases', [{ id: 'wrong' }])))
            .mockResolvedValueOnce(mockOk(offsetPage('cases', [{ id: 1 }])));
        await client.cases.getCases(1, { fields: ['id'] });
        expect(mismatches).toHaveLength(1);
        // The mismatched response did not enter the cache.
        await expect(client.cases.getCases(1, { fields: ['id'] })).resolves.toEqual([{ id: 1 }]);
        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(mismatches).toHaveLength(1);
    });

    it('sends view=full with the full schema, and omits an empty field list', async () => {
        mockFetch.mockImplementation(() => Promise.resolve(mockOk(offsetPage('runs', [{ id: 1 }]))));
        await client.runs.getRuns(1, { view: 'full' });
        expect(sentEndpoint(0)).toBe('get_runs/1&view=full');
        expect(mismatches).toHaveLength(1);
        await client.runs.getRuns(1, { fields: [] });
        expect(sentEndpoint(1)).toBe('get_runs/1');
    });

    it('sends the compact view on every compact endpoint, and fields on every field endpoint', async () => {
        mockFetch.mockImplementation((url: string) => {
            const key = /get_([a-z]+?)(?:_for_run)?\//.exec(url)?.[1] ?? 'results';
            return Promise.resolve(mockOk(offsetPage(key, [])));
        });
        await client.plans.getPlans(1, { view: 'compact' });
        await client.milestones.getMilestones(1, { view: 'compact' });
        await client.sections.getSections(1, { view: 'compact' });
        await client.suites.getSuites(1, { view: 'compact' });
        await client.results.getResultsForRun(1, { view: 'compact', fields: ['id'] });
        await client.results.getResults(1, { fields: ['id', 'status_id'] });
        await client.results.getResultsForCase(1, 2, { fields: ['id'] });
        expect(mockFetch.mock.calls.map((_call, index) => sentEndpoint(index))).toEqual([
            'get_plans/1&view=compact',
            'get_milestones/1&view=compact',
            'get_sections/1&view=compact',
            'get_suites/1&view=compact',
            'get_results_for_run/1&view=compact&fields=id',
            'get_results/1&fields=id,status_id',
            'get_results_for_case/1/2&fields=id',
        ]);
    });

    it('does not send a view to the result routes without a documented compact view', async () => {
        mockFetch.mockResolvedValueOnce(mockOk(offsetPage('results', [])));
        await client.results.getResults(1, { view: 'compact' } as never);
        expect(sentEndpoint()).toBe('get_results/1');
    });

    it.each([
        ['an unknown view', (c: TestRailClient) => c.cases.getCases(1, { view: 'tiny' as never })],
        ['a non-array field list', (c: TestRailClient) => c.runs.getRuns(1, { fields: 'id' as never })],
        ['a field name with a comma', (c: TestRailClient) => c.runs.getRuns(1, { fields: ['id,name'] })],
        ['an empty field name', (c: TestRailClient) => c.results.getResults(1, { fields: [''] })],
        [
            'a sparse field list',
            (c: TestRailClient) => {
                const fields: string[] = [];
                fields[1] = 'id';
                return c.runs.getRuns(1, { fields });
            },
        ],
    ])('rejects %s before any request', async (_name, call) => {
        await expect(call(client)).rejects.toThrow(TestRailValidationError);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('types the rows from the options at the call site', () => {
        const compact = (c: TestRailClient) => c.cases.getCases(1, { view: 'compact' });
        const selected = (c: TestRailClient) => c.cases.getCases(1, { fields: ['id', 'title'] });
        const plain = (c: TestRailClient) => c.cases.getCases(1);
        const filtered = (c: TestRailClient) => c.cases.getCases(1, { suiteId: 2, view: 'full' });
        const compactRuns = (c: TestRailClient) => c.runs.getAllRuns(1, { view: 'compact', useCursor: true });
        const compactPage = (c: TestRailClient) => c.runs.getRunsPage(1, { view: 'compact' });
        expectTypeOf<Awaited<ReturnType<typeof compact>>>().toEqualTypeOf<CaseCompact[]>();
        expectTypeOf<Awaited<ReturnType<typeof selected>>>().toEqualTypeOf<Partial<Case>[]>();
        expectTypeOf<Awaited<ReturnType<typeof plain>>>().toEqualTypeOf<Case[]>();
        expectTypeOf<Awaited<ReturnType<typeof filtered>>>().toEqualTypeOf<Case[]>();
        expectTypeOf<Awaited<ReturnType<typeof compactRuns>>>().toEqualTypeOf<RunCompact[]>();
        expectTypeOf<Awaited<ReturnType<typeof compactPage>>['items']>().toEqualTypeOf<RunCompact[]>();
    });

    // A variable type can hide a projection. Its rows must not type as full rows.
    it('types the rows conservatively when the options come from a wide variable', () => {
        const legacy: GetCasesOptions = { suiteId: 2 };
        const selectable: GetCasesOptions & FieldSelectionOptions = { fields: ['id'] };
        const viewable: GetPlansOptions & ListViewOptions = { view: 'compact' };
        const fromLegacy = (c: TestRailClient) => c.cases.getCases(1, legacy);
        const fromSelectable = (c: TestRailClient) => c.cases.getAllCases(1, selectable);
        const fromViewable = (c: TestRailClient) => c.plans.getPlansPage(1, viewable);
        // One-sided intersections must reach the conservative overload too.
        const caseView: GetCasesOptions & ListViewOptions = { view: 'compact' };
        const fromCaseFields = (c: TestRailClient) => c.cases.getCases(1, selectable);
        const fromCaseView = (c: TestRailClient) => c.cases.getCasesPage(1, caseView);
        const runFields: GetRunsOptions & FieldSelectionOptions = { fields: ['id'] };
        const fromRunFields = (c: TestRailClient) => c.runs.getRuns(1, runFields);
        const resultView: GetResultsForRunOptions & ListViewOptions = { view: 'compact' };
        const fromResultView = (c: TestRailClient) => c.results.getResultsForRun(1, resultView);
        expectTypeOf<Awaited<ReturnType<typeof fromCaseFields>>>().toEqualTypeOf<Partial<Case>[]>();
        expectTypeOf<Awaited<ReturnType<typeof fromCaseView>>['items']>().toEqualTypeOf<Partial<Case>[]>();
        expectTypeOf<Awaited<ReturnType<typeof fromRunFields>>>().toEqualTypeOf<Partial<Run>[]>();
        expectTypeOf<Awaited<ReturnType<typeof fromResultView>>>().toEqualTypeOf<Partial<Result>[]>();
        expectTypeOf<Awaited<ReturnType<typeof fromLegacy>>>().toEqualTypeOf<Case[]>();
        expectTypeOf<Awaited<ReturnType<typeof fromSelectable>>>().toEqualTypeOf<Partial<Case>[]>();
        expectTypeOf<Awaited<ReturnType<typeof fromViewable>>['items']>().toEqualTypeOf<(Plan | PlanCompact)[]>();
        // The 10.1.0 signature stays last for Parameters<> and ReturnType<>.
        expectTypeOf<Parameters<TestRailClient['cases']['getCases']>[1]>().toEqualTypeOf<GetCasesOptions | undefined>();
        expectTypeOf<Awaited<ReturnType<TestRailClient['cases']['getCases']>>>().toEqualTypeOf<Case[]>();
    });
});

describe('cursor page cache admission', () => {
    let client: TestRailClient;
    const HISTORY_ENTRY = { id: 1, user_id: 2, type_id: 6, created_on: 1, changes: [] };

    beforeEach(() => {
        mockFetch.mockReset();
        client = createClient();
    });

    afterEach(() => {
        client.destroy();
    });

    it.each([
        ['a next link without a cursor', cursorPage('cases', [MOCK_CASE], '/api/v2/get_cases/1&limit=250')],
        [
            'a next link with an offset',
            cursorPage('cases', [MOCK_CASE], `/api/v2/get_cases/1&offset=250&cursor=${CURSOR_B}`),
        ],
        ['a negative offset', { ...cursorPage('cases', [MOCK_CASE], null), offset: -1 }],
        ['a null offset', { ...cursorPage('cases', [MOCK_CASE], null), offset: null }],
        ['a previous link', { ...cursorPage('cases', [MOCK_CASE], null), _links: { next: null, prev: '/x' } }],
    ])('does not cache a cursor page with %s', async (_name, malformed) => {
        mockFetch
            .mockResolvedValueOnce(mockOk(malformed))
            .mockResolvedValueOnce(mockOk(cursorPage('cases', [MOCK_CASE], null)));
        await expect(client.cases.getCasesPage(1, { useCursor: true })).rejects.toThrow(TestRailPaginationError);
        await expect(client.cases.getCasesPage(1, { useCursor: true })).resolves.toMatchObject({
            kind: 'cursor',
            nextCursor: null,
        });
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('does not cache a nested cursor page with an invalid next link', async () => {
        mockFetch
            .mockResolvedValueOnce(
                mockOk([cursorPage('history', [HISTORY_ENTRY], '/api/v2/get_history_for_case/1&limit=250')]),
            )
            .mockResolvedValueOnce(mockOk([cursorPage('history', [HISTORY_ENTRY], null)]));
        await expect(client.cases.getHistoryForCasePage(1, { useCursor: true })).rejects.toThrow(
            TestRailPaginationError,
        );
        await expect(client.cases.getHistoryForCasePage(1, { useCursor: true })).resolves.toMatchObject({
            kind: 'cursor',
        });
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('reports a malformed cursor envelope on a single read but still returns its rows', async () => {
        const mismatches: SchemaMismatch[] = [];
        const advisory = createClient({ onSchemaMismatch: (mismatch) => void mismatches.push(mismatch) });
        try {
            const malformed = { ...cursorPage('cases', [MOCK_CASE], '/api/v2/get_cases/1&limit=250'), offset: -1 };
            mockFetch.mockResolvedValueOnce(mockOk(malformed)).mockResolvedValueOnce(mockOk(malformed));
            await expect(advisory.cases.getCases(1, { useCursor: true })).resolves.toEqual([MOCK_CASE]);
            await expect(advisory.cases.getCases(1, { useCursor: true })).resolves.toEqual([MOCK_CASE]);
            expect(mismatches).toHaveLength(2);
            expect(mockFetch).toHaveBeenCalledTimes(2);
        } finally {
            advisory.destroy();
        }
    });

    it('still caches a valid cursor page', async () => {
        mockFetch.mockResolvedValueOnce(
            mockOk(cursorPage('cases', [MOCK_CASE], `/api/v2/get_cases/1&limit=250&cursor=${CURSOR_B}`)),
        );
        const first = await client.cases.getCasesPage(1, { useCursor: true });
        const second = await client.cases.getCasesPage(1, { useCursor: true });
        expect(second).toEqual(first);
        expect(first).toMatchObject({ kind: 'cursor', nextCursor: CURSOR_B });
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });
});
