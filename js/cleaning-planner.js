/* ==========================================================================
   cleaning-planner.js — scheduling calendar (day / week / month).

   Shows real task occurrences (due, overdue), projected repeats of recurring
   tasks (display-only), and completed work from history. Add tasks from any
   date; reschedule by drag-and-drop (desktop) or the Reschedule dialog
   (keyboard / touch). Also exports the month-grid renderer used by the
   Monthly Planner.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  /* ---------- Shared calendar helpers ---------- */
  const weekStart = () => Number(db().state.settings.weekStart) || 0;
  const monthOf = (date) => date.slice(0, 7);
  const firstOfMonth = (date) => date.slice(0, 7) + '-01';
  const lastOfMonth = (date) => { const d = U.parseDate(firstOfMonth(date)); return U.toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  const monthTitle = (date) => { const d = U.parseDate(date); return U.MONTHS[d.getMonth()] + ' ' + d.getFullYear(); };

  function weekdayHeaders(short) {
    const out = [];
    for (let i = 0; i < 7; i++) { const n = U.WEEKDAYS[(weekStart() + i) % 7]; out.push(short ? n.slice(0, 1) : n.slice(0, 3)); }
    return out;
  }

  function monthRange(date) {
    const start = U.startOfWeek(firstOfMonth(date), weekStart());
    const last = lastOfMonth(date);
    const weeks = Math.ceil((U.diffDays(start, last) + 1) / 7);
    return { start, end: U.addDays(start, weeks * 7 - 1), weeks };
  }

  function groupByDate(list) {
    const map = {};
    list.forEach((o) => { (map[o.date] = map[o.date] || []).push(o); });
    return map;
  }

  function chip(o) {
    const id = o.task ? o.task.id : '';
    const draggable = (o.kind === 'due' || o.kind === 'overdue') && o.task;
    const label = esc(o.title);
    const kindLabel = { due: 'Due', overdue: 'Overdue', projected: 'Repeats', done: 'Done' }[o.kind];
    return '<button class="cal-chip kind-' + o.kind + '" type="button"' + (id ? ' data-cal-task="' + esc(id) + '"' : '') +
      (draggable ? ' draggable="true" data-drag="' + esc(id) + '"' : '') +
      ' title="' + kindLabel + ': ' + label + '" aria-label="' + kindLabel + ': ' + label + '">' +
      (o.kind === 'done' ? icon('check') : o.kind === 'projected' ? icon('repeat') : '') + '<span class="truncate">' + label + '</span></button>';
  }

  /**
   * Month grid. opts: { date, compact, maxChips, selected }
   * Day cells carry data-cal-day so callers can bind clicks/drops.
   */
  function monthGrid(opts) {
    const { start, weeks } = monthRange(opts.date);
    const month = monthOf(opts.date);
    const occ = groupByDate(T.occurrences(start, U.addDays(start, weeks * 7 - 1)));
    const max = opts.maxChips || 3;
    const today = U.today();
    let cells = '';
    for (let i = 0; i < weeks * 7; i++) {
      const d = U.addDays(start, i);
      const list = occ[d] || [];
      const out = monthOf(d) !== month;
      const open = list.filter((o) => o.kind !== 'done').length;
      cells += '<div class="cal-day' + (out ? ' is-out' : '') + (d === today ? ' is-today' : '') + (d === opts.selected ? ' is-selected' : '') + '" data-cal-day="' + d + '" role="group" aria-label="' + esc(U.formatDate(d)) + ', ' + U.plural(list.length, 'item') + '">' +
        '<div class="cal-day-head"><button class="cal-date" type="button" data-cal-open="' + d + '" aria-label="Open ' + esc(U.formatDate(d)) + '">' + U.parseDate(d).getDate() + '</button>' +
          (opts.compact ? '' : '<button class="cal-add" type="button" data-cal-add="' + d + '" aria-label="Add task on ' + esc(U.formatDate(d)) + '">' + icon('plus') + '</button>') + '</div>' +
        '<div class="cal-chips">' + list.slice(0, max).map(chip).join('') +
          (list.length > max ? '<button class="cal-more" type="button" data-cal-open="' + d + '">+' + (list.length - max) + ' more</button>' : '') + '</div>' +
        (list.length ? '<div class="cal-dots" aria-hidden="true">' + (open ? '<span class="cd-open">' + open + '</span>' : '') + (list.length - open ? '<span class="cd-done">' + icon('check') + '</span>' : '') + '</div>' : '') +
      '</div>';
    }
    return '<div class="cal-month' + (opts.compact ? ' compact' : '') + '" role="region" aria-label="' + esc(monthTitle(opts.date)) + ' calendar">' +
      '<div class="cal-head" aria-hidden="true">' + weekdayHeaders().map((h) => '<div>' + h + '</div>').join('') + '</div>' +
      '<div class="cal-grid">' + cells + '</div></div>';
  }

  /** Wire chip clicks, add buttons and drag-and-drop rescheduling inside root. */
  function bindCalendar(root, onOpenDay) {
    root.addEventListener('click', (e) => {
      const add = e.target.closest('[data-cal-add]');
      if (add) { T.openForm(null, { dueDate: add.getAttribute('data-cal-add') }); return; }
      const open = e.target.closest('[data-cal-open]');
      if (open) { onOpenDay(open.getAttribute('data-cal-open')); return; }
      const c = e.target.closest('[data-cal-task]');
      if (c) { T.openForm(c.getAttribute('data-cal-task')); return; }
      // Tapping empty space in a month cell opens that day (big touch target on phones).
      const cell = e.target.closest('.cal-day[data-cal-day]');
      if (cell && !e.target.closest('button, a')) onOpenDay(cell.getAttribute('data-cal-day'));
    });
    let dragId = null;
    root.addEventListener('dragstart', (e) => {
      const c = e.target.closest('[data-drag]');
      if (!c) return;
      dragId = c.getAttribute('data-drag');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragId); } catch (err) { /* ignore */ }
      c.classList.add('dragging');
    });
    root.addEventListener('dragend', (e) => {
      const c = e.target.closest('[data-drag]'); if (c) c.classList.remove('dragging');
      root.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
      dragId = null;
    });
    root.addEventListener('dragover', (e) => {
      const day = e.target.closest('[data-cal-day]');
      if (!day || !dragId) return;
      e.preventDefault();
      root.querySelectorAll('.drop-target').forEach((x) => { if (x !== day) x.classList.remove('drop-target'); });
      day.classList.add('drop-target');
    });
    root.addEventListener('drop', (e) => {
      const day = e.target.closest('[data-cal-day]');
      if (!day || !dragId) return;
      e.preventDefault();
      const date = day.getAttribute('data-cal-day');
      const t = db().state.tasks.find((x) => x.id === dragId);
      if (t && t.dueDate !== date) T.reschedule(dragId, date);
    });
  }

  /* ---------- Planner view ---------- */
  const cal = { view: 'month', date: null };

  function rangeFor(view, date) {
    if (view === 'day') return { start: date, end: date };
    if (view === 'week') { const s = U.startOfWeek(date, weekStart()); return { start: s, end: U.addDays(s, 6) }; }
    return monthRange(date);
  }

  function titleFor(view, date) {
    if (view === 'day') return (date === U.today() ? 'Today · ' : '') + U.WEEKDAYS[U.parseDate(date).getDay()] + ', ' + U.formatDate(date);
    if (view === 'week') { const r = rangeFor('week', date); return U.formatDate(r.start, { short: true }) + ' – ' + U.formatDate(r.end, { short: true }); }
    return monthTitle(date);
  }

  function shift(view, date, dir) {
    if (view === 'day') return U.addDays(date, dir);
    if (view === 'week') return U.addDays(date, 7 * dir);
    return U.addMonths(firstOfMonth(date), dir);
  }

  function dayRow(o) {
    if (o.kind === 'due' || o.kind === 'overdue') return T.renderItem(o.task);
    if (o.kind === 'projected') {
      return '<li class="task-item is-projected"><span class="tl-icon" style="background:var(--bg-2);color:var(--text-2)">' + icon('repeat') + '</span>' +
        '<div class="task-main"><button class="task-title-btn task-title" type="button" data-task-edit="' + esc(o.task.id) + '">' + esc(o.title) + '</button>' +
        '<div class="task-meta"><span class="m">' + icon(o.task.roomId ? ((T.roomById(o.task.roomId) || {}).icon || 'house') : 'inbox') + esc(T.roomName(o.task.roomId)) + '</span>' +
        '<span class="m">' + icon('repeat') + esc(T.recurrenceLabel(o.task.recurrence)) + ' — scheduled automatically</span>' +
        (o.task.duration ? '<span class="m">' + icon('clock') + esc(U.formatDuration(o.task.duration)) + '</span>' : '') + '</div></div></li>';
    }
    return '<li class="task-item done"><span class="tl-icon">' + icon('check') + '</span><div class="task-main"><span class="task-title">' + esc(o.title) + '</span>' +
      '<div class="task-meta"><span class="m">' + icon('circle-check') + 'Completed ' + esc(U.formatTime(o.history.at)) + '</span>' +
      (o.history.roomName ? '<span class="m">' + icon('house') + esc(o.history.roomName) + '</span>' : '') + '</div></div></li>';
  }

  function renderDay(date) {
    const list = T.occurrences(date, date);
    const open = list.filter((o) => o.kind === 'due' || o.kind === 'overdue');
    const proj = list.filter((o) => o.kind === 'projected');
    const done = list.filter((o) => o.kind === 'done');
    const minutes = open.concat(proj).reduce((a, o) => a + ((o.task && o.task.duration) || 0), 0);
    const dr = date <= U.today() ? HRP.daily.progress(date) : null;
    return '<div class="cal-dayview">' +
      '<div class="row-between" style="flex-wrap:wrap;margin-bottom:8px"><p class="muted text-sm">' + U.plural(open.length + proj.length, 'task') + ' scheduled' + (minutes ? ' · about ' + esc(U.formatDuration(minutes)) : '') + (done.length ? ' · ' + done.length + ' done' : '') + '</p>' +
        '<button class="btn btn-sm btn-sage" type="button" data-cal-add="' + date + '">' + icon('plus') + 'Add task for this day</button></div>' +
      (dr && dr.total ? '<a class="dr-mini" href="#/daily-reset?date=' + date + '">' + icon('sunrise') + '<span>Daily reset</span>' + UI.progressBar(dr.pct, { cls: 'thin success' }) + '<strong>' + dr.done + '/' + dr.total + '</strong></a>' : '') +
      (list.length ? '<ul class="task-list">' + open.concat(proj, done).map(dayRow).join('') + '</ul>'
        : UI.emptyState({ compact: true, icon: 'calendar-check', title: 'Nothing scheduled', text: 'A free day. Add something small if you like.' })) +
    '</div>';
  }

  function renderWeek(date) {
    const r = rangeFor('week', date);
    const occ = groupByDate(T.occurrences(r.start, r.end));
    let cols = '';
    for (let i = 0; i < 7; i++) {
      const d = U.addDays(r.start, i);
      const list = occ[d] || [];
      cols += '<div class="cal-wcol' + (d === U.today() ? ' is-today' : '') + '" data-cal-day="' + d + '" role="group" aria-label="' + esc(U.formatDate(d)) + '">' +
        '<div class="cal-wcol-head"><button class="cal-date-lg" type="button" data-cal-open="' + d + '"><span>' + U.WEEKDAYS[U.parseDate(d).getDay()].slice(0, 3) + '</span><strong>' + U.parseDate(d).getDate() + '</strong></button>' +
          '<button class="cal-add" type="button" data-cal-add="' + d + '" aria-label="Add task on ' + esc(U.formatDate(d)) + '">' + icon('plus') + '</button></div>' +
        '<div class="cal-chips">' + (list.length ? list.map(chip).join('') : '<span class="cal-empty">Free</span>') + '</div></div>';
    }
    return '<div class="cal-week">' + cols + '</div>';
  }

  const view = {
    title: 'Cleaning Planner',
    nav: 'planner',
    render(el, params) {
      const s = db().state;
      const q = params.query;
      if (['day', 'week', 'month'].indexOf(q.get('view')) !== -1) cal.view = q.get('view');
      if (U.isValidDate(q.get('date'))) cal.date = q.get('date');
      if (!cal.date) cal.date = U.today();
      const r = rangeFor(cal.view, cal.view === 'month' ? firstOfMonth(cal.date) : cal.date);
      const occ = T.occurrences(r.start, r.end);
      const d = U.today();
      const overdue = s.tasks.filter((t) => T.isOverdue(t, d)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const inRange = occ.filter((o) => o.kind !== 'done' && (cal.view !== 'month' || monthOf(o.date) === monthOf(cal.date)));
      const doneRange = occ.filter((o) => o.kind === 'done' && (cal.view !== 'month' || monthOf(o.date) === monthOf(cal.date)));
      const mins = inRange.reduce((a, o) => a + ((o.task && o.task.duration) || 0), 0);
      const go = (view, date) => HRP.router.go('/planner?view=' + view + '&date=' + date);

      el.innerHTML = '<div class="view" id="cpView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Cleaning Planner</h1><p class="page-sub">See what’s coming, spread the load, and move things when life happens.</p></div>' +
          '<div class="page-actions"><button class="btn btn-primary" type="button" data-cp="add">' + icon('plus') + 'Add task</button></div></div>' +
        '<section class="card cal-card">' +
          '<div class="cal-toolbar">' +
            '<div class="row" style="gap:6px"><button class="icon-btn bordered" type="button" data-cp="prev" aria-label="Previous ' + cal.view + '">' + icon('chevron-left') + '</button>' +
              '<button class="btn btn-sm" type="button" data-cp="today">Today</button>' +
              '<button class="icon-btn bordered" type="button" data-cp="next" aria-label="Next ' + cal.view + '">' + icon('chevron-right') + '</button></div>' +
            '<h2 class="cal-title" aria-live="polite">' + esc(titleFor(cal.view, cal.date)) + '</h2>' +
            '<div class="tabs" role="tablist" aria-label="Calendar view">' + ['day', 'week', 'month'].map((v) => '<button class="tab" type="button" role="tab" data-cp-view="' + v + '" aria-selected="' + (cal.view === v) + '">' + v.charAt(0).toUpperCase() + v.slice(1) + '</button>').join('') + '</div>' +
          '</div>' +
          '<div class="cal-body">' + (cal.view === 'month' ? monthGrid({ date: cal.date, maxChips: 3 }) : cal.view === 'week' ? renderWeek(cal.date) : renderDay(cal.date)) + '</div>' +
          '<div class="cal-legend"><span><i class="lg lg-due"></i>Due</span><span><i class="lg lg-overdue"></i>Overdue</span><span><i class="lg lg-projected"></i>Repeats (automatic)</span><span><i class="lg lg-done"></i>Done</span>' +
            '<span class="muted hide-sm">' + icon('move') + 'Drag a task to another day to move it</span></div>' +
        '</section>' +
        '<div class="grid grid-2" style="margin-top:20px;align-items:start">' +
          '<section class="card"><div class="card-head"><div><h2>Needs a new date</h2><p class="card-sub">' + (overdue.length ? U.plural(overdue.length, 'overdue task') + ' — no guilt, just pick a new day' : 'Nothing overdue') + '</p></div>' +
            (overdue.length > 1 ? '<button class="btn btn-sm btn-sage" type="button" data-cp="spread">' + icon('calendar-range') + 'Spread over next days</button>' : '') + '</div>' +
            '<div class="card-body">' + (overdue.length ? '<ul class="task-list">' + overdue.slice(0, 8).map((t) =>
              '<li class="task-item"><div class="task-main"><button class="task-title-btn task-title" type="button" data-task-edit="' + esc(t.id) + '">' + esc(t.title) + '</button>' +
              '<div class="task-meta"><span class="m overdue">' + icon('circle-alert') + esc(U.relativeDay(t.dueDate)) + '</span><span class="m">' + esc(T.roomName(t.roomId)) + '</span></div></div>' +
              '<div class="task-actions"><button class="btn btn-sm" type="button" data-cp-today="' + esc(t.id) + '">Today</button>' +
              '<button class="icon-btn icon-btn-sm" type="button" data-cp-rs="' + esc(t.id) + '" aria-label="Pick a new date for ' + esc(t.title) + '">' + icon('calendar-clock') + '</button></div></li>').join('') + '</ul>' +
              (overdue.length > 8 ? '<a class="card-link" href="#/tasks?filter=overdue" style="margin-top:10px">All ' + overdue.length + ' overdue' + icon('chevron-right') + '</a>' : '')
              : UI.emptyState({ compact: true, icon: 'check-check', title: 'All caught up', text: 'Nothing is waiting for a new date.' })) + '</div></section>' +
          '<section class="card card-pad"><h2>' + (cal.view === 'day' ? 'This day' : cal.view === 'week' ? 'This week' : 'This month') + ' at a glance</h2>' +
            '<div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px">' +
              '<div class="mini-stat"><span>Scheduled</span><strong>' + inRange.length + '</strong></div>' +
              '<div class="mini-stat"><span>Completed</span><strong>' + doneRange.length + '</strong></div>' +
              '<div class="mini-stat"><span>Planned time</span><strong>' + esc(U.formatDuration(mins) || '0 min') + '</strong></div>' +
            '</div><p class="hint" style="margin-top:14px">Repeating tasks appear on future dates automatically. They become real tasks when their day arrives, so the calendar never fills up with duplicates.</p></section>' +
        '</div></div>';

      const v = el.querySelector('#cpView');
      bindCalendar(v, (date) => go('day', date));
      v.addEventListener('click', (e) => {
        const a = e.target.closest('[data-cp]');
        if (a) {
          const act = a.getAttribute('data-cp');
          if (act === 'prev') go(cal.view, shift(cal.view, cal.date, -1));
          else if (act === 'next') go(cal.view, shift(cal.view, cal.date, 1));
          else if (act === 'today') go(cal.view, U.today());
          else if (act === 'add') T.openForm(null, { dueDate: cal.view === 'day' ? cal.date : U.today() });
          else if (act === 'spread') spreadOverdue();
          return;
        }
        const vb = e.target.closest('[data-cp-view]'); if (vb) { go(vb.getAttribute('data-cp-view'), cal.date); return; }
        const td = e.target.closest('[data-cp-today]'); if (td) { T.reschedule(td.getAttribute('data-cp-today'), U.today()); return; }
        const rs = e.target.closest('[data-cp-rs]'); if (rs) T.openReschedule(rs.getAttribute('data-cp-rs'));
      });
    },
  };

  /** Spread overdue tasks across the coming days (max 3 per day, high priority first). */
  async function spreadOverdue() {
    const d = U.today();
    const list = db().state.tasks.filter((t) => T.isOverdue(t, d)).sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]) || a.dueDate.localeCompare(b.dueDate));
    const days = Math.ceil(list.length / 3);
    const ok = await UI.confirm({ title: 'Spread ' + U.plural(list.length, 'overdue task') + '?', message: 'They’ll be moved to the next ' + U.plural(days, 'day') + ', starting today, about three per day — most important first.', confirmLabel: 'Spread them out', danger: false, icon: 'calendar-range' });
    if (!ok) return;
    db().update((s) => {
      list.forEach((t, i) => {
        const task = s.tasks.find((x) => x.id === t.id);
        if (!task) return;
        task.dueDate = U.addDays(d, Math.floor(i / 3));
        task.updatedAt = U.nowISO();
        if (task.recurrence && ['monthly', 'quarterly', 'yearly'].indexOf(task.recurrence.type) !== -1) task.recurrence.anchorDay = U.parseDate(task.dueDate).getDate();
      });
    }, { scope: 'tasks' });
    UI.toast('Spread over ' + U.plural(days, 'day') + '. One at a time.', { icon: 'calendar-range' });
  }

  HRP.calendar = { monthGrid, bindCalendar, monthRange, firstOfMonth, lastOfMonth, monthTitle, monthOf };
  HRP.planner = { view };
})(window);
