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
