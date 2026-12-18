// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ENTRY_CHUNK_BUDGET_BYTES,
  FIRST_LOAD_CEILING_BYTES,
  formatSizes,
  measureBuild,
  withinBudget,
} from './bundleSize.ts';
import type { BuildSizes } from './bundleSize.ts';

describe('measureBuild', () => {
  let dist = '';

  beforeAll(() => {
    dist = mkdtempSync(join(tmpdir(), 'size-fixture-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(
      join(dist, 'index.html'),
      '<script type="module" crossorigin src="/assets/entry.js"></script>' +
        '<link rel="modulepreload" crossorigin href="/assets/vendor.js">',
    );
    writeFileSync(
      join(dist, 'assets/entry.js'),
      'import{a}from"./shared.js";import"./side.js";const page=()=>import("./lazy.js");export{a,page}',
    );
    writeFileSync(join(dist, 'assets/vendor.js'), 'export const v=1;');
    writeFileSync(join(dist, 'assets/shared.js'), 'export const a=1;');
    writeFileSync(join(dist, 'assets/side.js'), 'console.log(1);');
    writeFileSync(join(dist, 'assets/lazy.js'), 'export default 1;');
  });

  afterAll(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  it('counts the entry script, its preloads and their static imports, but not dynamic imports', () => {
    const sizes = measureBuild(dist);

    expect(sizes.entryChunk.file).toBe('assets/entry.js');
    expect(sizes.firstLoad.map((chunk) => chunk.file).sort()).toEqual([
      'assets/entry.js',
      'assets/shared.js',
      'assets/side.js',
      'assets/vendor.js',
    ]);
    expect(sizes.chunks).toHaveLength(5);
  });

  it('lists every chunk and marks the first-load ones', () => {
    const table = formatSizes(measureBuild(dist));

    expect(table).toContain('* assets/entry.js');
    expect(table).toContain('  assets/lazy.js');
  });
});

describe('withinBudget', () => {
  const chunk = (gzipBytes: number) => ({ file: 'assets/x.js', bytes: gzipBytes, gzipBytes });
  const sizes = (entry: number, firstLoad: number): BuildSizes => ({
    chunks: [chunk(entry)],
    entryChunk: chunk(entry),
    firstLoad: [chunk(firstLoad)],
    firstLoadGzipBytes: firstLoad,
  });

  it.each([
    ['both under', ENTRY_CHUNK_BUDGET_BYTES, FIRST_LOAD_CEILING_BYTES, true],
    ['entry chunk over', ENTRY_CHUNK_BUDGET_BYTES + 1, 1, false],
    ['first load over', 1, FIRST_LOAD_CEILING_BYTES + 1, false],
  ])('%s', (_name, entry, firstLoad, expected) => {
    expect(withinBudget(sizes(entry, firstLoad))).toBe(expected);
  });
});

// This is the budget the task asks for: a production build, measured the way `npm run size` does.
describe('production build size', () => {
  let out = '';
  let sizes: BuildSizes;

  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), 'size-build-'));
    // Vitest sets NODE_ENV to "test", which would bundle React's development build.
    const nodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await build({
        mode: 'production',
        logLevel: 'silent',
        build: { outDir: out, emptyOutDir: true },
      });
    } finally {
      process.env.NODE_ENV = nodeEnv;
    }
    sizes = measureBuild(out);
  }, 120_000);

  afterAll(() => {
    rmSync(out, { recursive: true, force: true });
  });

  it('keeps the entry chunk within the budget', () => {
    expect(sizes.entryChunk.gzipBytes).toBeLessThanOrEqual(ENTRY_CHUNK_BUDGET_BYTES);
  });

  it('keeps the whole first load under its ceiling', () => {
    expect(sizes.firstLoadGzipBytes).toBeLessThanOrEqual(FIRST_LOAD_CEILING_BYTES);
  });

  it.each(['SignInPage', 'AuthCallbackPage', 'ProfilePage', 'AdminLayout', 'EventFormPage'])(
    'keeps %s out of the first load, in a chunk of its own',
    (page) => {
      const own = sizes.chunks.filter((chunk) => chunk.file.includes(`/${page}-`));
      expect(own).toHaveLength(1);
      expect(sizes.firstLoad.map((chunk) => chunk.file)).not.toContain(own[0]?.file);
    },
  );

  it('keeps the form validation library out of the first load', () => {
    const zod = sizes.chunks.filter((chunk) => chunk.file.includes('/schemas-'));
    expect(zod).toHaveLength(1);
    expect(sizes.firstLoad.map((chunk) => chunk.file)).not.toContain(zod[0]?.file);
  });
});
