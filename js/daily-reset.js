/* ==========================================================================
   daily-reset.js — morning / afternoon / evening reset checklist.

   • The checklist *template* lives in state.dailyTemplate.
   • Each calendar day gets its own record in state.dailyResets:
       { date, done: { itemId: { at, title, period } }, total }
     Titles are snapshotted, so editing the template later never rewrites
     past days. Only today's record can be changed from the UI.
   • A new day needs no "reset": a new date simply has no record yet.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const STREAK_THRESHOLD = 50; // % of the reset that makes a day count

  /* ---------- Model ---------- */
  const template = (s) => (s || db().state).dailyTemplate;
  const recordFor = (date, s) => (s || db().state).dailyResets.find((r) => r.date === date) || null;

  function progress(date, s) {
    const st = s || db().state;
    const rec = recordFor(date, st);
    if (date === U.today()) {
      const tpl = template(st);
      const done = rec ? tpl.filter((i) => rec.done[i.id]).length : 0;
      return { done, total: tpl.length, pct: U.pct(done, tpl.length) };
    }
    if (!rec) return { done: 0, total: 0, pct: 0 };
    const done = Object.keys(rec.done).length;
    const total = Math.max(rec.total, done);
    return { done, total, pct: U.pct(done, total) };
  }

  const counts = (date, s) => progress(date, s).pct >= STREAK_THRESHOLD && progress(date, s).done > 0;

  /** Current streak (today counts once it qualifies; until then yesterday keeps it alive) and best run. */
  function streak(s) {
    const st = s || db().state;
    let day = U.today();
    if (!counts(day, st)) day = U.addDays(day, -1);
    let current = 0;
    while (counts(day, st) && current < 3660) { current++; day = U.addDays(day, -1); }
    let best = 0, run = 0, prev = null;
    st.dailyResets.forEach((r) => {
      if (!counts(r.date, st)) { run = 0; prev = r.date; return; }
      run = prev && U.diffDays(prev, r.date) === 1 && run > 0 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = r.date;
    });
    return { current, best: Math.max(best, current) };
  }

  function ensureToday(draft) {
    const d = U.today();
    let rec = draft.dailyResets.find((r) => r.date === d);
    if (!rec) { rec = { date: d, done: {}, total: draft.dailyTemplate.length }; draft.dailyResets.push(rec); draft.dailyResets.sort((a, b) => a.date.localeCompare(b.date)); }
    return rec;
  }

  /** Keep today's record in step with template edits (past days are left untouched). */
  function syncToday(draft) {
    const rec = draft.dailyResets.find((r) => r.date === U.today());
    if (!rec) return;
    const ids = new Set(draft.dailyTemplate.map((i) => i.id));
    Object.keys(rec.done).forEach((k) => { if (!ids.has(k)) delete rec.done[k]; });
    rec.total = draft.dailyTemplate.length;
  }

  function toggle(itemId) {
    let completedAll = false;
    db().update((s) => {
      const item = s.dailyTemplate.find((i) => i.id === itemId);
      if (!item) return;
      const rec = ensureToday(s);
      rec.total = s.dailyTemplate.length;
      if (rec.done[itemId]) delete rec.done[itemId];
      else {
        rec.done[itemId] = { at: U.nowISO(), title: item.title, period: item.period };
        completedAll = s.dailyTemplate.every((i) => rec.done[i.id]);
      }
    }, { scope: 'daily' });
    if (completedAll) UI.celebrate({ size: 'big' });
    if (completedAll) UI.toast('Daily reset complete. That’s a calmer home tonight.', { icon: 'party-popper', duration: 5000 });
  }

  async function resetToday() {
    const p = progress(U.today());
    if (!p.done) { UI.toast('Today’s checklist is already empty'); return; }
    const ok = await UI.confirm({ title: 'Clear today’s checklist?', message: 'Your ' + U.plural(p.done, 'tick') + ' for today will be removed. Previous days are not affected.', confirmLabel: 'Clear today' });
    if (!ok) return;
    db().update((s) => { s.dailyResets = s.dailyResets.filter((r) => r.date !== U.today()); }, { scope: 'daily' });
    UI.toast('Today’s checklist is fresh again', { icon: 'rotate-ccw' });
  }

  function openItemForm(id, period) {
    const existing = id ? template().find((i) => i.id === id) : null;
    const it = existing || { title: '', period: period || 'morning', duration: 5 };
    UI.modal({
      size: 'sm',
      title: existing ? 'Edit reset task' : 'Add reset task',
      body: '<form id="drForm" novalidate>' +
        '<div class="field"><label class="label" for="dr-title">Task</label><input class="input" id="dr-title" name="title" maxlength="100" value="' + esc(it.title) + '" placeholder="e.g. Water the plants"></div>' +
        '<div class="field-row" style="margin-top:14px">' +
          '<div class="field"><label class="label" for="dr-period">Time of day</label><select class="select" id="dr-period" name="period">' + UI.options(db().PERIODS, it.period) + '</select></div>' +
          '<div class="field"><label class="label" for="dr-dur">Minutes</label><input class="input" type="number" min="0" max="240" id="dr-dur" name="duration" value="' + esc(it.duration) + '"></div>' +
        '</div></form>',
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="drForm">' + (existing ? 'Save' : 'Add') + '</button>',
      initialFocus: '#dr-title',
      onMount(el, close) {
        el.querySelector('#drForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const title = String(f.get('title') || '').trim();
          if (!title) { UI.fieldError(e.target, 'title', 'Give the task a short name.'); return; }
          const data = { title: title.slice(0, 100), period: String(f.get('period')), duration: U.clamp(Math.round(Number(f.get('duration')) || 0), 0, 240) };
          db().update((s) => {
            if (existing) Object.assign(s.dailyTemplate.find((i) => i.id === id), data);
            else s.dailyTemplate.push(Object.assign({ id: U.uid('d') }, data));
            // Keep today's snapshot title current for an edited item.
            const rec = s.dailyResets.find((r) => r.date === U.today());
            if (existing && rec && rec.done[id]) Object.assign(rec.done[id], { title: data.title, period: data.period });
            syncToday(s);
          }, { scope: 'daily' });
          close('saved');
        });
      },
    });
  }

  async function removeItem(id) {
    const it = template().find((i) => i.id === id);
    if (!it) return;
    const ok = await UI.confirm({ title: 'Remove “' + it.title + '”?', message: 'It will disappear from your daily checklist from today on. Past days keep their record.', confirmLabel: 'Remove' });
    if (!ok) return;
    db().update((s) => { s.dailyTemplate = s.dailyTemplate.filter((i) => i.id !== id); syncToday(s); }, { scope: 'daily' });
  }

  function move(id, dir) {
    db().update((s) => {
      const list = s.dailyTemplate;
      const idx = list.findIndex((i) => i.id === id);
      if (idx < 0) return;
      const period = list[idx].period;
      // find neighbour within the same period
      let j = idx + dir;
      while (j >= 0 && j < list.length && list[j].period !== period) j += dir;
      if (j < 0 || j >= list.length) return;
      const tmp = list[idx]; list[idx] = list[j]; list[j] = tmp;
    }, { scope: 'daily' });
  }

  async function restoreDefaults() {
    const ok = await UI.confirm({ title: 'Restore the default checklist?', message: 'Your daily checklist will go back to the 12 default tasks. Past days keep their record.', confirmLabel: 'Restore defaults', danger: false, icon: 'rotate-ccw' });
    if (!ok) return;
    db().update((s) => { s.dailyTemplate = db().defaultDailyTemplate(); syncToday(s); }, { scope: 'daily' });
  }

  /* ---------- View ---------- */
  let editing = false;
  const currentPeriod = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };

  function dayDots(s) {
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(U.addDays(U.today(), -i));
    return '<div class="day-dots">' + days.map((d) => {
      const p = progress(d, s);
      const lvl = !p.done ? 0 : p.pct >= 100 ? 3 : p.pct >= STREAK_THRESHOLD ? 2 : 1;
      return '<a class="day-dot lvl-' + lvl + (d === U.today() ? ' is-today' : '') + '" href="#/daily-reset?date=' + d + '" title="' + esc(U.formatDate(d)) + ': ' + p.done + '/' + p.total + '">' +
        '<span class="dd-k">' + U.WEEKDAYS[U.parseDate(d).getDay()][0] + '</span><span class="dd-v">' + (p.done ? p.pct + '%' : '–') + '</span></a>';
    }).join('') + '</div>';
  }

  function renderToday(s) {
    const rec = recordFor(U.today(), s);
    const cur = currentPeriod();
    return db().PERIODS.map((p) => {
      const items = template(s).filter((i) => i.period === p.value);
      const doneN = items.filter((i) => rec && rec.done[i.id]).length;
      return '<section class="card period-card' + (p.value === cur ? ' is-now' : '') + '" aria-labelledby="pd-' + p.value + '">' +
        '<div class="card-head"><div class="row" style="gap:10px"><span class="stat-icon">' + icon(p.icon) + '</span><div><h2 id="pd-' + p.value + '">' + p.label + (p.value === cur ? ' <span class="badge badge-success" style="margin-left:6px">Now</span>' : '') + '</h2>' +
          '<p class="card-sub">' + doneN + ' of ' + items.length + ' done</p></div></div>' +
          (editing ? '<button class="btn btn-sm btn-sage" type="button" data-dr-add="' + p.value + '">' + icon('plus') + 'Add</button>' : '') + '</div>' +
        '<div class="card-body">' + UI.progressBar(U.pct(doneN, items.length), { cls: 'thin success', label: p.label + ' progress' }) +
          (items.length ? '<ul class="task-list" style="margin-top:6px">' + items.map((i, idx) => {
            const done = rec && rec.done[i.id];
            return '<li class="task-item' + (done ? ' done' : '') + '">' +
              '<label class="check check-lg"><input type="checkbox" data-dr-toggle="' + esc(i.id) + '" data-fk="dr-' + esc(i.id) + '"' + (done ? ' checked' : '') + ' aria-label="' + esc(i.title) + '">' + icon('check') + '</label>' +
              '<div class="task-main"><span class="task-title">' + esc(i.title) + '</span><div class="task-meta">' +
                (done ? '<span class="m today">' + icon('circle-check') + 'Done ' + esc(U.formatTime(done.at)) + '</span>' : '') +
                (i.duration ? '<span class="m">' + icon('clock') + esc(U.formatDuration(i.duration)) + '</span>' : '') + '</div></div>' +
              (editing ? '<div class="task-actions">' +
                '<button class="icon-btn icon-btn-sm" type="button" data-dr-move="' + esc(i.id) + '" data-dir="-1" aria-label="Move up"' + (idx === 0 ? ' disabled' : '') + '>' + icon('arrow-up') + '</button>' +
                '<button class="icon-btn icon-btn-sm" type="button" data-dr-move="' + esc(i.id) + '" data-dir="1" aria-label="Move down"' + (idx === items.length - 1 ? ' disabled' : '') + '>' + icon('arrow-down') + '</button>' +
                '<button class="icon-btn icon-btn-sm" type="button" data-dr-edit="' + esc(i.id) + '" aria-label="Edit ' + esc(i.title) + '">' + icon('pencil') + '</button>' +
                '<button class="icon-btn icon-btn-sm danger" type="button" data-dr-del="' + esc(i.id) + '" aria-label="Remove ' + esc(i.title) + '">' + icon('trash-2') + '</button></div>' : '') +
            '</li>';
          }).join('') + '</ul>'
          : UI.emptyState({ compact: true, icon: p.icon, title: 'Nothing in the ' + p.label.toLowerCase(), text: editing ? 'Add a small task, or leave this part of the day free.' : 'Use Customize to add tasks here.' })) +
        '</div></section>';
    }).join('');
  }

  function renderPast(date, s) {
    const rec = recordFor(date, s);
    const p = progress(date, s);
    if (!rec || !p.done) {
      return '<section class="card" style="grid-column:1/-1">' + UI.emptyState({ icon: 'calendar-x-2', title: 'No reset recorded', text: 'Nothing was ticked off on ' + U.formatDate(date) + '. That’s fine — every day is a fresh start.' }) + '</section>';
    }
    const entries = Object.keys(rec.done).map((k) => Object.assign({ id: k }, rec.done[k])).sort((a, b) => a.at.localeCompare(b.at));
    return db().PERIODS.map((pd) => {
      const list = entries.filter((e) => e.period === pd.value);
      return '<section class="card"><div class="card-head"><div class="row" style="gap:10px"><span class="stat-icon">' + icon(pd.icon) + '</span><div><h2>' + pd.label + '</h2><p class="card-sub">' + U.plural(list.length, 'task') + ' done</p></div></div></div>' +
        '<div class="card-body">' + (list.length ? '<ul class="task-list">' + list.map((e) =>
          '<li class="task-item done"><span class="tl-icon">' + icon('check') + '</span><div class="task-main"><span class="task-title" style="text-decoration:none;color:var(--text)">' + esc(e.title) + '</span><div class="task-meta"><span class="m">' + icon('clock') + esc(U.formatTime(e.at)) + '</span></div></div></li>').join('') + '</ul>'
          : '<p class="muted text-sm">Nothing recorded.</p>') + '</div></section>';
    }).join('');
  }

  const view = {
    title: 'Daily Reset',
    nav: 'daily-reset',
    render(el, params) {
      const s = db().state;
      const today = U.today();
      let date = params.query.get('date') || today;
      if (!U.isValidDate(date) || date > today) date = today;
      const isToday = date === today;
      if (!isToday) editing = false;
      const p = progress(date, s);
      const st = streak(s);
      const rec = recordFor(today, s);
      const left = isToday ? template(s).filter((i) => !(rec && rec.done[i.id])).reduce((a, i) => a + (i.duration || 0), 0) : 0;
      const history = s.dailyResets.filter((r) => r.date < today).slice(-14).reverse();

      el.innerHTML =
        '<div class="view" id="drView">' +
          '<div class="page-head"><div class="page-head-text"><h1>Daily Reset</h1><p class="page-sub">' + (isToday ? 'Small resets through the day keep things from piling up.' : 'Record for ' + esc(U.WEEKDAYS[U.parseDate(date).getDay()]) + ', ' + esc(U.formatDate(date))) + '</p></div>' +
            '<div class="page-actions">' +
              '<div class="date-nav"><a class="icon-btn bordered" href="#/daily-reset?date=' + U.addDays(date, -1) + '" aria-label="Previous day">' + icon('chevron-left') + '</a>' +
              '<span class="date-nav-label">' + (isToday ? 'Today' : esc(U.formatDate(date, { short: true }))) + '</span>' +
              (isToday ? '<span class="icon-btn bordered" aria-disabled="true" style="opacity:.4">' + icon('chevron-right') + '</span>' : '<a class="icon-btn bordered" href="#/daily-reset?date=' + U.addDays(date, 1) + '" aria-label="Next day">' + icon('chevron-right') + '</a>') + '</div>' +
              (isToday ? '<button class="btn' + (editing ? ' btn-primary' : '') + '" type="button" data-dr="edit" aria-pressed="' + editing + '">' + icon(editing ? 'check' : 'settings-2') + (editing ? 'Done customizing' : 'Customize') + '</button>'
                : '<a class="btn btn-primary" href="#/daily-reset">Back to today</a>') +
            '</div></div>' +

          '<section class="card dr-summary">' +
            UI.ring(p.pct, 104, 10, p.pct + '%') +
            '<div class="dr-sum-main"><h2>' + (p.total ? p.done + ' of ' + p.total + ' done' : 'No checklist yet') + '</h2>' +
              '<p class="muted text-sm">' + (isToday ? (p.total && p.done === p.total ? 'All done for today. Enjoy the calm.' : left ? 'About ' + U.formatDuration(left) + ' left — pick any one to start.' : 'Tick things off as you go.') : 'Past days are kept as a record and can’t be changed.') + '</p>' +
              dayDots(s) + '</div>' +
            '<div class="dr-streak"><span class="dr-flame">' + icon('flame') + '</span><div><strong>' + st.current + '</strong><span>day streak</span></div>' +
              '<p class="text-xs muted">Best: ' + U.plural(st.best, 'day') + '<br>Days count at ' + STREAK_THRESHOLD + '%+</p></div>' +
          '</section>' +

          (editing ? '<div class="banner" style="background:var(--sage-soft);border-color:transparent;margin-top:20px">' + icon('settings-2') + '<span>Changes apply from today. Past days keep their record.</span><button class="btn btn-sm" type="button" data-dr="defaults" style="margin-left:auto">' + icon('rotate-ccw') + 'Restore defaults</button></div>' : '') +

          '<div class="grid grid-3 dr-periods" style="margin-top:20px;align-items:start">' + (isToday ? renderToday(s) : renderPast(date, s)) + '</div>' +

          '<div class="grid grid-2" style="margin-top:20px;align-items:start">' +
            '<section class="card"><div class="card-head"><div><h2>Recent days</h2><p class="card-sub">Each day is saved separately</p></div></div><div class="card-body">' +
              (history.length ? '<div class="rp-list">' + history.map((r) => { const hp = progress(r.date, s); return '<a class="rp-item" href="#/daily-reset?date=' + r.date + '"><span class="room-icon" style="width:34px;height:34px;border-radius:10px">' + icon(hp.pct >= 100 ? 'circle-check' : 'calendar') + '</span><div class="rp-body"><div class="rp-top"><span class="rp-name">' + esc(U.WEEKDAYS[U.parseDate(r.date).getDay()]) + ', ' + esc(U.formatDate(r.date, { short: true })) + '</span><span class="rp-num">' + hp.done + '/' + hp.total + ' · ' + hp.pct + '%</span></div>' + UI.progressBar(hp.pct, { cls: 'thin' }) + '</div></a>'; }).join('') + '</div>'
                : UI.emptyState({ compact: true, icon: 'history', title: 'Your history starts today', text: 'Each day you tick something off is saved here.' })) +
            '</div></section>' +
            '<section class="card card-pad"><h2>Make it easier</h2><ul class="tips">' +
              '<li>' + icon('timer') + '<span>Set a 10-minute timer and stop when it rings — even if you’re not finished.</span></li>' +
              '<li>' + icon('music') + '<span>Pair a reset with something you enjoy, like a favourite playlist or podcast.</span></li>' +
              '<li>' + icon('target') + '<span>Don’t aim for 100%. Half your reset still counts toward your streak.</span></li>' +
              '<li>' + icon('settings-2') + '<span>Too long? Remove tasks with Customize. A short list you actually use beats a long one.</span></li>' +
            '</ul>' + (isToday ? '<button class="btn btn-sm btn-ghost" type="button" data-dr="reset" style="margin-top:12px">' + icon('rotate-ccw') + 'Clear today’s ticks</button>' : '') + '</section>' +
          '</div>' +
        '</div>';

      const v = el.querySelector('#drView');
      v.addEventListener('change', (e) => { const t = e.target.closest('[data-dr-toggle]'); if (t) toggle(t.getAttribute('data-dr-toggle')); });
      v.addEventListener('click', (e) => {
        const a = e.target.closest('[data-dr]');
        if (a) {
          const act = a.getAttribute('data-dr');
          if (act === 'edit') { editing = !editing; HRP.router.render(false); }
          else if (act === 'reset') resetToday();
          else if (act === 'defaults') restoreDefaults();
          return;
        }
        const add = e.target.closest('[data-dr-add]'); if (add) { openItemForm(null, add.getAttribute('data-dr-add')); return; }
        const ed = e.target.closest('[data-dr-edit]'); if (ed) { openItemForm(ed.getAttribute('data-dr-edit')); return; }
        const del = e.target.closest('[data-dr-del]'); if (del) { removeItem(del.getAttribute('data-dr-del')); return; }
        const mv = e.target.closest('[data-dr-move]'); if (mv) move(mv.getAttribute('data-dr-move'), Number(mv.getAttribute('data-dir')));
      });
    },
  };

  HRP.daily = { view, progress, streak, toggle, recordFor, STREAK_THRESHOLD };
})(window);
