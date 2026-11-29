/* ==========================================================================
   settings.js — personalization, theme, backup export/import, resets.
   Imports are fully validated before anything is replaced.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const DATE_FORMATS = ['MMM D, YYYY', 'D MMM YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];
  const sampleDate = (fmt) => {
    const prev = db().state.settings.dateFormat;
    db().state.settings.dateFormat = fmt; // read-only preview: restored immediately
    const out = U.formatDate(U.today());
    db().state.settings.dateFormat = prev;
    return out;
  };

  function setSetting(key, value, opts) {
    db().update((s) => { s.settings[key] = value; }, Object.assign({ scope: 'settings' }, opts || {}));
  }

  /* ---------- Backup ---------- */
  function exportBackup() {
    HRP.db.flush();
    const payload = {
      app: 'adhd-home-reset-planner',
      schemaVersion: db().SCHEMA_VERSION,
      exportedAt: U.nowISO(),
      data: db().state,
    };
    U.download('home-reset-backup-' + U.today() + '.json', JSON.stringify(payload, null, 2));
    UI.toast('Backup downloaded', { icon: 'download' });
  }

  function importBackup(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { UI.toast('That file is too large to be a planner backup.', { type: 'error' }); return; }
    const reader = new FileReader();
    reader.onerror = () => UI.toast('The file could not be read.', { type: 'error' });
    reader.onload = async () => {
      let parsed, next;
      try {
        parsed = JSON.parse(String(reader.result));
      } catch (e) {
        UI.toast('This file is not valid JSON. Nothing was changed.', { type: 'error' });
        return;
      }
      try {
        next = db().normalize(parsed, true);
      } catch (e) {
        UI.toast((e instanceof db().ValidationError ? e.message : 'The backup could not be validated.') + ' Nothing was changed.', { type: 'error', duration: 6000 });
        return;
      }
      const cur = db().state;
      const when = parsed.exportedAt && !isNaN(Date.parse(parsed.exportedAt)) ? U.formatDateTime(parsed.exportedAt) : 'an unknown date';
      const ok = await UI.confirm({
        title: 'Restore this backup?',
        message: 'Backup from ' + when + ': ' + U.plural(next.rooms.length, 'room') + ', ' + U.plural(next.tasks.length, 'task') + ', ' + U.plural(next.history.length, 'history entry', 'history entries') +
          '. It will replace your current data (' + U.plural(cur.rooms.length, 'room') + ', ' + U.plural(cur.tasks.length, 'task') + '). Export your current data first if you might want it back.',
        confirmLabel: 'Replace my data',
      });
      if (!ok) return;
      next.meta.onboarded = true;
      db().replace(next, { scope: 'import' });
      HRP.app.applyTheme();
      UI.toast('Backup restored');
    };
    reader.readAsText(file);
  }

  async function resetModule(kind) {
    const labels = { tasks: 'all tasks', rooms: 'all rooms', history: 'your completion history', daily: 'your daily reset history', plans: 'weekly and monthly plans', focus: 'challenge, session and routine history', shopping: 'your shopping list and spending history', goals: 'all goals' };
    const details = {
      tasks: 'Every task will be removed. Rooms and history stay.',
      rooms: 'Every room will be removed. Their tasks stay, as unassigned tasks.',
      history: 'Past completions, room sessions, charts and “last cleaned” dates will reset. Tasks stay.',
      daily: 'Every day’s daily reset ticks and your streak will reset. Your checklist itself stays.',
      plans: 'Weekly reviews, priorities, notes and monthly lists will be removed. Tasks stay.',
      shopping: 'Every shopping item, including purchased items and their prices, will be removed.',
      goals: 'Every goal, active and completed, will be removed.',
      focus: 'All decluttering challenges, low-energy sessions and routine runs (including any in progress) will be removed. Your routines themselves stay.',
    };
    const ok = await UI.confirm({ title: 'Delete ' + labels[kind] + '?', message: details[kind] + ' This cannot be undone.', confirmLabel: 'Delete' });
    if (!ok) return;
    db().update((s) => {
      if (kind === 'tasks') s.tasks = [];
      if (kind === 'rooms') { s.rooms = []; s.tasks.forEach((t) => { t.roomId = null; }); }
      if (kind === 'daily') s.dailyResets = [];
      if (kind === 'plans') { s.weeklyResets = []; s.monthlyPlans = []; }
      if (kind === 'shopping') s.shoppingItems = [];
      if (kind === 'goals') s.goals = [];
      if (kind === 'focus') { s.challenges = []; s.cleaningSessions = []; s.routineRuns = []; s.activeSession = null; s.activeRoutineRun = null; }
      if (kind === 'history') {
        s.history = [];
        // Recurring tasks lose their "done for now" state together with the history behind it.
        s.tasks.forEach((t) => { if (t.recurrence && t.recurrence.type !== 'none') t.lastCompletedAt = null; });
      }
    }, { scope: 'reset' });
    UI.toast('Done — ' + labels[kind] + ' cleared');
  }

  async function clearAll() {
    const ok = await UI.confirm({
      title: 'Clear all data?',
      message: 'Rooms, tasks, history and settings will be permanently deleted from this browser, and setup will start again.',
      confirmLabel: 'Clear everything',
      extra: '<label class="choice" style="margin-top:4px"><input type="checkbox" name="sure"><span>' + icon('check') + '</span><span>I understand this cannot be undone</span></label>',
    });
    if (!ok) return;
    if (!ok.sure) { UI.toast('Tick the confirmation box to clear everything.', { type: 'error' }); return; }
    HRP.storage.clear();
    db().replace(db().emptyState(), { scope: 'clear' });
    HRP.app.applyTheme();
    HRP.router.go('/dashboard');
    HRP.onboarding.open();
  }

  function storageSize() {
    try { return new Blob([JSON.stringify(db().state)]).size; } catch (e) { return 0; }
  }

  /* ---------- Profile quick menu ---------- */
  function profileMenu(anchor) {
    const s = db().state.settings;
    UI.menu(anchor, [
      { label: 'Settings', icon: 'settings', onClick: () => HRP.router.go('/settings') },
      { label: s.theme === 'dark' ? 'Light mode' : 'Dark mode', icon: s.theme === 'dark' ? 'sun' : 'moon', onClick: () => HRP.app.toggleTheme() },
      { label: 'Export backup', icon: 'download', onClick: exportBackup },
      { sep: true },
      { label: 'Run setup again', icon: 'wand-sparkles', onClick: () => HRP.onboarding.open({ rerun: true }) },
    ], { header: '<div class="profile-name">' + esc(s.displayName || 'Welcome') + '</div><div class="profile-home">' + esc(s.homeName || 'My Home') + '</div>' });
  }

  /* ---------- Settings view ---------- */
  const view = {
    title: 'Settings',
    nav: 'settings',
    render(el) {
      const s = db().state;
      const st = s.settings;
      const kb = (storageSize() / 1024).toFixed(1);
      const row = (label, hint, control) => '<div class="row-between" style="padding:14px 0;border-bottom:1px solid var(--border);flex-wrap:wrap"><div style="min-width:200px;flex:1"><div class="label">' + label + '</div>' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div><div style="flex:0 1 280px;min-width:200px">' + control + '</div></div>';

      el.innerHTML =
        '<div class="view" id="settingsView">' +
          '<div class="page-head"><div class="page-head-text"><h1>Settings</h1><p class="page-sub">Make the planner yours. Changes save automatically.</p></div></div>' +
          '<div class="grid grid-2" style="align-items:start">' +
            '<div class="stack">' +
              '<section class="card card-pad"><h2>Profile</h2>' +
                '<div class="field" style="margin-top:16px"><label class="label" for="st-name">Display name</label><input class="input" id="st-name" data-fk="st-name" maxlength="40" value="' + esc(st.displayName) + '" placeholder="What should we call you?"></div>' +
                '<div class="field" style="margin-top:14px"><label class="label" for="st-home">Home name</label><input class="input" id="st-home" data-fk="st-home" maxlength="60" value="' + esc(st.homeName) + '" placeholder="e.g. Our Apartment"></div>' +
              '</section>' +
              '<section class="card card-pad"><h2>Preferences</h2>' +
                row('Theme', 'Easy on the eyes, day or night.', '<div class="tabs" role="radiogroup" aria-label="Theme">' +
                  ['light', 'dark'].map((t) => '<button class="tab" type="button" role="radio" data-theme-set="' + t + '" data-fk="theme-' + t + '" aria-checked="' + (st.theme === t) + '">' + icon(t === 'light' ? 'sun' : 'moon') + (t === 'light' ? 'Light' : 'Dark') + '</button>').join('') + '</div>') +
                row('Colour theme', 'Pick the calm colour you like best.', '<div class="swatches" role="radiogroup" aria-label="Colour theme">' +
                  [['sage', 'Sage'], ['sand', 'Sand'], ['ocean', 'Ocean'], ['lavender', 'Lavender']].map(([k, l]) => '<button class="swatch sw-' + k + '" type="button" role="radio" data-accent-set="' + k + '" data-fk="acc-' + k + '" aria-checked="' + ((st.accent || 'sage') === k) + '"><span class="swatch-dot" aria-hidden="true"></span>' + l + '</button>').join('') + '</div>') +
                row('Date format', null, '<label class="sr-only" for="st-date">Date format</label><select class="select" id="st-date" data-fk="st-date" data-setting="dateFormat">' + UI.options(DATE_FORMATS.map((f) => ({ value: f, label: sampleDate(f) })), st.dateFormat) + '</select>') +
                row('Time format', null, '<label class="sr-only" for="st-time">Time format</label><select class="select" id="st-time" data-fk="st-time" data-setting="timeFormat">' + UI.options([{ value: '12h', label: '12-hour (2:30 PM)' }, { value: '24h', label: '24-hour (14:30)' }], st.timeFormat) + '</select>') +
                row('Week starts on', 'Used by weekly views and charts.', '<label class="sr-only" for="st-week">Week starts on</label><select class="select" id="st-week" data-fk="st-week" data-setting="weekStart" data-num>' + UI.options([{ value: 0, label: 'Sunday' }, { value: 1, label: 'Monday' }, { value: 6, label: 'Saturday' }], st.weekStart) + '</select>') +
                row('Currency', 'For shopping and supply costs.', '<label class="sr-only" for="st-cur">Currency</label><select class="select" id="st-cur" data-fk="st-cur" data-setting="currency">' + UI.options(db().CURRENCIES.indexOf(st.currency) === -1 ? db().CURRENCIES.concat([st.currency]) : db().CURRENCIES, st.currency) + '</select>') +
                row('Default cleaning rhythm', 'Used for new starter checklists.', '<label class="sr-only" for="st-freq">Default cleaning rhythm</label><select class="select" id="st-freq" data-fk="st-freq" data-setting="cleaningFrequency">' + UI.options(HRP.onboarding.FREQUENCIES.map((f) => ({ value: f.value, label: f.label })), st.cleaningFrequency) + '</select>') +
              '</section>' +
            '</div>' +
            '<div class="stack">' +
              '<section class="card card-pad"><h2>Backup &amp; restore</h2>' +
                '<p class="muted text-sm" style="margin-top:6px">Your data is stored only in this browser on this device. It does not sync between browsers or devices — use a backup file to move it or keep it safe.</p>' +
                (location.protocol === 'file:' ? '<div class="banner" style="margin:14px 0 0">' + icon('triangle-alert') + '<span>You’re running the planner from a file on your computer. Some browsers keep data for local files less reliably than for websites — for everyday use, open the hosted version and export a backup now and then.</span></div>' : '') +
                '<div class="row" style="margin-top:16px;flex-wrap:wrap">' +
                  '<button class="btn btn-primary" type="button" data-act="export">' + icon('download') + 'Export backup</button>' +
                  '<label class="btn" for="st-import" style="cursor:pointer">' + icon('upload') + 'Import backup</label>' +
                  '<input type="file" id="st-import" accept="application/json,.json" class="sr-only">' +
                '</div>' +
                '<p class="hint" style="margin-top:12px">Using about ' + kb + ' KB of browser storage · ' + U.plural(s.rooms.length, 'room') + ' · ' + U.plural(s.tasks.length, 'task') + ' · ' + U.plural(s.history.length, 'history entry', 'history entries') + '</p>' +
              '</section>' +
              '<section class="card card-pad"><h2>Reset</h2><p class="muted text-sm" style="margin-top:6px">Start a section fresh. You’ll always be asked to confirm.</p>' +
                '<div class="row" style="margin-top:16px;flex-wrap:wrap">' +
                  '<button class="btn btn-sm" type="button" data-reset="tasks">' + icon('list-x') + 'Clear tasks</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="rooms">' + icon('house') + 'Clear rooms</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="history">' + icon('history') + 'Clear history</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="daily">' + icon('sunrise') + 'Clear daily resets</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="plans">' + icon('calendar-x-2') + 'Clear weekly &amp; monthly plans</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="focus">' + icon('timer') + 'Clear challenge &amp; session history</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="shopping">' + icon('shopping-basket') + 'Clear shopping</button>' +
                  '<button class="btn btn-sm" type="button" data-reset="goals">' + icon('target') + 'Clear goals</button>' +
                  '<button class="btn btn-sm" type="button" data-act="rerun">' + icon('wand-sparkles') + 'Run setup again</button>' +
                '</div>' +
                '<div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border)"><button class="btn btn-sm btn-danger" type="button" data-act="clear">' + icon('trash-2') + 'Clear all data</button></div>' +
              '</section>' +
              '<section class="card card-pad"><h2>About</h2><p class="muted text-sm" style="margin-top:6px">ADHD Home Reset Planner · version 1.0 · data schema v' + db().SCHEMA_VERSION + '. Works offline; your data never leaves this browser. This is an organization tool, not a medical product or treatment.</p>' +
                '<p class="hint" style="margin-top:8px">Keyboard shortcuts: <kbd>/</kbd> search · <kbd>n</kbd> new task · <kbd>Esc</kbd> close dialogs.</p></section>' +
            '</div>' +
          '</div>' +
        '</div>';

      const v = el.querySelector('#settingsView');
      const saveText = (key) => U.debounce((e) => setSetting(key, e.target.value.trim(), { noRender: true }), 400);
      v.querySelector('#st-name').addEventListener('input', saveText('displayName'));
      v.querySelector('#st-home').addEventListener('input', saveText('homeName'));
      v.addEventListener('change', (e) => {
        const sel = e.target.closest('[data-setting]');
        if (sel) setSetting(sel.getAttribute('data-setting'), sel.hasAttribute('data-num') ? Number(sel.value) : sel.value);
        if (e.target.id === 'st-import') { importBackup(e.target.files[0]); e.target.value = ''; }
      });
      v.addEventListener('click', (e) => {
        const ac = e.target.closest('[data-accent-set]');
        if (ac) { HRP.app.setAccent(ac.getAttribute('data-accent-set')); return; }
        const t = e.target.closest('[data-theme-set]');
        if (t) { HRP.app.setTheme(t.getAttribute('data-theme-set')); return; }
        const r = e.target.closest('[data-reset]');
        if (r) { resetModule(r.getAttribute('data-reset')); return; }
        const a = e.target.closest('[data-act]');
        if (!a) return;
        const act = a.getAttribute('data-act');
        if (act === 'export') exportBackup();
        else if (act === 'clear') clearAll();
        else if (act === 'rerun') HRP.onboarding.open({ rerun: true });
      });
    },
  };

  HRP.settings = { view, exportBackup, importBackup, profileMenu, setSetting };
})(window);
