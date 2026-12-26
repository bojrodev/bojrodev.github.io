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
