#!/usr/bin/env node
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_FILE = join(ROOT, 'data', 'jobs.json');
const DEFAULT_INDEX_FILE = join(ROOT, 'index.html');

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4747;
const PORT_ATTEMPTS = 10;
const MAX_BODY_BYTES = 64 * 1024;
const API_PATH = '/api/jobs';
const JSON_TYPE = 'application/json';
const PAGE_CSP =
  "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export const STATUSES = ['new', 'applied', 'dismissed'];
const DEFAULT_STATUS = 'new';
const WORK_MODES = ['remote', 'hybrid', 'onsite'];
const SCORE_MIN = 0;
const SCORE_MAX = 100;
const REASONS_COUNT = 3;
const MAX_GAPS = 8;
const MAX_NAME_LENGTH = 160;
const MAX_TEXT_LENGTH = 400;
const MAX_URL_LENGTH = 2000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TRACKING_PARAM = /^(utm_\w+|gclid|fbclid|mc_cid|mc_eid|trk|refid|trackingid|gh_src|lever-source)$/i;

const cleanText = (value, maxLength) => {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text && text.length <= maxLength ? text : null;
};

const isRealDate = (value) => {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
};

export const localDate = (date = new Date()) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

export function normalizeUrl(raw) {
  const url = new URL(String(raw).trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported protocol');
  if (!url.hash.includes('/')) url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.href;
}

const urlKey = (raw) => {
  try {
    return normalizeUrl(raw);
  } catch {
    return null;
  }
};

const postingKey = (job) =>
  [job.company, job.title, job.location].map((part) => String(part ?? '').toLowerCase().trim()).join('|');

export function validateJob(input, today = localDate()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'a vaga precisa ser um objeto' };
  const errors = [];

  const company = cleanText(input.company, MAX_NAME_LENGTH);
  if (!company) errors.push(`company: texto obrigatório (até ${MAX_NAME_LENGTH} caracteres)`);

  const title = cleanText(input.title, MAX_NAME_LENGTH);
  if (!title) errors.push(`title: texto obrigatório (até ${MAX_NAME_LENGTH} caracteres)`);

  const targetRole = cleanText(input.targetRole, MAX_NAME_LENGTH);
  if (!targetRole) errors.push(`targetRole: texto obrigatório (até ${MAX_NAME_LENGTH} caracteres)`);

  const location = input.location == null ? '' : cleanText(input.location, MAX_NAME_LENGTH);
  if (location === null) errors.push(`location: texto de até ${MAX_NAME_LENGTH} caracteres`);

  const workMode = input.workMode ?? null;
  if (workMode !== null && !WORK_MODES.includes(workMode)) errors.push(`workMode: use ${WORK_MODES.join(', ')} ou null`);

  let url = null;
  if (urlKey(input.url) && String(input.url).trim().length <= MAX_URL_LENGTH) url = new URL(String(input.url).trim()).href;
  else errors.push('url: precisa ser um link http ou https válido');

  const postedAt = input.postedAt ?? null;
  if (postedAt !== null && !isRealDate(postedAt)) errors.push('postedAt: use AAAA-MM-DD ou null');
  else if (postedAt !== null && postedAt > today) errors.push('postedAt: a data não pode estar no futuro');

  const score = input.score;
  if (!Number.isInteger(score) || score < SCORE_MIN || score > SCORE_MAX) {
    errors.push(`score: inteiro de ${SCORE_MIN} a ${SCORE_MAX}`);
  }

  const reasons = Array.isArray(input.reasons) ? input.reasons.map((item) => cleanText(item, MAX_TEXT_LENGTH)) : [];
  if (reasons.length !== REASONS_COUNT || reasons.includes(null)) {
    errors.push(`reasons: exatamente ${REASONS_COUNT} textos (até ${MAX_TEXT_LENGTH} caracteres cada)`);
  }

  const rawGaps = input.gaps ?? [];
  const gaps = Array.isArray(rawGaps) ? rawGaps.map((item) => cleanText(item, MAX_TEXT_LENGTH)) : [null];
  if (gaps.length > MAX_GAPS || gaps.includes(null)) {
    errors.push(`gaps: lista de até ${MAX_GAPS} textos (até ${MAX_TEXT_LENGTH} caracteres cada)`);
  }

  if (errors.length) return { error: errors.join('; ') };
  return { job: { company, title, targetRole, location, workMode, url, postedAt, score, reasons, gaps } };
}

export function mergeJobs(store, incoming, today = localDate()) {
  const knownUrls = new Set([...store.seenUrls, ...store.jobs.map((job) => urlKey(job.url))]);
  const knownPostings = new Set(store.jobs.map(postingKey));
  const jobs = [...store.jobs];
  const rejected = [];
  let added = 0;
  let duplicates = 0;

  incoming.forEach((raw, index) => {
    const { job, error } = validateJob(raw, today);
    if (error) {
      rejected.push({ index, error });
      return;
    }
    const key = urlKey(job.url);
    if (knownUrls.has(key) || knownPostings.has(postingKey(job))) {
      duplicates += 1;
      return;
    }
    knownUrls.add(key);
    knownPostings.add(postingKey(job));
    jobs.push({ ...job, foundAt: today, status: DEFAULT_STATUS });
    added += 1;
  });

  return { store: { ...store, jobs }, added, duplicates, rejected };
}

export function clearJobs(store) {
  const cleared = store.jobs.map((job) => urlKey(job.url)).filter(Boolean);
  return { ...store, jobs: [], seenUrls: [...new Set([...store.seenUrls, ...cleared])] };
}

export function setStatus(store, url, status) {
  if (!store.jobs.some((job) => job.url === url)) return null;
  return { ...store, jobs: store.jobs.map((job) => (job.url === url ? { ...job, status } : job)) };
}

export function loadStore(file = DEFAULT_DATA_FILE) {
  if (!existsSync(file)) return { updatedAt: null, jobs: [], seenUrls: [] };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`O arquivo data/${basename(file)} não é um JSON válido. Corrija o arquivo ou apague-o para recomeçar.`);
  }
  return {
    updatedAt: parsed?.updatedAt ?? null,
    jobs: Array.isArray(parsed?.jobs) ? parsed.jobs : [],
    seenUrls: Array.isArray(parsed?.seenUrls) ? parsed.seenUrls : [],
  };
}

// Read-modify-write with no lock, enough for one person and one agent; add a lock file if writes ever race.
export function saveStore(file, store) {
  mkdirSync(dirname(file), { recursive: true });
  const next = { ...store, updatedAt: new Date().toISOString() };
  const tempFile = `${file}.tmp`;
  writeFileSync(tempFile, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tempFile, file);
  return next;
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

async function readJsonBody(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith(JSON_TYPE)) throw httpError(415, 'envie application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw httpError(413, 'corpo grande demais');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'JSON inválido');
  }
}

function send(res, status, body, type = JSON_TYPE) {
  res.writeHead(status, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': PAGE_CSP,
  });
  res.end(type === JSON_TYPE ? JSON.stringify(body) : body);
}

export function createApp({ dataFile = DEFAULT_DATA_FILE, indexFile = DEFAULT_INDEX_FILE } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const { port } = server.address();
      const allowedHosts = [`${HOST}:${port}`, `localhost:${port}`];
      if (!allowedHosts.includes(req.headers.host)) throw httpError(403, 'host não permitido');

      const isWrite = req.method !== 'GET';
      const { origin } = req.headers;
      if (isWrite && origin && !allowedHosts.some((host) => origin === `http://${host}`)) {
        throw httpError(403, 'origem não permitida');
      }

      const { pathname } = new URL(req.url, `http://${req.headers.host}`);

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        return send(res, 200, readFileSync(indexFile, 'utf8'), 'text/html');
      }
      if (pathname !== API_PATH) throw httpError(404, 'não encontrado');

      if (req.method === 'GET') return send(res, 200, loadStore(dataFile));

      if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        if (!STATUSES.includes(body?.status)) throw httpError(400, `status: use ${STATUSES.join(', ')}`);
        const next = setStatus(loadStore(dataFile), body.url, body.status);
        if (!next) throw httpError(404, 'vaga não encontrada');
        return send(res, 200, saveStore(dataFile, next));
      }

      if (req.method === 'DELETE') return send(res, 200, saveStore(dataFile, clearJobs(loadStore(dataFile))));

      throw httpError(405, 'método não permitido');
    } catch (error) {
      send(res, error.status ?? 500, { error: error.message });
    }
  });
  return server;
}

function serve() {
  const server = createApp();
  let port = Number(process.env.PORT) || DEFAULT_PORT;
  let attemptsLeft = PORT_ATTEMPTS;
  server.on('error', (error) => {
    attemptsLeft -= 1;
    if (error.code === 'EADDRINUSE' && attemptsLeft > 0) {
      port += 1;
      server.listen(port, HOST);
      return;
    }
    console.error(`Não foi possível iniciar o painel: ${error.message}`);
    process.exit(1);
  });
  server.on('listening', () => {
    console.log(`Painel de vagas em http://${HOST}:${server.address().port} (Ctrl+C encerra)`);
  });
  server.listen(port, HOST);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function runAdd(batchFile) {
  if (!batchFile) fail('Uso: node jobs.mjs add <arquivo.json>');
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resolve(batchFile), 'utf8'));
  } catch (error) {
    fail(`Não consegui ler ${batchFile}: ${error.message}`);
  }
  const incoming = Array.isArray(parsed) ? parsed : parsed?.jobs;
  if (!Array.isArray(incoming)) fail('O lote precisa ser uma lista de vagas.');

  const { store, added, duplicates, rejected } = mergeJobs(loadStore(), incoming);
  if (added) saveStore(DEFAULT_DATA_FILE, store);
  console.log(
    `${added} adicionadas, ${duplicates} repetidas, ${rejected.length} recusadas. Total no painel: ${store.jobs.length}.`,
  );
  for (const { index, error } of rejected) console.log(`  recusada #${index + 1}: ${error}`);
  if (rejected.length) process.exitCode = 1;
}

function runClear() {
  const before = loadStore();
  saveStore(DEFAULT_DATA_FILE, clearJobs(before));
  console.log(`${before.jobs.length} vagas removidas do painel. Elas não voltam nas próximas buscas.`);
}

const isMain = process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (isMain) {
  const [command, argument] = process.argv.slice(2);
  try {
    if (command === undefined) serve();
    else if (command === 'add') runAdd(argument);
    else if (command === 'clear') runClear();
    else fail('Comandos: node jobs.mjs | node jobs.mjs add <arquivo.json> | node jobs.mjs clear');
  } catch (error) {
    fail(error.message);
  }
}
