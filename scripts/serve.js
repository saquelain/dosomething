// Serve the page on this machine, joined afresh on every load.
import { createServer } from 'node:http';
import { build } from './build.js';

const port = Number(process.env.PORT) || 8080;
createServer((req, res) => {
  if (req.url !== '/' && !req.url.startsWith('/?')) {
    res.writeHead(404).end();
    return;
  }
  try {
    const html = build();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html);
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error.stack));
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
