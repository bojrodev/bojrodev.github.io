import { createAccount } from './account.js';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

let muted = false;
const output = new Writable({
    write(chunk, encoding, done) {
        if (!muted) process.stdout.write(chunk, encoding);
        done();
    }
});

const rl = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
try {
    let email, password;
    if (process.stdin.isTTY) {
        email = await rl.question('Admin email: ');
        process.stdout.write('Password (hidden): ');
        muted = true;
        password = await rl.question('');
        process.stdout.write('\n');
    } else {
        const lines = rl[Symbol.asyncIterator]();
        email = (await lines.next()).value;
        password = (await lines.next()).value;
    }
    await createAccount(email.trim(), password, process.argv.includes('--replace'));
    console.log('Admin account saved. Restart the server to use it.');
} catch (error) {
    console.error(error.code === 'EEXIST' ? 'Account already exists. Use --replace to reset it.' : error.message);
    process.exitCode = 1;
} finally {
    rl.close();
}
