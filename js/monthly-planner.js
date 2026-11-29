/* ==========================================================================
   monthly-planner.js — month overview: calendar, deep-cleaning tasks,
   seasonal ideas, monthly decluttering goals, shopping needs, notes and
   statistics. Each month's plan lives in state.monthlyPlans keyed 'YYYY-MM'.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks, C = () => HRP.calendar;
  const { esc, icon } = U;
  const db = () => HRP.db;

  /* Seasonal organization ideas by calendar month (kept climate-neutral). */
  const SEASONAL = [
    ['Put away holiday decorations', 'Set up a paperwork folder for the year', 'Deep clean the fridge'],
    ['Wash pillows and duvets', 'Clean behind large appliances', 'Check expiry dates in the medicine cabinet'],
    ['Wash windows inside and out', 'Rotate the wardrobe for the coming season', 'Dust light fixtures and fans'],
    ['Declutter a storage area', 'Wash curtains or blinds', 'Clean balcony or outdoor furniture'],
    ['Deep clean rugs and carpets', 'Gather items to donate', 'Test smoke alarm batteries'],
    ['Clean fan blades and air filters', 'Organize the freezer', 'Wipe walls, doors and switches'],
    ['Declutter books and media', 'Clean the oven', 'Wash bath mats and shower curtain'],
    ['Restock school or work supplies', 'Clean under the beds', 'Reset the entryway'],
    ['Rotate the wardrobe for the coming season', 'Clean drains and gutters', 'Wipe kitchen cabinet fronts'],
    ['Check heating or cooling filters', 'Declutter the pantry', 'Wash throws and blankets'],
    ['Prepare a guest space', 'Deep clean the dining area', 'Donate unused items'],
    ['Declutter before the holidays', 'Clear the fridge before big meals', 'Review this year’s home goals'],
  ];
  const DEEP_TYPES = ['monthly', 'quarterly', 'yearly'];

  const planFor = (month, s) => (s || db().state).monthlyPlans.find((m) => m.month === month) || null;
  function ensure(draft, month) {
    let p = draft.monthlyPlans.find((m) => m.month === month);
    if (!p) { p = { month, notes: '', lists: { declutter: [], shopping: [], seasonal: [] }, updatedAt: U.nowISO() }; draft.monthlyPlans.push(p); draft.monthlyPlans.sort((a, b) => a.month.localeCompare(b.month)); }
    p.updatedAt = U.nowISO();
    return p;
  }

  function stats(month, s) {
    const st = s || db().state;
    const first = month + '-01';
    const last = C().lastOfMonth(first);
    const d = U.today();
    const inMonth = (h) => h.date >= first && h.date <= last;
    const completed = st.history.filter((h) => h.type === 'task.completed' && inMonth(h));
    const sessions = st.history.filter((h) => h.type === 'room.reset' && inMonth(h));
    const missed = st.tasks.filter((t) => T.isOverdue(t, d) && t.dueDate >= first && t.dueDate <= last).length;
    const rate = completed.length + missed ? U.pct(completed.length, completed.length + missed) : null;
    const inMonthIso = (iso) => { const x = U.toISODate(new Date(iso)); return x >= first && x <= last; };
    const focusSec = st.cleaningSessions.filter((x) => inMonthIso(x.startedAt)).reduce((a, x) => a + x.elapsedSec, 0) + st.routineRuns.filter((x) => inMonthIso(x.startedAt)).reduce((a, x) => a + x.elapsedSec, 0);
    const minutes = completed.concat(sessions).reduce((a, h) => a + (h.duration || 0), 0) + Math.round(focusSec / 60);
    let resetDays = 0;
    for (let x = first; x <= last && x <= d; x = U.addDays(x, 1)) { const p = HRP.daily.progress(x, st); if (p.done && p.pct >= HRP.daily.STREAK_THRESHOLD) resetDays++; }
    const rooms = {};
    completed.concat(sessions).forEach((h) => { if (h.roomId) rooms[h.roomId] = (rooms[h.roomId] || 0) + 1; });
    const top = Object.keys(rooms).sort((a, b) => rooms[b] - rooms[a])[0];
    return { completed: completed.length, sessions: sessions.length, missed, rate, minutes, resetDays, topRoom: top ? T.roomName(top, st) : null };
  }

  const LISTS = {
    declutter: { title: 'Decluttering goals', sub: 'Small, specific areas work best', placeholder: 'e.g. One kitchen drawer', icon: 'package-open' },
    shopping: { title: 'Shopping needs', sub: 'Supplies to pick up this month', placeholder: 'e.g. Dish soap', icon: 'shopping-basket' },
    seasonal: { title: 'Seasonal organization', sub: 'Once-in-a-while jobs for this month', placeholder: 'e.g. Wash curtains', icon: 'leaf' },
  };

  const view = {
    title: 'Monthly Planner',
    nav: 'monthly',
    render(el, params) {
      const s = db().state;
      const d = U.today();
      let month = params.query.get('month');
      if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) month = d.slice(0, 7);
      const first = month + '-01';
      const last = C().lastOfMonth(first);
      const prev = U.addMonths(first, -1).slice(0, 7), next = U.addMonths(first, 1).slice(0, 7);
      const plan = planFor(month, s) || { notes: '', lists: { declutter: [], shopping: [], seasonal: [] } };
      const st = stats(month, s);
      const occ = T.occurrences(first, last, s);
      const deep = occ.filter((o) => o.kind !== 'done' && o.task && DEEP_TYPES.indexOf(o.task.recurrence.type) !== -1);
      const deepDone = occ.filter((o) => o.kind === 'done' && o.task && DEEP_TYPES.indexOf(o.task.recurrence.type) !== -1);
      const ideas = SEASONAL[U.parseDate(first).getMonth()].filter((i) => !plan.lists.seasonal.some((x) => x.title.toLowerCase() === i.toLowerCase()));
      const isCurrent = month === d.slice(0, 7);

      const listCard = (key) => {
        const L = LISTS[key];
        const items = plan.lists[key];
        const done = items.filter((x) => x.done).length;
        return '<section class="card"><div class="card-head"><div class="row" style="gap:10px"><span class="stat-icon">' + icon(L.icon) + '</span><div><h2>' + L.title + '</h2><p class="card-sub">' + (items.length ? done + ' of ' + items.length + ' done' : L.sub) + '</p></div></div></div>' +
          '<div class="card-body">' + HRP.weekly.miniList(key, items, L.placeholder) +
          (key === 'shopping' ? '<a class="card-link" href="#/shopping" style="margin-top:12px">Prices &amp; spending in Shopping &amp; Supplies' + icon('chevron-right') + '</a>' : '') +
          (key === 'seasonal' && ideas.length ? '<div class="ideas"><span class="text-xs muted">Ideas for ' + U.MONTHS[U.parseDate(first).getMonth()] + ':</span>' + ideas.map((i) => '<button class="badge badge-outline idea" type="button" data-mp-idea="' + esc(i) + '">' + icon('plus') + esc(i) + '</button>').join('') + '</div>' : '') +
          '</div></section>';
      };

      el.innerHTML = '<div class="view" id="mpView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Monthly Planner</h1><p class="page-sub">The bigger picture: deep cleans, seasonal jobs and what you need.</p></div>' +
          '<div class="page-actions"><div class="date-nav"><a class="icon-btn bordered" href="#/monthly?month=' + prev + '" aria-label="Previous month">' + icon('chevron-left') + '</a>' +
            '<span class="date-nav-label" style="min-width:130px">' + esc(C().monthTitle(first)) + '</span>' +
            '<a class="icon-btn bordered" href="#/monthly?month=' + next + '" aria-label="Next month">' + icon('chevron-right') + '</a></div>' +
            (isCurrent ? '' : '<a class="btn" href="#/monthly">This month</a>') + '</div></div>' +

        '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' +
          '<div class="card stat"><span class="stat-label">Tasks completed</span><div class="stat-value">' + st.completed + '</div><div class="stat-foot">' + (st.sessions ? '+ ' + U.plural(st.sessions, 'room session') : 'This month') + '</div></div>' +
          '<div class="card stat"><span class="stat-label">On-time rate</span><div class="stat-value">' + (st.rate === null ? '—' : st.rate + '<small>%</small>') + '</div><div class="stat-foot">' + (st.missed ? st.missed + ' still overdue' : 'Nothing overdue') + '</div></div>' +
          '<div class="card stat"><span class="stat-label">Time logged</span><div class="stat-value" style="font-size:1.35rem">' + esc(U.formatDuration(st.minutes) || '0 min') + '</div><div class="stat-foot">' + (st.topRoom ? 'Most active: ' + esc(st.topRoom) : 'From completed work') + '</div></div>' +
          '<div class="card stat"><span class="stat-label">Daily reset days</span><div class="stat-value">' + st.resetDays + '</div><div class="stat-foot">At ' + HRP.daily.STREAK_THRESHOLD + '% or more</div></div>' +
          '<div class="card stat"><span class="stat-label">Deep cleans</span><div class="stat-value">' + deepDone.length + '<small>/' + (deepDone.length + deep.length) + '</small></div><div class="stat-foot">Monthly and longer</div></div>' +
        '</div>' +

        '<div class="grid grid-dash" style="margin-top:20px;align-items:start">' +
          '<div class="stack">' +
            '<section class="card cal-card"><div class="card-head"><div><h2>' + esc(C().monthTitle(first)) + '</h2><p class="card-sub">Tap a day to open it in the planner</p></div><a class="card-link" href="#/planner?view=month&date=' + first + '">Full planner' + icon('chevron-right') + '</a></div>' +
              '<div class="card-body">' + C().monthGrid({ date: first, compact: true, maxChips: 2 }) + '</div></section>' +
            '<section class="card"><div class="card-head"><div><h2>Deep cleaning</h2><p class="card-sub">Monthly, quarterly and yearly tasks due this month</p></div>' +
              '<button class="btn btn-sm btn-sage" type="button" data-mp="add-deep">' + icon('plus') + 'Add</button></div><div class="card-body">' +
              (deep.length || deepDone.length ? '<ul class="task-list">' + deep.map((o) => o.kind === 'projected'
                  ? '<li class="task-item is-projected"><span class="tl-icon" style="background:var(--bg-2);color:var(--text-2)">' + icon('repeat') + '</span><div class="task-main"><button class="task-title-btn task-title" type="button" data-task-edit="' + esc(o.task.id) + '">' + esc(o.title) + '</button><div class="task-meta"><span class="m">' + icon('calendar') + esc(U.formatDate(o.date, { short: true })) + '</span><span class="m">' + esc(T.roomName(o.task.roomId)) + '</span></div></div></li>'
                  : T.renderItem(o.task)).join('') +
                deepDone.map((o) => '<li class="task-item done"><span class="tl-icon">' + icon('check') + '</span><div class="task-main"><span class="task-title">' + esc(o.title) + '</span><div class="task-meta"><span class="m">' + icon('circle-check') + esc(U.formatDate(o.date, { short: true })) + '</span></div></div></li>').join('') + '</ul>'
                : UI.emptyState({ compact: true, icon: 'sparkles', title: 'No deep cleans this month', text: 'Add a task that repeats monthly or every few months — like cleaning the oven.', action: { id: 'add-deep', label: 'Add a deep-clean task', icon: 'plus' } })) +
            '</div></section>' +
            listCard('seasonal') +
          '</div>' +
          '<div class="stack">' +
            listCard('declutter') +
            listCard('shopping') +
            '<section class="card"><div class="card-head"><div><h2>Monthly notes</h2><p class="card-sub">Plans, reminders, reflections</p></div></div><div class="card-body">' +
              '<label class="sr-only" for="mpNotes">Monthly notes</label><textarea class="textarea notes-area" id="mpNotes" maxlength="5000" placeholder="e.g. Guests visiting on the 20th — guest room by then">' + esc(plan.notes) + '</textarea>' +
              '<div class="notes-foot"><span id="mpNotesState">Saves automatically</span><span class="notes-count">' + plan.notes.length + '/5000</span></div></div></section>' +
          '</div>' +
        '</div></div>';

      const v = el.querySelector('#mpView');
      const upd = (fn, meta) => db().update((sd) => fn(ensure(sd, month)), Object.assign({ scope: 'monthly' }, meta || {}));
      C().bindCalendar(v, (date) => HRP.router.go('/planner?view=day&date=' + date));
      v.addEventListener('change', (e) => {
        const t = e.target.closest('[data-ml-toggle]');
        if (!t) return;
        const key = t.getAttribute('data-ml-key'), id = t.getAttribute('data-ml-toggle');
        upd((p) => { const it = p.lists[key].find((x) => x.id === id); if (it) it.done = !it.done; });
      });
      v.addEventListener('submit', (e) => {
        const f = e.target.closest('[data-ml-form]');
        if (!f) return;
        e.preventDefault();
        const key = f.getAttribute('data-ml-form');
        const input = f.querySelector('input');
        const title = input.value.trim().slice(0, 140);
        if (!title) { input.focus(); return; }
        upd((p) => { p.lists[key].push({ id: U.uid('m'), title, done: false }); });
      });
      v.addEventListener('click', (e) => {
        const del = e.target.closest('[data-ml-del]');
        if (del) { const key = del.getAttribute('data-ml-key'), id = del.getAttribute('data-ml-del'); upd((p) => { p.lists[key] = p.lists[key].filter((x) => x.id !== id); }); return; }
        const idea = e.target.closest('[data-mp-idea]');
        if (idea) { const title = idea.getAttribute('data-mp-idea'); upd((p) => { p.lists.seasonal.push({ id: U.uid('m'), title, done: false }); }); return; }
        if (e.target.closest('[data-mp="add-deep"], [data-action="add-deep"]')) {
          const due = isCurrent ? d : first;
          T.openForm(null, { dueDate: due, recurrence: { type: 'monthly' }, category: 'Cleaning', duration: 30 });
        }
      });
      const notes = v.querySelector('#mpNotes');
      const save = U.debounce(() => { const val = notes.value; upd((p) => { p.notes = val; }, { noRender: true }); v.querySelector('#mpNotesState').textContent = 'Saved ' + U.formatTime(U.nowISO()); }, 600);
      notes.addEventListener('input', () => { v.querySelector('#mpNotesState').textContent = 'Saving…'; v.querySelector('.notes-count').textContent = notes.value.length + '/5000'; save(); });
    },
  };

  HRP.monthly = { view, stats };
})(window);
