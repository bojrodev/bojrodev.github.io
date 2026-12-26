const find = selector => document.querySelector(selector);
const form = find('#project');
const file = find('#image');
const image = find('#thumbnail');
const drop = find('.drop');
const submit = find('#project button[type="submit"]');
const statusMessage = find('#status');
const errorMessage = find('#error');
const dialog = find('dialog');
const link = find('#project-link');
const initialFilename = find('#filename').textContent;
const previewFields = [
    ['#title', '#project-title'],
    ['#description', '#project-description'],
    ['#label', '#project-link span']
].map(([input, output]) => [find(input), find(output), find(output).textContent]);

const list = find('#list');
const published = find('#published');
const composer = find('#composer');
const original = find('#original');
const notes = find('#notes');
const url = find('#url');
let current = null;
let projects = [];

function imageURL(project) {
    return 'work-images/' + project.id + '.webp?v=' + project.revision;
}

function previewText() {
    for (const [input, output, fallback] of previewFields) {
        output.textContent = input.value.trim() || fallback;
    }
    const useNotes = form.elements.action.value === 'notes';
    notes.disabled = !useNotes;
    url.disabled = useNotes;
    find('#link-field').hidden = useNotes;
    find('#notes-field').hidden = !useNotes;
    find('label[for="label"]').textContent = useNotes ? 'Notes heading' : 'Link name';
    find('#label').placeholder = useNotes ? 'Training notes' : 'GitHub';
    link.hidden = useNotes;
    find('.preview-notes').hidden = !useNotes;
    find('.preview-notes summary').textContent = find('#label').value.trim() || 'Notes';
    find('.preview-notes p').textContent = notes.value;
    link.removeAttribute('href');
    if (!useNotes && url.validity.valid && /^https?:\/\//.test(url.value)) link.href = url.value;
}

function previewImage() {
    if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
    image.removeAttribute('src');
    image.hidden = true;
    original.hidden = true;
    const chosen = file.files[0];
    file.setCustomValidity('');
    if (!chosen) {
        find('#filename').textContent = current ? 'Choose a replacement or keep this image' : initialFilename;
        if (current?.art) {
            original.className = 'art original-art ' + current.art;
            original.hidden = false;
        } else if (current) {
            image.src = imageURL(current);
            image.hidden = false;
        }
        return;
    }
    find('#filename').textContent = chosen.name;
    // Some mobile browsers omit the MIME type. The server decodes the actual bytes.
    const supported = chosen.type ? ['image/jpeg', 'image/png', 'image/webp'].includes(chosen.type)
        : /\.(jpe?g|png|webp)$/i.test(chosen.name);
    if (chosen.size > 5 * 1024 * 1024 || !supported) {
        file.setCustomValidity('Choose a PNG, JPEG or WebP up to 5 MB.');
        file.reportValidity();
        return;
    }
    image.src = URL.createObjectURL(chosen);
    image.hidden = false;
}

form.addEventListener('input', () => {
    previewText();
    errorMessage.textContent = '';
    statusMessage.textContent = '';
});
file.addEventListener('change', previewImage);
drop.addEventListener('dragover', () => drop.classList.add('over'));
for (const event of ['dragleave', 'drop']) {
    drop.addEventListener(event, () => drop.classList.remove('over'));
}

async function request(path, options) {
    const response = await fetch('goatomiboss/work' + path, options);
    if (response.status === 401) {
        location.replace('goatomiboss');
        throw new Error('Please sign in again.');
    }
    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Could not save changes. Refresh the page and try again.');
    }
    if (response.status !== 204) return response.json();
}

function openEditor(project) {
    current = project;
    form.reset();
    errorMessage.textContent = '';
    find('#editor-heading span').textContent = project ? 'Edit' : 'Add';
    submit.textContent = project ? 'Save changes' : 'Publish work ↑';
    find('.hint').textContent = project
        ? 'Saving updates this project in place. Leave the image unchanged to keep the current one.'
        : 'Publishing puts this project at the top of Selected work.';
    file.required = !project;
    for (const name of ['title', 'description', 'url', 'notes', 'label']) {
        form.elements[name].value = project?.[name] || '';
    }
    form.elements.action.value = project?.notes ? 'notes' : 'url';
    find('.preview-notes').open = Boolean(project?.notes);
    published.hidden = true;
    composer.hidden = false;
    previewText();
    previewImage();
    find('#title').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
}

function showList(message = '') {
    composer.hidden = true;
    published.hidden = false;
    current = null;
    form.reset();
    previewImage();
    statusMessage.textContent = message;
    list.replaceChildren(...projects.map(projectRow));
    if (!projects.length) {
        const empty = document.createElement('p');
        empty.textContent = 'No projects yet. Choose Add work to publish your first project.';
        list.append(empty);
    }
    find('#published-heading').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
}

function projectRow(project) {
    const row = document.createElement('article');
    row.className = 'entry';
    const icon = project.art ? document.createElement('span') : new Image();
    if (project.art) {
        icon.className = 'art original-art ' + project.art;
        icon.setAttribute('aria-hidden', 'true');
    } else {
        icon.alt = '';
        icon.src = imageURL(project);
    }
    const text = document.createElement('div');
    const title = document.createElement('h2');
    title.textContent = project.title;
    const description = document.createElement('p');
    description.textContent = project.description;
    text.append(title, description);

    const actions = document.createElement('div');
    actions.className = 'entry-actions';
    const view = document.createElement('a');
    view.href = './#work-' + project.id;
    view.target = '_blank';
    view.rel = 'noopener';
    view.textContent = 'View ↗';
    const edit = document.createElement('button');
    edit.textContent = 'Edit';
    edit.className = 'edit';
    edit.onclick = () => openEditor(project);
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.textContent = 'Delete';
    remove.onclick = () => confirmDelete(project, remove);
    for (const action of [view, edit, remove]) {
        action.setAttribute('aria-label', action.textContent + ' ' + project.title);
    }
    actions.append(view, edit, remove);
    row.append(icon, text, actions);
    return row;
}

function confirmDelete(project, button) {
    dialog.returnValue = '';
    find('dialog p').textContent = '“' + project.title + '” will be permanently removed from Selected work.';
    dialog.showModal();
    dialog.onclose = async () => {
        if (dialog.returnValue !== 'remove') return;
        button.disabled = true;
        try {
            await request('/' + project.id, {
                method: 'DELETE', headers: { 'X-Project-Revision': project.revision }
            });
            projects = projects.filter(item => item.id !== project.id);
            showList('Deleted “' + project.title + '”.');
        } catch (error) {
            button.disabled = false;
            statusMessage.textContent = error.message;
            statusMessage.scrollIntoView({ block: 'center' });
        }
    };
}

find('#add').onclick = () => openEditor(null);
find('#cancel').onclick = () => showList();

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const body = new FormData(form);
    body.delete('action');
    if (!file.files.length) body.delete('image');
    submit.disabled = find('#cancel').disabled = true;
    submit.textContent = 'Saving…';
    errorMessage.textContent = '';
    try {
        const project = await request(current ? '/' + current.id : '', {
            method: current ? 'PUT' : 'POST',
            headers: current ? { 'X-Project-Revision': current.revision } : {},
            body
        });
        if (current) {
            projects = projects.map(item => item.id === project.id ? project : item);
            showList('Updated “' + project.title + '”.');
        } else {
            projects.unshift(project);
            showList('Published “' + project.title + '”.');
        }
    } catch (error) {
        errorMessage.textContent = error.message;
    } finally {
        submit.disabled = find('#cancel').disabled = false;
        submit.textContent = current ? 'Save changes' : 'Publish work ↑';
    }
});

window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
});
find('#add').disabled = true;
request('').then(items => {
    projects = items;
    find('#add').disabled = false;
    showList();
}).catch(error => {
    statusMessage.textContent = error.message;
});
