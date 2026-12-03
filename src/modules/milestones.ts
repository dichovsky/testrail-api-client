import { TestRailClientCore } from '../client-core.js';
import type { Milestone, GetMilestonesOptions, CompactView, FullRows, ListViewOptions } from '../types.js';
import type { AddMilestonePayload, UpdateMilestonePayload } from '../schemas.js';
import { MilestoneCompactSchema, MilestoneSchema, type MilestoneCompact } from '../schemas.js';
import { UPDATED_AFTER_RANGE, validateId, validateTimestamp } from '../validation.js';
import type { Page, PaginatedRequestOptions } from '../pagination.js';
import { createPaginatedListExecutor, prepareProjection } from './paginated-list.js';

export type GetAllMilestonesOptions = Omit<GetMilestonesOptions, 'limit' | 'offset'> & PaginatedRequestOptions;

export const MILESTONES_PAGINATION = createPaginatedListExecutor<
    { readonly projectId: number },
    GetMilestonesOptions & ListViewOptions,
    GetAllMilestonesOptions & ListViewOptions,
    Milestone
>({
    operations: ['get_milestones'],
    collectionKey: 'milestones',
    itemSchema: MilestoneSchema,
    compactItemSchema: MilestoneCompactSchema,
    response: 'envelope',
    requestControls: true,
    cursor: true,
    prepare: ({ projectId }, options) => {
        validateId(projectId, 'projectId');
        const { query: projectionQuery, projection } = prepareProjection(options, { view: true });
        const isCompleted =
            options?.isCompleted ?? (options?.is_completed !== undefined ? options.is_completed === 1 : undefined);
        const isStarted =
            options?.isStarted ?? (options?.is_started !== undefined ? options.is_started === 1 : undefined);
        // Read each filter once: a getter could return another value on a second read.
        const { updatedAfter, updatedBy } = options ?? {};
        validateTimestamp(updatedAfter, 'updatedAfter', UPDATED_AFTER_RANGE);
        if (updatedBy !== undefined) validateId(updatedBy, 'updatedBy');
        return {
            operation: 'get_milestones',
            pathParameters: [projectId],
            query: {
                is_completed: isCompleted !== undefined ? (isCompleted ? 1 : 0) : undefined,
                is_started: isStarted !== undefined ? (isStarted ? 1 : 0) : undefined,
                updated_after: updatedAfter,
                updated_by: updatedBy,
                ...projectionQuery,
            },
            projection,
        };
    },
});

export class MilestoneModule {
    constructor(private readonly client: TestRailClientCore) {}

    /** @testrail GET get_milestone/{milestone_id} */
    async getMilestone(milestoneId: number): Promise<Milestone> {
        validateId(milestoneId, 'milestoneId');
        return this.client.request<Milestone>({
            method: 'GET',
            endpoint: `get_milestone/${milestoneId}`,
            schema: MilestoneSchema,
        });
    }

    /** @testrail GET get_milestones/{project_id} */
    async getMilestones(projectId: number, options: GetMilestonesOptions & CompactView): Promise<MilestoneCompact[]>;
    async getMilestones(projectId: number, options?: GetMilestonesOptions & FullRows): Promise<Milestone[]>;
    async getMilestones(
        projectId: number,
        options: GetMilestonesOptions & ListViewOptions,
    ): Promise<(Milestone | MilestoneCompact)[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getMilestones(projectId: number, options?: GetMilestonesOptions): Promise<Milestone[]>;
    async getMilestones(
        projectId: number,
        options?: GetMilestonesOptions & ListViewOptions,
    ): Promise<Milestone[] | MilestoneCompact[]> {
        return MILESTONES_PAGINATION.items(this.client, { projectId }, options);
    }

    /** Get one response page. When TestRail sends pagination metadata, the method keeps it. */
    async getMilestonesPage(
        projectId: number,
        options: GetMilestonesOptions & CompactView,
    ): Promise<Page<MilestoneCompact>>;
    async getMilestonesPage(projectId: number, options?: GetMilestonesOptions & FullRows): Promise<Page<Milestone>>;
    async getMilestonesPage(
        projectId: number,
        options: GetMilestonesOptions & ListViewOptions,
    ): Promise<Page<Milestone | MilestoneCompact>>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getMilestonesPage(projectId: number, options?: GetMilestonesOptions): Promise<Page<Milestone>>;
    async getMilestonesPage(
        projectId: number,
        options?: GetMilestonesOptions & ListViewOptions,
    ): Promise<Page<Milestone | MilestoneCompact>> {
        return MILESTONES_PAGINATION.page(this.client, { projectId }, options);
    }

    /** Get all milestones. The configured pagination safety limits apply. */
    async getAllMilestones(
        projectId: number,
        options: GetAllMilestonesOptions & CompactView,
    ): Promise<MilestoneCompact[]>;
    async getAllMilestones(projectId: number, options?: GetAllMilestonesOptions & FullRows): Promise<Milestone[]>;
    async getAllMilestones(
        projectId: number,
        options: GetAllMilestonesOptions & ListViewOptions,
    ): Promise<(Milestone | MilestoneCompact)[]>;
    // Keep the 10.1.0 signature last: TypeScript reads Parameters<> and ReturnType<> from the last overload.
    async getAllMilestones(projectId: number, options?: GetAllMilestonesOptions): Promise<Milestone[]>;
    async getAllMilestones(
        projectId: number,
        options?: GetAllMilestonesOptions & ListViewOptions,
    ): Promise<Milestone[] | MilestoneCompact[]> {
        return MILESTONES_PAGINATION.all(this.client, { projectId }, options);
    }

    /** @testrail POST add_milestone/{project_id} */
    async addMilestone(projectId: number, payload: AddMilestonePayload): Promise<Milestone> {
        validateId(projectId, 'projectId');
        return this.client.request<Milestone>({
            method: 'POST',
            endpoint: `add_milestone/${projectId}`,
            schema: MilestoneSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST update_milestone/{milestone_id} */
    async updateMilestone(milestoneId: number, payload: UpdateMilestonePayload): Promise<Milestone> {
        validateId(milestoneId, 'milestoneId');
        return this.client.request<Milestone>({
            method: 'POST',
            endpoint: `update_milestone/${milestoneId}`,
            schema: MilestoneSchema,
            body: { kind: 'json', data: payload },
        });
    }

    /** @testrail POST delete_milestone/{milestone_id} */
    async deleteMilestone(milestoneId: number): Promise<void> {
        validateId(milestoneId, 'milestoneId');
        await this.client.request<void>({
            method: 'POST',
            endpoint: `delete_milestone/${milestoneId}`,
        });
    }
}
