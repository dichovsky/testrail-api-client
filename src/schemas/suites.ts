import { z } from 'zod';
import { zObject, type KnownResponse } from './common.js';

// ── Suite Schemas ─────────────────────────────────────────────────────────────

export const SuiteSchema = zObject({
    id: z.number(),
    name: z.string(),
    description: z.string().nullish(),
    project_id: z.number(),
    is_master: z.boolean().nullish(),
    is_baseline: z.boolean().nullish(),
    is_completed: z.boolean().nullish(),
    completed_on: z.number().nullish(),
    url: z.string(),
});

// Row of the TestRail 10.10 compact view (`view=compact`) of `get_suites`. The
// field list matches the documentation and a 10.10.2 response.
export const SuiteCompactSchema = zObject({
    id: z.number(),
    name: z.string(),
    project_id: z.number(),
});

export type SuiteCompact = KnownResponse<typeof SuiteCompactSchema>;

// ── Suite write payloads ──────────────────────────────────────────────────────

export const AddSuitePayloadSchema = zObject({
    name: z.string(),
    description: z.string().optional(),
});

export type AddSuitePayload = z.infer<typeof AddSuitePayloadSchema>;

export const UpdateSuitePayloadSchema = zObject({
    name: z.string().optional(),
    description: z.string().optional(),
});

export type UpdateSuitePayload = z.infer<typeof UpdateSuitePayloadSchema>;
