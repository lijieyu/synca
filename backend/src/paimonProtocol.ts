import { z } from 'zod';
import { createHash } from 'node:crypto';

// Pin both approved identities without placing the raw ID or mailbox in the repository.
// Changing an environment variable alone must never opt another account in.
const OWNER_DIGEST = '5d30293b0afea25706e2460b131544336d0800c438d332fb0ca8498b3e73b17d';
const RECIPIENT_DIGEST = '380495e620724f9e79854a980466259c6f1e73c33205df8fdc81322bf6169f19';
export function approvedRecipient() {
    const address = process.env.SYNCA_PAIMON_TO;
    return address && createHash('sha256').update(address).digest('hex') === RECIPIENT_DIGEST ? address : null;
}

export function approvedOwner(id = process.env.SYNCA_PAIMON_OWNER_ID) {
    return id && createHash('sha256').update(id).digest('hex') === OWNER_DIGEST ? id : null;
}

export const eventSchema = z.strictObject({
    version: z.literal(1),
    eventId: z.uuid(),
    project: z.enum(['synca', 'everbond']),
    eventType: z.enum(['feedback.created', 'task.created', 'task.updated', 'ops.alert', 'ops.recovered']),
    occurredAt: z.iso.datetime(),
    severity: z.enum(['info', 'warning', 'critical']),
});

export type Signal = z.infer<typeof eventSchema>;

// Mapping only, NOT an ingest endpoint. Call only after the existing inspector
// has verified the project, environment and status change at the source.
export function sentrySignal(transition: { environment: string; status: string; level: string }) {
    if (transition.environment !== 'production') return null;
    if (transition.status === 'resolved') return { eventType: 'ops.recovered', severity: 'info' } as const;
    if (transition.status !== 'unresolved') return null;
    if (transition.level === 'fatal') return { eventType: 'ops.alert', severity: 'critical' } as const;
    if (transition.level === 'error' || transition.level === 'warning') {
        return { eventType: 'ops.alert', severity: 'warning' } as const;
    }
    return null;
}
