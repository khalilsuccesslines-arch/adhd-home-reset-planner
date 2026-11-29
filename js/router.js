/* ==========================================================================
   router.js — hash-based routing (works on GitHub Pages and file:// with no
   server rewrites), navigation config, active-state highlighting, and
   re-rendering of the current view whenever data changes.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util;
  const { esc, icon } = U;

  /* Navigation structure (14 modules + Low-Energy Mode). */
  const NAV = [
    { section: 'Overview', items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
      { id: 'rooms', label: 'My Home', icon: 'house' },
    ] },
    { section: 'Cleaning', items: [
      { id: 'daily-reset', label: 'Daily Reset', icon: 'sunrise' },
      { id: 'planner', label: 'Cleaning Planner', icon: 'calendar-days' },
      { id: 'room-cleaning', label: 'Room-by-Room', icon: 'list-checks' },
      { id: 'weekly-reset', label: 'Weekly Reset', icon: 'calendar-check' },
      { id: 'monthly', label: 'Monthly Planner', icon: 'calendar-range' },
    ] },
    { section: 'Focus tools', items: [
      { id: 'declutter', label: 'Decluttering Challenge', icon: 'package-open' },
      { id: 'low-energy', label: 'Low-Energy Mode', icon: 'battery-low' },
      { id: 'routines', label: 'Cleaning Routines', icon: 'repeat' },
    ] },
    { section: 'Organize', items: [
      { id: 'tasks', label: 'Task Manager', icon: 'list-todo', count: 'overdue' },
      { id: 'shopping', label: 'Shopping & Supplies', icon: 'shopping-basket' },
      { id: 'progress', label: 'Progress & Statistics', icon: 'chart-column' },
      { id: 'goals', label: 'My Goals', icon: 'target' },
      { id: 'settings', label: 'Settings', icon: 'settings' },
    ] },
  ];
  const NAV_INDEX = {};
  NAV.forEach((s) => s.items.forEach((i) => { NAV_INDEX[i.id] = i; }));

  const routes = [];
  let current = null; // { route, params, path }
  let contentEl = null;

  /** Register a view. pattern like '/rooms/:id'. view = { title, nav, render(el, params), destroy() } */
  function register(pattern, view) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:[^/]+/g, (m) => { keys.push(m.slice(1)); return '([^/]+)'; }) + '/?$');
    routes.push({ pattern, re, keys, view });
  }

  function parse(hash) {
    // Accept both "#/tasks" and "#tasks" (some embedding hosts only keep plain #names).
    let path = '/' + (hash || '').replace(/^#\/?/, '');
    if (path === '/') path = '/dashboard';
    const [pathname, query] = path.split('?');
    for (const r of routes) {
      const m = r.re.exec(pathname);
      if (m) {
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        params.query = new URLSearchParams(query || '');
        return { route: r, params, path: pathname };
      }
    }
    return null;
  }

  function go(path) {
    if (location.hash === '#' + path) render(true);
    else location.hash = path;
  }

  function setActiveNav(navId) {
    U.$$('[data-nav]').forEach((a) => {
      const on = a.getAttribute('data-nav') === navId;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  /**
   * Render the current route. fromNavigation=true moves focus/scroll to the top;
   * data-driven re-renders keep the user's place and focused control.
   */
  function render(fromNavigation) {
    const match = parse(location.hash);
    if (!match) { location.replace('#/dashboard'); return; }

    if (current && current.route.view.destroy) {
      try { current.route.view.destroy(); } catch (e) { console.error(e); }
    }

    const focusKey = !fromNavigation && document.activeElement ? document.activeElement.getAttribute('data-fk') : null;
    const scrollY = window.scrollY;

    current = match;
    const view = match.route.view;
    const navId = typeof view.nav === 'function' ? view.nav(match.params) : view.nav;
    setActiveNav(navId);
    try {
      view.render(contentEl, match.params);
    } catch (err) {
      console.error('[HRP] view failed to render', err);
      contentEl.innerHTML = HRP.ui.emptyState({ icon: 'circle-alert', title: 'Something went wrong on this page', text: 'Your data is safe. Try going back to the dashboard.' });
    }
    const title = typeof view.title === 'function' ? view.title(match.params) : view.title;
    document.title = (title ? title + ' · ' : '') + 'ADHD Home Reset Planner';

    if (fromNavigation) {
      window.scrollTo(0, 0);
      contentEl.focus({ preventScroll: true });
      document.getElementById('app').classList.remove('nav-open');
    } else {
      window.scrollTo(0, scrollY);
      if (focusKey) {
        const el = contentEl.querySelector('[data-fk="' + CSS.escape(focusKey) + '"]');
        if (el) el.focus({ preventScroll: true });
      }
    }
  }

  function renderNav(counts) {
    const nav = document.getElementById('nav');
    const collapsed = JSON.parse(sessionStorageGet('hrp:nav-collapsed') || '[]');
    nav.innerHTML = NAV.map((s, si) =>
      '<div class="nav-section' + (collapsed.indexOf(si) !== -1 ? ' collapsed' : '') + '">' +
        '<button class="nav-label" type="button" data-section="' + si + '" aria-expanded="' + (collapsed.indexOf(si) === -1) + '">' + esc(s.section) + icon('chevron-down') + '</button>' +
        '<ul class="nav-list">' + s.items.map((i) => {
          const count = i.count && counts ? counts[i.count] : 0;
          return '<li><a class="nav-link" href="#/' + i.id + '" data-nav="' + i.id + '">' + icon(i.icon) +
            '<span class="nav-text">' + esc(i.label) + '</span>' +
            (count ? '<span class="nav-count" aria-label="' + count + ' overdue">' + count + '</span>' : '') +
            '</a></li>';
        }).join('') + '</ul></div>'
    ).join('');
    if (current) {
      const v = current.route.view;
      setActiveNav(typeof v.nav === 'function' ? v.nav(current.params) : v.nav);
    }
  }

  function sessionStorageGet(k) { try { return global.sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionStorageSet(k, v) { try { global.sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  function init(el) {
    contentEl = el;
    document.getElementById('nav').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-section]');
      if (!btn) return;
      const sec = btn.parentElement;
      sec.classList.toggle('collapsed');
      btn.setAttribute('aria-expanded', String(!sec.classList.contains('collapsed')));
      const collapsed = U.$$('.nav-section').map((s, i) => (s.classList.contains('collapsed') ? i : -1)).filter((i) => i >= 0);
      sessionStorageSet('hrp:nav-collapsed', JSON.stringify(collapsed));
    });
    window.addEventListener('hashchange', () => render(true));
  }

  HRP.router = { NAV, NAV_INDEX, register, go, render, renderNav, init, get current() { return current; } };
})(window);
