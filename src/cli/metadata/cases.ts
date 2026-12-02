import {
    AddCasePayloadSchema,
    AddCasesBulkPayloadSchema,
    UpdateCasePayloadSchema,
    UpdateCasesPayloadSchema,
    DeleteCasesPayloadSchema,
    CopyCasesToSectionPayloadSchema,
    MoveCasesToSectionPayloadSchema,
} from '../../schemas.js';
import {
    handleCaseGet,
    handleCaseList,
    handleCaseHistory,
    handleCaseTitles,
    handleCaseCount,
} from '../handlers/case.js';
import {
    handleCaseAdd,
    handleCaseAddBulk,
    handleCaseUpdate,
    handleCaseUpdateBulk,
    handleCaseDelete,
    handleCaseDeleteBulk,
    handleCaseCopyToSection,
    handleCaseMoveToSection,
} from '../handlers/case-write.js';
import { defineActions } from './types.js';

/**
 * `case` actions in their original relative order:
 *   [0] get             — read
 *   [1] list            — read
 *   [2] history         — read
 *   [3] titles          — read (TestRail 10.5+)
 *   [4] add             — write
 *   [5] add-bulk        — write
 *   [6] update          — write
 *   [7] update-bulk     — write
 *   [8] delete          — write (destructive)
 *   [9] delete-bulk     — write (destructive)
 *   [10] copy-to-section — write
 *   [11] move-to-section — write
 *   [12] count           — read (TestRail 10.9+)
 */
export const caseReadActions = defineActions([
    {
        resource: 'case',
        action: 'get',
        summary: 'Fetch a single test case by ID',
        pathParams: [{ name: 'case_id', description: 'TestRail case ID' }],
        apiEndpoint: 'GET get_case/{case_id}',
        isWrite: false,
        handler: handleCaseGet,
    },
    {
        resource: 'case',
        action: 'list',
        summary: 'List cases in a project (optionally filtered by suite; paginated)',
        pathParams: [],
        apiEndpoint: 'GET get_cases/{project_id}',
        flags: [
            { name: 'project-id', required: true },
            { name: 'suite-id' },
            { name: 'section-id' },
            { name: 'type-id' },
            { name: 'priority-id' },
            { name: 'template-id' },
            { name: 'milestone-id' },
            { name: 'created-after' },
            { name: 'created-before' },
            { name: 'created-by' },
            { name: 'updated-after' },
            { name: 'updated-before' },
            { name: 'updated-by' },
            { name: 'label-id' },
            { name: 'status-id' },
            { name: 'assignedto-id' },
            { name: 'refs' },
            { name: 'filter' },
            { name: 'view' },
            { name: 'fields' },
        ],
        isWrite: false,
        handler: handleCaseList,
    },
    {
        resource: 'case',
        action: 'history',
        summary: 'List edit history for a test case (paginated; TestRail 6.5.4+)',
        pathParams: [{ name: 'case_id', description: 'TestRail case ID' }],
        apiEndpoint: 'GET get_history_for_case/{case_id}',
        isWrite: false,
        handler: handleCaseHistory,
    },
    {
        resource: 'case',
        action: 'titles',
        summary: 'Resolve a comma-separated case ID list to lightweight id/title objects (TestRail 10.5+)',
        pathParams: [{ name: 'case_ids', description: 'Comma-separated TestRail case IDs' }],
        apiEndpoint: 'GET get_case_titles',
        isWrite: false,
        handler: handleCaseTitles,
    },
    {
        resource: 'case',
        action: 'count',
        summary: 'Count the cases that match the case list filters, without reading them (TestRail 10.9+)',
        pathParams: [],
        apiEndpoint: 'GET get_cases_count/{project_id}',
        flags: [
            { name: 'project-id', required: true },
            { name: 'suite-id' },
            { name: 'section-id' },
            { name: 'type-id' },
            { name: 'priority-id' },
            { name: 'template-id' },
            { name: 'milestone-id' },
            { name: 'created-after' },
            { name: 'created-before' },
            { name: 'created-by' },
            { name: 'updated-after' },
            { name: 'updated-before' },
            { name: 'updated-by' },
            { name: 'label-id' },
            { name: 'status-id' },
            { name: 'assignedto-id' },
            { name: 'refs' },
            { name: 'filter' },
        ],
        isWrite: false,
        handler: handleCaseCount,
    },
]);

export const caseWriteActions = defineActions([
    {
        resource: 'case',
        action: 'add',
        summary: 'Create a new test case under a section',
        pathParams: [{ name: 'section_id', description: 'Section to create the case under' }],
        apiEndpoint: 'POST add_case/{section_id}',
        bodySchema: AddCasePayloadSchema,
        helpExample: `--data '{"title":"..."}'`,
        isWrite: true,
        handler: handleCaseAdd,
    },
    {
        resource: 'case',
        action: 'add-bulk',
        summary: 'Bulk-create cases under a section in one API call; body is a JSON array of case payloads',
        pathParams: [{ name: 'section_id', description: 'Section to create the cases under' }],
        apiEndpoint: 'POST add_cases/{section_id}',
        bodySchema: AddCasesBulkPayloadSchema,
        helpExample: `--data '[{"title":"..."},{"title":"..."}]'  (body is a JSON array)`,
        isWrite: true,
        handler: handleCaseAddBulk,
    },
    {
        resource: 'case',
        action: 'update',
        summary: 'Update an existing test case (partial fields)',
        pathParams: [{ name: 'case_id', description: 'TestRail case ID' }],
        apiEndpoint: 'POST update_case/{case_id}',
        bodySchema: UpdateCasePayloadSchema,
        helpExample: `--data '{"title":"..."}'`,
        isWrite: true,
        handler: handleCaseUpdate,
    },
    {
        resource: 'case',
        action: 'update-bulk',
        summary: 'Bulk-update many cases in a suite with the same field values',
        pathParams: [{ name: 'suite_id', description: 'TestRail suite ID' }],
        apiEndpoint: 'POST update_cases/{suite_id}',
        bodySchema: UpdateCasesPayloadSchema,
        helpExample: `--data '{"case_ids":[1,2],"priority_id":3}'`,
        isWrite: true,
        handler: handleCaseUpdateBulk,
    },
    {
        resource: 'case',
        action: 'delete',
        summary:
            'Delete a single test case (requires --yes; --soft for server-side preview that returns affected counts without deleting)',
        pathParams: [{ name: 'case_id', description: 'TestRail case ID' }],
        apiEndpoint: 'POST delete_case/{case_id}',
        isWrite: true,
        destructive: true,
        softMode: 'optional',
        handler: handleCaseDelete,
    },
    {
        resource: 'case',
        action: 'delete-bulk',
        summary:
            'Bulk-delete cases in a suite (requires --project-id and --yes; --soft for server-side preview without deletion)',
        pathParams: [{ name: 'suite_id', description: 'TestRail suite ID' }],
        apiEndpoint: 'POST delete_cases/{suite_id}',
        bodySchema: DeleteCasesPayloadSchema,
        helpExample: `--data '{"case_ids":[1,2]}'`,
        isWrite: true,
        destructive: true,
        flags: [{ name: 'project-id', required: true }],
        softMode: 'optional',
        handler: handleCaseDeleteBulk,
    },
    {
        resource: 'case',
        action: 'copy-to-section',
        summary: 'Copy cases into a target section (returns the new case copies)',
        pathParams: [{ name: 'section_id', description: 'Destination section ID' }],
        apiEndpoint: 'POST copy_cases_to_section/{section_id}',
        bodySchema: CopyCasesToSectionPayloadSchema,
        helpExample: `--data '{"case_ids":[1,2]}'`,
        isWrite: true,
        handler: handleCaseCopyToSection,
    },
    {
        resource: 'case',
        action: 'move-to-section',
        summary: 'Move cases into a target section (suite_id required in body)',
        pathParams: [{ name: 'section_id', description: 'Destination section ID' }],
        apiEndpoint: 'POST move_cases_to_section/{section_id}',
        bodySchema: MoveCasesToSectionPayloadSchema,
        helpExample: `--data '{"case_ids":[1,2],"suite_id":3}'`,
        isWrite: true,
        handler: handleCaseMoveToSection,
    },
]);
