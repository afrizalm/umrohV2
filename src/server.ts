/* Aplikasi Umroh Pasangan — port TypeScript dari versi SPACE
 * Backend Node.js tanpa dependensi runtime eksternal (hanya modul bawaan
 * Node: http, fs, path, crypto, dan node:sqlite).
 * Satu state bersama untuk satu pasangan, disimpan di SQLite
 * (file data/umroh.db). Tanpa login — siapa pun yang bisa membuka URL
 * aplikasi bisa melihat/mengubah data pasangan. Pasang reverse proxy +
 * autentikasi dasar bila ingin membatasinya (lihat README).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT: number = parseInt(process.env.PORT ?? '3000', 10);
const HOST: string = process.env.HOST ?? '0.0.0.0';
const DATA_DIR: string = process.env.DATA_DIR ?? path.join(__dirname, '..', 'data');
const PUBLIC_DIR: string = path.join(__dirname, 'public');
const MAX_BODY: number = 256 * 1024; // 256 KB

/* ---------- Tipe state ---------- */
export interface Names {
  suami: string;
  istri: string;
}

export type BoolMap = Record<string, boolean>;

export interface Counters {
  tawaf: number;
  sai: number;
  tasbih: number;
}

export interface JournalEntry {
  id: string;
  date: string;
  text: string;
}

export interface AppState {
  version: number;
  updated_at: string | null;
  names: Names;
  progress: { suami: BoolMap; istri: BoolMap };
  counters: Counters;
  checklist: BoolMap;
  journal: JournalEntry[];
  trHistory: string[];
  theme: 'light' | 'dark';
}

const DEFAULT_STATE: AppState = {
  version: 0,
  updated_at: null,
  names: { suami: '', istri: '' },
  progress: { suami: {}, istri: {} },
  counters: { tawaf: 0, sai: 0, tasbih: 0 },
  checklist: {},
  journal: [],
  trHistory: [],
  theme: 'light',
};

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'umroh.db'));
db.exec(`CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`);

function getState(): AppState {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get('state') as
    | { value: string }
    | undefined;
  if (!row) return clone(DEFAULT_STATE);
  try {
    const parsed = JSON.parse(row.value) as Partial<AppState>;
    // Lengkapi field yang mungkin hilang dari state lama.
    return {
      ...clone(DEFAULT_STATE),
      ...parsed,
      names: { ...DEFAULT_STATE.names, ...(parsed.names ?? {}) },
      progress: {
        suami: {},
        istri: {},
        ...(parsed.progress ?? {}),
      },
      counters: { ...DEFAULT_STATE.counters, ...(parsed.counters ?? {}) },
      checklist: parsed.checklist ?? {},
      journal: Array.isArray(parsed.journal) ? parsed.journal : [],
      trHistory: Array.isArray(parsed.trHistory) ? parsed.trHistory : [],
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
    };
  } catch {
    return clone(DEFAULT_STATE);
  }
}

function saveState(state: AppState): AppState {
  state.version = (state.version || 0) + 1;
  state.updated_at = new Date().toISOString();
  db.prepare(
    'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run('state', JSON.stringify(state));
  return state;
}

/* ---------- Validasi ---------- */
function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function isBoolMap(x: unknown): x is BoolMap {
  return isPlainObject(x) && Object.values(x).every((v) => typeof v === 'boolean');
}

function validateState(input: unknown): AppState | string {
  if (!isPlainObject(input)) return 'state harus berupa objek JSON';
  const out: AppState = clone(DEFAULT_STATE);
  if (input.names !== undefined) {
    if (!isPlainObject(input.names)) return 'names harus berupa objek';
    for (const k of ['suami', 'istri'] as const) {
      if (input.names[k] !== undefined) {
        if (typeof input.names[k] !== 'string' || (input.names[k] as string).length > 100) {
          return 'nama harus string maks 100 karakter';
        }
        out.names[k] = input.names[k] as string;
      }
    }
  }
  if (input.progress !== undefined) {
    if (!isPlainObject(input.progress)) return 'progress harus berupa objek';
    for (const who of ['suami', 'istri'] as const) {
      if (input.progress[who] !== undefined) {
        if (!isBoolMap(input.progress[who])) return 'progress harus berisi true/false per tahapan';
        out.progress[who] = input.progress[who] as BoolMap;
      }
    }
  }
  if (input.counters !== undefined) {
    if (!isPlainObject(input.counters)) return 'counters harus berupa objek';
    for (const k of ['tawaf', 'sai', 'tasbih'] as const) {
      if (input.counters[k] !== undefined) {
        const n = input.counters[k];
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 99999) {
          return 'counters harus bilangan bulat 0..99999';
        }
        out.counters[k] = n;
      }
    }
  }
  if (input.checklist !== undefined) {
    if (!isBoolMap(input.checklist)) return 'checklist harus berisi true/false';
    out.checklist = input.checklist;
  }
  if (input.theme !== undefined) {
    if (input.theme !== 'light' && input.theme !== 'dark') return 'theme harus light atau dark';
    out.theme = input.theme;
  }
  if (input.journal !== undefined) {
    if (!Array.isArray(input.journal) || input.journal.length > 500) {
      return 'journal harus array maks 500 entri';
    }
    for (const j of input.journal as unknown[]) {
      if (
        !isPlainObject(j) ||
        typeof j.text !== 'string' ||
        j.text.length === 0 ||
        j.text.length > 2000
      ) {
        return 'setiap entri jurnal harus berisi text 1..2000 karakter';
      }
      if (j.id !== undefined && typeof j.id !== 'string') return 'id jurnal harus string';
    }
    out.journal = (input.journal as Array<Record<string, unknown>>).map((j) => ({
      id: typeof j.id === 'string' ? j.id : crypto.randomUUID(),
      date: typeof j.date === 'string' ? j.date : new Date().toISOString(),
      text: j.text as string,
    }));
  }
  if (input.trHistory !== undefined) {
    if (!Array.isArray(input.trHistory) || input.trHistory.length > 10) {
      return 'trHistory harus array maks 10';
    }
    if (
      !(input.trHistory as unknown[]).every(
        (s) => typeof s === 'string' && (s as string).length <= 500,
      )
    ) {
      return 'trHistory harus berisi string maks 500 karakter';
    }
    out.trHistory = input.trHistory as string[];
  }
  // Pertahankan versi server saat ini; saveState() yang menaikkannya.
  out.version = getState().version;
  return out;
}

/* ---------- HTTP helpers ---------- */
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res: http.ServerResponse, status: number, obj: unknown): void {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        tooBig = true;
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) reject(new Error('body terlalu besar'));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function readJsonBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<unknown> {
  try {
    const raw = await readBody(req);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    sendJson(res, 400, {
      ok: false,
      error: msg === 'body terlalu besar' ? 'body terlalu besar (maks 256 KB)' : 'JSON tidak valid',
    });
    return undefined;
  }
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, urlPath: string): void {
  const rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  // Tolak path traversal: hasil resolve harus tetap di dalam PUBLIC_DIR.
  const filePath = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    sendJson(res, 403, { ok: false, error: 'jalur tidak diizinkan' });
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { ok: false, error: 'tidak ditemukan' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers: Record<string, string | number> = {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Content-Length': data.length,
    };
    if (rel === '/sw.js') headers['Cache-Control'] = 'no-cache'; // service worker jangan di-cache agresif
    if (rel === '/manifest.json') headers['Content-Type'] = 'application/manifest+json';
    res.writeHead(200, headers);
    res.end(data);
  });
}

/* ---------- Server ---------- */
const server = http.createServer((req, res) => {
  void (async () => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const p = url.pathname;

      if (req.method === 'GET' && p === '/api/health') {
        const s = getState();
        return sendJson(res, 200, { ok: true, version: s.version, updated_at: s.updated_at });
      }
      if (req.method === 'GET' && p === '/api/state') {
        return sendJson(res, 200, getState());
      }
      if (req.method === 'PUT' && p === '/api/state') {
        const body = await readJsonBody(req, res);
        if (body === undefined) return;
        if (body === null) return sendJson(res, 400, { ok: false, error: 'body JSON wajib diisi' });
        const valid = validateState(body);
        if (typeof valid === 'string') return sendJson(res, 400, { ok: false, error: valid });
        return sendJson(res, 200, saveState(valid));
      }
      if (req.method === 'POST' && p === '/api/journal') {
        const body = await readJsonBody(req, res);
        if (body === undefined) return;
        if (
          !isPlainObject(body) ||
          typeof body.text !== 'string' ||
          body.text.trim().length === 0 ||
          body.text.length > 2000
        ) {
          return sendJson(res, 400, { ok: false, error: 'text jurnal wajib 1..2000 karakter' });
        }
        const state = getState();
        const entry: JournalEntry = {
          id: crypto.randomUUID(),
          date: new Date().toLocaleString('id-ID'),
          text: (body.text as string).trim(),
        };
        state.journal.unshift(entry);
        state.journal = state.journal.slice(0, 500);
        const saved = saveState(state);
        return sendJson(res, 201, { ok: true, entry, state: saved });
      }
      if (req.method === 'DELETE' && p.startsWith('/api/journal/')) {
        const id = decodeURIComponent(p.slice('/api/journal/'.length));
        if (!id || id.includes('/')) {
          return sendJson(res, 400, { ok: false, error: 'id tidak valid' });
        }
        const state = getState();
        const before = state.journal.length;
        state.journal = state.journal.filter((j) => j.id !== id);
        if (state.journal.length === before) {
          return sendJson(res, 404, { ok: false, error: 'entri jurnal tidak ditemukan' });
        }
        return sendJson(res, 200, saveState(state));
      }
      if (p.startsWith('/api/')) {
        return sendJson(res, 404, { ok: false, error: 'endpoint API tidak dikenal' });
      }
      if (req.method !== 'GET') {
        return sendJson(res, 405, { ok: false, error: 'metode tidak diizinkan' });
      }
      return serveStatic(req, res, p);
    } catch (e) {
      console.error('error:', e instanceof Error ? e.message : e);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'kesalahan server' });
    }
  })();
});

server.listen(PORT, HOST, () => {
  console.log(`Aplikasi Umroh Pasangan (TypeScript) berjalan di http://${HOST}:${PORT}`);
  console.log(`Database SQLite: ${path.join(DATA_DIR, 'umroh.db')}`);
});
