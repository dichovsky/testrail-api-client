import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestRailApiError, TestRailValidationError, type TestRailClient } from '../src/client.js';
import { handleZodError } from '../src/errors.js';
import {
    CaseSchema,
    EditResultPayloadSchema,
    RerunPlanPayloadSchema,
    RerunRunPayloadSchema,
    RunSchema,
    UpdateResultsPayloadSchema,
} from '../src/schemas.js';
import { createClient, mockEmpty, mockOk, MOCK_CASE, MOCK_PLAN, MOCK_RESULT, MOCK_RUN } from './helpers.js';

const mockFetch = vi.fn();
global.fetch = mockFetch;

/** Endpoint (path + query) of the Nth fetch call, percent-decoded. */
function sentEndpoint(call = 0): string {
    const [url] = mockFetch.mock.calls[call] as [string];
    return decodeURIComponent(url.split('/api/v2/')[1] ?? '');
}

/** The Nth fetch call's method and parsed JSON body (`undefined` without a body). */
function sentRequest(call = 0): { method: string; body: unknown } {
    const [, init] = mockFetch.mock.calls[call] as [string, { method: string; body?: string }];
    return { method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) };
}

function envelope(key: string, items: unknown[], next: string | null = null): Record<string, unknown> {
    return { offset: 0, limit: 250, size: items.length, _links: { next, prev: null }, [key]: items };
}

describe('TestRail 10.8-10.10 SDK surface', () => {
    let client: TestRailClient;

    beforeEach(() => {
        mockFetch.mockReset();
        client = createClient();
    });

    afterEach(() => {
        client.destroy();
    });

    describe('response fields', () => {
        it('accepts the observed integer case version, the documented string version, and the AI flags', () => {
            expect(
                CaseSchema.safeParse({ ...MOCK_CASE, version: 3, is_ai_generated: true, is_ai_automated: false })
                    .success,
            ).toBe(true);
            expect(CaseSchema.safeParse({ ...MOCK_CASE, version: '1.0' }).success).toBe(true);
            expect(CaseSchema.safeParse({ ...MOCK_CASE, is_ai_generated: 'yes' }).success).toBe(false);
        });

        it('accepts run version and updated_by, and still accepts runs without them', () => {
            expect(RunSchema.safeParse({ ...MOCK_RUN, version: '1.0 RC1', updated_by: 4 }).success).toBe(true);
            expect(RunSchema.safeParse({ ...MOCK_RUN, version: null }).success).toBe(true);
            expect(RunSchema.safeParse(MOCK_RUN).success).toBe(true);
        });
    });

    describe('list filters', () => {
        it('sends the TestRail 10.8 case status and assignee filters', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(envelope('cases', [])));
            await client.cases.getCases(1, { statusId: [1, 2], assignedtoId: 5 });
            expect(sentEndpoint()).toBe('get_cases/1&status_id=1,2&assignedto_id=5');
        });

        it('sends the run filters that TestRail 10.10.2 accepts', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(envelope('runs', [])));
            await client.runs.getRuns(1, { assignedtoId: [5], updatedAfter: 1_716_249_600, updatedBy: [6, 7] });
            expect(sentEndpoint()).toBe('get_runs/1&assignedto_id=5&updated_after=1716249600&updated_by=6,7');
        });

        it('never sends the run and result filters that TestRail 10.10.2 rejects as unsupported', async () => {
            mockFetch
                .mockResolvedValueOnce(mockOk(envelope('runs', [])))
                .mockResolvedValueOnce(mockOk(envelope('results', [])));
            await client.runs.getRuns(1, { statusId: [1], labelId: [2], priorityId: [3] } as never);
            await client.results.getResults(1, { updatedBy: [4] } as never);
            expect(sentEndpoint(0)).toBe('get_runs/1');
            expect(sentEndpoint(1)).toBe('get_results/1');
        });

        it('sends updated_after on plans and BDDs, and updated_after/updated_by on milestones', async () => {
            mockFetch
                .mockResolvedValueOnce(mockOk(envelope('plans', [])))
                .mockResolvedValueOnce(mockOk(envelope('bdd', [])))
                .mockResolvedValueOnce(mockOk(envelope('milestones', [])));
            await client.plans.getPlans(1, { updatedAfter: 100 });
            await client.bdd.getBdds(1, { updatedAfter: 200 });
            await client.milestones.getMilestones(1, { updatedAfter: 1_700_000_000, updatedBy: 9 });
            expect(sentEndpoint(0)).toBe('get_plans/1&updated_after=100');
            expect(sentEndpoint(1)).toBe('get_bdds/1&updated_after=200');
            expect(sentEndpoint(2)).toBe('get_milestones/1&updated_after=1700000000&updated_by=9');
        });

        it('sends the shared 10.8 result filters on all three result routes', async () => {
            mockFetch.mockImplementation(() => Promise.resolve(mockOk(envelope('results', []))));
            const filters = { assignedtoId: [1], createdBy: [2], updatedAfter: 300 };
            await client.results.getResults(10, filters);
            await client.results.getResultsForCase(20, 30, filters);
            await client.results.getResultsForRun(40, filters);
            for (const call of [0, 1, 2]) {
                expect(sentEndpoint(call)).toMatch(/&created_by=2&.*assignedto_id=1&updated_after=300$/);
            }
        });

        it.each([
            ['runs updatedAfter', (c: TestRailClient) => c.runs.getRuns(1, { updatedAfter: -1 })],
            ['plans updatedAfter', (c: TestRailClient) => c.plans.getPlans(1, { updatedAfter: 1.5 })],
            ['milestones updatedAfter', (c: TestRailClient) => c.milestones.getMilestones(1, { updatedAfter: -5 })],
            ['milestones updatedBy', (c: TestRailClient) => c.milestones.getMilestones(1, { updatedBy: 0 })],
            ['bdds updatedAfter', (c: TestRailClient) => c.bdd.getBdds(1, { updatedAfter: -1 })],
            ['results updatedAfter', (c: TestRailClient) => c.results.getResults(1, { updatedAfter: -1 })],
            ['cases statusId', (c: TestRailClient) => c.cases.getCases(1, { statusId: [0] })],
            ['runs assignedtoId', (c: TestRailClient) => c.runs.getRuns(1, { assignedtoId: [-2] })],
        ])('rejects an invalid %s before any request', async (_name, call) => {
            await expect(call(client)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('updateResults', () => {
        const payload = {
            results: [
                { result_id: 101, status_id: 1, comment: 'retry passed' },
                { result_id: 102, defects: 'BUG-123', custom_flag: true },
            ],
        };

        it('POSTs the results envelope to update_results/{run_id} and returns the updated results', async () => {
            const updated = [
                { ...MOCK_RESULT, id: 101, status_id: 1 },
                { ...MOCK_RESULT, id: 102, defects: 'BUG-123' },
            ];
            mockFetch.mockResolvedValueOnce(mockOk(updated));
            await expect(client.results.updateResults(9, payload)).resolves.toEqual(updated);
            expect(sentEndpoint()).toBe('update_results/9');
            expect(sentRequest()).toEqual({ method: 'POST', body: payload });
        });

        it.each([
            ['a missing payload', 1, undefined],
            ['a missing results array', 1, {}],
            ['an empty results array', 1, { results: [] }],
            ['a zero result_id', 1, { results: [{ result_id: 0, status_id: 1 }] }],
            ['a missing result_id', 1, { results: [{ status_id: 1 }] }],
            ['a zero run ID', 0, payload],
        ])('rejects %s before any request', async (_name, runId, bad) => {
            await expect(client.results.updateResults(runId, bad as never)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it.each([
            ['an empty body', () => mockEmpty()],
            ['the documented partial-success object', () => mockOk({ updated: [], failed: [] })],
        ])('fails closed with an indeterminate-outcome error for %s', async (_name, response) => {
            mockFetch.mockResolvedValueOnce(response());
            const error = await client.results.updateResults(9, payload).catch((e: unknown) => e);
            expect(error).toBeInstanceOf(TestRailApiError);
            expect((error as Error).message).toContain('write outcome is indeterminate');
        });

        // The transport serializes the body after DNS and rate-limit awaits.
        // A caller that reuses its batch after the call must not change what is sent.
        it('sends the validated payload when the caller changes it after the call', async () => {
            mockFetch.mockResolvedValueOnce(mockOk([MOCK_RESULT]));
            const batch = { results: [{ result_id: 1, status_id: 1 }] };
            const pending = client.results.updateResults(9, batch);
            batch.results[0] = { result_id: 23, status_id: 5 };
            await pending;
            expect(sentRequest().body).toEqual({ results: [{ result_id: 1, status_id: 1 }] });
        });

        it('rejects a body that cannot be serialized as JSON before any request', async () => {
            const payload = { results: [{ result_id: 1, comment: 1n }] };
            await expect(client.results.updateResults(9, payload as never)).rejects.toThrow(
                'Request body must be JSON-serializable',
            );
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('write payload preflight', () => {
        const bulk = (entry: Record<string, unknown>) => UpdateResultsPayloadSchema.safeParse({ results: [entry] });

        it('applies the single-result edit rules to each bulk entry', () => {
            expect(bulk({ result_id: 1, status_id: 5 }).success).toBe(true);
            expect(bulk({ result_id: 1, custom_flag: true }).success).toBe(true);
            expect(bulk({ result_id: 1, custom_step_results: [{ status_id: 1 }] }).success).toBe(true);
            for (const bad of [
                { result_id: 1 },
                { result_id: 1, custom_step_results: 'invalid' },
                { result_id: 1, status_id: 1.5 },
                { result_id: 1, status_id: -2 },
                { result_id: 1, assignedto_id: 0.5 },
                // TestRail rejects the whole batch for an Untested status.
                { result_id: 1, status_id: 3 },
            ]) {
                expect(bulk(bad).success).toBe(false);
            }
        });

        it('rejects fractional IDs in a single-result edit', () => {
            expect(EditResultPayloadSchema.safeParse({ status_id: 1.5 }).success).toBe(false);
            expect(EditResultPayloadSchema.safeParse({ assignedto_id: -1 }).success).toBe(false);
            expect(EditResultPayloadSchema.safeParse({ status_id: 7 }).success).toBe(true);
        });

        it('rejects fractional rerun IDs and keeps the null run milestone', () => {
            expect(RerunRunPayloadSchema.safeParse({ milestone_id: null }).success).toBe(true);
            expect(RerunRunPayloadSchema.safeParse({ milestone_id: 1.5 }).success).toBe(false);
            expect(RerunPlanPayloadSchema.safeParse({ milestone_id: 1.5 }).success).toBe(false);
            expect(RerunPlanPayloadSchema.safeParse({ milestone_id: null }).success).toBe(false);
        });

        it.each([
            ['rerunRun milestone', (c: TestRailClient) => c.runs.rerunRun(1, { milestone_id: 1.5 })],
            ['rerunRun status', (c: TestRailClient) => c.runs.rerunRun(1, { status_ids: [5, 0] })],
            ['rerunRun non-list status', (c: TestRailClient) => c.runs.rerunRun(1, { status_ids: 5 as never })],
            ['rerunPlan milestone', (c: TestRailClient) => c.plans.rerunPlan(1, { milestone_id: -1 })],
            ['rerunPlan null milestone', (c: TestRailClient) => c.plans.rerunPlan(1, { milestone_id: null as never })],
            ['rerunPlan status', (c: TestRailClient) => c.plans.rerunPlan(1, { status_ids: [2.5] })],
        ])('rejects an invalid %s ID before any request', async (_name, call) => {
            await expect(call(client)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('sends a rerun with a null run milestone and an empty status list', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(MOCK_RUN));
            await client.runs.rerunRun(1, { milestone_id: null, status_ids: [] });
            expect(sentRequest().body).toEqual({ milestone_id: null, status_ids: [] });
        });
    });

    describe('updated_after range on runs and milestones', () => {
        it.each([500_000_000, 2_000_000_000])('accepts the boundary %s', async (updatedAfter) => {
            mockFetch.mockImplementation(() => Promise.resolve(mockOk([])));
            await client.runs.getRuns(1, { updatedAfter });
            await client.milestones.getMilestones(1, { updatedAfter });
            expect(sentEndpoint(0)).toBe(`get_runs/1&updated_after=${updatedAfter}`);
            expect(sentEndpoint(1)).toBe(`get_milestones/1&updated_after=${updatedAfter}`);
        });

        it.each([499_999_999, 2_000_000_001, Date.now()])('rejects %s before any request', async (updatedAfter) => {
            await expect(client.runs.getRuns(1, { updatedAfter })).rejects.toThrow(TestRailValidationError);
            await expect(client.milestones.getAllMilestones(1, { updatedAfter })).rejects.toThrow(
                TestRailValidationError,
            );
            expect(mockFetch).not.toHaveBeenCalled();
        });

        // A getter that changes between reads must not send an unvalidated value.
        it('sends the milestone filters that passed validation', async () => {
            mockFetch.mockResolvedValueOnce(mockOk([]));
            let reads = 0;
            const options = {
                get updatedBy(): number {
                    reads += 1;
                    return reads === 1 ? 7 : -1;
                },
            };
            await client.milestones.getMilestones(1, options);
            expect(sentEndpoint()).toBe('get_milestones/1&updated_by=7');
        });
    });

    describe('getTestStatesForRun', () => {
        it('reads one response, one page, and all pages of the latest results', async () => {
            mockFetch
                .mockResolvedValueOnce(mockOk(envelope('results', [MOCK_RESULT])))
                .mockResolvedValueOnce(mockOk(envelope('results', [MOCK_RESULT])))
                .mockResolvedValueOnce(
                    mockOk({
                        ...envelope('results', [MOCK_RESULT], '/api/v2/get_test_states_for_run/9&limit=1&offset=1'),
                        limit: 1,
                    }),
                )
                .mockResolvedValueOnce(mockOk({ ...envelope('results', [{ ...MOCK_RESULT, id: 2 }]), offset: 1 }));

            await expect(client.results.getTestStatesForRun(9, { limit: 10, offset: 5 })).resolves.toEqual([
                MOCK_RESULT,
            ]);
            await expect(client.results.getTestStatesForRunPage(9)).resolves.toMatchObject({ kind: 'envelope' });
            await expect(client.results.getAllTestStatesForRun(9, { pageSize: 1 })).resolves.toHaveLength(2);

            expect(sentEndpoint(0)).toBe('get_test_states_for_run/9&limit=10&offset=5');
            expect(sentEndpoint(3)).toBe('get_test_states_for_run/9&limit=1&offset=1');
        });

        it('rejects an invalid run ID before any request', async () => {
            await expect(client.results.getTestStatesForRun(0)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('rerun and add cases', () => {
        it('rerunRun sends an empty object without a payload, and the payload when given', async () => {
            mockFetch.mockImplementation(() => Promise.resolve(mockOk(MOCK_RUN)));
            await expect(client.runs.rerunRun(42)).resolves.toEqual(MOCK_RUN);
            await client.runs.rerunRun(42, { status_ids: [5, 2], copy_assignees: true, milestone_id: null });
            expect(sentEndpoint(0)).toBe('rerun_run/42');
            expect(sentRequest(0)).toEqual({ method: 'POST', body: {} });
            expect(sentRequest(1).body).toEqual({ status_ids: [5, 2], copy_assignees: true, milestone_id: null });
        });

        it('rerunPlan sends the plan ID and payload', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(MOCK_PLAN)).mockResolvedValueOnce(mockOk(MOCK_PLAN));
            await expect(client.plans.rerunPlan(7, { name: 'Again' })).resolves.toEqual(MOCK_PLAN);
            await client.plans.rerunPlan(7);
            expect(sentEndpoint()).toBe('rerun_plan/7');
            expect(sentRequest(0).body).toEqual({ name: 'Again' });
            expect(sentRequest(1).body).toEqual({});
        });

        it('addCasesToRun posts the case IDs and returns the updated run', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(MOCK_RUN));
            await expect(client.runs.addCasesToRun(42, { case_ids: [201, 202] })).resolves.toEqual(MOCK_RUN);
            expect(sentEndpoint()).toBe('add_cases_to_run/42');
            expect(sentRequest().body).toEqual({ case_ids: [201, 202] });
        });

        it('addCasesToRun sends the validated IDs when the caller changes them after the call', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(MOCK_RUN));
            const caseIds = [201, 202];
            const pending = client.runs.addCasesToRun(42, { case_ids: caseIds });
            caseIds[0] = -1;
            await pending;
            expect(sentRequest().body).toEqual({ case_ids: [201, 202] });
        });

        it.each([
            ['rerunRun run ID', (c: TestRailClient) => c.runs.rerunRun(0)],
            ['rerunPlan plan ID', (c: TestRailClient) => c.plans.rerunPlan(-1)],
            ['addCasesToRun run ID', (c: TestRailClient) => c.runs.addCasesToRun(0, { case_ids: [1] })],
            ['addCasesToRun empty list', (c: TestRailClient) => c.runs.addCasesToRun(1, { case_ids: [] })],
            ['addCasesToRun bad ID', (c: TestRailClient) => c.runs.addCasesToRun(1, { case_ids: [1, 0] })],
            ['addCasesToRun missing payload', (c: TestRailClient) => c.runs.addCasesToRun(1, undefined as never)],
        ])('rejects an invalid %s before any request', async (_name, call) => {
            await expect(call(client)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('count endpoints', () => {
        const count = { count: 725, pages: 3, requests: 3 };

        it('getCasesCount sends the get_cases filters, but never pagination controls', async () => {
            mockFetch.mockResolvedValueOnce(mockOk(count));
            const options = { suiteId: 3, priorityId: [4], refs: ['A', 'B'], limit: 10 } as never;
            await expect(client.cases.getCasesCount(1, options)).resolves.toEqual(count);
            expect(sentEndpoint()).toBe('get_cases_count/1&suite_id=3&priority_id=4&refs[]=A&refs[]=B');
        });

        it('getBddsCount sends the get_bdds filters', async () => {
            mockFetch.mockResolvedValueOnce(mockOk({ count: 0, pages: 0, requests: 0 }));
            await client.bdd.getBddsCount(1, { suiteId: 3, sectionId: 12, labelId: [1], updatedAfter: 5 });
            expect(sentEndpoint()).toBe('get_bdds_count/1&suite_id=3&section_id=12&label_id=1&updated_after=5');
        });

        it.each([
            ['cases project ID', (c: TestRailClient) => c.cases.getCasesCount(0)],
            ['cases filter', (c: TestRailClient) => c.cases.getCasesCount(1, { createdAfter: -1 })],
            ['bdds project ID', (c: TestRailClient) => c.bdd.getBddsCount(0)],
            ['bdds filter', (c: TestRailClient) => c.bdd.getBddsCount(1, { sectionId: 0 })],
        ])('rejects an invalid %s before any request', async (_name, call) => {
            await expect(call(client)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('attachment deletes', () => {
        it('deletes all attachments of a run or plan and returns the deleted count', async () => {
            mockFetch
                .mockResolvedValueOnce(mockOk({ deleted_count: 5 }))
                .mockResolvedValueOnce(mockOk({ deleted_count: 12 }));
            await expect(client.attachments.deleteAttachmentsForRun(42)).resolves.toEqual({ deleted_count: 5 });
            await expect(
                client.attachments.deleteAttachmentsForPlan(7, { deleteAttachmentsFromClosed: true }),
            ).resolves.toEqual({ deleted_count: 12 });
            expect(sentEndpoint(0)).toBe('delete_attachments_for_run/42');
            expect(sentRequest(0)).toEqual({ method: 'POST', body: undefined });
            expect(sentEndpoint(1)).toBe('delete_attachments_for_plan/7');
            expect(sentRequest(1).body).toEqual({ delete_attachments_from_closed: true });
        });

        it('sends delete_attachments_from_closed on a single delete only when the option is set', async () => {
            mockFetch.mockImplementation(() => Promise.resolve(mockEmpty()));
            await client.attachments.deleteAttachment(5);
            await client.attachments.deleteAttachment('2a9b5e4f-0c1d-4e2f-8a3b-5c6d7e8f9a0b', {
                deleteAttachmentsFromClosed: false,
            });
            expect(sentRequest(0).body).toBeUndefined();
            expect(sentRequest(1).body).toEqual({ delete_attachments_from_closed: false });
        });

        const refused = {
            error: 'Attachment can’t be deleted or replaced as the file is attached to a closed/archived run.',
        };

        it.each([
            ['single delete', 'delete_attachment', (c: TestRailClient) => c.attachments.deleteAttachment(5)],
            [
                'run delete',
                'delete_attachments_for_run',
                (c: TestRailClient) => c.attachments.deleteAttachmentsForRun(42),
            ],
            [
                'plan delete',
                'delete_attachments_for_plan',
                (c: TestRailClient) => c.attachments.deleteAttachmentsForPlan(7),
            ],
        ])('throws when TestRail refuses a %s with HTTP 200 and an error body', async (_name, operation, call) => {
            mockFetch.mockResolvedValueOnce(mockOk(refused));
            const error = await call(client).catch((e: unknown) => e);
            expect(error).toBeInstanceOf(TestRailApiError);
            expect((error as TestRailApiError).message).toContain(`${operation} was refused by TestRail`);
            expect((error as TestRailApiError).response).toEqual(refused);
        });

        it.each([
            ['run delete', (c: TestRailClient) => c.attachments.deleteAttachmentsForRun(42)],
            ['plan delete', (c: TestRailClient) => c.attachments.deleteAttachmentsForPlan(7)],
        ])('reports a refused %s as refused under strict response validation', async (_name, call) => {
            const strict = createClient({
                onSchemaMismatch: ({ error }) => {
                    throw handleZodError(error);
                },
            });
            try {
                mockFetch.mockResolvedValueOnce(mockOk(refused));
                const error = await call(strict).catch((e: unknown) => e);
                expect(error).toBeInstanceOf(TestRailApiError);
                expect((error as Error).message).toContain('was refused');
            } finally {
                strict.destroy();
            }
        });

        it('keeps every field of a refusal body on the error', async () => {
            const detailed = { ...refused, code: 'closed_run' };
            mockFetch.mockResolvedValueOnce(mockOk(detailed));
            const error = await client.attachments.deleteAttachmentsForRun(42).catch((e: unknown) => e);
            expect((error as TestRailApiError).response).toEqual(detailed);
        });

        // The CLI prints the message, and the server text can name instance data.
        it('keeps the server reason out of the message and in response only', async () => {
            const body = { error: 'Attachment 5 of user jane@example.test is locked' };
            mockFetch.mockResolvedValueOnce(mockOk(body));
            const error = (await client.attachments.deleteAttachment(5).catch((e: unknown) => e)) as TestRailApiError;
            expect(error.message).toContain('delete_attachment was refused by TestRail');
            expect(error.message).not.toContain('jane');
            expect(error.response).toEqual(body);
        });

        it('still reports a malformed bulk delete body to a strict hook', async () => {
            const strict = createClient({
                onSchemaMismatch: ({ error }) => {
                    throw handleZodError(error);
                },
            });
            try {
                for (const body of [{ deleted: 'yes' }, { deleted_count: -1 }, { deleted_count: 1.5 }]) {
                    mockFetch.mockResolvedValueOnce(mockOk(body));
                    await expect(strict.attachments.deleteAttachmentsForRun(42)).rejects.toThrow(
                        TestRailValidationError,
                    );
                }
            } finally {
                strict.destroy();
            }
        });

        it.each([
            ['run ID', (c: TestRailClient) => c.attachments.deleteAttachmentsForRun(0)],
            ['plan ID', (c: TestRailClient) => c.attachments.deleteAttachmentsForPlan(-1)],
            [
                'non-boolean option',
                (c: TestRailClient) =>
                    c.attachments.deleteAttachmentsForRun(1, { deleteAttachmentsFromClosed: 1 as never }),
            ],
            [
                'non-boolean single-delete option',
                (c: TestRailClient) => c.attachments.deleteAttachment(1, { deleteAttachmentsFromClosed: 'y' as never }),
            ],
        ])('rejects an invalid %s before any request', async (_name, call) => {
            await expect(call(client)).rejects.toThrow(TestRailValidationError);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });
});
