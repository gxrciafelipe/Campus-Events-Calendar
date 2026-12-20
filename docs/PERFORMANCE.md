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
page and the API, the deployed site is measured in the next section.

## Deployed site, T58

Lighthouse 13.9.1, mobile preset, signed out, `https://campus-events-calendar.pages.dev`, 19 December
2026, one run per page, **before** the fixes below. The event is a published one with a flyer.

| Page          | Performance | Accessibility | Best practices | SEO | LCP   | CLS   | FCP   | TBT   |
| ------------- | ----------- | ------------- | -------------- | --- | ----- | ----- | ----- | ----- |
| `/month/…`    | 100         | 100           | 100            | 82  | 0.9 s | 0     | 0.9 s | 70 ms |
| `/event/<id>` | 96          | 100           | 100            | 83  | 2.7 s | 0.029 | 0.9 s | 40 ms |
| `/about`      | 100         | 100           | 100            | 82  | 1.0 s | 0     | 1.0 s | 10 ms |

The month view is inside the budget on the real network (LCP 0.9 s, CLS 0). The event dialog missed
the 2.5 s LCP: its flyer was the largest paint and was `loading="lazy"`.

Failed audits and what was done:

| Audit                                            | Pages | Result                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LCP, LCP request discovery                       | event | **Fixed.** The flyer now loads eagerly with `fetchpriority="high"` (`Flyer.tsx`, test in `EventDialog.test.tsx`). It sits at the top of the dialog, so it is always in view. The request still starts after the route's data arrives, because the flyer path comes from the API; it cannot be in the HTML. |
| `robots.txt` invalid (32 errors)                 | all   | **Fixed.** The single-page fallback served `index.html` for `/robots.txt`. `public/robots.txt` now exists (`src/lib/seo.test.ts`).                                                                                                                                                                         |
| Meta description missing                         | all   | **Fixed.** `index.html` has one, filled from `APP_TAGLINE` in `src/lib/config.ts` at build time (`src/lib/seo.test.ts`).                                                                                                                                                                                   |
| Unused JavaScript (31–101 kB)                    | all   | **Not fixed.** Lighthouse counts the Supabase and router code the page does not run on first paint. It is the vendor chunks listed under Budget; trimming it means dropping a library (see the note on `realtime-js` above).                                                                               |
| Render-blocking request (150–170 ms)             | all   | **Not fixed.** The one stylesheet is the app's CSS. Inlining it would grow `index.html` for every visit and defeat caching; the page still scores 100.                                                                                                                                                     |
| Network dependency tree                          | all   | **Not fixed.** Informational: the chain is HTML, entry script, vendor chunks. The vendor chunks are preloaded already.                                                                                                                                                                                     |
| Image delivery (12 kB)                           | event | **Not fixed.** The flyer is already converted to WebP on upload; the remaining saving is a lower quality setting, a trade against legibility of small flyer text.                                                                                                                                          |
| `llms.txt`, agent-readable schema (`ard-schema`) | all   | **Not applicable.** Optional files for AI agents (the "agentic browsing" category, not part of the scored four). The site has no content it wants to publish that way.                                                                                                                                     |

**To do after this ships:** deploy, then run the three pages again and replace the SEO column and the
event LCP above with the new numbers. They were not re-measured, since the fixes are not deployed.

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
