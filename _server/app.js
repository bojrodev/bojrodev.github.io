import express from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadVerifier } from './account.js';
import { openProjects, projectHTML, thumbnail, validateProject } from './projects.js';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(resolve(root, file), 'utf8');
const port = Number(process.env.PORT || 3210);
const local = !process.env.PUBLIC_URL;
const site = new URL(process.env.PUBLIC_URL || `http://127.0.0.1:${port}/`);
if ((!local && site.protocol !== 'https:') || !/^\/[\w/-]*$/.test(site.pathname) ||
    site.search || site.hash || site.username || site.password) {
    throw new Error('PUBLIC_URL must be the public HTTPS site URL.');
}
const base = site.pathname.replace(/\/$/, '');
const admin = base + '/goatomiboss';
const original = 'https://bojrodev.github.io/';
const template = file => read(file).replaceAll(original, (match, start, source) =>
    source.startsWith('Resolver-Stable-Diffusion-Client-for-android/', start + match.length)
        ? match : site.origin + base + '/');
const portfolio = template('index.html').replace(
    /<!-- published-work -->[\s\S]*?<!-- end-published-work -->/, '<!-- published-work -->'
);
const signIn = read('_server/login.html');
const dashboard = read('_server/editor.html');
const verify = await loadVerifier().catch(() => {
    throw new Error('Cannot load the admin account. Run npm run setup-admin before starting.');
});
const projects = openProjects();

const app = express();
app.disable('x-powered-by');
app.enable('case sensitive routing');
app.enable('strict routing');
app.set('etag', false);
if (process.env.TRUSTED_PROXY) app.set('trust proxy', process.env.TRUSTED_PROXY);

app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'X-Frame-Options': 'DENY'
    });
    next();
});

app.get(base + '/', (req, res) => {
    const rows = projects.list().map(projectHTML).join('\n');
    res.set('Cache-Control', 'no-cache').send(portfolio.replace('<!-- published-work -->', () => rows));
});
if (base) app.get(base, (req, res) => res.redirect(308, base + '/'));
app.get(base + '/index.html', (req, res) => res.redirect(308, base + '/'));
for (const file of ['sitemap.xml', 'robots.txt']) {
    app.get(base + '/' + file, (req, res) => res.type(file.split('.')[1]).send(template(file)));
}

// Serve only public assets. Account data, source files and editor templates are never static.
for (const dir of ['assets', 'fonts']) {
    app.use(base + '/' + dir, express.static(resolve(root, dir), { index: false, redirect: false }));
}
for (const file of ['style.css', 'script.js', 'site.webmanifest', 'profilephoto.webp', 'google910643057daa8561.html',
    'android-chrome-192x192.png', 'android-chrome-512x512.png', 'apple-touch-icon.png',
    'favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png', 'solana-qr.png', 'tron-qr.png', 'bnb-qr.png']) {
    app.get(base + '/' + file, (req, res) => res.sendFile(resolve(root, file)));
}
app.get(base + '/work-images/:id.webp', (req, res) => {
    const bytes = projects.image(req.params.id);
    if (!bytes) return res.sendStatus(404);
    res.type('webp').set('Cache-Control', 'public, max-age=86400').send(Buffer.from(bytes));
});

const lifetime = 8 * 60 * 60 * 1000;
const cookieName = local ? 'portfolio-session' : '__Host-portfolio-session';
const cookieOptions = { httpOnly: true, secure: !local, sameSite: 'strict', path: '/' };
const sessions = new Map();
function sessionKey(req) {
    const pair = req.headers.cookie?.split(/;\s*/).find(item => item.startsWith(cookieName + '='));
    return pair?.slice(cookieName.length + 1);
}
function signedIn(req) {
    return sessions.get(sessionKey(req)) > Date.now();
}

app.use(admin, (req, res, next) => {
    res.set({
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    });
    const fromLocalhost = local && req.get('host') === 'localhost:' + port &&
        req.get('Origin') === 'http://localhost:' + port;
    if (!['GET', 'HEAD'].includes(req.method) && req.get('Origin') !== site.origin && !fromLocalhost) {
        return res.sendStatus(403);
    }
    next();
});
app.get(admin + '/', (req, res) => res.redirect(308, admin));
app.get(admin, (req, res) => res.send(signedIn(req) ? dashboard : signIn));
app.get(admin + '/admin.css', (req, res) => res.sendFile(resolve(import.meta.dirname, 'admin.css')));

function loginError(res, status, message) {
    res.status(status).send(signIn.replace('<!-- error -->', () => message));
}
const attempts = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 8, skipSuccessfulRequests: true,
    standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (req, res) => loginError(res, 429, 'Too many attempts. Try again in 15 minutes.')
});
let verifying = false;
app.post(admin, attempts, express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    if (verifying) return loginError(res, 429, 'Please wait a moment and try again.');
    verifying = true;
    try {
        if (!await verify(req.body?.email, req.body?.password)) {
            return loginError(res, 401, 'Email or password is incorrect.');
        }
        for (const [id, expires] of sessions) {
            if (expires <= Date.now() || id === sessionKey(req)) sessions.delete(id);
        }
        const key = randomBytes(32).toString('hex');
        sessions.set(key, Date.now() + lifetime);
        res.cookie(cookieName, key, { ...cookieOptions, maxAge: lifetime }).redirect(303, admin);
    } finally {
        verifying = false;
    }
});

app.use(admin, (req, res, next) => {
    if (!signedIn(req)) return res.sendStatus(401);
    next();
});
app.post(admin + '/logout', (req, res) => {
    sessions.delete(sessionKey(req));
    res.clearCookie(cookieName, cookieOptions).redirect(303, admin);
});
app.get(admin + '/editor.js', (req, res) => res.sendFile(resolve(import.meta.dirname, 'editor.js')));
app.get(admin + '/work', (req, res) => res.json(projects.list()));
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 4, fieldSize: 8192, parts: 6 }
});
const conflict = res => res.status(409).json({ error: 'This project changed or was deleted. Reload to see the current version.' });

async function saveProject(req, res) {
    const fields = validateProject(req.body);
    if (!fields || (!req.params.id && !req.file)) {
        return res.status(400).json({ error: 'Provide an image, title, description and a valid web link or notes.' });
    }
    let image;
    if (req.file) {
        try {
            image = await thumbnail(req.file.buffer);
        } catch {
            return res.status(400).json({ error: 'Choose a still PNG, JPEG or WebP image up to 25 megapixels.' });
        }
    }
    if (!req.params.id) return res.status(201).json(projects.insert(fields, image));
    const project = projects.update(req.params.id, req.get('X-Project-Revision') || '', fields, image);
    return project ? res.json(project) : conflict(res);
}

app.post(admin + '/work', upload.single('image'), saveProject);
app.put(admin + '/work/:id', upload.single('image'), saveProject);
app.delete(admin + '/work/:id', (req, res) => {
    if (!projects.remove(req.params.id, req.get('X-Project-Revision') || '')) return conflict(res);
    res.sendStatus(204);
});
app.use((req, res) => res.sendStatus(404));
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof multer.MulterError) {
        return res.status(400).json({ error: 'Upload one image up to 5 MB and check the text lengths.' });
    }
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ error: 'The request could not be completed. Please try again.' });
});

app.listen(port, local ? '127.0.0.1' : '0.0.0.0', () => console.log('Portfolio ready at ' + site.origin + base + '/'));
