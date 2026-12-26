# Bojrodev portfolio

## Live site

The public site is [bojrodev.github.io](https://bojrodev.github.io/). The [admin entry point](https://bojrodev.github.io/goatomiboss) redirects to the hosted sign-in page. Sign in there to change published projects. The Worker stores records in D1 and uploaded thumbnails in R2. Only the published feed and project images are public. The portfolio loads the feed on page load and when a tab becomes visible again. The original HTML entries serve as a fallback when JavaScript or the hosted service is unavailable.

The Node server below runs independently for local development. Its database does not sync with production.

## Local architecture

The public portfolio is a single page. The Node server renders Selected work from SQLite. The first startup imports the three original entries below any existing uploads. The import runs once, so deleted projects stay deleted. Opening [index.html](index.html) directly or publishing to a static host shows only the original fallback content.

## Local use

Use Node.js 24 or newer. Run `npm ci` to install dependencies and `npm start` to start the site. On a new machine, run `npm run setup-admin` once before starting. It prompts for an email and hidden password. To rotate credentials, run `npm run setup-admin -- --replace` and restart the server.

Open [the portfolio](http://127.0.0.1:3210/) or [sign in to the editor](http://127.0.0.1:3210/goatomiboss). The dashboard lists all projects in their public order. View opens the public entry. Edit updates the title, description, optional replacement image, and either a link or expandable notes. Delete requires confirmation. Add work accepts a PNG, JPEG or WebP. Changes appear on the next public page load.

The server stores a salted password hash in `account.json` and project data including optimized images in `projects.sqlite`. The default folder is `%LOCALAPPDATA%\bojro-portfolio` on Windows and `~/bojro-portfolio` elsewhere. Keep this directory private. Back it up with the server stopped. Sessions expire after eight hours or when the server restarts.

Run `npm test` to exercise authentication, access controls, publication, persistence and removal with a temporary account and database.

## Hosting

Use one Node process behind an HTTPS reverse proxy with a persistent local disk. GitHub Pages alone cannot run this server. Serve the site through the Node app only. Do not expose the checkout or data directory as a static file root.

- Set `PUBLIC_URL` to the full external HTTPS address, including any path prefix. The canonical metadata, sitemap and admin path follow that address. Without it, the server listens only on the local loopback interface.
- Set `PORTFOLIO_DATA_DIR` to an absolute private directory on the persistent volume outside the checkout. Restrict access to the service account. Use that same directory when setting up the admin and starting the server.
- Set `PORT` if the host requires a different port. The default is 3210.
- Set `TRUSTED_PROXY` to the actual trusted proxy IP or subnet for per-client login throttling. Ensure the proxy overwrites forwarded client headers. Without this, users behind one proxy share the same limit.
- Run `npm ci --omit=dev`, then `npm run setup-admin` with a fresh production password on first deployment, and `npm start`. Allow image uploads up to 5 MB plus request overhead. Respect the server's cache headers and bypass caching for the editor.
- To move existing projects, copy the private SQLite file while both servers are stopped. Never commit account files, databases or secrets.
