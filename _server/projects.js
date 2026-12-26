import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import sharp from 'sharp';
import { dataDir } from './account.js';

// Initial content for a new database or a database from the add-only editor.
// The static HTML fallback is never rendered by the server after import.
const originals = [
    {
        "art": "phone",
        "title": "Resolver",
        "description": "An Android client for Stable Diffusion. Run Forge Neo or ComfyUI on your PC and queue images from your phone.",
        "url": "https://github.com/bojrodev/Resolver-Stable-Diffusion-Client-for-android",
        "label": "GitHub",
        "notes": ""
    },
    {
        "art": "chip",
        "title": "BojroPromptMaster",
        "description": "An 8B language model I fine-tuned to turn rough ideas into detailed prompts for SDXL, Flux and Z-Image Turbo.",
        "url": "https://huggingface.co/bojrodev/BojroPromptMaster_uncensored_v3-8B",
        "label": "Hugging Face",
        "notes": ""
    },
    {
        "art": "prints",
        "title": "SDXL & Flux LoRAs",
        "description": "I train small adapters to carry an illustration style across different subjects without retraining the entire image model.",
        "url": "",
        "label": "Training notes",
        "notes": "I use Kohya_ss and Diffusers to train LoRAs on local RTX hardware. A LoRA stores just the changes to the base model, so I can swap styles without loading a whole new checkpoint."
    }
];

function migrate(db) {
    if (db.prepare('PRAGMA user_version').get().user_version >= 1) return;
    db.exec('BEGIN IMMEDIATE');
    try {
        db.exec(`
            ALTER TABLE projects ADD COLUMN art TEXT NOT NULL DEFAULT '';
            ALTER TABLE projects ADD COLUMN notes TEXT NOT NULL DEFAULT '';
            ALTER TABLE projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
        `);
        // Put originals below existing uploads without changing their IDs or order.
        const seed = db.prepare(`INSERT INTO projects
            (rowid, id, title, description, url, label, notes, art, image)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, zeroblob(0))`);
        originals.forEach(({ title, description, url, label, notes, art }, index) => {
            seed.run(-index, randomUUID(), title, description, url, label, notes, art);
        });
        db.exec('PRAGMA user_version = 1; COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

export function openProjects() {
    const db = new DatabaseSync(join(dataDir, 'projects.sqlite'));
    db.exec(`CREATE TABLE IF NOT EXISTS projects (
        id TEXT UNIQUE NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
        url TEXT NOT NULL, label TEXT NOT NULL, image BLOB NOT NULL
    )`);
    migrate(db);
    const columns = 'id, title, description, url, label, notes, art, revision';
    const all = db.prepare(`SELECT ${columns} FROM projects ORDER BY rowid DESC`);
    const image = db.prepare("SELECT image FROM projects WHERE id = ? AND art = ''");
    const add = db.prepare(`INSERT INTO projects (id, title, description, url, label, notes, image)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${columns}`);
    const update = db.prepare(`UPDATE projects SET title = ?, description = ?, url = ?, label = ?, notes = ?,
        art = CASE WHEN ? THEN '' ELSE art END, image = coalesce(?, image), revision = revision + 1
        WHERE id = ? AND revision = ? RETURNING ${columns}`);
    const remove = db.prepare('DELETE FROM projects WHERE id = ? AND revision = ?');
    return {
        list: () => all.all(),
        image: id => image.get(id)?.image,
        insert({ title, description, url, label, notes }, bytes) {
            return add.get(randomUUID(), title, description, url, label, notes, bytes);
        },
        update(id, revision, { title, description, url, label, notes }, bytes) {
            return update.get(title, description, url, label, notes, bytes ? 1 : 0, bytes ?? null, id, revision);
        },
        remove: (id, revision) => remove.run(id, revision).changes === 1,
        close: () => db.close()
    };
}

export function validateProject(body) {
    const fields = { url: '', notes: '' };
    const useNotes = typeof body?.notes === 'string' && body.notes.trim() !== '';
    const limits = { title: 80, description: 480, label: 32, ...(useNotes ? { notes: 2000 } : { url: 2048 }) };
    for (const [name, max] of Object.entries(limits)) {
        if (typeof body?.[name] !== 'string') return;
        const value = body[name].trim();
        if (!value || value.length > max) return;
        fields[name] = value;
    }
    if (useNotes) return body.url ? undefined : fields;
    try {
        const url = new URL(fields.url);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return;
        fields.url = url.href;
        return fields;
    } catch {
        return;
    }
}

export async function thumbnail(buffer) {
    const image = sharp(buffer, { limitInputPixels: 25_000_000, failOn: 'warning' });
    const { format, pages } = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format) || pages > 1) throw new Error('Invalid image');
    return image.rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 86 }).toBuffer();
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => value.replace(/[&<>"']/g, char => entities[char]);

export function projectHTML({ id, title, description, url, label, art, notes, revision }) {
    const visual = art
        ? `<span class="art ${escape(art)}" aria-hidden="true"></span>`
        : `<img class="work-image" src="work-images/${id}.webp?v=${revision}" width="124" height="124" alt="">`;
    const action = notes
        ? `<details class="notes"><summary>${escape(label)}</summary><p>${escape(notes)}</p></details>`
        : `<a href="${escape(url)}" aria-label="${escape(label)} — ${escape(title)}">${escape(label)} <svg class="arrow" aria-hidden="true"><use href="#external"/></svg></a>`;
    return `<article class="project" id="work-${id}">
                ${visual}
                <div>
                    <h3>${escape(title)}</h3>
                    <p>${escape(description)}</p>
                </div>
                ${action}
            </article>`;
}
