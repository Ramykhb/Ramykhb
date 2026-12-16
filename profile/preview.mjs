import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);
const readme = new URL('../README.md', import.meta.url);

function page(markup, theme) {
  const cards = theme === 'auto' ? markup : markup
    .replaceAll(/<source\b[^>]*>/g, '')
    .replaceAll(/src="(\.\/profile\/cards\/[^"]+)-light\.svg"/g, `src="$1-${theme}.svg"`);

  const navigation = [['auto', 'System'], ['light', 'Light'], ['dark', 'Dark']]
    .map(([mode, label]) => `<a href="/?theme=${mode}"${mode === theme ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('');
  return `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GitHub profile README preview</title>
<style>
  :root { color-scheme: light; --page: #fff; --text: #1f2328; --line: #d1d9e0; --selected: #f6f8fa; }
  @media (prefers-color-scheme: dark) {
    :root[data-theme="auto"] { color-scheme: dark; --page: #0d1117; --text: #f0f6fc; --line: #3d444d; --selected: #212830; }
  }
  :root[data-theme="dark"] { color-scheme: dark; --page: #0d1117; --text: #f0f6fc; --line: #3d444d; --selected: #212830; }
  body { margin: 0; background: var(--page); color: var(--text); font: 14px/1.5 system-ui, sans-serif; }
  .frame { box-sizing: content-box; max-width: 896px; margin: 0 auto; padding: 20px 24px 32px; }
  header { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--line); padding-bottom: 14px; }
  h1 { margin: 0; font-size: 16px; font-weight: 600; }
  nav { display: flex; gap: 4px; }
  nav a { border: 1px solid transparent; border-radius: 6px; padding: 4px 10px; color: inherit; text-decoration: none; }
  nav a[aria-current] { background: var(--selected); border-color: var(--line); }
  main p { margin: 0 0 16px; }
  main { padding-top: 18px; }
  img { vertical-align: middle; max-width: 100%; }
  @media (max-width: 480px) { .frame { padding: 12px 12px 20px; } main p { margin-bottom: 8px; } }
</style>
</head>
<body>
<div class="frame">
<header><h1>GitHub profile README preview</h1><nav aria-label="Color theme">${navigation}</nav></header>
<main>${cards}</main>
</div>
</body>
</html>`;
}

const server = createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, `http://${host}`);
  const asset = /^\/profile\/cards\/([a-z0-9-]+\.svg)$/.exec(pathname);
  try {
    if (pathname === '/') {
      const requested = searchParams.get('theme');
      const theme = ['light', 'dark'].includes(requested) ? requested : 'auto';
      const markup = await readFile(readme, 'utf8');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(page(markup, theme));
    } else if (asset) {
      const contents = await readFile(new URL(`cards/${asset[1]}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      response.end(contents);
    } else if (pathname === '/favicon.ico') {
      response.writeHead(204).end();
    } else {
      response.writeHead(404).end();
    }
  } catch (error) {
    const status = error.code === 'ENOENT' ? 404 : 500;
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(status === 404 ? 'Run npm run render to generate the preview cards.' : 'Could not load the preview.');
    if (status === 500) console.error(error);
  }
});

server.listen(port, host, () => {
  console.log(`Profile preview: http://${host}:${server.address().port}/`);
});
