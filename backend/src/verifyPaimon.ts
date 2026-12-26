import { MAX_SIGNAL_BYTES, verifyEventId, verifySignal } from './paimonSource.js';

async function verifyStdin() {
    let input = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) {
        input += chunk;
        if (Buffer.byteLength(input) > MAX_SIGNAL_BYTES) return null;
    }
    if (process.argv.length === 3 && process.argv[2] === '--event-id') {
        return verifyEventId(process.env.DB_PATH ?? '', input);
    }
    return process.argv.length === 2 ? verifySignal(process.env.DB_PATH ?? '', input) : null;
}

// An unconditional CLI entry also works through the release symlink.
const result = await verifyStdin().catch(() => null);
if (result) console.log(JSON.stringify(result));
else {
    console.error('unverified');
    process.exitCode = 1;
}
