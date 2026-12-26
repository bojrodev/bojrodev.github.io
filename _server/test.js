import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';

test('protected editor and persistent publishing', { timeout: 30000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'bojro-test-'));
    process.env.PORTFOLIO_DATA_DIR = dir;
    const { createAccount } = await import('./account.js');
    const email = 'test@example.org';
    const password = randomBytes(20).toString('hex');
    await createAccount(email, password);

    // Start from the original schema, including an upload made before editing existed.
    const legacy = new DatabaseSync(join(dir, 'projects.sqlite'));
    legacy.exec(`CREATE TABLE projects (
        id TEXT UNIQUE NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
        url TEXT NOT NULL, label TEXT NOT NULL, image BLOB NOT NULL
    )`);
    legacy.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?, ?)').run(
        'previous', 'Existing upload', 'Before migration', 'https://example.org/', 'Open',
        await readFile('assets/avatar.webp')
    );
    legacy.close();

    const socket = createServer().listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    socket.close();
    await once(socket, 'close');
    const origin = 'http://127.0.0.1:' + port;
    const admin = origin + '/goatomiboss';
    const work = admin + '/work';
    let server;
    async function start() {
        server = spawn(process.execPath, ['_server/app.js'], {
            env: { ...process.env, PORT: String(port), PUBLIC_URL: '', TRUSTED_PROXY: '' },
            stdio: ['ignore', 'pipe', 'inherit']
        });
        await once(server.stdout, 'data');
    }
    async function stop() {
        if (server?.exitCode === null) {
            const exit = once(server, 'exit');
            server.kill();
            await exit;
        }
    }
    t.after(async () => {
        await stop();
        await rm(dir, { recursive: true, force: true });
    });
    await start();

    const login = async pass => fetch(admin, {
        method: 'POST', headers: { origin }, redirect: 'manual',
        body: new URLSearchParams({ email, password: pass })
    });
    const page = await fetch(admin);
    assert.match(page.headers.get('x-robots-tag'), /noindex/);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.match(await page.text(), /type="password"/);
    assert.doesNotMatch(await (await fetch(origin)).text(), /goatomiboss/);
    assert.equal((await fetch(origin + '/_server/editor.html')).status, 404);
    assert.equal((await fetch(work)).status, 401);
    assert.equal((await fetch(work, { method: 'POST', headers: { origin } })).status, 401);
    assert.equal((await login('wrong')).status, 401);
    const auth = await login(password);
    assert.equal(auth.status, 303);
    const setCookie = auth.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const headers = { origin, cookie: setCookie.split(';')[0] };
    assert.match(await (await fetch(admin, { headers })).text(), /Publish work/);
    assert.equal((await fetch(work, { method: 'POST', headers: { ...headers, origin: 'https://example.org' } })).status, 403);

    const body = new FormData();
    body.set('title', 'One <Two> & Three');
    body.set('description', 'Test description');
    body.set('label', 'Source code');
    body.set('url', 'invalid');
    body.set('image', new Blob(['invalid'], { type: 'image/png' }), 'image.png');
    const publish = () => fetch(work, { method: 'POST', headers, body });
    assert.equal((await publish()).status, 400);
    body.set('url', 'https://example.org/');
    assert.equal((await publish()).status, 400);
    body.set('image', new Blob([await readFile('assets/avatar.webp')], { type: 'image/webp' }), 'image.webp');
    const response = await publish();
    assert.equal(response.status, 201);
    const project = await response.json();
    const html = await (await fetch(origin)).text();
    assert.match(html, /One &lt;Two&gt; &amp; Three/);
    assert.ok(html.indexOf('One &lt;') < html.indexOf('<h3>Resolver</h3>'));
    const image = origin + '/work-images/' + project.id + '.webp';
    assert.equal((await fetch(image)).headers.get('content-type'), 'image/webp');
    assert.equal((await fetch(admin + '/logout', { method: 'POST', headers, redirect: 'manual' })).status, 303);
    assert.equal((await fetch(work, { headers })).status, 401);
    await stop();
    await start();
    assert.match(await (await fetch(origin)).text(), /One &lt;Two&gt;/);
    headers.cookie = (await login(password)).headers.get('set-cookie').split(';')[0];
    const list = async () => (await fetch(work, { headers })).json();
    const existing = await list();
    assert.deepEqual(existing.map(item => item.title),
        ['One <Two> & Three', 'Existing upload', 'Resolver', 'BojroPromptMaster', 'SDXL & Flux LoRAs']);
    assert.equal(existing[1].id, 'previous');
    assert.equal((await fetch(origin + '/work-images/previous.webp')).status, 200);
    assert.equal((await fetch(work + '/previous', {
        method: 'DELETE', headers: { ...headers, 'X-Project-Revision': '1' }
    })).status, 204);
    const initial = await list();
    assert.deepEqual(initial.map(item => item.title), ['One <Two> & Three', 'Resolver', 'BojroPromptMaster', 'SDXL & Flux LoRAs']);
    const [, resolver, model, lora] = initial;
    const modify = (item, method, data) => fetch(work + '/' + item.id, {
        method, body: data, headers: { ...headers, 'X-Project-Revision': String(item.revision) }
    });
    assert.equal((await fetch(work + '/' + resolver.id, { method: 'PUT', headers: { origin } })).status, 401);
    body.delete('image');
    body.set('title', 'Resolver revised');
    const changed = await modify(resolver, 'PUT', body);
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).art, 'phone');
    assert.equal((await modify(resolver, 'PUT', body)).status, 409);
    assert.equal((await modify(resolver, 'DELETE')).status, 409);
    body.set('title', 'Uploaded project');
    assert.equal((await modify(project, 'PUT', body)).status, 200);
    assert.equal((await fetch(image)).status, 200);
    body.delete('url');
    body.set('title', 'LoRA tests');
    body.set('notes', 'Example <details> & notes');
    body.set('image', new Blob([await readFile('assets/avatar.webp')], { type: 'image/webp' }), 'file.webp');
    const updated = await modify(lora, 'PUT', body);
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).art, '');
    assert.equal((await modify(model, 'DELETE')).status, 204);
    assert.equal((await modify((await list())[0], 'DELETE')).status, 204);
    await stop();
    await start();
    headers.cookie = (await login(password)).headers.get('set-cookie').split(';')[0];
    assert.deepEqual((await list()).map(item => item.title), ['Resolver revised', 'LoRA tests']);
    const final = await (await fetch(origin)).text();
    assert.match(final, /Example &lt;details&gt; &amp; notes/);
    assert.doesNotMatch(final, /<h3>BojroPromptMaster/);
    assert.match(final, /<h3>Resolver revised/);
    assert.equal((await fetch(image)).status, 404);
    assert.doesNotMatch(await (await fetch(origin)).text(), /One &lt;Two&gt;/);
});
