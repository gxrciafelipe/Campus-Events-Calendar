/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const ROOT = process.cwd();
const tokensCss = readFileSync(resolve(ROOT, 'src/styles/tokens.css'), 'utf8');
const design = readFileSync(resolve(ROOT, 'DESIGN.md'), 'utf8');

function colors(block: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const [, name, value] of block.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) {
    if (name && value) result.set(name, value.toLowerCase());
  }
  return result;
}

const darkStart = tokensCss.indexOf('@media (prefers-color-scheme: dark)');
const light = colors(tokensCss.slice(0, darkStart));
// Dark mode overrides some tokens and inherits the rest.
const dark = new Map([...light, ...colors(tokensCss.slice(darkStart))]);

function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function ratio(foreground: string, background: string, palette: Map<string, string>): number {
  const a = luminance(palette.get(foreground) ?? '#000000');
  const b = luminance(palette.get(background) ?? '#000000');
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

interface Pair {
  foreground: string;
  background: string;
  documented: string;
  minimum: number;
}

/** Reads the "Color pairs in use" table in DESIGN.md. */
function documentedPairs(): Pair[] {
  const section = design.split('## Color pairs in use')[1]?.split('\n## ')[0] ?? '';
  const rows = section.split('\n').filter((line) => line.startsWith('|'));
  const header = (rows[0] ?? '').split('|').map((cell) => cell.trim().replaceAll('`', ''));
  const pairs: Pair[] = [];
  for (const row of rows.slice(2)) {
    const cells = row.split('|').map((cell) => cell.trim());
    const foreground = (cells[1] ?? '').replaceAll('`', '');
    for (let index = 2; index < header.length - 1; index += 1) {
      const documented = cells[index] ?? '';
      const background = header[index];
      if (!background || documented === '—') continue;
      const mark = foreground === '--accent-edge' || foreground === '--line-strong';
      pairs.push({ foreground, background, documented, minimum: mark ? 3 : 4.5 });
    }
  }
  return pairs;
}

const pairs = documentedPairs();

describe('DESIGN.md color pairs in use', () => {
  it('lists the pairs', () => {
    expect(pairs.length).toBeGreaterThan(40);
  });

  it.each(pairs.map((pair) => [`${pair.foreground} on ${pair.background}`, pair] as const))(
    '%s: the documented ratios match tokens.css and meet the minimum, in light and dark',
    (_name, pair) => {
      const lightRatio = ratio(pair.foreground, pair.background, light);
      const darkRatio = ratio(pair.foreground, pair.background, dark);
      expect(pair.documented).toBe(`${lightRatio.toFixed(1)} / ${darkRatio.toFixed(1)}`);
      expect(lightRatio).toBeGreaterThanOrEqual(pair.minimum);
      expect(darkRatio).toBeGreaterThanOrEqual(pair.minimum);
    },
  );
});

describe('source: every text color on a background is a documented pair', () => {
  const SRC = resolve(ROOT, 'src');

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  const known = new Set(pairs.map((pair) => `${pair.foreground} on ${pair.background}`));
  // `text-text-muted` and the like: the class suffix is the token name without its dashes prefix.
  const TEXT =
    /(?<![\w-])(?:[\w[\]()=-]+:)*text-(text-muted|text|primary|danger|on-primary|on-brand|on-accent|label-[a-z]+)(?![\w-])/g;
  const BACKGROUND =
    /(?<![\w-])(?:[\w[\]()=-]+:)*bg-(bg-subtle|bg|tint|primary|brand|accent)(?:\/\d+)?(?![\w-])/g;

  it('uses no text color on a background that DESIGN.md does not list', () => {
    const unlisted: string[] = [];
    for (const path of sourceFiles(SRC)) {
      const lines = readFileSync(path, 'utf8').split('\n');
      lines.forEach((text, index) => {
        // The two branches of a ternary never apply together, so each is checked on its own.
        const branches = text.includes(' ? ') ? text.split(' : ') : [text];
        for (const line of branches) {
          const backgrounds = [...line.matchAll(BACKGROUND)].map((match) => `--${match[1]}`);
          for (const [, name] of line.matchAll(TEXT)) {
            for (const background of backgrounds) {
              const pair = `--${name} on ${background}`;
              if (!known.has(pair)) {
                unlisted.push(`${relative(SRC, path).split(sep).join('/')}:${index + 1}: ${pair}`);
              }
            }
          }
        }
      });
    }
    expect(unlisted).toEqual([]);
  });
});
