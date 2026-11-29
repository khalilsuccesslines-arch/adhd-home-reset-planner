/* ==========================================================================
   app.js — boot sequence and global chrome: sidebar, header (date, search,
   reminders, theme, profile, save status), mobile navigation, shortcuts.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon, $ } = U;
  const db = () => HRP.db;

  /* ---------- Theme ---------- */
  function applyTheme() {
    const dark = db().state.settings.theme === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const accent = db().state.settings.accent || 'sage';
    if (accent === 'sage') document.documentElement.removeAttribute('data-accent'); else document.documentElement.setAttribute('data-accent', accent);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#161A17' : '#F7F7F2');
    const btn = $('#themeToggle');
    btn.innerHTML = icon(dark ? 'sun' : 'moon');
    btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    btn.setAttribute('data-tip', dark ? 'Light mode' : 'Dark mode');
  }
  function setTheme(theme) {
    db().update((s) => { s.settings.theme = theme; }, { scope: 'settings' });
    applyTheme();
  }
  function setAccent(accent) {
    db().update((s) => { s.settings.accent = accent; }, { scope: 'settings' });
    applyTheme();
  }
  function toggleTheme() { setTheme(db().state.settings.theme === 'dark' ? 'light' : 'dark'); }

  /* ---------- Header / sidebar chrome ---------- */
  function updateChrome() {
    const s = db().state;
    const name = s.settings.displayName || 'Welcome';
    const home = s.settings.homeName || 'My Home';
    $('#sidebarName').textContent = name;
    $('#sidebarHome').textContent = home;
    $('#sidebarAvatar').textContent = U.initials(s.settings.displayName || home);
    $('#topAvatar').textContent = U.initials(s.settings.displayName || home);
    $('#profileBtn').setAttribute('aria-label', U.initials(s.settings.displayName || home) + ' — profile menu');
    const d = new Date();
    $('#topbarDate').innerHTML = '<strong>' + esc(U.WEEKDAYS[d.getDay()]) + '</strong><span>' + esc(U.formatDate(U.today())) + '</span>';

    const sum = T.summary(s);
    HRP.router.renderNav({ overdue: sum.overdue });
    const dr = HRP.daily.progress(U.today(), s);
    const chc = HRP.declutter.current(s);
    const chd = chc && chc.status === 'active' ? HRP.declutter.currentDay(chc) : null;
    const count = sum.overdue + sum.today + (dr.total && dr.done < dr.total ? 1 : 0) + (chd && chd.scheduledDate && chd.scheduledDate <= U.today() ? 1 : 0);
    const badge = $('#remindersCount');
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    $('#remindersBtn').setAttribute('aria-label', 'Reminders' + (count ? ', ' + count + ' need attention' : ''));
    if (!$('#remindersPanel').hidden) renderReminders();
    renderBottomNav();
  }

  function renderBottomNav() {
    const cur = HRP.router.current;
    const navId = cur ? (typeof cur.route.view.nav === 'function' ? cur.route.view.nav(cur.params) : cur.route.view.nav) : 'dashboard';
    const item = (id, label, ic) => '<a class="bn-item' + (navId === id ? ' active' : '') + '" href="#/' + id + '"' + (navId === id ? ' aria-current="page"' : '') + '>' + icon(ic) + '<span>' + label + '</span></a>';
    $('#bottomNav').innerHTML =
      item('dashboard', 'Home', 'layout-dashboard') +
      item('rooms', 'Rooms', 'house') +
      '<button class="bn-item bn-add" type="button" id="bnAdd" aria-label="Add task"><span class="bn-plus">' + icon('plus') + '</span></button>' +
      item('tasks', 'Tasks', 'list-todo') +
      '<button class="bn-item" type="button" id="bnMore" aria-controls="sidebar" aria-expanded="false">' + icon('menu') + '<span>More</span></button>';
  }

  function setNavOpen(open) {
    const app = $('#app');
    app.classList.toggle('nav-open', open);
    $('#menuToggle').setAttribute('aria-expanded', String(open));
    const more = $('#bnMore');
    if (more) more.setAttribute('aria-expanded', String(open));
    if (open) { const first = $('#sidebar .nav-link.active') || $('#sidebar .nav-link'); if (first) first.focus(); }
  }

  /* ---------- Save status ---------- */
  let lastError = null;
  function renderStatus(st) {
    const el = $('#saveStatus');
    if (!el) return;
    el.setAttribute('data-state', st.state);
    const label = st.state === 'saving' ? 'Saving…' : st.state === 'error' ? 'Unable to save' : 'Saved';
    el.querySelector('.s-label').textContent = label;
    el.setAttribute('title', st.state === 'error' ? st.error : st.at ? 'All changes saved · ' + U.formatTime(st.at) : 'All changes saved in this browser');
    el.setAttribute('aria-label', label);
    if (st.state === 'error' && st.error !== lastError) {
      UI.toast(st.error, { type: 'error', duration: 8000, action: { label: 'Export', onClick: () => HRP.settings.exportBackup() } });
    }
    lastError = st.state === 'error' ? st.error : null;
  }

  /* ---------- Reminders ---------- */
  function renderReminders() {
    const s = db().state;
    const d = U.today();
    const soon = U.addDays(d, 3);
    const open = s.tasks.filter((t) => !T.isDone(t, d) && t.dueDate);
    const overdue = open.filter((t) => t.dueDate < d).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const today = open.filter((t) => t.dueDate === d);
    const upcoming = open.filter((t) => t.dueDate > d && t.dueDate <= soon).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const group = (title, ic, list, dot) => list.length
      ? '<div class="reminder-group-title">' + icon(ic) + esc(title) + ' · ' + list.length + '</div>' +
        list.slice(0, 6).map((t) => '<button class="reminder" type="button" data-rem="' + esc(t.id) + '"><span class="reminder-dot ' + dot + '"></span><span style="flex:1;min-width:0"><span class="search-item-title truncate" style="display:block">' + esc(t.title) + '</span>' +
          '<span class="search-item-meta">' + esc(T.roomName(t.roomId)) + ' · ' + esc(U.relativeDay(t.dueDate)) + '</span></span></button>').join('') +
        (list.length > 6 ? '<a class="reminder text-xs" style="color:var(--sage-strong);font-weight:600" href="#/tasks?filter=' + (dot === 'danger' ? 'overdue' : dot === 'warn' ? 'today' : 'upcoming') + '">View all ' + list.length + '</a>' : '')
      : '';
    const dr = HRP.daily.progress(d, s);
    const ws = HRP.weekly.weekStartOf(d);
    const wp = HRP.weekly.progress(ws, s);
    const weekEndsSoon = U.diffDays(d, U.addDays(ws, 6)) <= 1;
    const ch = HRP.declutter.current(s);
    const chDay = ch && ch.status === 'active' ? HRP.declutter.currentDay(ch) : null;
    const focus = (s.activeSession ? '<a class="reminder" href="#/low-energy"><span class="reminder-dot warn"></span><span style="flex:1;min-width:0"><span class="search-item-title" style="display:block">Low-energy session in progress</span><span class="search-item-meta">' + (s.activeSession.runStartedAt ? 'Timer running' : 'Paused') + ' · ' + s.activeSession.minutes + '-minute reset</span></span></a>' : '') +
      (s.activeRoutineRun ? '<a class="reminder" href="#/routines/run"><span class="reminder-dot warn"></span><span style="flex:1;min-width:0"><span class="search-item-title" style="display:block">' + esc(s.activeRoutineRun.name) + ' in progress</span><span class="search-item-meta">Pick up where you left off</span></span></a>' : '') +
      (chDay && chDay.scheduledDate && chDay.scheduledDate <= d ? '<a class="reminder" href="#/declutter"><span class="reminder-dot"></span><span style="flex:1;min-width:0"><span class="search-item-title" style="display:block">Declutter day ' + chDay.day + ': ' + esc(chDay.title) + '</span><span class="search-item-meta">About ' + esc(U.formatDuration(chDay.duration)) + ' · ' + esc(ch.name) + '</span></span></a>' : '');
    const goalsSoon = s.goals.filter((g) => g.status === 'active' && g.targetDate && g.targetDate >= d && U.diffDays(d, g.targetDate) <= 3 && HRP.goals.progressOf(g, s).value < 100);
    const goalHtml = goalsSoon.map((g) => '<a class="reminder" href="#/goals"><span class="reminder-dot"></span><span style="flex:1;min-width:0"><span class="search-item-title" style="display:block">Goal: ' + esc(g.title) + '</span><span class="search-item-meta">' + HRP.goals.progressOf(g, s).value + '% · target ' + esc(U.relativeDay(g.targetDate).toLowerCase()) + '</span></span></a>').join('');
    const routine = focus + goalHtml + (dr.total && dr.done < dr.total ? '<a class="reminder" href="#/daily-reset"><span class="reminder-dot warn"></span><span style="flex:1;min-width:0"><span class="search-item-title" style="display:block">Daily reset: ' + dr.done + ' of ' + dr.total + ' done</span><span class="search-item-meta">' + (dr.done ? 'Keep going — any one task counts' : 'Not started yet today') + '</span></span></a>' : '') +
      (weekEndsSoon && wp.done < wp.total ? '<a class="reminder" href="#/weekly-reset"><span class="reminder-dot"></span><span style="flex:1;min-width:0"><span class="search-item-title" style="display:block">Weekly reset: ' + wp.done + ' of ' + wp.total + ' done</span><span class="search-item-meta">Your week ends ' + (U.addDays(ws, 6) === d ? 'today' : 'tomorrow') + '</span></span></a>' : '');
    const body = group('Overdue', 'circle-alert', overdue, 'danger') + group('Due today', 'calendar', today, 'warn') +
      (routine ? '<div class="reminder-group-title">' + icon('sunrise') + 'Routines</div>' + routine : '') +
      group('Coming up (next 3 days)', 'calendar-clock', upcoming, '');
    $('#remindersPanel').innerHTML =
      '<div class="reminders-head"><h2 style="font-size:1rem">Reminders</h2><a class="card-link" href="#/tasks">Task Manager' + icon('chevron-right') + '</a></div>' +
      '<div class="reminders-body">' + (body || UI.emptyState({ compact: true, icon: 'bell-off', title: 'You’re all caught up', text: 'Nothing overdue or due in the next three days.' })) + '</div>' +
      '<div class="reminders-foot">Reminders appear here inside the app. The planner does not send push notifications or emails.</div>';
  }
  function toggleReminders(force) {
    const panel = $('#remindersPanel');
    const open = force !== undefined ? force : panel.hidden;
    if (open) renderReminders();
    panel.hidden = !open;
    $('#remindersBtn').setAttribute('aria-expanded', String(open));
    if (open) { const f = panel.querySelector('button, a'); if (f) f.focus(); }
  }

  /* ---------- Global search ---------- */
  let searchIndex = -1;
  let searchItems = [];
  function runSearch(q) {
    const s = db().state;
    const box = $('#searchResults');
    const query = q.trim().toLowerCase();
    if (!query) { box.hidden = true; $('#searchInput').setAttribute('aria-expanded', 'false'); searchItems = []; return; }
    const match = (text) => String(text || '').toLowerCase().indexOf(query) !== -1;
    const rooms = s.rooms.filter((r) => match(r.name) || match(r.category) || match(r.description)).slice(0, 5)
      .map((r) => ({ kind: 'room', id: r.id, title: r.name, meta: r.category + ' · ' + T.roomStats(r.id, s).pct + '% up to date', icon: r.icon }));
    const tasks = s.tasks.filter((t) => match(t.title) || match(t.description) || match(t.notes) || match(t.category)).slice(0, 7)
      .map((t) => ({ kind: 'task', id: t.id, title: t.title, meta: T.roomName(t.roomId) + (t.dueDate ? ' · ' + U.relativeDay(t.dueDate) : '') + (T.isDone(t) ? ' · Done' : ''), icon: T.isDone(t) ? 'circle-check' : 'circle' }));
    const routines = s.routines.filter((r) => match(r.name) || match(r.description) || r.steps.some((x) => match(x.title))).slice(0, 4)
      .map((r) => ({ kind: 'routine', id: r.id, title: r.name, meta: U.plural(r.steps.length, 'step') + ' · routine', icon: r.icon }));
    const shop = s.shoppingItems.filter((i) => match(i.name) || match(i.notes) || match(i.category)).slice(0, 4)
      .map((i) => ({ kind: 'shop', id: i.id, title: i.name, meta: i.category + (i.purchased ? ' · bought' : ' · to buy'), icon: i.purchased ? 'circle-check' : 'shopping-basket' }));
    const goals = s.goals.filter((g) => match(g.title) || match(g.description) || match(g.category)).slice(0, 4)
      .map((g) => ({ kind: 'goal', id: g.id, title: g.title, meta: g.category + ' · ' + (g.status === 'completed' ? 'completed' : HRP.goals.progressOf(g, s).value + '%'), icon: g.status === 'completed' ? 'trophy' : 'target' }));
    const pages = [];
    HRP.router.NAV.forEach((sec) => sec.items.forEach((i) => { if (match(i.label)) pages.push({ kind: 'page', id: i.id, title: i.label, meta: 'Go to page', icon: i.icon }); }));
    searchItems = rooms.concat(tasks, routines, shop, goals, pages.slice(0, 4));
    searchIndex = searchItems.length ? 0 : -1;
    let html = '';
    let n = 0;
    const group = (title, list) => {
      if (!list.length) return;
      html += '<div class="search-group" role="presentation">' + title + '</div>';
      list.forEach((it) => {
        html += '<button class="search-item" type="button" role="option" id="sr-' + n + '" data-sr="' + n + '" aria-selected="' + (n === searchIndex) + '">' + icon(it.icon) +
          '<span style="min-width:0;flex:1"><span class="search-item-title truncate" style="display:block">' + U.highlight(it.title, q) + '</span><span class="search-item-meta">' + esc(it.meta) + '</span></span></button>';
        n++;
      });
    };
    group('Rooms', rooms); group('Tasks', tasks); group('Routines', routines); group('Shopping', shop); group('Goals', goals); group('Pages', pages.slice(0, 4));
    box.innerHTML = html || '<div class="search-empty">' + icon('search-x') + '<p style="margin-top:6px">No results for “' + esc(q) + '”</p><p class="text-xs">Try a room name or part of a task.</p></div>';
    box.querySelectorAll('.search-empty .svg-icon').forEach((i) => { i.style.margin = '0 auto'; });
    box.hidden = false;
    $('#searchInput').setAttribute('aria-expanded', 'true');
    updateActiveDescendant();
  }
  function updateActiveDescendant() {
    const input = $('#searchInput');
    $$('#searchResults [data-sr]').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.sr === searchIndex)));
    if (searchIndex >= 0) {
      input.setAttribute('aria-activedescendant', 'sr-' + searchIndex);
      const el = $('#sr-' + searchIndex);
      if (el) el.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }
  const $$ = U.$$;
  function chooseSearch(i) {
    const it = searchItems[i];
    if (!it) return;
    closeSearch();
    if (it.kind === 'room') HRP.router.go('/rooms/' + it.id);
    else if (it.kind === 'page') HRP.router.go('/' + it.id);
    else if (it.kind === 'routine') HRP.router.go('/routines');
    else if (it.kind === 'shop') { HRP.router.go('/shopping'); setTimeout(() => HRP.shopping.openForm(it.id), 60); }
    else if (it.kind === 'goal') { HRP.router.go('/goals'); setTimeout(() => HRP.goals.openForm(it.id), 60); }
    else if (it.kind === 'task') {
      const t = db().state.tasks.find((x) => x.id === it.id);
      HRP.router.go(t && t.roomId ? '/rooms/' + t.roomId : '/tasks');
      setTimeout(() => T.openForm(it.id), 60);
    }
  }
  function closeSearch() {
    const input = $('#searchInput');
    input.value = '';
    $('#searchResults').hidden = true;
    input.setAttribute('aria-expanded', 'false');
    $('#search').classList.remove('open');
    searchItems = [];
  }

  /* ---------- Wiring ---------- */
  function bindChrome() {
    $('#themeToggle').addEventListener('click', toggleTheme);
    $('#menuToggle').addEventListener('click', () => setNavOpen(!$('#app').classList.contains('nav-open')));
    $('#scrim').addEventListener('click', () => setNavOpen(false));
    $('#sidebarProfile').addEventListener('click', (e) => HRP.settings.profileMenu(e.currentTarget));
    $('#profileBtn').addEventListener('click', (e) => HRP.settings.profileMenu(e.currentTarget));
    $('#saveStatus').addEventListener('click', () => { if (db().status.state === 'error') HRP.router.go('/settings'); });

    $('#bottomNav').addEventListener('click', (e) => {
      if (e.target.closest('#bnAdd')) T.openForm();
      else if (e.target.closest('#bnMore')) setNavOpen(!$('#app').classList.contains('nav-open'));
    });
    $('#sidebar').addEventListener('click', (e) => { if (e.target.closest('.nav-link')) setNavOpen(false); });

    // Reminders
    $('#remindersBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleReminders(); });
    $('#remindersPanel').addEventListener('click', (e) => {
      const r = e.target.closest('[data-rem]');
      if (r) { toggleReminders(false); T.openForm(r.getAttribute('data-rem')); }
      else if (e.target.closest('a')) toggleReminders(false);
    });
    document.addEventListener('mousedown', (e) => {
      if (!$('#remindersPanel').hidden && !e.target.closest('#remindersPanel, #remindersBtn')) toggleReminders(false);
      if (!$('#searchResults').hidden && !e.target.closest('#search')) { $('#searchResults').hidden = true; $('#search').classList.remove('open'); }
    });

    // Search
    const input = $('#searchInput');
    input.addEventListener('input', U.debounce(() => runSearch(input.value), 90));
    input.addEventListener('focus', () => { if (input.value.trim()) runSearch(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && searchItems.length) { e.preventDefault(); searchIndex = (searchIndex + 1) % searchItems.length; updateActiveDescendant(); }
      else if (e.key === 'ArrowUp' && searchItems.length) { e.preventDefault(); searchIndex = (searchIndex - 1 + searchItems.length) % searchItems.length; updateActiveDescendant(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (searchIndex >= 0) chooseSearch(searchIndex); }
      else if (e.key === 'Escape') { closeSearch(); input.blur(); }
    });
    $('#searchResults').addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in input
    $('#searchResults').addEventListener('click', (e) => { const b = e.target.closest('[data-sr]'); if (b) chooseSearch(+b.dataset.sr); });
    $('#searchOpen').addEventListener('click', () => { $('#search').classList.add('open'); input.focus(); });

    // Keyboard shortcuts: "/" search, "n" new task (when not typing), Esc closes overlays.
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
      const overlay = document.querySelector('.modal-root, .onboarding');
      if (e.key === 'Escape') {
        if (!$('#remindersPanel').hidden) { toggleReminders(false); $('#remindersBtn').focus(); }
        if ($('#app').classList.contains('nav-open')) setNavOpen(false);
      }
      if (typing || overlay || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); if (global.innerWidth < 768) $('#search').classList.add('open'); input.focus(); }
      else if (e.key === 'n') { e.preventDefault(); T.openForm(); }
    });
  }

  /* ---------- Day rollover (app left open overnight) ---------- */
  let currentDay = U.today();
  setInterval(() => {
    if (U.today() !== currentDay) {
      currentDay = U.today();
      updateChrome();
      HRP.router.render(false);
    }
  }, 60 * 1000);

  /* ---------- Boot ---------- */
  function boot() {
    U.hydrateIcons(document);
    db().init();
    applyTheme();

    HRP.router.register('/dashboard', HRP.dashboard.view);
    HRP.router.register('/rooms', HRP.rooms.listView);
    HRP.router.register('/rooms/:id', HRP.rooms.detailView);
    HRP.router.register('/tasks', T.managerView);
    HRP.router.register('/settings', HRP.settings.view);
    HRP.router.register('/daily-reset', HRP.daily.view);
    HRP.router.register('/planner', HRP.planner.view);
    HRP.router.register('/room-cleaning', HRP.roomCleaning.overview);
    HRP.router.register('/room-cleaning/:id', HRP.roomCleaning.detail);
    HRP.router.register('/weekly-reset', HRP.weekly.view);
    HRP.router.register('/monthly', HRP.monthly.view);
    HRP.router.register('/declutter', HRP.declutter.view);
    HRP.router.register('/low-energy', HRP.lowEnergy.view);
    HRP.router.register('/routines', HRP.routines.listView);
    HRP.router.register('/routines/run', HRP.routines.runView);
    HRP.router.register('/shopping', HRP.shopping.view);
    HRP.router.register('/goals', HRP.goals.view);
    HRP.router.register('/progress', HRP.analytics.view);
    HRP.router.init($('#content'));

    bindChrome();
    window.addEventListener('hashchange', () => setTimeout(renderBottomNav, 0));
    db().onStatus(renderStatus);
    db().subscribe((state, meta) => {
      updateChrome();
      if (meta.replaced || meta.external) applyTheme();
      if (!meta.noRender) HRP.router.render(false);
    });

    if (!location.hash) location.replace('#/dashboard');
    HRP.router.render(true);
    updateChrome();

    if (db().loadInfo.recovered) UI.toast('Your data was restored from the last good copy.', { icon: 'life-buoy', duration: 6000 });
    else if (db().loadInfo.error === 'corrupt') UI.toast('Saved data could not be read. Starting fresh.', { type: 'error', duration: 8000 });

    if (!db().state.meta.onboarded) HRP.onboarding.open();
  }

  HRP.app = { setAccent, applyTheme, setTheme, toggleTheme, updateChrome };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
