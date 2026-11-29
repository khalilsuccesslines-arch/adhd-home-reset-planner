/* ==========================================================================
   analytics.js — Progress & Statistics. Every figure is computed from saved
   records (history, tasks, daily resets, sessions, routine runs, challenges);
   nothing is random or estimated. Charts are rebuilt on every data change.

   Completion rate for a period = completed ÷ (completed + still-open tasks
   that were due in that period up to today). "Not enough data" is shown
   instead of a misleading 0% when nothing was due.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  let charts = [];
  let range = 30;
  const destroy = () => { charts.forEach((c) => { try { c.destroy(); } catch (e) { /* ignore */ } }); charts = []; };
  const isoDay = (iso) => U.toISODate(new Date(iso));
  const small = () => global.innerWidth < 600;

  function rate(a, b, s) {
    const d = U.today();
    const end = b < d ? b : d;
    const done = s.history.filter((h) => h.type === 'task.completed' && h.date >= a && h.date <= b).length;
    const open = s.tasks.filter((t) => !T.isDone(t, d) && t.dueDate && t.dueDate >= a && t.dueDate <= end).length;
    return { done, open, pct: done + open ? U.pct(done, done + open) : null };
  }

  /** Minutes by activity type within [a, b]. */
  function activity(a, b, s) {
    const inR = (date) => date >= a && date <= b;
    const tasks = s.history.filter((h) => h.type === 'task.completed' && inR(h.date)).reduce((x, h) => x + (h.duration || 0), 0);
    const rooms = s.history.filter((h) => h.type === 'room.reset' && inR(h.date)).reduce((x, h) => x + (h.duration || 0), 0);
    const sessions = Math.round(s.cleaningSessions.filter((x) => inR(isoDay(x.startedAt))).reduce((x, r) => x + r.elapsedSec, 0) / 60);
    const routines = Math.round(s.routineRuns.filter((x) => inR(isoDay(x.startedAt))).reduce((x, r) => x + r.elapsedSec, 0) / 60);
    let daily = 0;
    const tplDur = {};
    s.dailyTemplate.forEach((t) => { tplDur[t.id] = t.duration || 0; });
    s.dailyResets.forEach((r) => { if (inR(r.date)) Object.keys(r.done).forEach((k) => { daily += tplDur[k] || 0; }); });
    return [
      { label: 'Tasks', value: tasks, color: U.cssVar('--success') },
      { label: 'Room sessions', value: rooms, color: U.cssVar('--sage') },
      { label: 'Low-energy resets', value: sessions, color: U.cssVar('--warning') },
      { label: 'Routines', value: routines, color: U.cssVar('--forest') },
      { label: 'Daily reset', value: daily, color: '#B9A98C' },
    ];
  }

  function theme() { return { text: U.cssVar('--text-2'), grid: U.cssVar('--border'), sage: U.cssVar('--sage'), forest: U.cssVar('--forest'), card: U.cssVar('--card'), success: U.cssVar('--success'), warning: U.cssVar('--warning') }; }
  function baseOpts(extra) {
    const th = theme();
    const reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return Object.assign({ responsive: true, maintainAspectRatio: false, animation: reduce ? false : { duration: 450 }, plugins: { legend: { display: false } },
      scales: { x: { grid: { display: false }, border: { display: false }, ticks: { color: th.text, font: { family: 'Inter', size: 11 }, maxRotation: 0, autoSkip: true, maxTicksLimit: small() ? 6 : 12 } },
        y: { beginAtZero: true, border: { display: false }, grid: { color: th.grid }, ticks: { color: th.text, precision: 0, font: { family: 'Inter', size: 11 } } } } }, extra || {});
  }

  function metric(label, value, foot, ic, tone) {
    return '<div class="card stat"><div class="stat-top"><span class="stat-label">' + esc(label) + '</span><span class="stat-icon ' + (tone || '') + '">' + icon(ic) + '</span></div><div class="stat-value">' + value + '</div><div class="stat-foot">' + foot + '</div></div>';
  }
  const pctVal = (r) => (r.pct === null ? '<span style="font-size:1.05rem">Not enough data</span>' : r.pct + '<small>%</small>');
  const pctFoot = (r) => (r.pct === null ? 'Nothing was due yet' : r.done + ' done · ' + r.open + ' still open');

  const view = {
    title: 'Progress & Statistics',
    nav: 'progress',
    destroy,
    render(el) {
      destroy();
      const s = db().state;
      const d = U.today();
      const ws = HRP.weekly.weekStartOf(d);
      const ms = d.slice(0, 7) + '-01';
      const rStart = U.addDays(d, -(range - 1));
      const day = rate(d, d, s), week = rate(ws, U.addDays(ws, 6), s), month = rate(ms, HRP.calendar.lastOfMonth(ms), s);
      const totalDone = s.history.filter((h) => h.type === 'task.completed').length;
      const ch = HRP.declutter.current(s) || s.challenges.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      const chP = ch ? HRP.declutter.progress(ch) : null;
      const runs = s.routineRuns.filter((r) => isoDay(r.startedAt) >= rStart);
      const routinePct = runs.length ? Math.round(runs.reduce((a, r) => a + (r.totalSteps ? r.completedSteps / r.totalSteps : 0), 0) / runs.length * 100) : null;
      const act = activity(rStart, d, s);
      const minutes = act.reduce((a, x) => a + x.value, 0);
      const sum = T.summary(s);
      const anyHistory = s.history.length || s.cleaningSessions.length || s.routineRuns.length || s.dailyResets.length;

      el.innerHTML = '<div class="view" id="anView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Progress &amp; Statistics</h1><p class="page-sub">Look how far you’ve come. Every number comes from what you’ve actually done.</p></div>' +
          '<div class="page-actions"><div class="tabs" role="tablist" aria-label="Time range">' + [7, 30, 90].map((n) => '<button class="tab" type="button" role="tab" data-an-range="' + n + '" aria-selected="' + (range === n) + '">' + n + ' days</button>').join('') + '</div></div></div>' +
        (!anyHistory ? '<div class="banner" style="background:var(--sage-soft);border-color:transparent">' + icon('info') + '<span>Your charts fill in as you complete tasks, resets and sessions. Nothing here is made up — so it starts empty.</span></div>' : '') +
        '<div class="grid stats-grid">' +
          metric('Tasks completed', totalDone, 'All time', 'circle-check') +
          metric('Today', pctVal(day), pctFoot(day), 'sun') +
          metric('This week', pctVal(week), pctFoot(week), 'calendar-days') +
          metric('This month', pctVal(month), pctFoot(month), 'calendar-range') +
          metric('Decluttering', chP ? chP.pct + '<small>%</small>' : '<span style="font-size:1.05rem">Not started</span>', chP ? chP.done + ' of ' + chP.total + ' days' + (ch.status === 'completed' ? ' · completed' : '') : 'Start the 30-day challenge', 'package-open', 'beige') +
          metric('Routine completion', routinePct === null ? '<span style="font-size:1.05rem">No runs</span>' : routinePct + '<small>%</small>', routinePct === null ? 'Last ' + range + ' days' : 'Average of ' + U.plural(runs.length, 'run'), 'repeat') +
          metric('Time tracked', '<span style="font-size:1.5rem">' + esc(U.formatDuration(minutes) || '0 min') + '</span>', 'Last ' + range + ' days', 'timer', 'warn') +
          metric('Home up to date', sum.pct + '<small>%</small>', sum.done + ' of ' + U.plural(sum.total, 'task'), 'house') +
        '</div>' +
        '<div class="grid grid-2" style="margin-top:20px;align-items:start">' +
          '<section class="card"><div class="card-head"><div><h2>Weekly completion</h2><p class="card-sub">Tasks completed each day, last 7 days</p></div></div><div class="card-body"><div class="chart-box" id="cWeekBox"><canvas id="cWeek" role="img"></canvas></div></div></section>' +
          '<section class="card"><div class="card-head"><div><h2>Monthly progress</h2><p class="card-sub">Tasks completed and hours tracked, last 6 months</p></div></div><div class="card-body"><div class="chart-box" id="cMonthBox"><canvas id="cMonth" role="img"></canvas></div></div></section>' +
          '<section class="card"><div class="card-head"><div><h2>Room comparison</h2><p class="card-sub">Share of each room’s tasks up to date</p></div></div><div class="card-body"><div class="chart-box" id="cRoomBox"><canvas id="cRoom" role="img"></canvas></div></div></section>' +
          '<section class="card"><div class="card-head"><div><h2>Cleaning activity</h2><p class="card-sub">Where your time went, last ' + range + ' days</p></div></div><div class="card-body" id="cActBody"></div></section>' +
        '</div>' +
        '<section class="card" style="margin-top:20px"><div class="card-head"><div><h2>Daily reset consistency</h2><p class="card-sub">Last 30 days · darker means more of the checklist done</p></div><a class="card-link" href="#/daily-reset">Daily Reset' + icon('chevron-right') + '</a></div><div class="card-body">' + heatStrip(s) + '</div></section>' +
      '</div>';

      const v = el.querySelector('#anView');
      v.addEventListener('click', (e) => { const r = e.target.closest('[data-an-range]'); if (r) { range = Number(r.getAttribute('data-an-range')); HRP.router.render(false); } });
      if (!global.Chart) { v.querySelectorAll('.chart-box').forEach((b) => { b.innerHTML = '<p class="muted text-sm">Charts are unavailable because the chart library didn’t load.</p>'; }); return; }
      drawWeek(v, s); drawMonth(v, s); drawRooms(v, s); drawActivity(v, act, minutes);
    },
  };

  function heatStrip(s) {
    const cells = [];
    for (let i = 29; i >= 0; i--) {
      const dd = U.addDays(U.today(), -i); const p = HRP.daily.progress(dd, s);
      const lvl = !p.done ? 0 : p.pct >= 100 ? 4 : p.pct >= 75 ? 3 : p.pct >= 50 ? 2 : 1;
      cells.push('<a class="heat lvl-' + lvl + '" href="#/daily-reset?date=' + dd + '" title="' + esc(U.formatDate(dd)) + ': ' + (p.done ? p.pct + '%' : 'nothing recorded') + '" aria-label="' + esc(U.formatDate(dd)) + ': ' + (p.done ? p.pct + '%' : 'nothing recorded') + '"></a>');
    }
    const counted = cells.filter((c) => /lvl-[234]/.test(c)).length;
    return '<div class="heat-strip">' + cells.join('') + '</div><p class="text-xs muted" style="margin-top:10px">' + U.plural(counted, 'day') + ' at 50% or more in the last 30 days · current streak ' + U.plural(HRP.daily.streak(s).current, 'day') + '</p>';
  }

  function empty(box, title, text, ic) { box.classList.add('sm'); box.innerHTML = UI.emptyState({ compact: true, icon: ic || 'chart-column', title, text }); }

  function drawWeek(v, s) {
    const days = []; for (let i = 6; i >= 0; i--) days.push(U.addDays(U.today(), -i));
    const counts = days.map((dd) => s.history.filter((h) => h.type === 'task.completed' && h.date === dd).length);
    const box = v.querySelector('#cWeekBox');
    if (!counts.some(Boolean)) return empty(box, 'No completions this week yet', 'Tick off a task and it appears here.');
    const th = theme();
    box.querySelector('canvas').setAttribute('aria-label', 'Tasks completed per day: ' + days.map((dd, i) => U.WEEKDAYS[U.parseDate(dd).getDay()].slice(0, 3) + ' ' + counts[i]).join(', '));
    charts.push(new global.Chart(box.querySelector('canvas'), { type: 'bar',
      data: { labels: days.map((dd) => (dd === U.today() ? 'Today' : U.WEEKDAYS[U.parseDate(dd).getDay()].slice(0, 3))), datasets: [{ data: counts, backgroundColor: days.map((dd) => (dd === U.today() ? th.forest : th.sage)), borderRadius: 8, maxBarThickness: 34 }] },
      options: baseOpts({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ' ' + U.plural(c.parsed.y, 'task') } } } }) }));
  }

  function drawMonth(v, s) {
    const months = []; for (let k = 5; k >= 0; k--) months.push(U.addMonths(U.today().slice(0, 7) + '-01', -k).slice(0, 7));
    const done = months.map((m) => s.history.filter((h) => h.type === 'task.completed' && h.date.slice(0, 7) === m).length);
    const hours = months.map((m) => { const a = m + '-01', b = HRP.calendar.lastOfMonth(a); return Math.round(activity(a, b, s).reduce((x, y) => x + y.value, 0) / 6) / 10; });
    const box = v.querySelector('#cMonthBox');
    if (!done.some(Boolean) && !hours.some(Boolean)) return empty(box, 'Not enough history yet', 'Monthly trends appear after your first completions.', 'trending-up');
    const th = theme();
    box.querySelector('canvas').setAttribute('aria-label', 'Monthly: ' + months.map((m, i) => U.MONTHS_SHORT[Number(m.slice(5)) - 1] + ' ' + done[i] + ' tasks, ' + hours[i] + ' hours').join('; '));
    const o = baseOpts({ plugins: { legend: { display: !small(), position: 'bottom', labels: { color: th.text, boxWidth: 10, font: { family: 'Inter', size: 11 } } } } });
    o.scales.y2 = { position: 'right', beginAtZero: true, border: { display: false }, grid: { display: false }, ticks: { color: th.text, font: { family: 'Inter', size: 11 }, callback: (val) => val + 'h' }, display: !small() };
    charts.push(new global.Chart(box.querySelector('canvas'), { type: 'bar',
      data: { labels: months.map((m) => U.MONTHS_SHORT[Number(m.slice(5)) - 1]), datasets: [
        { type: 'bar', label: 'Tasks completed', data: done, backgroundColor: th.sage, borderRadius: 6, maxBarThickness: 30, yAxisID: 'y' },
        { type: 'line', label: 'Hours tracked', data: hours, borderColor: th.warning, backgroundColor: th.warning, tension: 0.35, pointRadius: 3, yAxisID: 'y2' }] },
      options: o }));
  }

  function drawRooms(v, s) {
    const rows = s.rooms.map((r) => ({ name: r.name, st: T.roomStats(r.id, s) })).filter((x) => x.st.total).sort((a, b) => b.st.pct - a.st.pct);
    const box = v.querySelector('#cRoomBox');
    if (!rows.length) return empty(box, 'No room tasks yet', 'Add tasks to your rooms to compare them.', 'house');
    box.style.height = Math.max(180, rows.length * 38 + 40) + 'px';
    const th = theme();
    box.querySelector('canvas').setAttribute('aria-label', 'Room progress: ' + rows.map((r) => r.name + ' ' + r.st.pct + '%').join(', '));
    const o = baseOpts({ indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ' ' + rows[c.dataIndex].st.done + ' of ' + rows[c.dataIndex].st.total + ' tasks (' + c.parsed.x + '%)' } } } });
    o.scales = { x: { min: 0, max: 100, border: { display: false }, grid: { color: th.grid }, ticks: { color: th.text, callback: (val) => val + '%', font: { family: 'Inter', size: 11 } } },
      y: { grid: { display: false }, border: { display: false }, ticks: { color: th.text, font: { family: 'Inter', size: 12 } } } };
    charts.push(new global.Chart(box.querySelector('canvas'), { type: 'bar', data: { labels: rows.map((r) => r.name), datasets: [{ data: rows.map((r) => r.st.pct), backgroundColor: rows.map((r) => (r.st.pct >= 75 ? th.success : th.sage)), borderRadius: 6, maxBarThickness: 22 }] }, options: o }));
  }

  function drawActivity(v, act, minutes) {
    const body = v.querySelector('#cActBody');
    if (!minutes) { body.innerHTML = UI.emptyState({ compact: true, icon: 'chart-pie', title: 'No tracked time yet', text: 'Complete tasks with time estimates, room sessions, resets or routines.' }); return; }
    const parts = act.filter((x) => x.value > 0);
    body.innerHTML = '<div class="donut-wrap"><div class="chart-box"><canvas id="cAct" role="img" aria-label="Time by activity: ' + parts.map((p) => p.label + ' ' + U.formatDuration(p.value)).join(', ') + '"></canvas></div>' +
      '<div class="chart-legend">' + parts.map((p) => '<div class="legend-row"><span class="sw" style="background:' + p.color + '"></span><span>' + p.label + '</span><span class="lv">' + esc(U.formatDuration(p.value)) + '</span></div>').join('') + '</div></div>';
    const th = theme();
    charts.push(new global.Chart(body.querySelector('#cAct'), { type: 'doughnut', data: { labels: parts.map((p) => p.label), datasets: [{ data: parts.map((p) => p.value), backgroundColor: parts.map((p) => p.color), borderColor: th.card, borderWidth: 3 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '66%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ' ' + c.label + ': ' + U.formatDuration(c.parsed) } } } } }));
  }

  HRP.analytics = { view, rate, activity };
})(window);
