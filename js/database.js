/* ==========================================================================
   database.js — the single source of truth.
   • Versioned schema + validation/normalisation (used for load AND import)
   • Atomic updates: every change goes through db.update(), which works on a
     copy, swaps it in, notifies subscribers and schedules an autosave.
   • Save status reporting (Saving… / Saved / Unable to save)
   • Cross-tab safety: picks up changes written by another open tab.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util;

  const SCHEMA_VERSION = 4;

  /* ---------- Catalogues ---------- */
  const ROOM_TYPES = {
    'living-room':  { name: 'Living Room',  icon: 'sofa',            category: 'Living spaces' },
    'kitchen':      { name: 'Kitchen',      icon: 'cooking-pot',     category: 'Kitchen & dining' },
    'bedroom':      { name: 'Bedroom',      icon: 'bed-double',      category: 'Bedrooms' },
    'bathroom':     { name: 'Bathroom',     icon: 'bath',            category: 'Bathrooms' },
    'dining-room':  { name: 'Dining Room',  icon: 'utensils',        category: 'Kitchen & dining' },
    'home-office':  { name: 'Home Office',  icon: 'monitor',         category: 'Work & study' },
    'laundry-room': { name: 'Laundry Room', icon: 'washing-machine', category: 'Utility' },
    'hallway':      { name: 'Hallway',      icon: 'door-open',       category: 'Entry & hallways' },
    'garage':       { name: 'Garage',       icon: 'warehouse',       category: 'Storage & outdoor' },
    'other':        { name: 'Other',        icon: 'shapes',          category: 'Other' },
  };
  const ROOM_CATEGORIES = ['Living spaces', 'Kitchen & dining', 'Bedrooms', 'Bathrooms', 'Work & study', 'Utility', 'Entry & hallways', 'Storage & outdoor', 'Other'];
  const ROOM_ICONS = ['sofa', 'cooking-pot', 'bed-double', 'bath', 'utensils', 'monitor', 'washing-machine', 'door-open', 'warehouse', 'shapes',
    'baby', 'book-open', 'flower-2', 'dumbbell', 'gamepad-2', 'trees', 'car', 'shirt', 'archive', 'lamp', 'armchair', 'bike'];

  const TASK_CATEGORIES = ['Cleaning', 'Tidying', 'Decluttering', 'Laundry', 'Dishes', 'Organizing', 'Maintenance', 'Errands', 'Other'];
  const PRIORITIES = [
    { value: 'high', label: 'High' },
    { value: 'medium', label: 'Medium' },
    { value: 'low', label: 'Low' },
  ];
  const STATUSES = [
    { value: 'not_started', label: 'Not started' },
    { value: 'in_progress', label: 'In progress' },
    { value: 'completed', label: 'Completed' },
  ];
  const RECURRENCE = [
    { value: 'none', label: 'Does not repeat' },
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'biweekly', label: 'Every two weeks' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'quarterly', label: 'Every three months' },
    { value: 'yearly', label: 'Yearly' },
    { value: 'custom', label: 'Custom…' },
  ];
  const CURRENCIES = ['USD', 'EUR', 'GBP', 'SAR', 'AED', 'CAD', 'AUD', 'INR', 'JPY', 'CHF', 'SEK', 'NZD', 'ZAR', 'BRL', 'MXN', 'EGP', 'KWD', 'QAR'];

  /* Gentle starter checklists — a few tasks per room so day one isn't overwhelming.
     kind: 'routine' follows the user's preferred frequency; 'deep' repeats less often. */
  const STARTER_TASKS = {
    'kitchen': [['Clean countertops', 10, 'routine', 'Cleaning'], ['Clean sink', 5, 'routine', 'Cleaning'], ['Mop floor', 15, 'routine', 'Cleaning'], ['Clean microwave', 10, 'deep', 'Cleaning'], ['Remove expired food', 10, 'deep', 'Decluttering']],
    'bedroom': [['Change bedsheets', 15, 'routine', 'Laundry'], ['Dust furniture', 10, 'routine', 'Cleaning'], ['Vacuum floor', 15, 'routine', 'Cleaning'], ['Organize bedside table', 10, 'deep', 'Organizing']],
    'bathroom': [['Clean toilet', 10, 'routine', 'Cleaning'], ['Wipe sink', 5, 'routine', 'Cleaning'], ['Clean mirrors', 5, 'routine', 'Cleaning'], ['Scrub shower', 20, 'deep', 'Cleaning'], ['Restock supplies', 5, 'deep', 'Errands']],
    'living-room': [['Remove clutter', 10, 'routine', 'Tidying'], ['Vacuum carpets', 15, 'routine', 'Cleaning'], ['Dust furniture', 10, 'routine', 'Cleaning'], ['Clean windows', 20, 'deep', 'Cleaning']],
    'dining-room': [['Wipe table and chairs', 5, 'routine', 'Cleaning'], ['Sweep floor', 10, 'routine', 'Cleaning'], ['Dust light fixture', 10, 'deep', 'Cleaning']],
    'home-office': [['Clear desk', 10, 'routine', 'Tidying'], ['Sort loose papers', 10, 'routine', 'Organizing'], ['Wipe screen and keyboard', 5, 'deep', 'Cleaning']],
    'laundry-room': [['Clean lint trap', 5, 'routine', 'Maintenance'], ['Wipe machine surfaces', 5, 'routine', 'Cleaning'], ['Clean washer drum', 15, 'deep', 'Maintenance']],
    'hallway': [['Tidy shoes and coats', 5, 'routine', 'Tidying'], ['Sweep or vacuum floor', 10, 'routine', 'Cleaning'], ['Wipe door handles', 5, 'deep', 'Cleaning']],
    'garage': [['Sweep floor', 20, 'deep', 'Cleaning'], ['Sort one shelf', 20, 'deep', 'Organizing']],
    'other': [],
  };

  /* Daily Reset default template (ids are stable so per-day records stay linked). */
  const DAILY_DEFAULTS = [
    ['d-m1', 'Make the bed', 'morning', 3], ['d-m2', 'Open windows', 'morning', 1], ['d-m3', 'Put away clothes', 'morning', 5], ['d-m4', 'Clear bedroom surfaces', 'morning', 5],
    ['d-a1', 'Wash dishes', 'afternoon', 10], ['d-a2', 'Wipe kitchen counters', 'afternoon', 5], ['d-a3', 'Put misplaced items away', 'afternoon', 5], ['d-a4', 'Take out trash if necessary', 'afternoon', 3],
    ['d-e1', 'Reset living room', 'evening', 5], ['d-e2', 'Prepare clothes for tomorrow', 'evening', 3], ['d-e3', 'Clear kitchen sink', 'evening', 5], ['d-e4', 'Complete a 10-minute tidy-up', 'evening', 10],
  ];
  const PERIODS = [
    { value: 'morning', label: 'Morning', icon: 'sunrise' },
    { value: 'afternoon', label: 'Afternoon', icon: 'sun' },
    { value: 'evening', label: 'Evening', icon: 'moon' },
  ];
  function defaultDailyTemplate() {
    return DAILY_DEFAULTS.map(([id, title, period, duration]) => ({ id, title, period, duration }));
  }

  /* Room-by-Room default checklists: [title, minutes]. */
  const ROOM_CHECKLISTS = {
    'kitchen': [['Clean countertops', 10], ['Clean stovetop', 10], ['Clean microwave', 10], ['Clean refrigerator', 20], ['Organize pantry', 20], ['Clean sink', 5], ['Mop floor', 15], ['Clean cabinets', 15], ['Remove expired food', 10]],
    'bedroom': [['Make bed', 3], ['Change bedsheets', 15], ['Organize wardrobe', 20], ['Dust furniture', 10], ['Clean mirrors', 5], ['Vacuum floor', 15], ['Organize bedside table', 10]],
    'bathroom': [['Clean toilet', 10], ['Scrub shower', 15], ['Clean bathtub', 15], ['Clean mirrors', 5], ['Wipe sink', 5], ['Replace towels', 3], ['Mop floor', 10], ['Restock supplies', 5]],
    'living-room': [['Organize cushions', 3], ['Dust furniture', 10], ['Clean TV area', 10], ['Vacuum carpets', 15], ['Organize shelves', 15], ['Clean windows', 20], ['Remove clutter', 10]],
    'dining-room': [['Clear the table', 5], ['Wipe table and chairs', 10], ['Dust sideboard and shelves', 10], ['Clean light fixture', 10], ['Sweep or vacuum floor', 10], ['Mop floor', 10]],
    'laundry-room': [['Fold and put away clean laundry', 15], ['Clean lint trap', 3], ['Wipe machine surfaces', 5], ['Clean washer drum and seal', 15], ['Organize detergents', 10], ['Sweep floor', 5]],
    'home-office': [['Clear desk surface', 10], ['File or recycle papers', 15], ['Wipe screen and keyboard', 5], ['Untangle and tidy cables', 10], ['Empty bin', 2], ['Dust shelves', 10], ['Vacuum floor', 10]],
    'garage': [['Sort one shelf', 20], ['Put tools back in place', 15], ['Take out recycling', 10], ['Sweep floor', 20], ['Check supplies and batteries', 10]],
    'hallway': [['Tidy shoes and coats', 5], ['Clear entry table', 5], ['Wipe door handles and switches', 5], ['Shake out the doormat', 3], ['Sweep or vacuum floor', 10], ['Dust skirting boards', 10]],
    'other': [['Clear surfaces', 10], ['Put items back where they belong', 10], ['Dust', 10], ['Vacuum or sweep floor', 10]],
  };

  const WEEKLY_CHECKLIST = [
    { key: 'review-completed', label: 'Review completed tasks', icon: 'circle-check' },
    { key: 'review-pending', label: 'Review pending tasks', icon: 'list-todo' },
    { key: 'plan-next', label: 'Plan next week’s cleaning', icon: 'calendar-days' },
    { key: 'review-rooms', label: 'Review room progress', icon: 'house' },
    { key: 'check-supplies', label: 'Check cleaning supplies', icon: 'spray-can' },
    { key: 'shopping-list', label: 'Prepare shopping list', icon: 'shopping-basket' },
    { key: 'priorities', label: 'Set weekly priorities', icon: 'flag' },
  ];

  /* 30-day decluttering challenge: [title, instructions, minutes]. */
  const CHALLENGE_DAYS = [
    ['Declutter one drawer', 'Empty it, keep what you actually use, put only that back. Bin or donate the rest.', 15],
    ['Organize bedside table', 'Clear the top, then the drawer. Keep bedtime essentials within reach — nothing more.', 10],
    ['Clear kitchen counter', 'Move anything you don’t use every day off the counter and give it a home.', 15],
    ['Organize bathroom shelf', 'Toss empty or expired products, then group what’s left by use.', 15],
    ['Declutter one small box', 'Pick any box or bag of “stuff”. For each item: keep, donate or bin.', 15],
    ['Organize entryway', 'Shoes, keys, bags: keep only what you use this season by the door.', 15],
    ['Weekly review', 'Look back at days 1–6. Did anything creep back? Reset it in five minutes, then celebrate.', 10],
    ['Declutter clothes', 'Pull out ten items you haven’t worn in a year and bag them for donation.', 25],
    ['Organize shoes', 'Pair them up and let go of pairs that hurt or are worn out.', 15],
    ['Declutter kitchen utensils', 'Remove duplicates and gadgets you never reach for.', 20],
    ['Organize pantry', 'Check dates, group similar foods, and move the oldest to the front.', 25],
    ['Clear desk', 'Clear the surface completely, then return only what you use daily.', 20],
    ['Organize living room', 'Do a 15-minute sweep: anything that doesn’t belong goes back to its room.', 20],
    ['Weekly review', 'Revisit this week’s spaces. Notice what stayed tidy and what needs a simpler system.', 10],
    ['Organize storage boxes', 'Open one storage box. Label it clearly — or empty it.', 25],
    ['Declutter paperwork', 'Shred, recycle or file. Start with the newest pile; old piles can wait.', 25],
    ['Organize cleaning supplies', 'Combine half-empty bottles and throw out dried-up sponges and cloths.', 15],
    ['Declutter unused items', 'Walk through one room and find ten things you no longer use.', 20],
    ['Organize cabinets', 'Pick one cabinet. Empty it, wipe it, and return only what fits easily.', 20],
    ['Organize laundry area', 'Clear surfaces, sort detergents, and reunite stray socks.', 15],
    ['Weekly review', 'Three weeks in! Check your donation bags and plan when they’ll leave the house.', 10],
    ['Review bedroom', 'Look at the room with fresh eyes. Remove anything that doesn’t help you rest.', 20],
    ['Review kitchen', 'Open each drawer quickly. Anything you skipped earlier? Decide now.', 20],
    ['Review bathroom', 'Clear the counter and under the sink one more time.', 15],
    ['Review living room', 'Surfaces, shelves, corners: keep what you love or use.', 20],
    ['Review home office', 'Cables, papers, supplies — one last pass.', 20],
    ['Review storage areas', 'Spend 20 minutes in the cupboard, closet or garage you’ve been avoiding.', 25],
    ['Final decluttering', 'Take donation bags to the car or a drop-off point. Out of the house counts!', 30],
    ['Organize remaining items', 'Find a home for anything still floating around.', 25],
    ['Celebrate and review results', 'Look at what changed this month. Pick one habit you want to keep.', 10],
  ];

  /* Ready-made routines: [name, icon, description, [[step, minutes], …]]. */
  const DEFAULT_ROUTINES = [
    ['Morning Routine', 'sunrise', 'A gentle start that makes the rest of the day easier.', [['Make the bed', 3], ['Open curtains and windows', 1], ['Put away yesterday’s clothes', 5], ['Quick bathroom wipe-down', 5], ['Empty the dish rack', 5]]],
    ['Evening Routine', 'moon', 'Reset the essentials so tomorrow starts calm.', [['Clear the kitchen sink', 5], ['Wipe kitchen counters', 5], ['Reset the living room', 5], ['Prepare clothes and bag for tomorrow', 5], ['5-minute bedroom tidy', 5]]],
    ['Kitchen Reset', 'cooking-pot', 'From messy to usable in about half an hour.', [['Clear and stack dishes', 5], ['Load or wash dishes', 10], ['Wipe counters and stovetop', 5], ['Wipe the sink', 3], ['Take out the trash', 3], ['Sweep the floor', 5]]],
    ['Weekend Cleaning', 'calendar-check', 'The bigger jobs, split into steps.', [['Change bedsheets', 15], ['Vacuum all floors', 25], ['Clean the bathroom', 20], ['Dust main surfaces', 15], ['Mop kitchen and bathroom', 15], ['Wash, dry and fold one load', 20]]],
    ['Before Guests Arrive', 'door-open', 'Focus on what visitors actually see.', [['Clear the entryway', 5], ['Clean the guest bathroom', 10], ['Put out a fresh hand towel', 2], ['Clear living room surfaces', 10], ['Quick vacuum of the main room', 10], ['Empty the bins', 5], ['Open windows or light a candle', 2]]],
    ['Sunday Home Reset', 'house', 'Set up the week ahead.', [['Look over next week’s plans', 10], ['Laundry reset', 20], ['Fridge clean-out', 10], ['Note supplies to buy', 5], ['5-minute reset in each main room', 20], ['Plan a few easy meals', 10]]],
  ];
  function defaultRoutines() {
    const now = U.nowISO();
    return DEFAULT_ROUTINES.map(([name, icon, description, steps], i) => ({
      id: 'rt-default-' + (i + 1), name, icon, description,
      steps: steps.map(([title, duration], j) => ({ id: 'rt' + (i + 1) + '-s' + (j + 1), title, duration, roomId: null })),
      createdAt: now, updatedAt: now,
    }));
  }

  const SHOPPING_CATEGORIES = ['Cleaning Supplies', 'Laundry Supplies', 'Kitchen Essentials', 'Bathroom Supplies', 'Storage & Organization', 'Other'];
  const GOAL_CATEGORIES = ['Cleaning', 'Decluttering', 'Organizing', 'Routines', 'Maintenance', 'Other'];
  const GOAL_TRACKING = [
    { value: 'manual', label: 'I’ll update it myself' },
    { value: 'daily-reset', label: 'Daily reset days (50%+)' },
    { value: 'tasks', label: 'Tasks completed' },
    { value: 'room-sessions', label: 'Room-by-Room sessions' },
    { value: 'challenge', label: 'Decluttering challenge progress' },
    { value: 'home', label: 'Overall home progress' },
  ];

  /* ---------- Defaults ---------- */
  function defaultSettings() {
    return {
      displayName: '',
      homeName: '',
      homeSize: '',
      theme: 'light',
      dateFormat: 'MMM D, YYYY',
      timeFormat: '12h',
      weekStart: 0,
      currency: 'USD',
      cleaningFrequency: 'weekly',
      accent: 'sage',
    };
  }
  function emptyState() {
    const now = U.nowISO();
    return {
      version: SCHEMA_VERSION,
      meta: { createdAt: now, updatedAt: now, onboarded: false },
      settings: defaultSettings(),
      rooms: [],
      tasks: [],
      dailyResets: [],
      routines: [],
      challenges: [],
      weeklyResets: [],
      goals: [],
      shoppingItems: [],
      cleaningSessions: [],
      history: [],
      dailyTemplate: defaultDailyTemplate(),
      roomChecklists: [],
      monthlyPlans: [],
      routines: defaultRoutines(),
      routineRuns: [],
      activeSession: null,
      activeRoutineRun: null,
    };
  }

  /* ---------- Validation / normalisation ---------- */
  class ValidationError extends Error {}

  const str = (v, max, fallback) => (typeof v === 'string' ? v.slice(0, max || 500) : (fallback !== undefined ? fallback : ''));
  const oneOf = (v, list, fallback) => (list.indexOf(v) !== -1 ? v : fallback);
  const num = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? U.clamp(n, min, max) : fallback;
  };
  const dateOrNull = (v) => (U.isValidDate(v) ? v : null);
  const isoOrNull = (v) => (typeof v === 'string' && !isNaN(Date.parse(v)) ? v : null);
  const idOk = (v) => typeof v === 'string' && v.length > 0 && v.length < 100;

  function normRecurrence(r) {
    const types = RECURRENCE.map((x) => x.value);
    if (!r || typeof r !== 'object') return { type: 'none' };
    const out = { type: oneOf(r.type, types, 'none') };
    if (out.type === 'custom') {
      out.interval = Math.round(num(r.interval, 1, 365, 1));
      out.unit = oneOf(r.unit, ['day', 'week', 'month', 'year'], 'week');
    }
    if (r.anchorDay) out.anchorDay = Math.round(num(r.anchorDay, 1, 31, 1));
    return out;
  }

  function normRoom(r) {
    if (!r || typeof r !== 'object' || !idOk(r.id)) return null;
    const name = str(r.name, 60).trim();
    if (!name) return null;
    return {
      id: r.id,
      name,
      type: oneOf(r.type, Object.keys(ROOM_TYPES), 'other'),
      icon: oneOf(r.icon, ROOM_ICONS, 'shapes'),
      category: oneOf(r.category, ROOM_CATEGORIES, 'Other'),
      description: str(r.description, 400),
      priority: oneOf(r.priority, ['high', 'medium', 'low'], 'medium'),
      notes: str(r.notes, 5000),
      notesUpdatedAt: isoOrNull(r.notesUpdatedAt),
      createdAt: isoOrNull(r.createdAt) || U.nowISO(),
      updatedAt: isoOrNull(r.updatedAt) || U.nowISO(),
    };
  }

  function normTask(t, roomIds) {
    if (!t || typeof t !== 'object' || !idOk(t.id)) return null;
    const title = str(t.title, 140).trim();
    if (!title) return null;
    const status = oneOf(t.status, STATUSES.map((s) => s.value), 'not_started');
    return {
      id: t.id,
      title,
      description: str(t.description, 1000),
      roomId: roomIds.has(t.roomId) ? t.roomId : null,
      category: oneOf(t.category, TASK_CATEGORIES, 'Cleaning'),
      priority: oneOf(t.priority, ['high', 'medium', 'low'], 'medium'),
      dueDate: dateOrNull(t.dueDate),
      duration: Math.round(num(t.duration, 0, 1440, 0)),
      recurrence: normRecurrence(t.recurrence),
      status,
      notes: str(t.notes, 2000),
      createdAt: isoOrNull(t.createdAt) || U.nowISO(),
      updatedAt: isoOrNull(t.updatedAt) || U.nowISO(),
      completedAt: status === 'completed' ? (isoOrNull(t.completedAt) || U.nowISO()) : null,
      lastCompletedAt: isoOrNull(t.lastCompletedAt),
      source: oneOf(t.source, ['user', 'starter'], 'user'),
    };
  }

  function normHistory(h) {
    if (!h || typeof h !== 'object' || !idOk(h.id) || typeof h.type !== 'string') return null;
    const at = isoOrNull(h.at);
    if (!at) return null;
    return {
      id: h.id,
      type: str(h.type, 40),
      at,
      date: dateOrNull(h.date) || U.toISODate(new Date(at)),
      taskId: typeof h.taskId === 'string' ? h.taskId : null,
      roomId: typeof h.roomId === 'string' ? h.roomId : null,
      title: str(h.title, 140),
      roomName: str(h.roomName, 60),
      duration: Math.round(num(h.duration, 0, 1440, 0)),
      occurrenceDate: dateOrNull(h.occurrenceDate),
      prevDueDate: dateOrNull(h.prevDueDate),
      prevLastCompletedAt: isoOrNull(h.prevLastCompletedAt),
      prevStatus: typeof h.prevStatus === 'string' ? h.prevStatus : null,
      recurring: !!h.recurring,
      itemsDone: Math.round(num(h.itemsDone, 0, 1000, 0)),
      itemsTotal: Math.round(num(h.itemsTotal, 0, 1000, 0)),
    };
  }

  /* ---------- Phase 2 collections ---------- */
  const listItems = (arr, max) => passArray(arr).map((g) => {
    if (!idOk(g.id)) return null;
    const title = str(g.title, max || 140).trim();
    return title ? { id: g.id, title, done: !!g.done } : null;
  }).filter(Boolean).slice(0, 100);

  function normDailyTemplate(arr) {
    if (!Array.isArray(arr)) return defaultDailyTemplate();
    const seen = new Set();
    return arr.map((i) => {
      if (!i || !idOk(i.id) || seen.has(i.id)) return null;
      const title = str(i.title, 100).trim();
      if (!title) return null;
      seen.add(i.id);
      return { id: i.id, title, period: oneOf(i.period, ['morning', 'afternoon', 'evening'], 'morning'), duration: Math.round(num(i.duration, 0, 240, 0)) };
    }).filter(Boolean).slice(0, 60);
  }

  function normDailyResets(arr) {
    const byDate = {};
    passArray(arr).forEach((r) => {
      if (!U.isValidDate(r.date)) return;
      const done = {};
      if (r.done && typeof r.done === 'object') {
        Object.keys(r.done).slice(0, 100).forEach((k) => {
          const v = r.done[k];
          if (v && isoOrNull(v.at)) done[k] = { at: v.at, title: str(v.title, 100), period: oneOf(v.period, ['morning', 'afternoon', 'evening'], 'morning') };
        });
      }
      byDate[r.date] = { date: r.date, done, total: Math.round(num(r.total, 0, 100, Object.keys(done).length)) };
    });
    return Object.keys(byDate).sort().map((k) => byDate[k]);
  }

  function normRoomChecklists(arr, roomIds) {
    const seen = new Set();
    return passArray(arr).map((c) => {
      if (!roomIds.has(c.roomId) || seen.has(c.roomId)) return null;
      seen.add(c.roomId);
      const items = passArray(c.items).map((i) => {
        if (!idOk(i.id)) return null;
        const title = str(i.title, 120).trim();
        return title ? { id: i.id, title, duration: Math.round(num(i.duration, 0, 480, 0)), checkedAt: isoOrNull(i.checkedAt) } : null;
      }).filter(Boolean).slice(0, 80);
      return { roomId: c.roomId, items, startedAt: isoOrNull(c.startedAt), updatedAt: isoOrNull(c.updatedAt) || U.nowISO() };
    }).filter(Boolean);
  }

  function normWeeklyResets(arr) {
    const byWeek = {};
    const keys = WEEKLY_CHECKLIST.map((w) => w.key);
    passArray(arr).forEach((w) => {
      if (!U.isValidDate(w.weekStart)) return;
      const checks = {};
      if (w.checks && typeof w.checks === 'object') keys.forEach((k) => { if (isoOrNull(w.checks[k])) checks[k] = w.checks[k]; });
      byWeek[w.weekStart] = { weekStart: w.weekStart, checks, notes: str(w.notes, 5000), goals: listItems(w.goals), updatedAt: isoOrNull(w.updatedAt) || U.nowISO() };
    });
    return Object.keys(byWeek).sort().map((k) => byWeek[k]);
  }

  function normMonthlyPlans(arr) {
    const byMonth = {};
    passArray(arr).forEach((m) => {
      if (typeof m.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month)) return;
      const lists = m.lists && typeof m.lists === 'object' ? m.lists : {};
      byMonth[m.month] = {
        month: m.month, notes: str(m.notes, 5000),
        lists: { declutter: listItems(lists.declutter), shopping: listItems(lists.shopping), seasonal: listItems(lists.seasonal) },
        updatedAt: isoOrNull(m.updatedAt) || U.nowISO(),
      };
    });
    return Object.keys(byMonth).sort().map((k) => byMonth[k]);
  }

  function normSettings(s) {
    const d = defaultSettings();
    if (!s || typeof s !== 'object') return d;
    return {
      displayName: str(s.displayName, 40).trim(),
      homeName: str(s.homeName, 60).trim(),
      homeSize: oneOf(s.homeSize, ['', 'small', 'medium', 'large', 'custom'], ''),
      theme: oneOf(s.theme, ['light', 'dark'], d.theme),
      dateFormat: oneOf(s.dateFormat, ['MMM D, YYYY', 'D MMM YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'], d.dateFormat),
      timeFormat: oneOf(s.timeFormat, ['12h', '24h'], d.timeFormat),
      weekStart: oneOf(Number(s.weekStart), [0, 1, 6], d.weekStart),
      currency: typeof s.currency === 'string' && /^[A-Z]{3}$/.test(s.currency) ? s.currency : d.currency,
      cleaningFrequency: oneOf(s.cleaningFrequency, ['daily', 'weekly', 'biweekly', 'monthly'], d.cleaningFrequency),
      accent: oneOf(s.accent, ['sage', 'sand', 'ocean', 'lavender'], 'sage'),
    };
  }

  /** Future-phase collections are kept as arrays of objects so nothing is lost. */
  const passArray = (a) => (Array.isArray(a) ? a.filter((x) => x && typeof x === 'object') : []);

  /* ---------- Phase 3 collections ---------- */
  const ROUTINE_ICONS = ['sunrise', 'moon', 'cooking-pot', 'calendar-check', 'door-open', 'house', 'sparkles', 'bath', 'bed-double', 'shirt', 'sofa', 'repeat', 'zap', 'leaf'];
  const DAY_STATUSES = ['pending', 'completed', 'skipped'];

  function normChallenges(arr) {
    const seen = new Set();
    let activeSeen = false;
    return passArray(arr).map((c) => {
      if (!idOk(c.id) || seen.has(c.id)) return null;
      seen.add(c.id);
      const days = passArray(c.days).map((d, i) => {
        const title = str(d.title, 120).trim();
        if (!title) return null;
        const status = oneOf(d.status, DAY_STATUSES, 'pending');
        return { day: i + 1, title, instructions: str(d.instructions, 400), duration: Math.round(num(d.duration, 0, 480, 15)),
          status, completedAt: status === 'completed' ? (isoOrNull(d.completedAt) || U.nowISO()) : null, scheduledDate: dateOrNull(d.scheduledDate) };
      }).filter(Boolean).slice(0, 90);
      if (!days.length) return null;
      let status = oneOf(c.status, ['active', 'paused', 'completed', 'ended'], 'ended');
      // Only one challenge may be in progress; older in-progress ones are ended (kept as history).
      if (status === 'active' || status === 'paused') { if (activeSeen) status = 'ended'; activeSeen = true; }
      return {
        id: c.id, name: str(c.name, 80).trim() || '30-Day Decluttering Challenge', kind: oneOf(c.kind, ['default', 'custom'], 'custom'), status, days,
        createdAt: isoOrNull(c.createdAt) || U.nowISO(), startedAt: dateOrNull(c.startedAt), pausedAt: dateOrNull(c.pausedAt),
        endedAt: isoOrNull(c.endedAt), completedAt: isoOrNull(c.completedAt),
      };
    }).filter(Boolean);
  }

  function normSessionTasks(arr) {
    return passArray(arr).map((t) => {
      const title = str(t.title, 140).trim();
      return title ? { id: idOk(t.id) ? t.id : U.uid('st'), title, done: !!t.done, taskId: typeof t.taskId === 'string' ? t.taskId : null } : null;
    }).filter(Boolean).slice(0, 12);
  }

  function normSessions(arr) {
    return passArray(arr).map((x) => {
      if (!idOk(x.id) || !isoOrNull(x.startedAt)) return null;
      return {
        id: x.id, minutes: oneOf(Number(x.minutes), [5, 10, 15], 5), energy: oneOf(x.energy, ['low', 'medium', 'high'], 'low'),
        tasks: normSessionTasks(x.tasks), plannedSec: Math.round(num(x.plannedSec, 0, 86400, 300)), elapsedSec: Math.round(num(x.elapsedSec, 0, 86400, 0)),
        startedAt: x.startedAt, endedAt: isoOrNull(x.endedAt) || x.startedAt, status: oneOf(x.status, ['completed', 'stopped'], 'stopped'),
      };
    }).filter(Boolean).slice(-2000);
  }

  function normActiveSession(a) {
    if (!a || typeof a !== 'object' || !idOk(a.id) || !isoOrNull(a.startedAt)) return null;
    const run = Number(a.runStartedAt);
    return {
      id: a.id, minutes: oneOf(Number(a.minutes), [5, 10, 15], 5), energy: oneOf(a.energy, ['low', 'medium', 'high'], 'low'),
      tasks: normSessionTasks(a.tasks), startedAt: a.startedAt,
      runStartedAt: Number.isFinite(run) && run > 0 ? run : null,
      accumulatedMs: Math.round(num(a.accumulatedMs, 0, 86400000, 0)), alerted: !!a.alerted,
    };
  }

  function normSteps(arr, roomIds) {
    return passArray(arr).map((st) => {
      const title = str(st.title, 120).trim();
      return title && idOk(st.id) ? { id: st.id, title, duration: Math.round(num(st.duration, 0, 480, 5)), roomId: roomIds.has(st.roomId) ? st.roomId : null } : null;
    }).filter(Boolean).slice(0, 40);
  }

  function normRoutines(arr, roomIds) {
    const seen = new Set();
    return passArray(arr).map((r) => {
      if (!idOk(r.id) || seen.has(r.id)) return null;
      const name = str(r.name, 80).trim();
      if (!name) return null;
      seen.add(r.id);
      return { id: r.id, name, icon: oneOf(r.icon, ROUTINE_ICONS, 'repeat'), description: str(r.description, 300), steps: normSteps(r.steps, roomIds),
        createdAt: isoOrNull(r.createdAt) || U.nowISO(), updatedAt: isoOrNull(r.updatedAt) || U.nowISO() };
    }).filter(Boolean).slice(0, 100);
  }

  function normRoutineRuns(arr) {
    return passArray(arr).map((r) => {
      if (!idOk(r.id) || !isoOrNull(r.startedAt)) return null;
      return { id: r.id, routineId: typeof r.routineId === 'string' ? r.routineId : null, name: str(r.name, 80), startedAt: r.startedAt, endedAt: isoOrNull(r.endedAt) || r.startedAt,
        completedSteps: Math.round(num(r.completedSteps, 0, 100, 0)), skippedSteps: Math.round(num(r.skippedSteps, 0, 100, 0)), totalSteps: Math.round(num(r.totalSteps, 0, 100, 0)),
        elapsedSec: Math.round(num(r.elapsedSec, 0, 86400, 0)), plannedMin: Math.round(num(r.plannedMin, 0, 2000, 0)), status: oneOf(r.status, ['completed', 'stopped'], 'stopped') };
    }).filter(Boolean).slice(-2000);
  }

  function normActiveRun(a, roomIds) {
    if (!a || typeof a !== 'object' || !isoOrNull(a.startedAt)) return null;
    const steps = normSteps(a.steps, roomIds);
    if (!steps.length) return null;
    const ids = new Set(steps.map((x) => x.id));
    const done = {}, skipped = {};
    if (a.done && typeof a.done === 'object') Object.keys(a.done).forEach((k) => { if (ids.has(k) && isoOrNull(a.done[k])) done[k] = a.done[k]; });
    if (a.skipped && typeof a.skipped === 'object') Object.keys(a.skipped).forEach((k) => { if (ids.has(k) && !done[k]) skipped[k] = true; });
    return { routineId: typeof a.routineId === 'string' ? a.routineId : null, name: str(a.name, 80) || 'Routine', icon: oneOf(a.icon, ROUTINE_ICONS, 'repeat'),
      steps, index: Math.round(num(a.index, 0, steps.length - 1, 0)), done, skipped, startedAt: a.startedAt };
  }

  /* ---------- Phase 4 collections ---------- */
  function normShopping(arr) {
    const seen = new Set();
    return passArray(arr).map((i) => {
      if (!idOk(i.id) || seen.has(i.id)) return null;
      const name = str(i.name, 100).trim();
      if (!name) return null;
      seen.add(i.id);
      const purchased = !!i.purchased;
      const money = (v) => (v === null || v === '' || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(U.clamp(Number(v), 0, 1e7) * 100) / 100);
      return { id: i.id, name, category: oneOf(i.category, SHOPPING_CATEGORIES, 'Other'), quantity: Math.round(num(i.quantity, 1, 9999, 1)),
        estPrice: money(i.estPrice), actualPrice: money(i.actualPrice), purchased, purchasedAt: purchased ? (isoOrNull(i.purchasedAt) || U.nowISO()) : null,
        notes: str(i.notes, 500), createdAt: isoOrNull(i.createdAt) || U.nowISO(), updatedAt: isoOrNull(i.updatedAt) || U.nowISO() };
    }).filter(Boolean).slice(0, 2000);
  }

  function normGoals(arr, roomIds) {
    const seen = new Set();
    return passArray(arr).map((g) => {
      if (!idOk(g.id) || seen.has(g.id)) return null;
      const title = str(g.title, 120).trim();
      if (!title) return null;
      seen.add(g.id);
      const status = oneOf(g.status, ['active', 'completed'], 'active');
      return { id: g.id, title, description: str(g.description, 600), category: oneOf(g.category, GOAL_CATEGORIES, 'Other'),
        startDate: dateOrNull(g.startDate) || U.today(), targetDate: dateOrNull(g.targetDate),
        status, completedAt: status === 'completed' ? (isoOrNull(g.completedAt) || U.nowISO()) : null,
        tracking: oneOf(g.tracking, GOAL_TRACKING.map((t) => t.value), 'manual'), target: Math.round(num(g.target, 1, 10000, 7)),
        roomId: roomIds.has(g.roomId) ? g.roomId : null, progress: Math.round(num(g.progress, 0, 100, 0)),
        createdAt: isoOrNull(g.createdAt) || U.nowISO(), updatedAt: isoOrNull(g.updatedAt) || U.nowISO() };
    }).filter(Boolean).slice(0, 500);
  }

  function migrate(data) {
    // v1 → v2: adds dailyTemplate, roomChecklists, monthlyPlans. Missing
    // collections are filled with defaults by normalize(), so nothing to move.
    if (!data.version || data.version < 2) {
      if (!Array.isArray(data.dailyTemplate)) data.dailyTemplate = defaultDailyTemplate();
      data.version = 2;
    }
    // v2 → v3: adds routines (seeded with the six defaults), routine runs,
    // structured challenges/sessions and in-progress session/routine state.
    if (data.version < 3) {
      if (!Array.isArray(data.routines) || !data.routines.length) data.routines = defaultRoutines();
      data.version = 3;
    }
    // v3 → v4: structured shopping items and goals (validated by normalize()).
    if (data.version < 4) data.version = 4;
    return data;
  }

  /**
   * Turn untrusted data (localStorage or an imported file) into a valid state.
   * strict=true (import): throws ValidationError if the file is not a planner backup.
   */
  function normalize(input, strict) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('The file is not a planner backup.');
    let data = input;
    // Accept the export wrapper { app, exportedAt, data }.
    if (data.app === 'adhd-home-reset-planner' && data.data) data = data.data;
    if (strict) {
      if (typeof data.version !== 'number') throw new ValidationError('Missing schema version — this does not look like a planner backup.');
      if (!Array.isArray(data.rooms) || !Array.isArray(data.tasks)) throw new ValidationError('The backup is missing rooms or tasks.');
    }
    if (typeof data.version === 'number' && data.version > SCHEMA_VERSION) {
      throw new ValidationError('This backup was made by a newer version of the planner.');
    }
    data = migrate(Object.assign({}, data));

    const rooms = [];
    const seenRooms = new Set();
    passArray(data.rooms).forEach((r) => {
      const n = normRoom(r);
      if (n && !seenRooms.has(n.id)) { seenRooms.add(n.id); rooms.push(n); }
    });
    const tasks = [];
    const seenTasks = new Set();
    passArray(data.tasks).forEach((t) => {
      const n = normTask(t, seenRooms);
      if (n && !seenTasks.has(n.id)) { seenTasks.add(n.id); tasks.push(n); }
    });
    const history = passArray(data.history).map(normHistory).filter(Boolean);

    const meta = data.meta && typeof data.meta === 'object' ? data.meta : {};
    return {
      version: SCHEMA_VERSION,
      meta: {
        createdAt: isoOrNull(meta.createdAt) || U.nowISO(),
        updatedAt: isoOrNull(meta.updatedAt) || U.nowISO(),
        onboarded: meta.onboarded === undefined ? (rooms.length > 0 || tasks.length > 0) : !!meta.onboarded,
      },
      settings: normSettings(data.settings),
      rooms,
      tasks,
      dailyResets: normDailyResets(data.dailyResets),
      routines: normRoutines(Array.isArray(data.routines) ? data.routines : defaultRoutines(), seenRooms),
      challenges: normChallenges(data.challenges),
      weeklyResets: normWeeklyResets(data.weeklyResets),
      goals: normGoals(data.goals, seenRooms),
      shoppingItems: normShopping(data.shoppingItems),
      cleaningSessions: normSessions(data.cleaningSessions),
      history,
      dailyTemplate: normDailyTemplate(data.dailyTemplate),
      roomChecklists: normRoomChecklists(data.roomChecklists, seenRooms),
      monthlyPlans: normMonthlyPlans(data.monthlyPlans),
      routineRuns: normRoutineRuns(data.routineRuns),
      activeSession: normActiveSession(data.activeSession),
      activeRoutineRun: normActiveRun(data.activeRoutineRun, seenRooms),
    };
  }

  /* ---------- Store ---------- */
  const listeners = new Set();
  const statusListeners = new Set();
  let state = emptyState();
  let saveTimer = null;
  let dirty = false;
  let status = { state: 'saved', at: null, error: null };
  let loadInfo = { recovered: false, error: null };

  function setStatus(next) {
    status = Object.assign({}, status, next);
    statusListeners.forEach((fn) => { try { fn(status); } catch (e) { console.error(e); } });
  }

  function emit(meta) {
    listeners.forEach((fn) => {
      try { fn(state, meta || {}); } catch (e) { console.error('[HRP] listener failed', e); }
    });
  }

  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty) return true;
    const res = HRP.storage.save(state);
    if (res.ok) {
      dirty = false;
      setStatus({ state: 'saved', at: U.nowISO(), error: null });
      return true;
    }
    const messages = {
      quota: 'Browser storage is full. Export a backup and remove old items.',
      unavailable: 'Browser storage is blocked (private mode or settings). Changes will be lost when you close this tab.',
      serialize: 'Your data could not be prepared for saving.',
      unknown: 'Your browser refused to save.',
    };
    setStatus({ state: 'error', error: messages[res.error] || messages.unknown });
    return false;
  }

  function scheduleSave() {
    dirty = true;
    setStatus({ state: 'saving' });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 300);
  }

  /**
   * Apply a change atomically. The mutator receives a copy of the state;
   * if it throws, nothing changes. Returns the mutator's return value.
   */
  function update(mutator, meta) {
    const draft = U.deepClone(state);
    const result = mutator(draft);
    draft.meta.updatedAt = U.nowISO();
    state = draft;
    scheduleSave();
    emit(meta);
    return result;
  }

  /** Replace the whole state (import / reset). Data must already be normalised. */
  function replace(next, meta) {
    state = next;
    dirty = true;
    flush();
    emit(Object.assign({ replaced: true }, meta || {}));
  }

  function init() {
    const res = HRP.storage.load();
    if (res.ok && res.data) {
      try {
        state = normalize(res.data, false);
        loadInfo.recovered = !!res.recovered;
      } catch (err) {
        console.warn('[HRP] Stored data could not be read, starting fresh.', err);
        loadInfo.error = 'Stored data could not be read.';
        state = emptyState();
      }
    } else {
      state = emptyState();
      if (!res.ok) loadInfo.error = res.error;
    }
    if (!HRP.storage.available) {
      setStatus({ state: 'error', error: 'Browser storage is blocked (private mode or settings). Changes will be lost when you close this tab.' });
    }

    // Save immediately when the page is hidden or closed.
    global.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

    // Another tab saved: adopt its data instead of overwriting it later.
    global.addEventListener('storage', (e) => {
      if (e.key !== HRP.storage.KEY || !e.newValue) return;
      try {
        state = normalize(JSON.parse(e.newValue), false);
        dirty = false;
        emit({ external: true });
      } catch (err) { /* ignore malformed external writes */ }
    });
  }

  HRP.db = {
    SCHEMA_VERSION, ROOM_TYPES, SHOPPING_CATEGORIES, GOAL_CATEGORIES, GOAL_TRACKING, CHALLENGE_DAYS, DEFAULT_ROUTINES, ROUTINE_ICONS, defaultRoutines, DAILY_DEFAULTS, PERIODS, ROOM_CHECKLISTS, WEEKLY_CHECKLIST, defaultDailyTemplate, ROOM_CATEGORIES, ROOM_ICONS, TASK_CATEGORIES, PRIORITIES, STATUSES, RECURRENCE, CURRENCIES, STARTER_TASKS,
    ValidationError,
    init, update, replace, flush, normalize, emptyState, defaultSettings,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onStatus(fn) { statusListeners.add(fn); fn(status); return () => statusListeners.delete(fn); },
    get state() { return state; },
    get status() { return status; },
    get loadInfo() { return loadInfo; },
  };
})(window);
