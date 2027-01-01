import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { lookup } from './lookups.mjs';

const root = path.resolve(fileURLToPath(new URL('./public/', import.meta.url)));
export const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (url.pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      const data = await lookup(url, req);
      res.end(JSON.stringify(data));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const content = await readFile(file);
    res.setHeader('Content-Type', ({ '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.ttf': 'font/ttf' })[path.extname(file)] || 'application/octet-stream');
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch (error) {
    if(error.retryAfter)res.setHeader('Retry-After',String(error.retryAfter));
    res.writeHead(error.status || (error.code === 'ENOENT' ? 404 : 502), { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: error.message === 'fetch failed' ? 'Cannot reach Scryfall. Check your internet connection, then try again.' : error.message,...(error.retryAfter?{retryAfter:error.retryAfter}:{}) }));
  }
}).listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log('Arcana is ready at http://localhost:' + server.address().port));
