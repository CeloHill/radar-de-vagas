import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { clearJobs, createApp, loadStore, mergeJobs, saveStore, validateJob } from './jobs.mjs';

const TODAY = '2026-12-01';
const EMPTY_STORE = { updatedAt: null, jobs: [], seenUrls: [] };

const sampleJob = (overrides = {}) => ({
  company: 'Acme Logística',
  title: 'Analista de Dados Sênior',
  targetRole: 'Analista de Dados Sênior',
  location: 'São Paulo, SP',
  workMode: 'hybrid',
  url: 'https://example.com/vagas/123',
  postedAt: '2026-11-24',
  score: 86,
  reasons: ['Motivo um', 'Motivo dois', 'Motivo três'],
  gaps: ['Inglês avançado'],
  ...overrides,
});

test('validateJob accepts a complete job and drops unknown fields', () => {
  const { job, error } = validateJob(sampleJob({ injected: '<script>' }), TODAY);
  assert.equal(error, undefined);
  assert.equal(job.injected, undefined);
  assert.equal(job.score, 86);
});

test('validateJob rejects unsafe or malformed jobs', () => {
  const invalid = [
    { url: 'javascript:alert(1)' },
    { url: 'not a link' },
    { score: 101 },
    { score: 72.5 },
    { reasons: ['one', 'two'] },
    { postedAt: '2026-02-31' },
    { postedAt: '2026-12-02' },
    { workMode: 'anywhere' },
    { company: '' },
  ];
  for (const overrides of invalid) {
    assert.ok(validateJob(sampleJob(overrides), TODAY).error, JSON.stringify(overrides));
  }
  assert.ok(validateJob(null, TODAY).error);
});

test('mergeJobs skips duplicates by url and by company, title and location', () => {
  const first = mergeJobs(EMPTY_STORE, [sampleJob()], TODAY);
  assert.equal(first.added, 1);
  assert.equal(first.store.jobs[0].status, 'new');
  assert.equal(first.store.jobs[0].foundAt, TODAY);

  const second = mergeJobs(
    first.store,
    [
      sampleJob({ url: 'https://example.com/vagas/123/?utm_source=newsletter#apply' }),
      sampleJob({ url: 'https://example.com/outra-pagina/999' }),
      sampleJob({ url: 'https://example.com/vagas/456', title: 'Engenheiro de Dados' }),
      sampleJob({ url: 'https://example.com/vagas/789', title: 'Cientista de Dados', score: 500 }),
    ],
    TODAY,
  );
  assert.equal(second.added, 1);
  assert.equal(second.duplicates, 2);
  assert.equal(second.rejected.length, 1);
  assert.equal(second.rejected[0].index, 3);
  assert.equal(second.store.jobs.length, 2);
});

test('clearJobs remembers urls so cleared jobs do not come back', () => {
  const { store } = mergeJobs(EMPTY_STORE, [sampleJob()], TODAY);
  const cleared = clearJobs(store);
  assert.equal(cleared.jobs.length, 0);
  assert.equal(cleared.seenUrls.length, 1);

  const again = mergeJobs(cleared, [sampleJob()], TODAY);
  assert.equal(again.added, 0);
  assert.equal(again.duplicates, 1);
});

test('loadStore refuses to treat a corrupt file as empty', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'jobs-')), 'jobs.json');
  writeFileSync(file, '{ "jobs": [');
  assert.throws(() => loadStore(file));
});

test('server only serves the panel and guards writes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jobs-'));
  const dataFile = join(dir, 'jobs.json');
  const indexFile = join(dir, 'index.html');
  writeFileSync(indexFile, '<!doctype html><title>panel</title>');
  saveStore(dataFile, mergeJobs(EMPTY_STORE, [sampleJob()], TODAY).store);

  const server = createApp({ dataFile, indexFile });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const { port } = server.address();
  const ownHost = `127.0.0.1:${port}`;

  const call = (method, path, { headers = {}, body } = {}) =>
    new Promise((done, reject) => {
      const req = request({ host: '127.0.0.1', port, method, path, headers: { host: ownHost, ...headers } }, (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => done({ status: res.statusCode, text }));
      });
      req.on('error', reject);
      req.end(body);
    });

  const json = { 'content-type': 'application/json' };
  const patch = JSON.stringify({ url: 'https://example.com/vagas/123', status: 'applied' });

  assert.equal((await call('GET', '/')).status, 200);
  assert.equal(JSON.parse((await call('GET', '/api/jobs')).text).jobs.length, 1);
  assert.equal((await call('GET', '/resume/cv.pdf')).status, 404);
  assert.equal((await call('GET', '/jobs.mjs')).status, 404);
  assert.equal((await call('GET', '/api/jobs', { headers: { host: 'evil.example' } })).status, 403);

  const foreign = { ...json, origin: 'https://evil.example' };
  assert.equal((await call('PATCH', '/api/jobs', { headers: foreign, body: patch })).status, 403);
  assert.equal((await call('DELETE', '/api/jobs', { headers: foreign })).status, 403);
  assert.equal((await call('PATCH', '/api/jobs', { headers: { 'content-type': 'text/plain' }, body: patch })).status, 415);
  assert.equal((await call('POST', '/api/jobs', { headers: json, body: patch })).status, 405);
  assert.equal(
    (await call('PATCH', '/api/jobs', { headers: json, body: JSON.stringify({ url: 'x', status: 'hired' }) })).status,
    400,
  );
  assert.equal(JSON.parse(readFileSync(dataFile, 'utf8')).jobs[0].status, 'new');

  const own = { ...json, origin: `http://${ownHost}` };
  assert.equal((await call('PATCH', '/api/jobs', { headers: own, body: patch })).status, 200);
  assert.equal(JSON.parse(readFileSync(dataFile, 'utf8')).jobs[0].status, 'applied');

  assert.equal((await call('DELETE', '/api/jobs', { headers: own })).status, 200);
  const stored = JSON.parse(readFileSync(dataFile, 'utf8'));
  assert.equal(stored.jobs.length, 0);
  assert.equal(stored.seenUrls.length, 1);
});
