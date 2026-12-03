import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const port = Number(process.env.PORT || 5173);
const profileFile = process.env.PLANNER_PROFILE_FILE;
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/vendor/pdfmake/pdfmake.min.js', ['vendor/pdfmake/pdfmake.min.js', 'text/javascript']],
  ...['Roboto-Regular', 'Roboto-Medium'].map((name) => [
    `/vendor/pdfmake/${name}.ttf`, [`vendor/pdfmake/${name}.ttf`, 'font/ttf'],
  ]),
  ...['app', 'picker', 'psychology', 'unit-audit', 'compare', 'calendar', 'curricula', 'model', 'graph', 'degree', 'degree-view', 'degree-settings', 'auto-plan', 'auto-controls', 'auto-worker', 'ratings', 'onboarding', 'transcript', 'calendars', 'course-catalog', 'course-plan-pdf',
    'progress-dashboard', 'vendor/pdfjs/pdf.min', 'vendor/pdfjs/pdf.worker.min'].map((name) => [
    `/${name}.mjs`, [`${name}.mjs`, 'text/javascript'],
  ]),
  ...['degree-plans', 'psychology-programs', 'psychology-courses', 'degree-requirements', 'calendar-courses', 'calendar-courses-2026', 'engineering-2026', 'elective-ratings', 'uwflow-courses', 'uwflow-ratings', 'ofcourse-offerings'].map((name) => [
    `/${name}.json`, [`${name}.json`, 'application/json'],
  ]),
]);

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') {
    res.writeHead(405, { Allow: 'GET' }).end();
    return;
  }
  try {
    if (url.pathname === '/api/profile-status') {
      json(res, 200, { available: Boolean(profileFile) });
      return;
    }
    if (url.pathname === '/api/profile' && profileFile) {
      json(res, 200, JSON.parse(await readFile(profileFile, 'utf8')));
      return;
    }
    const file = files.get(url.pathname === '/personal' && profileFile ? '/' : url.pathname);
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    const [name, type] = file;
    const body = await readFile(new URL(name, import.meta.url));
    res.writeHead(200, { 'Content-Type': type.startsWith('font/') ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    json(res, 502, { error: 'Unable to load data' });
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Course planner: http://127.0.0.1:${server.address().port}`);
});
