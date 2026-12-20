import { expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { StoreVersions, readStoreVersion } from '../src/storeVersions.js';

function apple(version: string) {
    return JSON.stringify({ results: [{ trackId: 6761647007, kind: 'software', bundleId: 'org.haerth.synca', version }] });
}
function mac(platform: string) {
    const page = { intent: { id: '6761647007', platform },
        data: { shelfMapping: { mostRecentVersion: { items: [{ primarySubtitle: '版本 1.4.1' }] } } } };
    return '<script type="application/json" id="serialized-server-data">' + JSON.stringify({data:[page]}) + '</script>';
}
function windows(arm?: string) {
    const Packages = ['1.4.0.0_x64', ...(arm ? [arm + '.0_arm64'] : [])].map(name =>
        ({PackageFullName: 'JieyuLi.SyncaNotes_' + name + '__n7haejrbvpnsy'}));
    return JSON.stringify({Product:{ProductId:'9PJ7VZ48QM81',DisplaySkuAvailabilities:[{Sku:{Properties:{Packages}}}]}});
}

it('rejects other apps, wrong Apple platforms, partial or inconsistent Windows releases', () => {
    expect(() => readStoreVersion('ios', apple('1.5.0').replace('org.haerth','other'))).toThrow();
    expect(() => readStoreVersion('ios', apple('1.5.0-beta'))).toThrow();
    expect(() => readStoreVersion('macos', mac('iphone'))).toThrow();
    expect(() => readStoreVersion('windowsStore', windows())).toThrow();
    expect(() => readStoreVersion('windowsStore', windows('1.3.0'))).toThrow();
    expect(() => readStoreVersion('windowsStore', windows('1.4.0').replace('9PJ7VZ48QM81','wrong'))).toThrow();
});

it('advances independently and retains numeric maxima across failures and restarts', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'synca-versions-'));
    const file = path.join(dir, 'versions.json');
    try {
        const stores = new StoreVersions(file);
        await writeFile(file, '{');
        await stores.restore();
        expect(stores.current.macos).toBe('1.3.0');
        await stores.refresh(async url => new Response(String(url).includes('itunes') ? apple('1.10.0') :
            String(url).includes('microsoft') ? windows('1.4.0') : mac('mac')));
        await stores.refresh(async url => {
            if (String(url).includes('itunes')) return new Response(apple('1.9.0'));
            if (String(url).includes('microsoft')) return new Response(windows('1.4.0'), {status:503});
            throw Error('timeout');
        });
        const restarted = new StoreVersions(file);
        await restarted.restore();
        expect(restarted.current).toEqual({ios:'1.10.0',macos:'1.4.1',windowsStore:'1.4.0'});
        await restarted.refresh(async url => new Response(String(url).includes('itunes') ? apple('1.11.0') : 'unavailable'));
        expect(restarted.current).toEqual({ios:'1.11.0',macos:'1.4.1',windowsStore:'1.4.0'});
    } finally {
        await rm(dir, {recursive:true, force:true});
    }
});
