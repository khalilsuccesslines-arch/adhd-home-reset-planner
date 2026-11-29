/* ==========================================================================
   weekly-reset.js — guided weekly review. Each week has its own record in
   state.weeklyResets keyed by the week's first day (per the user's
   week-start setting): checklist ticks, priorities/goals and notes.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const weekStartOf = (date) => U.startOfWeek(date, Number(db().state.settings.weekStart) || 0);
  const recordFor = (ws, s) => (s || db().state).weeklyResets.find((w) => w.weekStart === ws) || null;

  function ensure(draft, ws) {
    let r = draft.weeklyResets.find((w) => w.weekStart === ws);
    if (!r) { r = { weekStart: ws, checks: {}, notes: '', goals: [], updatedAt: U.nowISO() }; draft.weeklyResets.push(r); draft.weeklyResets.sort((a, b) => a.weekStart.localeCompare(b.weekStart)); }
    r.updatedAt = U.nowISO();
    return r;
  }

  function progress(ws, s) {
    const r = recordFor(ws, s);
    const total = db().WEEKLY_CHECKLIST.length;
    const done = r ? Object.keys(r.checks).length : 0;
    return { done, total, pct: U.pct(done, total) };
  }

  /** Real numbers for the week, from history and task data. */
  function summary(ws, s) {
    const st = s || db().state;
    const we = U.addDays(ws, 6);
    const inWeek = (h) => h.date >= ws && h.date <= we;
    const completed = st.history.filter((h) => h.type === 'task.completed' && inWeek(h));
    const sessions = st.history.filter((h) => h.type === 'room.reset' && inWeek(h));
    const inWeekIso = (iso) => { const x = U.toISODate(new Date(iso)); return x >= ws && x <= we; };
    const focusSec = st.cleaningSessions.filter((x) => inWeekIso(x.startedAt)).reduce((a, x) => a + x.elapsedSec, 0) + st.routineRuns.filter((x) => inWeekIso(x.startedAt)).reduce((a, x) => a + x.elapsedSec, 0);
    const minutes = completed.concat(sessions).reduce((a, h) => a + (h.duration || 0), 0) + Math.round(focusSec / 60);
    let resetDays = 0;
    for (let i = 0; i < 7; i++) { const d = U.addDays(ws, i); if (d <= U.today() && HRP.daily.progress(d, st).pct >= HRP.daily.STREAK_THRESHOLD && HRP.daily.progress(d, st).done) resetDays++; }
    const pending = T.occurrences(ws, we, st).filter((o) => o.kind === 'due' || o.kind === 'overdue');
    const rooms = {};
    completed.concat(sessions).forEach((h) => { if (h.roomId) rooms[h.roomId] = (rooms[h.roomId] || 0) + 1; });
    const topRoomId = Object.keys(rooms).sort((a, b) => rooms[b] - rooms[a])[0];
    return { completed: completed.length, sessions: sessions.length, minutes, resetDays, pending, topRoom: topRoomId ? T.roomName(topRoomId, st) : null };
  }

  const view = {
    title: 'Weekly Reset',
    nav: 'weekly-reset',
    render(el, params) {
      const s = db().state;
      const d = U.today();
      const thisWeek = weekStartOf(d);
      let ws = params.query.get('week');
      ws = U.isValidDate(ws) ? weekStartOf(ws) : thisWeek;
      const we = U.addDays(ws, 6);
      const isCurrent = ws === thisWeek, isFuture = ws > thisWeek;
      const rec = recordFor(ws, s) || { checks: {}, notes: '', goals: [] };
      const p = progress(ws, s);
      const sum = summary(ws, s);
      const nws = U.addDays(ws, 7);
      const nextWeek = T.occurrences(nws, U.addDays(nws, 6), s).filter((o) => o.kind !== 'done');
      const nextMins = nextWeek.reduce((a, o) => a + ((o.task && o.task.duration) || 0), 0);
      const reassign = s.tasks.filter((t) => !T.isDone(t, d) && t.dueDate && (t.dueDate < d || (t.dueDate >= ws && t.dueDate <= we))).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 10);
      const roomOpts = [{ value: '', label: 'No room' }].concat(s.rooms.map((r) => ({ value: r.id, label: r.name })));
      const byDay = {};
      nextWeek.forEach((o) => { (byDay[o.date] = byDay[o.date] || []).push(o); });
      const rel = isCurrent ? 'This week' : isFuture ? (ws === U.addDays(thisWeek, 7) ? 'Next week' : 'Upcoming week') : (ws === U.addDays(thisWeek, -7) ? 'Last week' : 'Past week');

      el.innerHTML = '<div class="view" id="wrView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Weekly Reset</h1><p class="page-sub">' + esc(rel) + ' · ' + esc(U.formatDate(ws, { short: true })) + ' – ' + esc(U.formatDate(we, { short: true })) + '</p></div>' +
          '<div class="page-actions"><div class="date-nav"><a class="icon-btn bordered" href="#/weekly-reset?week=' + U.addDays(ws, -7) + '" aria-label="Previous week">' + icon('chevron-left') + '</a>' +
            '<span class="date-nav-label">' + esc(rel) + '</span>' +
            '<a class="icon-btn bordered" href="#/weekly-reset?week=' + nws + '" aria-label="Next week">' + icon('chevron-right') + '</a></div>' +
            (isCurrent ? '' : '<a class="btn" href="#/weekly-reset">This week</a>') + '</div></div>' +

        '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' +
          '<div class="card stat"><span class="stat-label">Review</span><div class="stat-value">' + p.pct + '<small>%</small></div>' + UI.progressBar(p.pct, { cls: 'thin success', label: 'Weekly review progress' }) + '</div>' +
          '<div class="card stat"><span class="stat-label">Tasks completed</span><div class="stat-value">' + sum.completed + '</div><div class="stat-foot">' + (sum.sessions ? '+ ' + U.plural(sum.sessions, 'room session') : 'This week') + '</div></div>' +
          '<div class="card stat"><span class="stat-label">Still to do</span><div class="stat-value">' + sum.pending.length + '</div><div class="stat-foot">Due this week</div></div>' +
          '<div class="card stat"><span class="stat-label">Daily resets</span><div class="stat-value">' + sum.resetDays + '<small>/7</small></div><div class="stat-foot">Days at ' + HRP.daily.STREAK_THRESHOLD + '%+</div></div>' +
          '<div class="card stat"><span class="stat-label">Time logged</span><div class="stat-value" style="font-size:1.35rem">' + esc(U.formatDuration(sum.minutes) || '0 min') + '</div><div class="stat-foot">' + (sum.topRoom ? 'Most active: ' + esc(sum.topRoom) : 'From completed tasks') + '</div></div>' +
        '</div>' +

        '<div class="grid grid-dash" style="margin-top:20px;align-items:start">' +
          '<div class="stack">' +
            '<section class="card"><div class="card-head"><div><h2>Weekly checklist</h2><p class="card-sub">' + p.done + ' of ' + p.total + ' done · about 20 minutes</p></div></div><div class="card-body"><ul class="task-list">' +
              db().WEEKLY_CHECKLIST.map((w) => {
                const at = rec.checks[w.key];
                return '<li class="task-item' + (at ? ' done' : '') + '"><label class="check check-lg"><input type="checkbox" data-wr-check="' + w.key + '" data-fk="wr-' + w.key + '"' + (at ? ' checked' : '') + ' aria-label="' + esc(w.label) + '">' + icon('check') + '</label>' +
                  '<span class="stat-icon" style="width:30px;height:30px">' + icon(w.icon) + '</span><div class="task-main"><span class="task-title">' + esc(w.label) + '</span>' +
                  (at ? '<div class="task-meta"><span class="m today">' + icon('circle-check') + esc(U.formatDateTime(at)) + '</span></div>' : '') + '</div>' +
                  (w.key === 'check-supplies' || w.key === 'shopping-list' ? '<a class="btn btn-sm btn-ghost hide-sm" href="#/monthly?month=' + ws.slice(0, 7) + '">Monthly list</a>' : w.key === 'review-rooms' ? '<a class="btn btn-sm btn-ghost hide-sm" href="#/rooms">Rooms</a>' : w.key === 'plan-next' ? '<a class="btn btn-sm btn-ghost hide-sm" href="#/planner?view=week&date=' + nws + '">Planner</a>' : '') +
                '</li>';
              }).join('') + '</ul></div></section>' +

            '<section class="card"><div class="card-head"><div><h2>Reassign tasks</h2><p class="card-sub">Overdue or still due this week — move them or give them to another room</p></div></div><div class="card-body">' +
              (reassign.length ? '<ul class="task-list">' + reassign.map((t) =>
                '<li class="task-item wr-reassign"><div class="task-main"><button class="task-title-btn task-title" type="button" data-task-edit="' + esc(t.id) + '">' + esc(t.title) + '</button>' +
                  '<div class="task-meta"><span class="m' + (t.dueDate < d ? ' overdue' : '') + '">' + icon('calendar') + esc(U.relativeDay(t.dueDate)) + '</span></div></div>' +
                  '<label class="sr-only" for="wr-room-' + esc(t.id) + '">Room for ' + esc(t.title) + '</label><select class="select wr-room" id="wr-room-' + esc(t.id) + '" data-wr-room="' + esc(t.id) + '" data-fk="wrr-' + esc(t.id) + '">' + UI.options(roomOpts, t.roomId || '') + '</select>' +
                  '<div class="task-actions"><button class="btn btn-sm" type="button" data-wr-move="' + esc(t.id) + '" data-to="' + (t.dueDate < nws ? U.addDays(nws, (U.diffDays(ws, t.dueDate) % 7 + 7) % 7) : U.addDays(t.dueDate, 7)) + '">Next week</button>' +
                  '<button class="icon-btn icon-btn-sm" type="button" data-wr-rs="' + esc(t.id) + '" aria-label="Pick a date for ' + esc(t.title) + '">' + icon('calendar-clock') + '</button></div></li>').join('') + '</ul>'
                : UI.emptyState({ compact: true, icon: 'check-check', title: 'Nothing to reassign', text: 'Everything due this week is done or on track.' })) +
            '</div></section>' +

            '<section class="card"><div class="card-head"><div><h2>Plan next week</h2><p class="card-sub">' + U.plural(nextWeek.length, 'task') + ' scheduled' + (nextMins ? ' · about ' + esc(U.formatDuration(nextMins)) : '') + '</p></div>' +
              '<a class="card-link" href="#/planner?view=week&date=' + nws + '">Open in planner' + icon('chevron-right') + '</a></div><div class="card-body">' +
              (nextWeek.length ? '<div class="wr-days">' + Array.from({ length: 7 }, (_, i) => {
                const day = U.addDays(nws, i); const list = byDay[day] || [];
                const m = list.reduce((a, o) => a + ((o.task && o.task.duration) || 0), 0);
                return '<div class="wr-day' + (list.length > 4 ? ' heavy' : '') + '"><div class="wr-day-k">' + U.WEEKDAYS[U.parseDate(day).getDay()].slice(0, 3) + ' <span class="muted">' + U.parseDate(day).getDate() + '</span></div>' +
                  '<div class="wr-day-v">' + list.length + '</div><div class="wr-day-m">' + (m ? esc(U.formatDuration(m)) : '—') + '</div></div>';
              }).join('') + '</div>' + (nextWeek.some((o, i, arr) => (byDay[o.date] || []).length > 4) ? '<p class="hint" style="margin-top:10px">' + icon('info') + ' Busy days are highlighted. Drag tasks to quieter days in the planner.</p>' : '')
                : UI.emptyState({ compact: true, icon: 'calendar-plus', title: 'Next week is open', text: 'Add a few small tasks so future you has a plan.', action: { id: 'add-next', label: 'Add a task for next week', icon: 'plus' } })) +
            '</div></section>' +
          '</div>' +

          '<div class="stack">' +
            '<section class="card"><div class="card-head"><div><h2>Priorities &amp; goals</h2><p class="card-sub">Pick up to three — fewer is fine</p></div></div><div class="card-body">' +
              miniList('goals', rec.goals, 'e.g. Clear the dining table') + '</div></section>' +
            '<section class="card"><div class="card-head"><div><h2>Weekly notes</h2><p class="card-sub">What worked, what didn’t, what to try</p></div></div><div class="card-body">' +
              '<label class="sr-only" for="wrNotes">Weekly notes</label><textarea class="textarea notes-area" id="wrNotes" maxlength="5000" placeholder="e.g. Evenings were easier than mornings this week">' + esc(rec.notes) + '</textarea>' +
              '<div class="notes-foot"><span id="wrNotesState">Saves automatically</span><span class="notes-count">' + rec.notes.length + '/5000</span></div></div></section>' +
            '<section class="card card-pad wr-summary"><h2>Week in one line</h2><p class="muted text-sm" style="margin-top:8px">' + esc(oneLine(sum, p)) + '</p></section>' +
          '</div>' +
        '</div></div>';

      const v = el.querySelector('#wrView');
      const upd = (fn, meta) => db().update((st) => fn(ensure(st, ws), st), Object.assign({ scope: 'weekly' }, meta || {}));
      v.addEventListener('change', (e) => {
        const c = e.target.closest('[data-wr-check]');
        if (c) {
          const key = c.getAttribute('data-wr-check');
          upd((r) => { if (r.checks[key]) delete r.checks[key]; else r.checks[key] = U.nowISO(); });
          if (progress(ws).done === progress(ws).total) UI.toast('Weekly reset complete. Nicely done.', { icon: 'party-popper' });
          return;
        }
        const rs = e.target.closest('[data-wr-room]');
        if (rs) {
          const id = rs.getAttribute('data-wr-room');
          db().update((st) => { const t = st.tasks.find((x) => x.id === id); if (t) { t.roomId = rs.value || null; t.updatedAt = U.nowISO(); } }, { scope: 'tasks' });
          UI.toast('Moved to ' + (rs.value ? T.roomName(rs.value) : 'no room'));
          return;
        }
        const ml = e.target.closest('[data-ml-toggle]');
        if (ml) { const id = ml.getAttribute('data-ml-toggle'); upd((r) => { const g = r.goals.find((x) => x.id === id); if (g) g.done = !g.done; }); }
      });
      v.addEventListener('submit', (e) => {
        const f = e.target.closest('[data-ml-form]');
        if (!f) return;
        e.preventDefault();
        const input = f.querySelector('input');
        const title = input.value.trim().slice(0, 140);
        if (!title) { input.focus(); return; }
        upd((r) => { r.goals.push({ id: U.uid('g'), title, done: false }); });
        const again = document.querySelector('[data-ml-form="goals"] input'); if (again) again.focus();
      });
      v.addEventListener('click', (e) => {
        const del = e.target.closest('[data-ml-del]');
        if (del) { const id = del.getAttribute('data-ml-del'); upd((r) => { r.goals = r.goals.filter((x) => x.id !== id); }); return; }
        const mv = e.target.closest('[data-wr-move]'); if (mv) { T.reschedule(mv.getAttribute('data-wr-move'), mv.getAttribute('data-to')); return; }
        const rs = e.target.closest('[data-wr-rs]'); if (rs) { T.openReschedule(rs.getAttribute('data-wr-rs')); return; }
        if (e.target.closest('[data-action="add-next"]')) T.openForm(null, { dueDate: nws });
      });
      const notes = v.querySelector('#wrNotes');
      const save = U.debounce(() => { const val = notes.value; upd((r) => { r.notes = val; }, { noRender: true }); v.querySelector('#wrNotesState').textContent = 'Saved ' + U.formatTime(U.nowISO()); }, 600);
      notes.addEventListener('input', () => { v.querySelector('#wrNotesState').textContent = 'Saving…'; v.querySelector('.notes-count').textContent = notes.value.length + '/5000'; save(); });
    },
  };

  function oneLine(sum, p) {
    if (!sum.completed && !sum.sessions && !p.done) return 'A quiet week so far. Starting the checklist above is a great first step.';
    const parts = [];
    if (sum.completed) parts.push(U.plural(sum.completed, 'task') + ' done');
    if (sum.sessions) parts.push(U.plural(sum.sessions, 'room session'));
    if (sum.resetDays) parts.push(U.plural(sum.resetDays, 'daily reset day'));
    if (sum.minutes) parts.push('about ' + U.formatDuration(sum.minutes) + ' of cleaning');
    return (parts.join(', ') || 'Review started') + (sum.pending.length ? '. ' + U.plural(sum.pending.length, 'task') + ' still waiting — move what won’t fit.' : '. Everything due is handled.');
  }

  /** Small add / tick / delete list used by weekly and monthly plans. */
  function miniList(key, items, placeholder) {
    return '<ul class="task-list">' + items.map((g) =>
      '<li class="task-item' + (g.done ? ' done' : '') + '"><label class="check"><input type="checkbox" data-ml-toggle="' + esc(g.id) + '" data-ml-key="' + key + '" data-fk="ml-' + esc(g.id) + '"' + (g.done ? ' checked' : '') + ' aria-label="' + esc(g.title) + '">' + icon('check') + '</label>' +
      '<div class="task-main"><span class="task-title">' + esc(g.title) + '</span></div>' +
      '<button class="icon-btn icon-btn-sm danger" type="button" data-ml-del="' + esc(g.id) + '" data-ml-key="' + key + '" aria-label="Remove ' + esc(g.title) + '">' + icon('x') + '</button></li>').join('') + '</ul>' +
      '<form class="ml-form" data-ml-form="' + key + '" novalidate><label class="sr-only" for="ml-' + key + '">Add item</label><input class="input" id="ml-' + key + '" data-fk="mlin-' + key + '" maxlength="140" placeholder="' + esc(placeholder) + '" autocomplete="off">' +
      '<button class="btn btn-sage" type="submit">' + icon('plus') + '<span class="hide-sm">Add</span></button></form>';
  }

  HRP.weekly = { view, progress, summary, weekStartOf, miniList };
})(window);
