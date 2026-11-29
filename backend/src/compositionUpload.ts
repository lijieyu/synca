import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { allowedImageMimeTypes, imageExtensionForMimeType } from './attachmentPolicy.js';
import { IMAGE_LIMIT, releaseUpload, trackUpload } from './storage.js';

const MAX_IMAGES = 12;

function hasImageSignature(header: Buffer, mime: string) {
    const ascii = header.toString('latin1');
    switch (mime) {
        case 'image/png': return header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
        case 'image/jpeg': return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
        case 'image/gif': return ascii.startsWith('GIF89a') || ascii.startsWith('GIF87a');
        case 'image/webp': return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
        case 'image/heic':
        case 'image/heif':
            return ascii.slice(4, 8) === 'ftyp' && [ascii.slice(8, 12), ...ascii.slice(16).match(/.{4}/gs) ?? []]
                .some(brand => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand));
        default: return false;
    }
}

class InvalidImage extends Error { }

/** Bound aggregate bytes across all active streams; never buffer entire images in RAM. */
export function receiveComposition(directory: string): RequestHandler {
    return (req, res, next) => {
        const { reservationId, bytes } = res.locals.upload;
        let remaining = bytes;
        const storage: multer.StorageEngine = {
            _handleFile(_request, file, done) {
                const filename = randomUUID() + imageExtensionForMimeType(file.mimetype);
                const destination = path.join(directory, filename);
                const write = async () => {
                    await trackUpload(reservationId, filename);
                    if (req.aborted || res.destroyed) throw new Error('upload_cancelled');
                    let size = 0;
                    let header = Buffer.alloc(0);
                    const bounded = new Transform({
                        transform(chunk: Buffer, _encoding, callback) {
                            if (chunk.length > remaining) return callback(new multer.MulterError('LIMIT_FILE_SIZE'));
                            remaining -= chunk.length;
                            size += chunk.length;
                            if (header.length < 64) header = Buffer.concat([header, chunk.subarray(0, 64 - header.length)]);
                            callback(null, chunk);
                        },
                    });
                    try {
                        await pipeline(file.stream, bounded, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
                        if (!hasImageSignature(header, file.mimetype)) throw new InvalidImage();
                        return { destination: directory, filename, path: destination, size };
                    } catch (error) {
                        await fs.rm(destination, { force: true });
                        throw error;
                    }
                };
                write().then(info => done(null, info), done);
            },
            _removeFile(_request, file, done) {
                fs.rm(file.path, { force: true }).then(() => done(null), done);
            },
        };
        multer({
            storage, limits: { files: MAX_IMAGES, fileSize: IMAGE_LIMIT, fields: 4, fieldSize: 1024 * 1024 },
            fileFilter: (_request, file, done) => allowedImageMimeTypes.includes(file.mimetype) ? done(null, true) : done(new InvalidImage()),
        }).array('images', MAX_IMAGES)(req, res, error => {
            if (!error) { next(); return; }
            releaseUpload(reservationId).catch(console.error).then(() => {
                if (error instanceof InvalidImage) res.status(400).json({ error: 'unsupported_image' });
                else next(error);
            });
        });
    };
}
