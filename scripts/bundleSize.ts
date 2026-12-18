import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

// Plain module with no DOM access: `size.ts` and the size test both read a finished build with it.

/** The most the entry chunk (the app's own first-load code) may weigh, gzipped. The budget. */
export const ENTRY_CHUNK_BUDGET_BYTES = 170 * 1000;

/**
 * The most the whole first load may weigh: the entry chunk plus the vendor chunks it imports
 * (React, the router, Supabase, TanStack Query). The libraries alone are about 172 kB, so this
 * cannot be held to the budget above. It is a ceiling just over what was measured, to catch a
 * library or a stray import landing in the first load. Lower it when the libraries shrink.
 */
export const FIRST_LOAD_CEILING_BYTES = 195 * 1000;

export interface ChunkSize {
  /** Path inside the build folder, e.g. `assets/index-abc.js`. */
  file: string;
  bytes: number;
  gzipBytes: number;
}

export interface BuildSizes {
  /** Every JavaScript chunk, largest first. */
  chunks: ChunkSize[];
  /** The chunk the page's own script tag points at. */
  entryChunk: ChunkSize;
  /** The chunks the page loads before anything else: the entry script and its static imports. */
  firstLoad: ChunkSize[];
  firstLoadGzipBytes: number;
}

const STATIC_IMPORT = /\bfrom\s*["'](\.\/[^"']+\.js)["']|\bimport\s*["'](\.\/[^"']+\.js)["']/g;
const HTML_SCRIPT = /<script[^>]*\ssrc="\/?([^"]+\.js)"/;
const HTML_PRELOAD = /<link[^>]*rel="modulepreload"[^>]*\shref="\/?([^"]+\.js)"/g;

function sizeOf(distDir: string, file: string): ChunkSize {
  const source = readFileSync(join(distDir, file));
  return { file, bytes: source.length, gzipBytes: gzipSync(source).length };
}

/** Files named by `static` imports only: a dynamic `import()` is a lazy chunk and does not count. */
function staticImports(distDir: string, file: string): string[] {
  const source = readFileSync(join(distDir, file), 'utf8');
  const folder = file.slice(0, file.lastIndexOf('/') + 1);
  return [...source.matchAll(STATIC_IMPORT)].flatMap((match) => {
    const target = match[1] ?? match[2];
    return target === undefined ? [] : [`${folder}${target.slice(2)}`];
  });
}

/** Reads a finished `vite build` and sizes its JavaScript. */
export function measureBuild(distDir: string): BuildSizes {
  const html = readFileSync(join(distDir, 'index.html'), 'utf8');
  const entryFile = html.match(HTML_SCRIPT)?.[1];
  if (entryFile === undefined) throw new Error('index.html names no entry script');
  const queue = [
    entryFile,
    ...[...html.matchAll(HTML_PRELOAD)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])),
  ];

  const seen = new Set<string>();
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...staticImports(distDir, file));
  }

  const chunks = readdirSync(join(distDir, 'assets'))
    .filter((name) => name.endsWith('.js'))
    .map((name) => sizeOf(distDir, `assets/${name}`))
    .sort((a, b) => b.gzipBytes - a.gzipBytes);
  const entryChunk = chunks.find((chunk) => chunk.file === entryFile);
  if (entryChunk === undefined) throw new Error(`Entry script ${entryFile} is not in the build`);
  const firstLoad = chunks.filter((chunk) => seen.has(chunk.file));
  return {
    chunks,
    entryChunk,
    firstLoad,
    firstLoadGzipBytes: firstLoad.reduce((total, chunk) => total + chunk.gzipBytes, 0),
  };
}

function kb(bytes: number): string {
  return `${(bytes / 1000).toFixed(1)} kB`;
}

/** True when the build is within both limits. */
export function withinBudget(sizes: BuildSizes): boolean {
  return (
    sizes.entryChunk.gzipBytes <= ENTRY_CHUNK_BUDGET_BYTES &&
    sizes.firstLoadGzipBytes <= FIRST_LOAD_CEILING_BYTES
  );
}

/** A table of every chunk, with the first-load ones marked, then the two limits. */
export function formatSizes(sizes: BuildSizes): string {
  const firstLoadFiles = new Set(sizes.firstLoad.map((chunk) => chunk.file));
  const width = Math.max(...sizes.chunks.map((chunk) => chunk.file.length));
  const rows = sizes.chunks.map(
    (chunk) =>
      `${firstLoadFiles.has(chunk.file) ? '*' : ' '} ${chunk.file.padEnd(width)}  ${kb(chunk.bytes).padStart(10)}  ${kb(chunk.gzipBytes).padStart(9)} gzip`,
  );
  const verdict = (bytes: number, limit: number) => (bytes <= limit ? 'within' : 'OVER');
  return [
    ...rows,
    '',
    '* loaded on first visit (the entry script and its static imports)',
    `Entry chunk:      ${kb(sizes.entryChunk.gzipBytes)} gzip, ${verdict(sizes.entryChunk.gzipBytes, ENTRY_CHUNK_BUDGET_BYTES)} the ${kb(ENTRY_CHUNK_BUDGET_BYTES)} budget`,
    `First-load total: ${kb(sizes.firstLoadGzipBytes)} gzip, ${verdict(sizes.firstLoadGzipBytes, FIRST_LOAD_CEILING_BYTES)} the ${kb(FIRST_LOAD_CEILING_BYTES)} ceiling`,
  ].join('\n');
}
