import {
    AddResultPayloadSchema,
    AddResultsForCasesPayloadSchema,
    AddResultsPayloadSchema,
    EditResultPayloadSchema,
    UpdateResultsPayloadSchema,
} from '../../schemas.js';
import {
    handleResultList,
    handleResultListForCase,
    handleResultListForTest,
    handleResultTestStates,
} from '../handlers/result.js';
import {
    handleResultAdd,
    handleResultAddBulk,
    handleResultAddBulkByTest,
    handleResultAddByTest,
    handleResultEdit,
    handleResultUpdateBulk,
} from '../handlers/result-write.js';
import { defineActions } from './types.js';

/**
 * `result` actions in their original relative order:
 *   [0] list              — read
 *   [1] list-for-test     — read
 *   [2] list-for-case     — read
 *   [3] add               — write
 *   [4] add-bulk          — write
 *   [5] add-bulk-by-test  — write
 *   [6] add-by-test       — write
 *   [7] edit              — write
 *   [8] test-states       — read (TestRail 10.9+)
 *   [9] update-bulk       — write (TestRail 10.8+)
 */
export const resultReadActions = defineActions([
    {
        resource: 'result',
        action: 'list',
        summary: 'List results for a run (paginated; creator/date, status, and defect filters supported)',
        pathParams: [],
        apiEndpoint: 'GET get_results_for_run/{run_id}',
        flags: [
            { name: 'run-id', required: true },
            { name: 'created-after' },
            { name: 'created-before' },
            { name: 'created-by' },
            { name: 'status-id' },
            { name: 'defects-filter' },
            { name: 'assignedto-id' },
            { name: 'updated-after' },
            { name: 'view' },
            { name: 'fields' },
        ],
        isWrite: false,
        handler: handleResultList,
    },
    {
        resource: 'result',
        action: 'list-for-test',
        summary: 'List results for a single test (paginated; --status-id / --defects-filter supported)',
        pathParams: [{ name: 'test_id', description: 'TestRail test ID' }],
        apiEndpoint: 'GET get_results/{test_id}',
        flags: [
            { name: 'status-id' },
            { name: 'defects-filter' },
            { name: 'assignedto-id' },
            { name: 'created-by' },
            { name: 'updated-after' },
            { name: 'fields' },
        ],
        isWrite: false,
        handler: handleResultListForTest,
    },
    {
        resource: 'result',
        action: 'list-for-case',
        summary: 'List results for a case within a run (paginated; --status-id / --defects-filter supported)',
        pathParams: [
            { name: 'run_id', description: 'TestRail run ID' },
            { name: 'case_id', description: 'TestRail case ID' },
        ],
        apiEndpoint: 'GET get_results_for_case/{run_id}/{case_id}',
        flags: [
            { name: 'status-id' },
            { name: 'defects-filter' },
            { name: 'assignedto-id' },
            { name: 'created-by' },
            { name: 'updated-after' },
            { name: 'fields' },
        ],
        isWrite: false,
        handler: handleResultListForCase,
    },
    {
        resource: 'result',
        action: 'test-states',
        summary: 'List the latest result of each test in a run (paginated; TestRail 10.9+)',
        pathParams: [],
        apiEndpoint: 'GET get_test_states_for_run/{run_id}',
        flags: [{ name: 'run-id', required: true }],
        isWrite: false,
        handler: handleResultTestStates,
    },
]);

export const resultWriteActions = defineActions([
    {
        resource: 'result',
        action: 'add',
        summary: 'Record a single result for a case in a run',
        pathParams: [
            { name: 'run_id', description: 'TestRail run ID' },
            { name: 'case_id', description: 'TestRail case ID' },
        ],
        apiEndpoint: 'POST add_result_for_case/{run_id}/{case_id}',
        bodySchema: AddResultPayloadSchema,
        helpExample: `--data '{"status_id":1}'`,
        isWrite: true,
        handler: handleResultAdd,
    },
    {
        resource: 'result',
        action: 'add-bulk',
        summary: 'Record multiple results for cases in one API call',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST add_results_for_cases/{run_id}',
        bodySchema: AddResultsForCasesPayloadSchema,
        helpExample: `--data '{"results":[{"case_id":1,"status_id":1}]}'`,
        isWrite: true,
        handler: handleResultAddBulk,
    },
    {
        resource: 'result',
        action: 'add-bulk-by-test',
        summary: 'Record multiple results for tests (by test_id) in one API call',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST add_results/{run_id}',
        bodySchema: AddResultsPayloadSchema,
        helpExample: `--data '{"results":[{"test_id":1,"status_id":1}]}'`,
        isWrite: true,
        handler: handleResultAddBulkByTest,
    },
    {
        resource: 'result',
        action: 'add-by-test',
        summary: 'Add a single test result by test ID',
        pathParams: [{ name: 'test_id', description: 'TestRail test ID' }],
        apiEndpoint: 'POST add_result/{test_id}',
        bodySchema: AddResultPayloadSchema,
        helpExample: `--data '{"status_id":1}'`,
        isWrite: true,
        handler: handleResultAddByTest,
    },
    {
        resource: 'result',
        action: 'edit',
        summary: 'Partially update an existing result (TestRail 10.4+)',
        pathParams: [{ name: 'result_id', description: 'TestRail result ID' }],
        apiEndpoint: 'POST edit_result/{result_id}',
        bodySchema: EditResultPayloadSchema,
        helpExample: `--data '{"comment":"Updated comment"}'`,
        isWrite: true,
        handler: handleResultEdit,
    },
    {
        resource: 'result',
        action: 'update-bulk',
        summary:
            'Partially update many results of one run in one call (TestRail 10.8+); after a failure, check the results before you retry',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST update_results/{run_id}',
        bodySchema: UpdateResultsPayloadSchema,
        helpExample: `--data '{"results":[{"result_id":101,"status_id":1}]}'`,
        isWrite: true,
        handler: handleResultUpdateBulk,
    },
]);
