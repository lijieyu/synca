import { it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReleaseJobs } from '../src/releaseJobs.js';

it('fences competing workers, drains before transfer and persists claims through rollback and restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'synca-jobs-'));
    let active = true;
    const blue = new ReleaseJobs(dir, () => active);
    const green = new ReleaseJobs(dir, () => true);
    let unblock!: () => void;
    const barrier = new Promise<void>(resolve => { unblock = resolve; });
    const pushes: string[] = [];
    const push = async (account:string) => { pushes.push(account); };
    let n = 0;
    const task: [number, () => Promise<void>] = [60000, async () => { n++; await barrier; }];
    try {
        blue.enqueue('u','a',0);
        green.enqueue('u','a',0);
        green.enqueue('u','b',0);
        const draining = blue.tick({task},push,1000);
        active = false;
        await green.tick({task},push,2000);
        expect(blue.owner).toBe(true);
        expect(green.owner).toBe(false);
        unblock();
        await draining;
        await new Promise(resolve => setImmediate(resolve));
        await green.tick({task},push,3000);
        expect(green.owner).toBe(true);
        expect(n).toBe(1);
        expect(pushes).toEqual(['u']);
        await green.close();
        active = true;
        blue.enqueue('u','b',3500);
        blue.enqueue('v','b',3500);
        await blue.tick({task},push,4000);
        expect(n).toBe(1);
        expect(pushes).toEqual(['u','v']);
        await blue.tick({task},push,62000);
        expect(n).toBe(2);
    } finally {
        unblock();
        await blue.close();
        await green.close();
        rmSync(dir,{recursive:true,force:true});
    }
});

it('wakes durable work between scheduled sweeps, coalesces hints and does not bypass ownership or drain', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'synca-wake-'));
    let active = true, runs = 0;
    const blue = new ReleaseJobs(dir, () => active);
    const green = new ReleaseJobs(dir, () => !active);
    let unblock!: () => void;
    const barrier = new Promise<void>(resolve => { unblock = resolve; });
    const tasks: Record<string,[number,()=>Promise<void>]> = {
        paimon: [60_000, async () => { if (++runs === 2) await barrier; }],
    };
    const tick = async (jobs: ReleaseJobs, now: number) => {
        await jobs.tick(tasks, async () => {}, now);
        await new Promise(resolve=>setImmediate(resolve));
    };
    try {
        await tick(blue,1000);
        await tick(blue,1250);
        expect(runs).toBe(1);
        blue.wake('paimon',3000);
        blue.wake('paimon',4000);
        await tick(blue,2500);
        expect(runs).toBe(1);
        await tick(blue,3000);
        expect(runs).toBe(2);
        blue.wake('paimon');
        await tick(blue,3250);
        active = false;
        green.wake('paimon'); green.wake('paimon');
        await tick(green,3500);
        expect(runs).toBe(2);
        unblock();
        await new Promise(resolve=>setImmediate(resolve));
        await tick(green,3750);
        await tick(green,4000);
        expect(runs).toBe(3);
        // A request can still finish on blue after green owns the job lock.
        blue.wake('paimon');
        blue.wake('paimon');
        await blue.close();
        await tick(green,4250);
        await tick(green,4500);
        expect(runs).toBe(4);
    } finally {
        unblock();
        await blue.close(); await green.close();
        rmSync(dir,{recursive:true,force:true});
    }
});
