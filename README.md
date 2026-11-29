# ADHD Home Reset Planner

A calm, premium, browser-based home management planner that breaks cleaning and organizing into small, doable steps. It's built with static HTML, CSS and vanilla JavaScript: no build step, no server, no accounts, and no network requests. All data stays in the user's browser.

> This is an organization tool. It is not a medical product and does not diagnose or treat ADHD.

**Version 1.1 · data schema v4 · all 14 modules plus Low-Energy Mode complete**

---

## Features

| Module | What it does |
|---|---|
| **Dashboard** | Personal greeting, today's summary, six live stat cards, today's tasks (complete them in place), room progress, active goals, quick actions, weekly chart, task summary chart, and a first-run setup guide. |
| **My Home** | Add, edit and delete rooms (10 types plus custom), categories, priorities, descriptions and icons. Each room has its own page with an overview, repeating tasks, custom tasks, auto-saving notes, cleaning history and progress. Deleting a room asks first and lets you keep its tasks as unassigned. |
| **Daily Reset** | Morning, afternoon and evening checklist (12 defaults, customizable and reorderable). Each day gets its own record with completion times; past days are read-only. Includes a streak (a day counts at 50%+). |
| **Cleaning Planner** | Day, week and month calendar with projected repeats, adding tasks from any date, drag-and-drop or dialog rescheduling, and a "spread overdue tasks" helper. |
| **Room-by-Room** | Default deep-clean checklists for 10 room types plus custom items. Finished sessions are saved to history (with Undo) and update "last cleaned". |
| **Decluttering Challenge** | The 30-day plan with instructions. Start, pause, resume, skip, reschedule, restart, end, or create a custom challenge. Weekly progress and a calendar of days. History is never erased. |
| **Low-Energy Mode** | Pick your energy level and get a 5, 10 or 15-minute reset. Includes suggestions from your own tasks, a pause-safe timer that stays accurate in background tabs, a time's-up chime, and session history with time tracked. |
| **Weekly Reset** | 7-step review saved separately for each week. Priorities and goals, notes, real weekly numbers, moving tasks to another day or room, and next week's workload. |
| **Monthly Planner** | Month calendar, deep-cleaning tasks, seasonal ideas, decluttering and shopping lists, notes and monthly stats. |
| **Cleaning Routines** | 6 ready-made routines plus a builder (reorder steps, assign rooms, set durations, duplicate) and a step-by-step run mode with completion tracking. |
| **Task Manager** | Add, edit, delete, duplicate, complete, undo, search, sort and filter (all, today, upcoming, overdue, completed, by room, by priority), plus completing or deleting several tasks at once. Repeating tasks: daily through yearly, plus custom intervals. |
| **Shopping & Supplies** | Categories, quantities, estimated price each, actual price paid, quick add, filters and search. Estimated cost, actual spending, estimate vs. actual, and a 6-month overview, all in the user's currency. |
| **Progress & Statistics** | Completion rates for today, the week and the month; rooms, decluttering, routines and time tracked; 4 Chart.js charts plus a 30-day daily reset strip; a 7/30/90-day range selector; honest empty states. |
| **My Goals** | Goals with category, start and target dates, and status. Progress is either manual or tracked automatically from real activity (daily resets, tasks, room sessions, the challenge, home progress). Five example goals to start from. |
| **Settings** | Name, home name, theme (light/dark), date and time format, week start, currency, cleaning rhythm. Export and import backups, reset individual sections, clear all data, run setup again. |

### Design (v1.1)

- **Original illustrations.** Inline SVG art drawn for this app (no image files, no licensing questions): the setup screen, every empty state, "all caught up" states, and a dashboard window scene that changes with the time of day (morning, afternoon, evening).
- **Room colours.** Each room type has its own soft tint (kitchen peach, bedroom lavender, bathroom blue, and so on) on its icon and card, in both light and dark mode.
- **Celebrations.** A small confetti burst when you tick off a task, and a bigger one for a finished daily reset, room session, routine, challenge or goal, plus a "pop" on checkboxes. All motion is turned off for people who've asked their device to reduce motion.
- **Four colour themes.** Sage (default), Sand, Ocean and Lavender, each in light and dark mode (Settings → Colour theme). Every combination was audited for WCAG AA contrast.
- **Finishing touches.** Card depth and hover lift, an active-page indicator in the sidebar, a soft background wash, refined headings and tabular figures.

Also included: an 8-step first-run setup, global search (tasks, rooms, routines, shopping, goals, pages), an in-app reminder panel, a save indicator (Saving… / Saved / Unable to save), keyboard shortcuts (`/` search, `n` new task, `Esc` close), and a header timer badge that shows from any page.

---

## Run it

> **Opening it on your computer:** extract the zip first, then open `index.html` inside the extracted folder. Double-clicking `index.html` *inside* the zip opens it without its `css` and `js` folders; the app now detects this and shows instructions. Or open **`ADHD-Home-Reset-Planner-standalone.html`**, a single file with everything built in that works from anywhere (handy for emailing or opening on a phone). It's generated from the same source; data saved by either one stays in the browser.


- **Open directly:** double-click `index.html`. It works from `file://` because it uses classic scripts (no ES modules), the fonts are embedded, and all libraries are stored in the project.
- **Local server (optional):** run `python3 -m http.server` in this folder, then open http://localhost:8000.
- **For everyday use, host it** (see GitHub Pages below). Browsers keep data for local `file://` pages less reliably than for websites: Firefox scopes it per file path, and Safari may not keep it at all. The app shows a notice in Settings when it's opened as a file.

## Deploy to GitHub Pages

1. Create a new GitHub repository and upload the *contents* of this folder, with `index.html` at the repository root.
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Source: Deploy from a branch**. Select branch `main` and folder `/ (root)`, then click **Save**.
4. After about a minute the planner is live at `https://<username>.github.io/<repository>/`.

All paths are relative and routing uses the URL hash (`#/tasks`), so no 404 page, rewrites or build settings are needed. To update the site, commit new files; Pages redeploys automatically.

---

## Project structure

```
index.html
css/
  fonts.css            Inter + Plus Jakarta Sans, embedded as data URIs (OFL)
  styles.css           design tokens (light + dark), base, app layout
  components.css       buttons, cards, forms, dialogs, toasts, calendar, timer…
  responsive.css       tablet + mobile layouts (bottom nav, bottom-sheet dialogs)
js/
  utilities.js         escaping, IDs, date math, formatting, currency, icons
  storage.js           localStorage adapter (quota + corruption handling)
  database.js          schema v4, validation, migrations, atomic updates, autosave
  art.js               original inline SVG illustrations (theme-aware)
  ui.js                dialog, confirm, toast, menu, progress, empty states, confetti
  router.js            hash router + navigation
  tasks.js             task model, recurrence engine, calendar occurrences, Task Manager
  rooms.js             My Home + room page
  daily-reset.js       Daily Reset
  room-cleaning.js     Room-by-Room
  cleaning-planner.js  calendar views + shared month grid
  weekly-reset.js      Weekly Reset
  monthly-planner.js   Monthly Planner
  decluttering.js      Decluttering Challenge
  low-energy.js        Low-Energy Mode + timer
  routines.js          routine builder + run mode
  shopping.js          Shopping & Supplies
  goals.js             My Goals
  analytics.js         Progress & Statistics
  dashboard.js         Dashboard
  settings.js          Settings, backup/restore
  onboarding.js        first-run setup
  app.js               startup, header, sidebar, search, reminders
assets/
  vendor/chart.umd.min.js   Chart.js 4.6 (MIT)
  vendor/lucide-icons.js    subset of Lucide icons (ISC), about 20 KB
  icons/favicon.svg
  fonts/                    source font files (the embedded copies are in fonts.css)
tools/build-icons.js        optional developer tool: regenerates the icon subset
```

Files beyond the suggested list (`ui.js`, `onboarding.js`, `room-cleaning.js`, `low-energy.js`, `fonts.css`, `tools/`) exist so that every module shares one component layer and so that `file://` works. **Node.js is not needed to run the app.** `tools/build-icons.js` is only needed if you add new icons.

---

## Technical decisions

- **One data layer.** Every change goes through `HRP.db.update(fn)`. It changes a copy, swaps it in atomically, re-renders the views and schedules a save. Modules never write to storage directly. Changes made in another tab are picked up instead of being overwritten.
- **Versioned, validated schema (v4).** `db.normalize()` cleans *all* incoming data, whether loaded from storage or imported. Bad records are dropped, broken references are repaired (a task pointing to a deleted room becomes unassigned), and backups from newer versions are rejected. Backups from v1, v2 and v3 migrate automatically. An import replaces data only after it has passed validation and you've confirmed.
- **Saving.** Data is saved shortly after every change and again immediately when the tab is hidden or closed. The previous good copy is kept for recovery. If storage is full, the app drops that backup copy and retries before reporting an error (with an "Export" button).
- **Task definitions, occurrences and history.** A task record is the definition, and it holds its current occurrence in `dueDate`. Completing a task writes an entry to `history` and moves a repeating task to its next date. No new rows are created, so duplicate repeating tasks are impossible, and Undo restores the previous date. The calendar shows future repeats for display only and shows completed work from history.
- **Recurrence.** The next date is always in the future, even after finishing late. Monthly, quarterly and yearly tasks remember their day of the month (Jan 31 → Feb 28 → Mar 31; Feb 29 → Feb 28 in non-leap years).
- **Daily records.** Each day is its own record, and task titles are stored with it, so editing the checklist never changes past days. A new day needs no reset step; it simply has no record yet.
- **Timer.** The running session stores its accumulated time and a start timestamp. Elapsed = accumulated + (now − start), so it stays correct in throttled background tabs, after the computer sleeps, and across refreshes. Pausing adds the running stretch to the accumulated time, so paused time is never counted.
- **Challenges.** One challenge can be in progress at a time. Pausing then resuming moves every remaining day by the length of the pause, and rescheduling a day keeps the later days in order. Restarting or ending keeps the old challenge as history.
- **Money.** The estimated price is per item; the actual price is the total paid. Spending totals use only real prices; items bought without a price are counted separately rather than guessed. Amounts are formatted with `Intl.NumberFormat` in the currency chosen in Settings.
- **Statistics honesty.** Completion rate = completed ÷ (completed + still-open tasks that were due). When nothing was due, the app shows "Not enough data" instead of 0%. Nothing is random or hard-coded.
- **Security and privacy.** All user text is escaped before it's rendered (tested with HTML-injection input). There are no network requests and no analytics: fonts, icons and charts are all local.
- **Accessibility.** Semantic landmarks, a skip link, visible focus, labelled controls, focus-trapped dialogs, keyboard-navigable menus, an ARIA combobox for search, live regions for status messages, reduced-motion support, and touch targets of about 40 px or more. Colours were adjusted to pass WCAG AA (see below).
- **Design tokens.** The palette from the brief is used throughout, with three small accessibility adjustments: secondary text `#777F78` → `#5E665F` and success `#628A69` → `#557D5C` (both to reach 4.5:1 for small text), plus darker text-only variants for success, danger and warning badges. Chart and decorative colours are unchanged.

---

## Testing summary

Automated end-to-end suites ran in headless Chrome, plus manual screenshot review on desktop, tablet and mobile in both themes.

| Suite | Checks | Result |
|---|---|---|
| Phase 1: foundation, rooms, tasks, recurrence edge cases, settings, import/export, XSS | 52 | ✅ all pass |
| Phase 2: daily reset with a faked clock (new day, past days read-only), streaks, calendar, drag-and-drop, Room-by-Room, weekly, monthly | 45 | ✅ all pass |
| Phase 3: challenge (pause and resume with a faked clock, restart history), timer (pause accounting, background tab, 2-minute freeze plus refresh, time's-up alert), routines | 45 | ✅ all pass |
| Phase 4: shopping totals and currency, goals with auto-tracking, analytics matching computed data and updating live, search, reminders, no placeholders left | 37 | ✅ all pass |
| **Total** | **179** | **✅ 179 / 179, clean console** (re-run after the v1.1 design update) |

- **Responsive:** no horizontal overflow on any page at 360, 375, 390, 430, 768, 1024 and 1440 px.
- **Colour themes (v1.1):** axe-core WCAG AA checks on 88 combinations (4 themes × light/dark × 11 screens): no violations.
- **Accessibility:** axe-core (WCAG 2.0/2.1 A + AA + best-practice) ran on all 20 page states in light and dark themes, plus the task dialog, reminders, a running timer, a running routine, the setup screen and mobile layouts. The first audit found 9 rule violations; all were fixed. The only remaining finding is a toast caught halfway through its fade-out animation, which is temporary.
- **`file://`:** every page loads from the file with a clean console and the fonts loaded.
- **Storage note:** over HTTP, every full run passed with no data loss, and 40 reload cycles from `file://` lost nothing. A few long automated sessions run from `file://` in a throwaway (incognito-style) test browser lost *all* of that origin's localStorage, including test keys the app never touches. This points to the browser rather than the app, but it's why hosting is recommended.

### Manual checks before selling

These can't be fully automated here and are worth a quick pass on real devices:

- Safari on iOS and macOS, and Firefox: storage, dates, and the date-picker look.
- A real background tab during a timer session (laptop lid closed, then reopened).
- A screen reader walkthrough (VoiceOver or NVDA) of setup, the Task Manager and the timer.
- Deployment to your own GitHub Pages URL.

---

## Known limitations

- **Local storage only.** Data lives in one browser on one device (about 5 MB) and does **not** sync across browsers or devices. Use Export and Import to move it. Clearing browser data or using private browsing deletes or blocks it; the app warns when storage is unavailable.
- **No push notifications or emails.** Reminders and time's-up alerts appear only while the planner is open. The chime may be blocked until you've clicked on the page.
- **Touch rescheduling.** Dragging tasks between days needs a mouse; on touch screens use the Reschedule dialog or the quick buttons.
- **Repeating tasks** are edited as a series; individual future dates can't be changed one at a time.
- **Seasonal ideas** follow calendar months and are written to work in any climate; they don't adapt to your hemisphere or location.
- **Interface language** is English only. Dates, times, week start and currency are configurable.
- **No accounts or cloud features** in this version, by design.

## Licenses

App code: yours to sell. Bundled third-party assets: Chart.js (MIT), Lucide icons (ISC), Inter and Plus Jakarta Sans (SIL Open Font License 1.1). Keep their notices when you distribute the app.
