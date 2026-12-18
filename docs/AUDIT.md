# Accessibility and anti-slop audit

One pass over every screen against `DESIGN.md` (task T32, 18 December 2026): what was checked,
what was found and fixed, and what keeps it from coming back.

## How it was checked

- **Code.** Every component of every screen was read against `DESIGN.md`: the anti-slop rules,
  the component states, the type, spacing and radius rules, and the accessibility section.
- **Generated CSS.** `base.css` clears Tailwind's own scales (colors, spacing, radii, shadows,
  type), so a class outside the tokens does not fail the build: it silently produces no CSS. The
  production stylesheet was searched for every class in doubt. That is how most of the findings
  below were found.
- **Light and dark.** Every color comes from a token defined for both modes, so a screen built
  only from tokens behaves the same in both. The `dark:` overrides (dialog surface, skeletons on
  the dialog, the pinned Going bar) were checked one by one. Contrast was computed from the token
  values, because jsdom cannot measure it.
- **Automated.** `src/test/a11y.test.tsx` runs axe on each screen in its loaded state, walks the
  keyboard path, and scans `src/` for raw colors and off-scale spacing (see the end of this page).

Not done in this pass: a visual check in a real browser at 360px and 1280px. That is the one step
left for the owner (see "Owner check" at the end).

## Anti-slop rules × screens

Each cell gives the result in light mode / dark mode. "Fixed" points to a finding below. Screens:
**Month**, **Week**, **Day** (`/month`, `/week`, `/day`), **Dialog** (the event dialog), **Auth**
(sign in, confirm display name), **Profile**, **Admin** (organizations, users, events, event form
and their dialogs), and **Shell** (header, account menu, first-visit and offline notices, update
prompt, toast, footer), which appears on every screen.

| #   | Rule                                    | Month                  | Week                   | Day                 | Dialog              | Auth                | Profile            | Admin               | Shell               |
| --- | --------------------------------------- | ---------------------- | ---------------------- | ------------------- | ------------------- | ------------------- | ------------------ | ------------------- | ------------------- |
| 1   | No filler badges, gradients, emoji      | Pass / Pass            | Pass / Pass            | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 2   | No redundant labels                     | Pass / Pass            | Pass / Pass            | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 3   | Mono for code only, no random bold      | Fixed / Fixed (F4, F5) | Fixed / Fixed (F1, F4) | Fixed / Fixed (F4)  | Fixed / Fixed (F9)  | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 4   | One accent, primary action leads        | Pass / Pass            | Pass / Pass            | Pass / Pass         | Fixed / Fixed (F10) | Fixed / Fixed (F12) | Pass / Pass        | Fixed / Fixed (F12) | Fixed / Fixed (F12) |
| 5   | One icon set, stroke and size scale     | Pass / Pass            | Pass / Pass            | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 6   | Group with spacing, not boxes           | Fixed / Fixed (F6)     | Pass / Pass            | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 7   | Nested radius = outer − padding         | Pass / Pass            | Pass / Pass            | Pass / Pass         | Fixed / Fixed (F8)  | Pass / Pass         | Pass / Pass        | Pass / Pass         | Fixed / Fixed (F13) |
| 8   | Text contrast meets WCAG AA             | Pass / Pass            | Fixed / Fixed (F1)     | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 9   | Titles wrap cleanly (`balance`)         | Pass / Pass            | Pass / Pass            | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 10  | Tabular numerals                        | Pass / Pass            | Fixed / Fixed (F1)     | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 11  | Specific microcopy                      | Pass / Pass            | Pass / Pass            | Pass / Pass         | Pass / Pass         | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 12  | Loading, empty and error states         | Pass / Pass            | Fixed / Fixed (F3)     | Fixed / Fixed (F3)  | Pass / Pass         | Fixed / Fixed (F3)  | Fixed / Fixed (F3) | Fixed / Fixed (F3)  | Fixed / Fixed (F3)  |
| 13  | Animate only useful feedback            | Pass / Pass            | Pass / Pass            | Pass / Pass         | Fixed / Fixed (F11) | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |
| 14  | The calendar is the main screen's focus | Fixed / Fixed (F12)    | Fixed / Fixed (F12)    | Fixed / Fixed (F12) | n/a                 | n/a                 | n/a                | n/a                 | n/a                 |
| 15  | Align by eye                            | Pass / Pass            | Fixed / Fixed (F2)     | Pass / Pass         | Fixed / Fixed (F7)  | Pass / Pass         | Pass / Pass        | Pass / Pass         | Pass / Pass         |

Every "Fixed" applies to both modes: no finding was specific to one mode. Each was a failure in
light and in dark, and each fix holds in both.

## Findings

| Id  | Screen                                 | Found                                                                                                                                                                                                                                                                                                               | Fix                                                                                                                                                                                         |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Week                                   | Today's date used `text-white`, which the theme does not define, so it rendered in `--text` on the `--primary` circle: 2.0:1 in light, 1.7:1 in dark. It also had no `aria-current="date"`, no tabular numerals and weight 600, and the date sat outside its day heading.                                           | `text-on-primary` (8.6:1 / 9.3:1), `aria-current="date"` on the day heading, `tabular-nums`, weight 500. The heading now reads "Sun 15".                                                    |
| F2  | Week                                   | The view added its own 16px side padding inside `main`, so the day columns started 16px to the right of the title and the navigation row.                                                                                                                                                                           | Padding and the redundant width cap removed; columns line up with the title.                                                                                                                |
| F3  | Week, Day, Auth, Profile, Admin, Shell | Skeleton sizes outside the spacing scale (`w-32`, `w-40`, `w-48`, `w-64`, `w-16`, `w-20`, `w-28`, `h-5`, `h-16`, `h-32`) produce no CSS. Bars with no height were invisible (the agenda title bar, the profile and admin list rows, the description box, the account entry), and bars with no width ran full width. | Widths as fractions of the content, heights on the scale. The agenda skeleton now matches a loaded row's 80px; the admin event rows show title, label and date lines.                       |
| F4  | Month, Week, Day                       | The view switcher's `min-w-16` produced no CSS. The current view's label switched to weight 600, which is for titles and the primary button, and made the labels shift.                                                                                                                                             | `min-w-12` (48px, above the 44px minimum) and one weight (500) in both states. `aria-pressed` still carries the state.                                                                      |
| F5  | Month                                  | Today's number in the grid used weight 600.                                                                                                                                                                                                                                                                         | Weight 500; the filled circle and `aria-current="date"` mark today.                                                                                                                         |
| F6  | Month (narrow)                         | The selected day's list sat 40px under the grid (16 gap + 24 margin), a distance not on the scale.                                                                                                                                                                                                                  | 32px (16 + 16): the section distance.                                                                                                                                                       |
| F7  | Dialog                                 | The When, Place, Hosts and Category icons were nudged with `mt-[2px]`, a raw off-scale value.                                                                                                                                                                                                                       | Each icon sits in a 24px box, one body line tall, which centers the 20px icon on the first line.                                                                                            |
| F8  | Dialog                                 | The close button was a full circle 8px inside the dialog's 16px corner.                                                                                                                                                                                                                                             | Radius 16 − 8 = 8, written as `calc(var(--corner-dialog) - var(--space-2))`.                                                                                                                |
| F9  | Dialog                                 | "This event was cancelled" was weight 600: a bold sentence.                                                                                                                                                                                                                                                         | Weight 500 on the tinted line; the title's strike and the word "Cancelled" remain.                                                                                                          |
| F10 | Dialog (narrow)                        | `DESIGN.md` pins the Going button to the bottom of the mobile sheet. It scrolled with the content, so a tall flyer pushed the primary action below the fold.                                                                                                                                                        | The Going block is `sticky` at the bottom of the sheet below 768px, on the sheet's own surface color, until it scrolls into place. From 768px it stays in the flow. DOM order is unchanged. |
| F11 | Dialog                                 | The flyer faded in over 180ms: a fourth animation, where `DESIGN.md` allows three.                                                                                                                                                                                                                                  | The flyer appears as soon as it has loaded, without a transition.                                                                                                                           |
| F12 | All (first visit)                      | The first-visit notice's "Got it" was a primary button. On the calendar it was a blue fill above the grid; on sign-in and admin it made a second primary button on the screen.                                                                                                                                      | "Got it" is a secondary button.                                                                                                                                                             |
| F13 | Shell                                  | The toast's dismiss button (4px inside a 12px corner) and the account menu items (8px inside a 12px corner) used the 6px control radius.                                                                                                                                                                            | 12 − 4 = 8 and 12 − 8 = 4, written with the corner and space tokens.                                                                                                                        |

Fixed outside the fifteen rules:

- **Account menu.** `min-w-48` produced no CSS, so the menu was no wider than the Account button. It is
  now as wide as its longest item. Esc closed the menu, and focus was lost if it was on a menu item.
  Esc now returns focus to the Account button.
- **Admin checkboxes.** `size-5` produced no CSS, so the host and membership checkboxes fell back to
  the browser's size. They are 16px, the size of an inline icon.
- **Flyer preview in the event form.** `max-h-80` produced no CSS, so a tall flyer filled the form.
  It is now at most half the screen tall.
- **Organization dot.** The 6px dot was written as `h-[6px] w-[6px]` in three places. It is now the
  `--dot-size` token in `tokens.css`.

## Accessibility

- **axe** (axe-core through `vitest-axe`) reports no violations on: month (wide, with chips),
  month (narrow, with dots and the selected day), week, day, the event dialog (signed in, with the
  Going button ready), sign in, confirm display name, profile (with going, hosting and
  organizations), admin organizations, users, events, the event form, and the organization form
  dialog. The color-contrast rule is off in that test, because jsdom does no layout and loads no
  CSS. Contrast is covered by the token values instead (next point).
- **Contrast.** The pairs in `DESIGN.md` hold (checked in `tokens.test.ts`). Pairs on `--bg-subtle`
  that the table does not list, computed for this audit (light / dark): text 16.0 / 14.6, muted
  5.8 / 6.9, primary 7.8 / 8.5, danger 6.0 / 8.5. Input borders (`--line-strong`) are 3.7 / 4.3 on
  `--bg` and 3.4 / 3.9 on `--bg-subtle`, above the 3:1 needed for controls.
- **Keyboard.** The test walks the whole path: the app opens on today's cell (the grid's one tab
  stop, `aria-current="date"`), arrow keys move between days, Enter selects a day, Tab reaches its
  events, Enter opens one in a labelled modal dialog with focus inside, the Going button toggles
  (the new count is in a polite live region), Esc closes and returns focus to the event, and the
  view switcher moves `aria-pressed`. jsdom has no default key actions, so for Tab and for Enter
  on a link or button the test focuses or clicks the element the key would reach. Arrow keys and
  Esc are real key events.

## Keeping it this way

`src/test/a11y.test.tsx` fails on any of these in `src/` outside `tokens.css` (test files excluded):

- a hex color, or a color function (`rgb()`, `hsl()`, `oklch()` and the like);
- a Tailwind palette color (`text-white`, `bg-blue-500`, …), which the theme does not define;
- a spacing or size class off the 4/8/12/16/24/32/48 scale (`p-5`, `w-48`, `gap-10`, `h-px`), or an
  arbitrary value with a raw length (`mt-[2px]`). Fractions, container widths (`max-w-3xl`),
  viewport units, `var(--…)` and `env(…)` are allowed;
- a radius other than the four tokens, unless it is a nested radius built from `--corner-*`.

Because an off-scale class produces no CSS, these mistakes do not show up in the build. This test
is what catches them.

## Owner check

Open `npm run dev` in a browser with device emulation and look at month, week, day, an event (with
and without a flyer, and a cancelled one), sign in, profile and admin, at 360px and 1280px, in light
and dark (DevTools → Rendering → `prefers-color-scheme`). In particular, check:

- the week view's today circle;
- the Going bar pinned to the bottom of the event sheet at 360px, on a flyer event;
- the skeletons, by throttling the network.
