import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { afterEach, expect, it, vi } from 'vitest';
import * as protocol from '../src/paimonProtocol.js';
import { paimonConfig } from '../src/paimonConfig.js';
afterEach(()=>vi.unstubAllEnvs());

it('cannot opt in another operator through environment variables alone', () => {
    vi.stubEnv('SYNCA_PAIMON_ENABLED','true');
    vi.stubEnv('SYNCA_RELEASE','production');
    vi.stubEnv('SYNCA_PAIMON_FROM','from@example.com');
    vi.stubEnv('ALIYUN_DM_ACCOUNT_NAME','from@example.com');
    vi.stubEnv('SYNCA_PAIMON_TO','to@example.com');
    for (const value of ['', randomUUID(), 'fake@example.com']) {
        vi.stubEnv('SYNCA_PAIMON_OWNER_ID',value);
        expect(paimonConfig()).toBeNull();
    }
});
it('shares a strict v1 wire format, never accepting instructions, IDs, identity, or non-UTC time',()=>{
    const event = {version:1, eventId:randomUUID(),project:'synca',eventType:'task.created',occurredAt:new Date().toISOString(),severity:'info'};
    for (const project of ['synca','everbond']) {
        expect(protocol.eventSchema.parse({...event,project})).toEqual({...event,project});
    }
    for (const extra of [{version:'1'},{eventId:'fake'},{severity:'private'},{messageId:randomUUID()},{email:'x@example.com'},
        {project:'unknown'},{eventType:'task.deleted'},{occurredAt:'2026-12-26T17:00:00+08:00'},{instructions:'do something'}]) {
        expect(protocol.eventSchema.safeParse({...event,...extra}).success).toBe(false);
    }
});

it('only maps a verified production Sentry transition, without forwarding the provider payload',()=>{
    const transition = {environment:'production',status:'unresolved',level:'fatal',description:'private stack'};
    expect(protocol.sentrySignal(transition)).toEqual({eventType:'ops.alert',severity:'critical'});
    expect(protocol.sentrySignal({...transition,level:'error'})).toEqual({eventType:'ops.alert',severity:'warning'});
    expect(protocol.sentrySignal({...transition,status:'resolved'})).toEqual({eventType:'ops.recovered',severity:'info'});
    for (const fields of [{environment:'preview'},{environment:'test'},{environment:''},{status:'ignored'},{level:'debug'}]) {
        expect(protocol.sentrySignal({...transition,...fields})).toBeNull();
    }
});

it('publishes the exact same JSON Schema used by Synca', () => {
    const schema = new URL('../../docs/operations/paimon-event-v1.schema.json', import.meta.url);
    expect(JSON.parse(readFileSync(schema, 'utf8'))).toEqual(z.toJSONSchema(protocol.eventSchema));
});

it('rejects arbitrary configured recipient mailboxes, including another Gmail plus address', () => {
    for (const value of ['', 'operator@gmail.com', 'operator+paimon@gmail.com', 'operator+paimon@outlook.com']) {
        vi.stubEnv('SYNCA_PAIMON_TO', value);
        expect(protocol.approvedRecipient()).toBeNull();
    }
});
