const root = document.documentElement;
const themeButton = document.querySelector('#theme');
const themeColor = document.querySelector('meta[name="theme-color"]');

function updateThemeControls() {
    themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
    themeColor.content = getComputedStyle(root).getPropertyValue('--paper').trim();
}

updateThemeControls();
themeButton.hidden = false;
themeButton.addEventListener('click', () => {
    if (root.dataset.theme === 'dark') {
        delete root.dataset.theme;
    } else {
        root.dataset.theme = 'dark';
    }
    updateThemeControls();
    try {
        localStorage.setItem('theme', root.dataset.theme || 'light');
    } catch {
        // The toggle also works when the browser blocks storage.
    }
});

for (const button of document.querySelectorAll('.wallet button')) {
    const address = button.parentElement.querySelector('code');
    const label = button.textContent;
    let reset;
    button.hidden = false;

    button.addEventListener('click', async () => {
        clearTimeout(reset);
        try {
            await navigator.clipboard.writeText(address.textContent.trim());
            button.textContent = 'Address copied';
        } catch {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(address);
            selection.removeAllRanges();
            selection.addRange(range);
            button.textContent = 'Address selected — copy manually';
        }
        reset = setTimeout(() => { button.textContent = label; }, 2500);
    });
}

// GitHub Pages uses the hosted feed. The local Node server renders its own database.
if (location.origin === 'https://bojrodev.github.io') {
    const publisher = 'https://bojrodev-projects.ishrak-adnan-1079.chatgpt.site';
    const work = document.querySelector('#work');
    const template = work.querySelector('article');
    const arrow = template.querySelector(':scope > a svg').cloneNode(true);
    const fallback = new Map(Array.from(work.querySelectorAll('article'), row => [row.id, row]));
    let previous;
    let pending = false;

    function projectRow(project) {
        const { id, title, description, art, url, label, notes, revision } = project;
        if (!/^[a-f0-9-]{36}$/.test(id) || !Number.isInteger(revision)) throw new Error('Invalid project');
        const rowId = 'work-' + id;
        if (revision === 1 && fallback.has(rowId)) return fallback.get(rowId);

        const row = document.createElement('article');
        row.id = rowId;
        row.className = 'project';
        if (['phone', 'chip', 'prints'].includes(art)) {
            const icon = document.createElement('span');
            icon.className = 'art ' + art;
            icon.setAttribute('aria-hidden', 'true');
            row.append(icon);
        } else {
            const image = new Image(124, 124);
            image.className = 'work-image';
            image.src = publisher + '/work-images/' + id + '.webp?v=' + revision;
            image.alt = '';
            row.append(image);
        }

        const copy = document.createElement('div');
        const heading = document.createElement('h3');
        heading.textContent = title;
        const paragraph = document.createElement('p');
        paragraph.textContent = description;
        copy.append(heading, paragraph);
        row.append(copy);

        if (notes) {
            const details = document.createElement('details');
            details.className = 'notes';
            const summary = document.createElement('summary');
            summary.textContent = label;
            const text = document.createElement('p');
            text.textContent = notes;
            details.append(summary, text);
            row.append(details);
        } else {
            if (!['https:', 'http:'].includes(new URL(url).protocol)) throw new Error('Invalid URL');
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('aria-label', label + ' — ' + title);
            link.append(label + ' ', arrow.cloneNode(true));
            row.append(link);
        }
        return row;
    }

    async function refreshWork() {
        if (pending) return;
        pending = true;
        try {
            const response = await fetch(publisher + '/projects.json', { cache: 'no-store', credentials: 'omit' });
            if (!response.ok) throw new Error('Project feed unavailable');
            const data = await response.json();
            const version = data.map(item => item.id + ':' + item.revision).join('|');
            if (version === previous) return;
            const rows = data.map(projectRow);
            work.replaceChildren(work.querySelector('h2'), ...rows);
            work.hidden = !rows.length;
            document.querySelector('header a[href="#work"]').hidden = !rows.length;
            if (previous === undefined && location.hash.startsWith('#work-')) {
                document.getElementById(location.hash.slice(1))?.scrollIntoView();
            }
            previous = version;
        } catch (error) {
            // Leave the last rendered content in place when the service is unreachable.
            console.warn('Could not refresh Selected work.', error);
        } finally {
            pending = false;
        }
    }
    refreshWork();
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshWork();
    });
}
