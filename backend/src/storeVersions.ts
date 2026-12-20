import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { logEvent } from './observability.js';

const appleID = '6761647007';
const microsoftID = '9PJ7VZ48QM81';
const version = z.string().regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/);
const platforms = ['ios', 'macos', 'windowsStore'] as const;
type Platform = typeof platforms[number];
const endpoints = {
    ios: `https://itunes.apple.com/lookup?id=${appleID}&country=cn`,
    macos: `https://apps.apple.com/cn/app/synca-笔记与文件传输/id${appleID}?platform=mac`,
    windowsStore: `https://displaycatalog.mp.microsoft.com/v7.0/products/${microsoftID}?market=CN&languages=en-us`,
};

export function readStoreVersion(platform: Platform, body: string): string {
    if (platform === 'ios') {
        const row = JSON.parse(body).results[0];
        if (row.trackId !== Number(appleID) || row.bundleId !== 'org.haerth.synca' || row.kind !== 'software') throw Error();
        return version.parse(row.version);
    }
    if (platform === 'macos') {
        // Universal apps share the lookup ID. Only trust the Mac product page's own release.
        const data = body.match(/<script\b[^>]*\bid="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
        if (!data) throw Error();
        const page = JSON.parse(data).data[0];
        if (page.intent.id !== appleID || page.intent.platform !== 'mac') throw Error();
        const subtitle = page.data.shelfMapping.mostRecentVersion.items[0].primarySubtitle;
        return version.parse(subtitle.match(/^(?:版本|Version)\s+([\d.]+)$/)?.[1]);
    }
    const product = JSON.parse(body).Product;
    if (product.ProductId !== microsoftID) throw Error();
    const versions = new Set<string>();
    const architectures = new Set<string>();
    for (const { Sku } of product.DisplaySkuAvailabilities) {
        for (const pkg of Sku.Properties.Packages) {
            const match = /^JieyuLi\.SyncaNotes_([\d.]+)\.0_(x64|arm64)__n7haejrbvpnsy$/.exec(pkg.PackageFullName);
            if (!match) throw Error();
            versions.add(version.parse(match[1]));
            architectures.add(match[2]);
        }
    }
    if (architectures.size !== 2 || versions.size !== 1) throw Error();
    return [...versions][0];
}

export class StoreVersions {
    // Last manually verified public releases for first boot without network.
    readonly current = { ios: '1.3.0', macos: '1.3.0', windowsStore: '1.3.0' };
    constructor(private file = path.resolve('data/store-versions.json')) {}

    private advance(platform: Platform, value: string) {
        const previous = this.current[platform].split('.').map(Number);
        const delta = value.split('.').map((n, i) => Number(n) - previous[i]).find(n => n !== 0);
        if (delta && delta > 0) this.current[platform] = value;
    }

    async restore() {
        try {
            const cache = JSON.parse(await fs.readFile(this.file, 'utf8'));
            for (const platform of platforms) this.advance(platform, version.parse(cache[platform]));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logEvent('warn', 'store.cache_invalid');
        }
    }

    async refresh(request = fetch) {
        const verified: Platform[] = [];
        await Promise.all(platforms.map(async platform => {
            try {
                const response = await request(endpoints[platform], { signal: AbortSignal.timeout(20_000), redirect: 'error' });
                if (!response.ok) throw Error();
                const value = readStoreVersion(platform, await response.text());
                this.advance(platform, value);
                if (value !== this.current[platform]) throw Error();
                verified.push(platform);
            } catch {
                logEvent('warn', 'store.check_failed', { platform });
            }
        }));
        logEvent('info', 'store.checked', { verified, ...this.current });
        if (!verified.length) return;
        const temp = this.file + '.' + process.pid + '.tmp';
        try {
            await fs.mkdir(path.dirname(this.file), { recursive: true });
            await fs.writeFile(temp, JSON.stringify(this.current));
            await fs.rename(temp, this.file);
        } catch {
            logEvent('error', 'store.cache_write_failed');
        }
    }
}

export const storeVersions = new StoreVersions();
