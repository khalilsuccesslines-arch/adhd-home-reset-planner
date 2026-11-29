/* ==========================================================================
   dashboard.js — overview: greeting, live stats, today's tasks, room progress,
   quick actions and charts. Every number is computed from saved data.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const MESSAGES = [
    'Progress over perfection. One small reset still counts.',
    'You don’t have to do it all today — just the next small thing.',
    'Five minutes now is a gift to future you.',
    'Start with the surface you see first. Momentum follows.',
    'Done is better than perfect. Tick one thing off and see how it feels.',
    'Small, repeatable steps build a calmer home.',
    'Pick the easiest task first. Warming up is allowed.',
    'A tidy corner is still a win. Celebrate it.',
    'Your home doesn’t need to be perfect to feel good.',
    'Rest is part of the routine, too.',
  ];
  function messageFor(sum, doneToday) {
    if (sum.total && sum.pending === 0) return 'Everything is up to date. Enjoy your space — you earned it.';
    if (sum.overdue >= 5) return 'Lots piled up? That’s okay. Choose just one overdue task to start — the rest can wait.';
    if (doneToday >= 3) return 'You’re on a roll today. Remember to take a break, too.';
    const dayIndex = Math.floor(Date.now() / 86400000);
    return MESSAGES[dayIndex % MESSAGES.length];
  }

  let charts = [];
  function destroyCharts() { charts.forEach((c) => { try { c.destroy(); } catch (e) { /* ignore */ } }); charts = []; }

  function completedToday(s) {
    const d = U.today();
    return s.tasks.filter((t) => T.isDone(t, d) && t.lastCompletedAt && U.toISODate(new Date(t.lastCompletedAt)) === d);
  }

  function lastNDays(n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(U.addDays(U.today(), -i));
    return out;
  }

  function stat(href, label, value, foot, iconName, tone) {
    return '<a class="card stat" href="' + href + '" style="color:inherit;text-decoration:none">' +
      '<div class="stat-top"><span class="stat-label">' + esc(label) + '</span><span class="stat-icon ' + (tone || '') + '">' + icon(iconName) + '</span></div>' +
      '<div class="stat-value">' + value + '</div><div class="stat-foot">' + foot + '</div></a>';
  }

  function dailySub() {
    const p = HRP.daily.progress(U.today());
    return p.total ? (p.done ? p.done + ' of ' + p.total + ' done today' : 'Today’s checklist') : 'Set up your checklist';
  }

  function quickActions() {
    const qa = (id, label, sub, ic, tone) => '<button class="qa" type="button" data-qa="' + id + '"><span class="qa-icon ' + (tone || '') + '">' + icon(ic) + '</span><span>' + esc(label) + '<span class="qa-sub">' + esc(sub) + '</span></span></button>';
    return '<div class="qa-grid">' +
      qa('add-task', 'Add task', 'One small thing', 'plus') +
      qa('add-room', 'Add room', 'Map your home', 'house-plus', 'beige') +
      qa('daily-reset', 'Daily Reset', dailySub(), 'sunrise') +
      qa('low-energy', 'Low-Energy Mode', '5–15 min resets', 'battery-low', 'warn') +
      qa('declutter', 'Declutter', '30-day challenge', 'package-open', 'beige') +
      qa('weekly-reset', 'Weekly Reset', 'Plan the week', 'calendar-check') +
    '</div>';
  }

  function guide(s) {
    const hasRooms = s.rooms.length > 0, hasTasks = s.tasks.length > 0, hasDone = s.history.length > 0;
    const step = (done, n, title, text, action, label) =>
      '<div class="guide-step' + (done ? ' done' : '') + '"><span class="num">' + (done ? icon('check') : n) + '</span><div><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
      (done ? '<span class="badge badge-success">Done</span>' : '<button class="btn btn-sm btn-sage" type="button" data-qa="' + action + '">' + esc(label) + '</button>') + '</div></div>';
    return '<section class="card card-pad"><div class="row-between" style="margin-bottom:16px"><div><h2>Let’s set up your home</h2><p class="muted text-sm" style="margin-top:4px">Three small steps. No rush — you can do one now and the rest later.</p></div></div>' +
      '<div class="guide-steps">' +
        step(hasRooms, 1, 'Add your rooms', 'Rooms let you see progress around your home.', 'add-room', 'Add a room') +
        step(hasTasks, 2, 'Add one small task', 'Something you could finish in 10 minutes.', 'add-task', 'Add a task') +
        step(hasDone, 3, 'Tick it off', 'Completing a task starts your progress charts.', 'go-tasks', 'Open tasks') +
      '</div></section>';
  }

  const view = {
    title: 'Dashboard',
    nav: 'dashboard',
    destroy: destroyCharts,
    render(el) {
      destroyCharts();
      const s = db().state;
      const d = U.today();
      const sum = T.summary(s);
      const doneToday = completedToday(s);
      const name = s.settings.displayName;
      const daily = HRP.daily.progress(d, s);
      const isEmpty = !s.rooms.length && !s.tasks.length;

      const pending = s.tasks.filter((t) => !T.isDone(t, d) && t.dueDate && t.dueDate <= d)
        .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0) || ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]));
      const todayList = pending.slice(0, 8).concat(doneToday.slice(0, Math.max(0, 8 - Math.min(8, pending.length))));
      const todayMinutes = pending.reduce((a, t) => a + (t.duration || 0), 0);

      const active = HRP.declutter.current(s);
      const challengePct = active ? HRP.declutter.progress(active).pct : null;
      const chDay = active ? HRP.declutter.currentDay(active) : null;

      const rooms = s.rooms.map((r) => Object.assign({ room: r }, T.roomStats(r.id, s))).sort((a, b) => b.total - a.total || a.room.name.localeCompare(b.room.name));

      el.innerHTML =
        '<div class="view stack" id="dashView">' +
          // Welcome
          '<section class="card welcome" aria-label="Welcome">' +
            '<div><p class="welcome-date">' + esc(U.longToday()) + '</p>' +
              '<h1>' + esc(U.greeting()) + (name ? ', ' + esc(name) : '') + '</h1>' +
              '<p class="welcome-msg">' + esc(messageFor(sum, doneToday.length)) + '</p>' +
              '<div class="welcome-summary">' +
                '<span class="welcome-pill">' + icon('calendar') + (sum.today ? U.plural(sum.today, 'task') + ' due today' : 'Nothing due today') + '</span>' +
                (sum.overdue ? '<span class="welcome-pill">' + icon('circle-alert') + sum.overdue + ' overdue</span>' : '') +
                '<span class="welcome-pill">' + icon('circle-check') + doneToday.length + ' done today</span>' +
                (daily.total ? '<a class="welcome-pill" href="#/daily-reset" style="text-decoration:none">' + icon('sunrise') + 'Daily reset ' + daily.done + '/' + daily.total + '</a>' : '') +
                (todayMinutes ? '<span class="welcome-pill">' + icon('clock') + 'About ' + U.formatDuration(todayMinutes) + ' left</span>' : '') +
                (sum.total ? '<span class="welcome-pill">' + icon('house') + sum.pct + '% of home up to date</span>' : '') +
              '</div></div>' +
            '<div class="welcome-art period-' + HRP.art.currentPeriod() + '">' + HRP.art.windowScene(HRP.art.currentPeriod()) + '</div>' +
          '</section>' +

          (isEmpty ? guide(s) + '<section class="card"><div class="card-head"><h2>Quick actions</h2></div><div class="card-body">' + quickActions() + '</div></section>' :

          // Stats
          '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(165px,1fr))">' +
            stat('#/tasks?filter=all', 'Total tasks', sum.total, s.rooms.length ? 'Across ' + U.plural(s.rooms.length, 'room') : 'No rooms yet', 'list-todo') +
            stat('#/tasks?filter=completed', 'Completed', sum.done, sum.total ? sum.pct + '% up to date' : '—', 'circle-check') +
            stat('#/tasks?filter=upcoming', 'Pending', sum.pending, sum.today ? sum.today + ' due today' : 'None due today', 'hourglass', 'beige') +
            stat('#/tasks?filter=overdue', 'Overdue', sum.overdue, sum.overdue ? 'Pick just one to start' : 'All caught up', 'circle-alert', sum.overdue ? 'danger' : '') +
            stat('#/rooms', 'Home progress', sum.pct + '<small>%</small>', UI.progressBar(sum.pct, { cls: 'thin', label: 'Home progress' }), 'house') +
            stat('#/declutter', 'Challenge', challengePct === null ? '<span style="font-size:1.05rem">Not started</span>' : challengePct + '<small>%</small>', challengePct === null ? '30-day declutter' : active.status === 'paused' ? 'Paused' : (chDay ? 'Next: day ' + chDay.day : 'All days handled'), 'package-open', 'warn') +
          '</div>' +

          '<div class="grid grid-dash">' +
            '<div class="stack">' +
              '<section class="card"><div class="card-head"><div><h2>Today’s tasks</h2><p class="card-sub">' +
                (pending.length ? U.plural(pending.length, 'task') + ' to do' + (todayMinutes ? ' · about ' + U.formatDuration(todayMinutes) : '') : 'You’re clear for today') + '</p></div>' +
                '<div class="row" style="gap:6px"><button class="btn btn-sm btn-sage" type="button" data-qa="add-task">' + icon('plus') + 'Add</button><a class="card-link" href="#/tasks?filter=today">View all' + icon('chevron-right') + '</a></div></div>' +
                '<div class="card-body">' + (todayList.length
                  ? '<ul class="task-list">' + todayList.map((t) => T.renderItem(t)).join('') + '</ul>' + (pending.length > 8 ? '<p class="text-xs muted" style="margin-top:10px">+ ' + (pending.length - 8) + ' more in the Task Manager</p>' : '')
                  : UI.emptyState({ compact: true, icon: 'sun', title: 'Nothing due today', text: sum.upcoming ? 'Want a head start? Pick something from upcoming tasks.' : 'Add a small task for today, or enjoy the calm.', action: { id: 'add-task', label: 'Add a task', icon: 'plus' } })) +
                '</div></section>' +
              '<section class="card"><div class="card-head"><div><h2>This week</h2><p class="card-sub">Tasks completed per day</p></div></div>' +
                '<div class="card-body"><div class="chart-box" id="weekChartBox"><canvas id="weekChart" role="img" aria-label="Bar chart of tasks completed in the last 7 days"></canvas></div></div></section>' +
            '</div>' +
            '<div class="stack">' +
              '<section class="card"><div class="card-head"><h2>Quick actions</h2></div><div class="card-body">' + quickActions() + '</div></section>' +
              '<section class="card"><div class="card-head"><div><h2>Room progress</h2><p class="card-sub">Share of each room’s tasks up to date</p></div><a class="card-link" href="#/rooms">All rooms' + icon('chevron-right') + '</a></div>' +
                '<div class="card-body">' + (rooms.length
                  ? '<div class="rp-list">' + rooms.slice(0, 6).map((r) =>
                      '<a class="rp-item" href="#/rooms/' + esc(r.room.id) + '">' + HRP.rooms.roomIcon(r.room) +
                      '<div class="rp-body"><div class="rp-top"><span class="rp-name truncate">' + esc(r.room.name) + '</span><span class="rp-num">' + r.done + '/' + r.total + ' · ' + r.pct + '%</span></div>' +
                      UI.progressBar(r.pct, { cls: 'thin', label: r.room.name + ' progress' }) + '</div></a>').join('') + '</div>'
                  : UI.emptyState({ compact: true, icon: 'house', title: 'No rooms yet', action: { id: 'add-room', label: 'Add a room', icon: 'plus' } })) +
                '</div></section>' +
              (function () {
                const goals = s.goals.filter((g) => g.status === 'active').slice(0, 3);
                if (!goals.length) return '';
                return '<section class="card"><div class="card-head"><div><h2>Active goals</h2><p class="card-sub">Progress from your real activity</p></div><a class="card-link" href="#/goals">All goals' + icon('chevron-right') + '</a></div><div class="card-body"><div class="rp-list">' +
                  goals.map((g) => { const p = HRP.goals.progressOf(g, s); return '<a class="rp-item" href="#/goals"><span class="room-icon" style="width:34px;height:34px;border-radius:10px">' + icon('target') + '</span><div class="rp-body"><div class="rp-top"><span class="rp-name truncate">' + esc(g.title) + '</span><span class="rp-num">' + p.value + '%</span></div>' + UI.progressBar(p.value, { cls: 'thin success', label: g.title }) + '</div></a>'; }).join('') + '</div></div></section>';
              })() +
              '<section class="card"><div class="card-head"><div><h2>Task summary</h2><p class="card-sub">Where everything stands</p></div></div>' +
                '<div class="card-body" id="donutBody"></div></section>' +
            '</div>' +
          '</div>') +
        '</div>';

      const root = el.querySelector('#dashView');
      root.addEventListener('click', (e) => {
        const q = e.target.closest('[data-qa], [data-action]');
        if (!q) return;
        const id = q.getAttribute('data-qa') || q.getAttribute('data-action');
        if (id === 'add-task') T.openForm();
        else if (id === 'add-room') HRP.rooms.openForm();
        else if (id === 'go-tasks') HRP.router.go('/tasks');
        else HRP.router.go('/' + id);
      });

      if (!isEmpty) {
        drawWeekChart(root, s);
        drawDonut(root, sum);
      }
    },
  };

  function chartTheme() {
    return {
      text: U.cssVar('--text-2'), grid: U.cssVar('--border'), sage: U.cssVar('--sage'), forest: U.cssVar('--forest'),
      success: U.cssVar('--success'), warning: U.cssVar('--warning'), danger: U.cssVar('--danger'), beige: U.cssVar('--beige'), card: U.cssVar('--card'), bg2: U.cssVar('--bg-2'),
    };
  }

  function drawWeekChart(root, s) {
    const box = root.querySelector('#weekChartBox');
    const days = lastNDays(7);
    const counts = days.map((d) => s.history.filter((h) => h.type === 'task.completed' && h.date === d).length);
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total) {
      box.classList.add('sm');
      box.innerHTML = UI.emptyState({ compact: true, icon: 'chart-column', title: 'Your week starts here', text: 'Complete a task and it will appear on this chart.' });
      return;
    }
    if (!global.Chart) { box.innerHTML = '<p class="muted text-sm">Chart library unavailable.</p>'; return; }
    const th = chartTheme();
    const reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    charts.push(new global.Chart(root.querySelector('#weekChart'), {
      type: 'bar',
      data: {
        labels: days.map((d) => (d === U.today() ? 'Today' : U.WEEKDAYS[U.parseDate(d).getDay()].slice(0, 3))),
        datasets: [{ label: 'Completed', data: counts, backgroundColor: days.map((d) => (d === U.today() ? th.forest : th.sage)), borderRadius: 8, maxBarThickness: 36 }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: reduce ? false : { duration: 500 },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ' ' + U.plural(c.parsed.y, 'task') + ' completed' } } },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { color: th.text, font: { family: 'Inter', size: 12 } } },
          y: { beginAtZero: true, border: { display: false }, grid: { color: th.grid }, ticks: { color: th.text, precision: 0, font: { family: 'Inter', size: 11 } } },
        },
      },
    }));
  }

  function drawDonut(root, sum) {
    const body = root.querySelector('#donutBody');
    if (!sum.total) {
      body.innerHTML = UI.emptyState({ compact: true, icon: 'chart-pie', title: 'No tasks yet', text: 'Add tasks to see a summary.' });
      return;
    }
    const th = chartTheme();
    const parts = [
      { label: 'Completed', value: sum.done, color: th.success },
      { label: 'Due today', value: sum.today, color: th.sage },
      { label: 'Overdue', value: sum.overdue, color: th.danger },
      { label: 'Upcoming', value: sum.upcoming, color: th.beige },
    ];
    body.innerHTML = '<div class="donut-wrap"><div class="chart-box"><canvas id="donutChart" role="img" aria-label="Task summary: ' + parts.map((p) => p.value + ' ' + p.label.toLowerCase()).join(', ') + '"></canvas></div>' +
      '<div class="chart-legend">' + parts.map((p) => '<div class="legend-row"><span class="sw" style="background:' + p.color + '"></span><span>' + p.label + '</span><span class="lv">' + p.value + '</span></div>').join('') + '</div></div>';
    if (!global.Chart) return;
    const reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    charts.push(new global.Chart(body.querySelector('#donutChart'), {
      type: 'doughnut',
      data: { labels: parts.map((p) => p.label), datasets: [{ data: parts.map((p) => p.value), backgroundColor: parts.map((p) => p.color), borderColor: th.card, borderWidth: 3, hoverOffset: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '68%', animation: reduce ? false : { duration: 500 }, plugins: { legend: { display: false } } },
    }));
  }

  HRP.dashboard = { view };
})(window);
