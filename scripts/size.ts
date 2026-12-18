import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { argv, exit } from 'node:process';
import { formatSizes, measureBuild, withinBudget } from './bundleSize.ts';

// `npm run size`: prints chunk sizes for the last build. Run `npm run build` first.
const dist = resolve(argv[2] ?? 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`No build found in ${dist}. Run npm run build first.`);
  exit(1);
}

const sizes = measureBuild(dist);
console.log(formatSizes(sizes));
if (!withinBudget(sizes)) exit(1);
