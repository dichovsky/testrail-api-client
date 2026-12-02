import {
    AddCasesToRunPayloadSchema,
    AddRunPayloadSchema,
    RerunRunPayloadSchema,
    UpdateRunPayloadSchema,
} from '../../schemas.js';
import { handleRunGet, handleRunList } from '../handlers/run.js';
import {
    handleRunAdd,
    handleRunUpdate,
    handleRunClose,
    handleRunDelete,
    handleRunRerun,
    handleRunAddCases,
} from '../handlers/run-write.js';
import { handleRunWatch } from '../handlers/run-watch.js';
import { defineActions } from './types.js';

/**
 * `run` actions in their original relative order:
 *   [0] get    — read
 *   [1] list   — read
 *   [2] watch  — read
 *   [3] add    — write
 *   [4] update — write
 *   [5] close  — write (destructive)
 *   [6] delete — write (destructive)
 *   [7] rerun     — write (TestRail 10.9+)
 *   [8] add-cases — write (TestRail 10.9+)
 */
export const runReadActions = defineActions([
    {
        resource: 'run',
        action: 'get',
        summary: 'Fetch a single run by ID',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'GET get_run/{run_id}',
        isWrite: false,
        handler: handleRunGet,
    },
    {
        resource: 'run',
        action: 'list',
        summary: 'List runs in a project (paginated)',
        pathParams: [],
        apiEndpoint: 'GET get_runs/{project_id}',
        flags: [
            { name: 'project-id', required: true },
            { name: 'created-after' },
            { name: 'created-before' },
            { name: 'created-by' },
            { name: 'include-plan-runs' },
            { name: 'is-completed' },
            { name: 'milestone-id' },
            { name: 'refs' },
            { name: 'suite-id' },
            { name: 'assignedto-id' },
            { name: 'updated-after' },
            { name: 'updated-by' },
            { name: 'view' },
            { name: 'fields' },
        ],
        isWrite: false,
        handler: handleRunList,
    },
    {
        resource: 'run',
        action: 'watch',
        summary:
            'Poll get_run/{run_id} on an interval and emit diffs until is_completed=true (--interval N [5-600s, default 30]; --once for single poll)',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'GET get_run/{run_id}',
        flags: [{ name: 'interval' }, { name: 'once' }, { name: 'dry-run' }],
        isWrite: false,
        // Repeated reads of one endpoint: must not be served from the GET cache,
        // whose 5-minute TTL exceeds every accepted --interval (issue #281).
        polls: true,
        handler: handleRunWatch,
    },
]);

export const runWriteActions = defineActions([
    {
        resource: 'run',
        action: 'add',
        summary: 'Create a new test run in a project',
        pathParams: [{ name: 'project_id', description: 'TestRail project ID' }],
        apiEndpoint: 'POST add_run/{project_id}',
        bodySchema: AddRunPayloadSchema,
        helpExample: `--data '{"name":"..."}'`,
        isWrite: true,
        handler: handleRunAdd,
    },
    {
        resource: 'run',
        action: 'update',
        summary: 'Update an existing test run (all fields optional)',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST update_run/{run_id}',
        bodySchema: UpdateRunPayloadSchema,
        helpExample: `--data '{"name":"..."}'`,
        isWrite: true,
        handler: handleRunUpdate,
    },
    {
        resource: 'run',
        action: 'close',
        summary: 'Close a test run permanently — irreversible (no body; requires --yes)',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST close_run/{run_id}',
        isWrite: true,
        destructive: true,
        helpExample: '(no body; irreversible)',
        handler: handleRunClose,
    },
    {
        resource: 'run',
        action: 'delete',
        summary:
            'Delete a test run and all associated results (requires --yes; --soft for server-side preview without deletion)',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST delete_run/{run_id}',
        isWrite: true,
        destructive: true,
        softMode: 'optional',
        handler: handleRunDelete,
    },
    {
        resource: 'run',
        action: 'rerun',
        summary:
            'Create a new run from an existing run; an absent body copies all cases, name, and milestone (TestRail 10.9+)',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID to rerun' }],
        apiEndpoint: 'POST rerun_run/{run_id}',
        bodySchema: RerunRunPayloadSchema,
        helpExample: `--data '{"status_ids":[5,2],"copy_assignees":true}' (body optional)`,
        isWrite: true,
        handler: handleRunRerun,
    },
    {
        resource: 'run',
        action: 'add-cases',
        summary: 'Append cases to the case selection of an existing run (TestRail 10.9+)',
        pathParams: [{ name: 'run_id', description: 'TestRail run ID' }],
        apiEndpoint: 'POST add_cases_to_run/{run_id}',
        bodySchema: AddCasesToRunPayloadSchema,
        helpExample: `--data '{"case_ids":[201,202]}'`,
        isWrite: true,
        handler: handleRunAddCases,
    },
]);
