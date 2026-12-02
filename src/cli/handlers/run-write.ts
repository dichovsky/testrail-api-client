import {
    AddCasesToRunPayloadSchema,
    AddRunPayloadSchema,
    RerunRunPayloadSchema,
    UpdateRunPayloadSchema,
} from '../../schemas.js';
import { createWriteHandler, createDestructiveHandler } from '../write-handler-factory.js';

export const handleRunAdd = createWriteHandler({
    action: 'run add',
    pathParams: ['project_id'],
    bodySchema: AddRunPayloadSchema,
    call: (client, [projectId], body) => client.runs.addRun(projectId, body),
});

export const handleRunUpdate = createWriteHandler({
    action: 'run update',
    pathParams: ['run_id'],
    bodySchema: UpdateRunPayloadSchema,
    call: (client, [runId], body) => client.runs.updateRun(runId, body),
});

/** Create a new run from an existing run (TestRail 10.9+). An absent body copies all cases. */
export const handleRunRerun = createWriteHandler({
    action: 'run rerun',
    pathParams: ['run_id'],
    bodySchema: RerunRunPayloadSchema,
    allowEmptyBody: true,
    call: (client, [runId], body) => client.runs.rerunRun(runId, body),
});

/** Append cases to the case selection of an existing run (TestRail 10.9+). */
export const handleRunAddCases = createWriteHandler({
    action: 'run add-cases',
    pathParams: ['run_id'],
    bodySchema: AddCasesToRunPayloadSchema,
    previewExtras: (body) => ({ count: body.case_ids.length }),
    call: (client, [runId], body) => client.runs.addCasesToRun(runId, body),
});

/**
 * Destructive: closes a run. Irreversible (TestRail has no `open_run`
 * endpoint). Takes no body and returns the closed run. `--soft` is rejected:
 * the endpoint has no server-side preview and closing is irreversible.
 */
export const handleRunClose = createDestructiveHandler({
    action: 'run close',
    pathParams: ['run_id'],
    kind: 'close',
    call: (client, [runId]) => client.runs.closeRun(runId),
});

/**
 * Destructive: deletes a run and all associated results. `--soft` invokes
 * TestRail's server-side preview (`soft=1`).
 */
export const handleRunDelete = createDestructiveHandler({
    action: 'run delete',
    pathParams: ['run_id'],
    call: (client, [runId], _entry, soft) => client.runs.deleteRun(runId, { soft }),
});
