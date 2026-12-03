import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli as invokeCli } from '../src/cli/index.js';
import { TestRailClient } from '../src/client.js';
import { MOCK_PLAN, MOCK_RESULT, MOCK_RUN } from './helpers.js';

const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

const AUTH_ENV = {
    TESTRAIL_BASE_URL: 'https://example.testrail.io',
    TESTRAIL_EMAIL: 'test@example.com',
    TESTRAIL_API_KEY: 'test-api-key',
    TESTRAIL_ALLOW_DESTRUCTIVE: '1',
};

function jsonResponse(data: unknown): Response {
    return new Response(JSON.stringify(data), {
        status: 200,
        statusText: 'OK',
        headers: { 'Content-Type': 'application/json' },
    });
}

interface CliResult {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}

async function runCli(
    argv: string[],
    responses: unknown[] = [],
    env: Record<string, string | undefined> = AUTH_ENV,
): Promise<CliResult> {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(new Response('{"error":"Not found"}', { status: 404, statusText: 'Not Found' }));
    for (const response of responses) mockFetch.mockResolvedValueOnce(jsonResponse(response));
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = await invokeCli({
        argv,
        env,
        stdout: (chunk) => void stdout.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString()),
        stderr: (chunk) => void stderr.push(chunk),
        stdoutIsTTY: false,
        stdin: {
            isTTY: true,
            read: () => '',
            readBinary: () => Promise.reject(new Error('binary stdin is not used')),
        },
        // Hermetic: the suite replaces fetch and does not test the DNS guard.
        createClient: (config) => new TestRailClient({ ...config, allowPrivateHosts: true }),
        platform: process.platform,
        lifetime: { onExit: () => undefined, offExit: () => undefined },
    });
    return { code, stdout: stdout.join(''), stderr: stderr.join('') };
}

function sentEndpoint(call = 0): string {
    const [url] = mockFetch.mock.calls[call] as [string];
    return decodeURIComponent(url.split('/api/v2/')[1] ?? '');
}

function sentBody(call = 0): unknown {
    const [, init] = mockFetch.mock.calls[call] as [string, { body?: string }];
    return init.body === undefined ? undefined : JSON.parse(init.body);
}

function envelope(key: string, items: unknown[]): Record<string, unknown> {
    return { offset: 0, limit: 250, size: items.length, _links: { next: null, prev: null }, [key]: items };
}

afterEach(() => {
    mockFetch.mockReset();
});

describe('TestRail 10.8-10.10 CLI actions', () => {
    describe('count', () => {
        it('case count sends the case list filters and prints the count', async () => {
            const result = await runCli(
                ['case', 'count', '--project-id', '1', '--suite-id', '3', '--status-id', '1,2', '--assignedto-id', '5'],
                [{ count: 725, pages: 3, requests: 3 }],
            );
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('get_cases_count/1&suite_id=3&status_id=1,2&assignedto_id=5');
            expect(JSON.parse(result.stdout)).toEqual({ count: 725, pages: 3, requests: 3 });
        });

        it('bdd count sends the bdd list filters', async () => {
            const result = await runCli(
                ['bdd', 'count', '--project-id', '1', '--section-id', '12', '--updated-after', '100'],
                [{ count: 0, pages: 0, requests: 0 }],
            );
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('get_bdds_count/1&section_id=12&updated_after=100');
        });

        it.each([
            [['case', 'count', '--project-id', '1', '--all']],
            [['bdd', 'count', '--project-id', '1', '--limit', '5']],
            [['case', 'count']],
        ])('rejects %j before any request', async (argv) => {
            const result = await runCli(argv);
            expect(result.code).toBe(1);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('result test-states and update-bulk', () => {
        it('result test-states reads every page with --all', async () => {
            const result = await runCli(
                ['result', 'test-states', '--run-id', '9', '--all', '--page-size', '100'],
                [envelope('results', [MOCK_RESULT])],
            );
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('get_test_states_for_run/9&limit=100&offset=0');
            expect(JSON.parse(result.stdout)).toEqual([MOCK_RESULT]);
        });

        it('result test-states prints the items of one response, or one page with --page', async () => {
            const items = await runCli(
                ['result', 'test-states', '--run-id', '9', '--limit', '5'],
                [envelope('results', [MOCK_RESULT])],
            );
            expect(items.code).toBe(0);
            expect(sentEndpoint()).toBe('get_test_states_for_run/9&limit=5');
            expect(JSON.parse(items.stdout)).toEqual([MOCK_RESULT]);

            const page = await runCli(
                ['result', 'test-states', '--run-id', '9', '--page', '--offset', '5'],
                [envelope('results', [MOCK_RESULT])],
            );
            expect(page.code).toBe(0);
            expect(sentEndpoint()).toBe('get_test_states_for_run/9&offset=5');
            expect(JSON.parse(page.stdout)).toMatchObject({ kind: 'envelope', items: [MOCK_RESULT] });
        });

        it('result update-bulk posts the results envelope to update_results/{run_id} and prints the results', async () => {
            const updated = [{ ...MOCK_RESULT, id: 101, status_id: 1 }];
            const data = '{"results":[{"result_id":101,"status_id":1}]}';
            const result = await runCli(['result', 'update-bulk', '9', '--data', data], [updated]);
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('update_results/9');
            expect(sentBody()).toEqual({ results: [{ result_id: 101, status_id: 1 }] });
            expect(JSON.parse(result.stdout)).toEqual(updated);
        });

        it('result update-bulk previews locally and rejects an empty list or a missing run ID', async () => {
            const preview = await runCli([
                'result',
                'update-bulk',
                '9',
                '--data',
                '{"results":[{"result_id":1,"comment":"x"},{"result_id":2,"comment":"y"}]}',
                '--dry-run',
            ]);
            expect(preview.code).toBe(0);
            expect(JSON.parse(preview.stdout)).toMatchObject({
                dryRun: true,
                action: 'result update-bulk',
                runId: 9,
                count: 2,
            });

            const empty = await runCli(['result', 'update-bulk', '9', '--data', '{"results":[]}']);
            expect(empty.code).toBe(1);
            const noRun = await runCli(['result', 'update-bulk', '--data', '{"results":[{"result_id":1}]}']);
            expect(noRun.code).toBe(1);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('rerun and add-cases', () => {
        it('run rerun sends {} without a body and the body when given', async () => {
            const bare = await runCli(['run', 'rerun', '42'], [MOCK_RUN]);
            expect(bare.code).toBe(0);
            expect(sentEndpoint()).toBe('rerun_run/42');
            expect(sentBody()).toEqual({});

            const filtered = await runCli(['run', 'rerun', '42', '--data', '{"status_ids":[5,2]}'], [MOCK_RUN]);
            expect(filtered.code).toBe(0);
            expect(sentBody()).toEqual({ status_ids: [5, 2] });
        });

        it('plan rerun posts to rerun_plan', async () => {
            const result = await runCli(['plan', 'rerun', '7', '--data', '{"copy_assignees":true}'], [MOCK_PLAN]);
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('rerun_plan/7');
            expect(sentBody()).toEqual({ copy_assignees: true });
        });

        it('run add-cases posts case_ids, previews with a count, and rejects an empty list', async () => {
            const added = await runCli(['run', 'add-cases', '42', '--data', '{"case_ids":[201,202]}'], [MOCK_RUN]);
            expect(added.code).toBe(0);
            expect(sentEndpoint()).toBe('add_cases_to_run/42');
            expect(sentBody()).toEqual({ case_ids: [201, 202] });

            const preview = await runCli(['run', 'add-cases', '42', '--data', '{"case_ids":[1,2,3]}', '--dry-run']);
            expect(JSON.parse(preview.stdout)).toMatchObject({ dryRun: true, runId: 42, count: 3 });

            const empty = await runCli(['run', 'add-cases', '42', '--data', '{"case_ids":[]}']);
            expect(empty.code).toBe(1);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('attachment deletes', () => {
        it('delete-for-run requires --yes, then prints the deleted count', async () => {
            const blocked = await runCli(['attachment', 'delete-for-run', '42']);
            expect(blocked.code).toBe(1);
            expect(blocked.stderr).toContain('--yes');
            expect(mockFetch).not.toHaveBeenCalled();

            const result = await runCli(['attachment', 'delete-for-run', '42', '--yes'], [{ deleted_count: 5 }]);
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('delete_attachments_for_run/42');
            expect(sentBody()).toBeUndefined();
            expect(JSON.parse(result.stdout)).toEqual({ runId: 42, deleted: true, deletedCount: 5 });
        });

        it('reports a completed deletion without a count when the server body is null', async () => {
            const result = await runCli(['attachment', 'delete-for-run', '42', '--yes'], [null]);
            expect(result.code).toBe(0);
            expect(JSON.parse(result.stdout)).toEqual({ runId: 42, deleted: true });
        });

        it.each([{ deleted_count: 'unknown' }, { deleted_count: null }, { deleted_count: -1 }, { deleted_count: 2.5 }])(
            'omits a deleted count that is not a non-negative integer: %j',
            async (body) => {
                const result = await runCli(['attachment', 'delete-for-run', '42', '--yes'], [body]);
                expect(result.code).toBe(0);
                expect(JSON.parse(result.stdout)).toEqual({ runId: 42, deleted: true });
            },
        );

        it('reports a deleted count of zero', async () => {
            const result = await runCli(['attachment', 'delete-for-run', '42', '--yes'], [{ deleted_count: 0 }]);
            expect(JSON.parse(result.stdout)).toEqual({ runId: 42, deleted: true, deletedCount: 0 });
        });

        it.each(['yaml', 'table', 'csv'])('omits a missing deleted count from --format %s output', async (format) => {
            const result = await runCli(['attachment', 'delete-for-run', '42', '--yes', '--format', format], [null]);
            expect(result.code).toBe(0);
            expect(result.stdout).not.toContain('deletedCount');
        });

        it('delete-for-plan --from-closed sends the closed-entity flag', async () => {
            const result = await runCli(
                ['attachment', 'delete-for-plan', '7', '--from-closed', '--yes'],
                [{ deleted_count: 12 }],
            );
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('delete_attachments_for_plan/7');
            expect(sentBody()).toEqual({ delete_attachments_from_closed: true });
            expect(JSON.parse(result.stdout)).toEqual({ planId: 7, deleted: true, deletedCount: 12 });
        });

        it('previews locally and requires the destructive environment gate', async () => {
            const preview = await runCli(['attachment', 'delete-for-run', '42', '--from-closed', '--dry-run']);
            expect(preview.code).toBe(0);
            expect(JSON.parse(preview.stdout)).toEqual({
                dryRun: true,
                action: 'attachment delete-for-run',
                runId: 42,
                deleteAttachmentsFromClosed: true,
                destructive: true,
            });
            const planPreview = await runCli(['attachment', 'delete-for-plan', '7', '--dry-run']);
            expect(planPreview.code).toBe(0);
            expect(JSON.parse(planPreview.stdout)).toEqual({
                dryRun: true,
                action: 'attachment delete-for-plan',
                planId: 7,
                destructive: true,
            });

            const withoutGate = { ...AUTH_ENV, TESTRAIL_ALLOW_DESTRUCTIVE: undefined };
            const ungated = await runCli(['attachment', 'delete-for-plan', '7', '--yes'], [], withoutGate);
            // The destructive environment gate fails as an invalid invocation (exit 2).
            expect(ungated.code).toBe(2);
            expect(ungated.stderr).toContain('TESTRAIL_ALLOW_DESTRUCTIVE');
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('attachment delete --from-closed sends the flag in the body', async () => {
            mockFetch.mockReset();
            const result = await runCli(['attachment', 'delete', '5', '--from-closed', '--yes'], [{}]);
            expect(result.code).toBe(0);
            expect(sentBody()).toEqual({ delete_attachments_from_closed: true });
        });

        it.each([
            ['delete-for-run', ['attachment', 'delete-for-run', '42', '--yes']],
            ['delete', ['attachment', 'delete', '5', '--yes']],
            [
                'delete-for-plan --strict-responses',
                ['attachment', 'delete-for-plan', '7', '--yes', '--strict-responses'],
            ],
        ])('attachment %s fails when TestRail refuses the delete with HTTP 200', async (_name, argv) => {
            const refusal = {
                error: 'Attachment can’t be deleted or replaced as the file is attached to a closed/archived run.',
            };
            const result = await runCli(argv, [refusal]);
            expect(result.code).toBe(1);
            expect(result.stdout).toBe('');
            expect(result.stderr).toContain('was refused');
            expect(result.stderr).not.toContain('closed/archived');
            expect(result.stderr).not.toContain('schema mismatch');
        });

        it('rejects --from-closed on an unrelated action before any request', async () => {
            const result = await runCli(['run', 'get', '1', '--from-closed']);
            expect(result.code).toBe(1);
            expect(mockFetch).not.toHaveBeenCalled();
        });
    });

    describe('new list filters', () => {
        it('run list sends the TestRail 10.8/10.9 filters that the server accepts', async () => {
            const result = await runCli(
                [
                    'run',
                    'list',
                    '--project-id',
                    '1',
                    '--assignedto-id',
                    '5',
                    '--updated-after',
                    '1700000000',
                    '--updated-by',
                    '6',
                ],
                [envelope('runs', [])],
            );
            expect(result.code).toBe(0);
            expect(sentEndpoint()).toBe('get_runs/1&assignedto_id=5&updated_after=1700000000&updated_by=6');
        });

        it.each([
            [['run', 'list', '--project-id', '1', '--status-id', '1']],
            [['run', 'list', '--project-id', '1', '--label-id', '1']],
            [['run', 'list', '--project-id', '1', '--priority-id', '1']],
            [['result', 'list-for-test', '1', '--updated-by', '1']],
            [['result', 'list', '--run-id', '1', '--updated-by', '1']],
        ])('rejects %j, a filter that TestRail 10.10.2 does not support', async (argv) => {
            const result = await runCli(argv);
            expect(result.code).not.toBe(0);
            expect(result.stderr).toContain('is not supported by');
            expect(mockFetch).not.toHaveBeenCalled();
        });

        // A sync job can start its watermark at the epoch.
        it('result list accepts an --updated-after of 0, and rejects a malformed one', async () => {
            const zero = await runCli(
                ['result', 'list', '--run-id', '42', '--updated-after', '0'],
                [envelope('results', [])],
            );
            expect(zero.code).toBe(0);
            expect(sentEndpoint()).toBe('get_results_for_run/42&updated_after=0');

            const bad = await runCli(['result', 'list', '--run-id', '42', '--updated-after', '01']);
            expect(bad.code).toBe(1);
            expect(bad.stderr).toContain('--updated-after must be a non-negative integer Unix timestamp (got: 01)');
        });

        it.each(['499999999', '2000000001'])(
            'run and milestone lists reject an --updated-after of %s outside the documented range',
            async (value) => {
                for (const resource of ['run', 'milestone']) {
                    const result = await runCli([resource, 'list', '--project-id', '1', '--updated-after', value]);
                    expect(result.code).toBe(1);
                    expect(result.stderr).toContain('from 500000000 to 2000000000');
                }
                expect(mockFetch).not.toHaveBeenCalled();
            },
        );

        it('result list-for-test sends the shared result filters in default and --all modes', async () => {
            const args = ['--assignedto-id', '1', '--created-by', '2', '--updated-after', '4'];
            const items = await runCli(['result', 'list-for-test', '10', ...args], [envelope('results', [])]);
            expect(items.code).toBe(0);
            expect(sentEndpoint()).toBe('get_results/10&created_by=2&assignedto_id=1&updated_after=4');

            const all = await runCli(
                ['result', 'list-for-case', '20', '30', ...args, '--all'],
                [envelope('results', [])],
            );
            expect(all.code).toBe(0);
            expect(sentEndpoint()).toContain('&assignedto_id=1&updated_after=4');
        });

        it('milestone list accepts one --updated-by ID and rejects a list', async () => {
            const ok = await runCli(
                ['milestone', 'list', '--project-id', '1', '--updated-by', '9', '--updated-after', '1700000000'],
                [envelope('milestones', [])],
            );
            expect(ok.code).toBe(0);
            expect(sentEndpoint()).toBe('get_milestones/1&updated_after=1700000000&updated_by=9');

            const list = await runCli(['milestone', 'list', '--project-id', '1', '--updated-by', '9,10']);
            expect(list.code).toBe(1);
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('plan and bdd lists send --updated-after', async () => {
            await runCli(['plan', 'list', '--project-id', '1', '--updated-after', '7'], [envelope('plans', [])]);
            expect(sentEndpoint()).toBe('get_plans/1&updated_after=7');
            await runCli(['bdd', 'list', '--project-id', '1', '--updated-after', '8'], [envelope('bdd', [])]);
            expect(sentEndpoint()).toBe('get_bdds/1&updated_after=8');
        });
    });
});

describe('TestRail 10.10 CLI cursor pagination and projections', () => {
    const CURSOR = 'AAAB9GcqF2Q3vT';
    const cursorPage = (key: string, items: unknown[], next: string | null): Record<string, unknown> => ({
        limit: 2,
        size: items.length,
        _links: { next, prev: null },
        [key]: items,
    });

    it('--page --use-cursor returns a cursor page with nextCursor', async () => {
        const result = await runCli(
            ['run', 'list', '--project-id', '1', '--page', '--use-cursor', '--limit', '2'],
            [cursorPage('runs', [MOCK_RUN], `/api/v2/get_runs/1&limit=2&cursor=${CURSOR}`)],
        );
        expect(result.code).toBe(0);
        expect(sentEndpoint()).toBe('get_runs/1&limit=2&use_cursor=1');
        expect(JSON.parse(result.stdout)).toMatchObject({ kind: 'cursor', nextCursor: CURSOR });
    });

    it('--page --cursor continues, and --all --use-cursor follows every cursor', async () => {
        const next = await runCli(
            ['case', 'list', '--project-id', '1', '--page', '--cursor', CURSOR],
            [cursorPage('cases', [], null)],
        );
        expect(next.code).toBe(0);
        expect(sentEndpoint()).toBe(`get_cases/1&limit=250&cursor=${CURSOR}`);

        const all = await runCli(
            ['run', 'list', '--project-id', '1', '--all', '--use-cursor', '--page-size', '2'],
            [cursorPage('runs', [MOCK_RUN], `/x&cursor=${CURSOR}`), cursorPage('runs', [MOCK_RUN], null)],
        );
        expect(all.code).toBe(0);
        expect(sentEndpoint(0)).toBe('get_runs/1&limit=2&use_cursor=1');
        expect(sentEndpoint(1)).toBe(`get_runs/1&limit=2&cursor=${CURSOR}`);
        expect(JSON.parse(all.stdout)).toHaveLength(2);
    });

    it.each([
        [['run', 'list', '--project-id', '1', '--use-cursor'], 'only valid together with --page or --all'],
        [['run', 'list', '--project-id', '1', '--page', '--use-cursor', '--offset', '5'], '--offset'],
        [['run', 'list', '--project-id', '1', '--all', '--cursor', CURSOR, '--start-offset', '1'], '--start-offset'],
        [['run', 'list', '--project-id', '1', '--page', '--cursor', 'a b'], 'nextCursor'],
        [['label', 'list', '1', '--page', '--use-cursor'], '--use-cursor is not supported by label list.'],
        // Without --page, the message must name the missing capability, not ask for --page.
        [['label', 'list', '1', '--use-cursor'], '--use-cursor is not supported by label list.'],
        [['label', 'list', '1', '--page', '--cursor', ''], '--cursor is not supported by label list.'],
        [['user', 'list', '--project-id', '1', '--use-cursor'], '--project-id'],
        [['case', 'list', '--project-id', '1', '--view', 'tiny'], '--view'],
        [['run', 'list', '--project-id', '1', '--fields', 'id,,name'], '--fields'],
        [['result', 'list-for-test', '1', '--view', 'compact'], '--view'],
        [['suite', 'list', '--project-id', '1', '--fields', 'id'], '--fields'],
    ])('rejects %j before any request', async (argv, message) => {
        const result = await runCli(argv);
        expect(result.code).not.toBe(0);
        expect(result.stderr).toContain(message);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('keeps project user lists working: --use-cursor defaults to false', async () => {
        const result = await runCli(['user', 'list', '--project-id', '1'], [[]]);
        expect(result.code).toBe(0);
        expect(sentEndpoint()).toBe('get_users/1');
    });

    it('sends --view and --fields', async () => {
        const compact = await runCli(
            ['case', 'list', '--project-id', '1', '--view', 'compact'],
            [envelope('cases', [])],
        );
        expect(compact.code).toBe(0);
        expect(sentEndpoint()).toBe('get_cases/1&view=compact');

        const selected = await runCli(
            ['run', 'list', '--project-id', '1', '--fields', 'id,name', '--all'],
            [envelope('runs', [])],
        );
        expect(selected.code).toBe(0);
        expect(sentEndpoint()).toBe('get_runs/1&fields=id,name&limit=250&offset=0');

        const suites = await runCli(
            ['suite', 'list', '--project-id', '1', '--view', 'compact'],
            [envelope('suites', [])],
        );
        expect(suites.code).toBe(0);
        expect(sentEndpoint()).toBe('get_suites/1&view=compact');

        const results = await runCli(
            ['result', 'list', '--run-id', '4', '--view', 'compact', '--fields', 'id'],
            [envelope('results', [])],
        );
        expect(results.code).toBe(0);
        expect(sentEndpoint()).toBe('get_results_for_run/4&view=compact&fields=id');
    });
});
