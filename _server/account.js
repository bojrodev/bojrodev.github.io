import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

export const dataDir = resolve(process.env.PORTFOLIO_DATA_DIR ||
    join(process.env.LOCALAPPDATA || homedir(), 'bojro-portfolio'));
const accountPath = join(dataDir, 'account.json');
const derive = promisify(scrypt);

async function passwordKey(password, salt) {
    return derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}

export async function createAccount(email, password, replace = false) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 256) {
        throw new Error('Use a valid email address and a password of 12 to 256 characters.');
    }
    const salt = randomBytes(24).toString('hex');
    const hash = (await passwordKey(password, salt)).toString('hex');
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await writeFile(accountPath, JSON.stringify({ email: email.toLowerCase(), salt, hash }),
        { mode: 0o600, flag: replace ? 'w' : 'wx' });
}

export async function loadVerifier() {
    const { email, salt, hash } = JSON.parse(await readFile(accountPath, 'utf8'));
    return async (input, password) => {
        if (typeof input !== 'string' || typeof password !== 'string' || password.length > 256) return false;
        const key = await passwordKey(password, salt);
        return timingSafeEqual(key, Buffer.from(hash, 'hex')) && input.trim().toLowerCase() === email;
    };
}
