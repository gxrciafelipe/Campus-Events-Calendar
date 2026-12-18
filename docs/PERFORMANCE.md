# Performance

The budget, how it is enforced, what was measured, and how to measure again.

## Budget

| What                                                      | Limit                       | Enforced by                  |
| --------------------------------------------------------- | --------------------------- | ---------------------------- |
| Entry chunk (the app's own first-load code), gzip         | 170 kB                      | `scripts/bundleSize.test.ts` |
| First load (entry chunk + vendor chunks it imports), gzip | 195 kB (regression ceiling) | `scripts/bundleSize.test.ts` |
| Largest Contentful Paint, Lighthouse mobile, `/month/…`   | 2.5 s                       | measured by hand, below      |
| Cumulative Layout Shift, Lighthouse mobile, `/month/…`    | 0.05                        | measured by hand, below      |

**The 170 kB budget is met by the entry chunk, not by the whole first load.** The first load is
189.3 kB gzip, and the libraries alone (React, React Router, Supabase, TanStack Query, date-fns)
are 172 kB of that, so a 170 kB limit on the total cannot hold without removing a library. The
195 kB ceiling is not a target: it is just above what was measured, so a library or an eager import
that lands in the first load fails the test. Lower it whenever the libraries shrink.

If the total must come down: `@supabase/realtime-js` and its `phoenix` dependency (about 15 kB gzip)
are bundled by `supabase-js` and never used here. Aliasing them to a stub brought the total to
172.5 kB when tried. That patches a dependency's internals, so it was not done; it is a decision
for the owner.

## Measured

Production build, 18 December 2026.

| Build size (gzip)       | Before T31                  | After T31                                                                                                      |
| ----------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| First load, total       | 243.1 kB (one 836 kB chunk) | 189.3 kB                                                                                                       |
| Entry chunk             | 243.1 kB                    | 13.9 kB                                                                                                        |
| Loaded only when needed | none                        | admin 11 kB, event form 8 kB, forms library 23 kB, event dialog 19 kB, profile 2 kB, sign-in and callback 3 kB |

Lighthouse 13.9, mobile preset (Moto G Power, simulated 4× CPU slowdown, 1.6 Mbps, 150 ms RTT),
`vite preview` of the production build against the local Supabase stack, signed out,
`/month/2026-12`. Three runs:

| Run | Performance | LCP    | CLS   | FCP   | TBT   |
| --- | ----------- | ------ | ----- | ----- | ----- |
| 1   | 100         | 0.76 s | 0.021 | 0.8 s | 30 ms |
| 2   | 100         | 0.76 s | 0.021 | 0.8 s | 60 ms |
| 3   | 100         | 0.76 s | 0.021 | 0.8 s | 60 ms |

Both are inside the budget. These are lab numbers from a local server with no network between the
page and the API, so repeat them against the deployed site before trusting the margin.

## What was done

- **Lazy routes.** Sign-in, the auth callback, profile, the admin area, the event form and the
  event dialog load on demand, each in its own chunk (`src/app/lazyRoutes.ts`). While a chunk
  loads, a skeleton shaped like the page stands in (`src/app/RouteSkeletons.tsx`); there is no
  spinner. The event dialog's code is fetched when the browser is idle after the first paint, so
  opening an event does not wait for a download.
- **Vendor chunks.** The libraries the calendar needs on first load are split out of the app code
  (`vite.config.ts`) so a deploy that only changes app code leaves them in the browser cache.
  Libraries only a lazy page uses (the forms library, the dialog primitives) are deliberately not
  grouped, or they would be fetched up front.
- **Tree shaking.** `package.json` declares `"sideEffects": ["*.css"]`, so a feature's `index.ts`
  re-exporting a heavy form does not pull that form into the first load.
- **Font.** Inter is self-hosted, Latin subset only (48 kB, was seven subsets), preloaded from
  `index.html` at build time. A metrics-matched fallback (`Inter Fallback`) keeps text from
  jumping when the real font swaps in.
- **Flyers.** Every `<img>` has `loading="lazy"` (except the preview of a file just picked),
  `decoding="async"`, and explicit `width` and `height`. The public view also reserves the aspect
  ratio, so a flyer arriving does not shift the page.

## Measuring again

```
npm run build
npm run size          # chunk sizes; exits 1 when over a limit
npm run preview       # then, in another terminal:
npx lighthouse http://localhost:4173/month/2026-12 --only-categories=performance --form-factor=mobile
```

`npm run test` also builds the app in a temporary folder and checks the same limits.
