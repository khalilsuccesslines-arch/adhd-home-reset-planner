/* ==========================================================================
   utilities.js — shared helpers (escaping, IDs, dates, icons, DOM).
   Classic script (no ES modules) so the app also runs from file://.
   ========================================================================== */
(function (global) {
  'use strict';

  const HRP = (global.HRP = global.HRP || {});

  /* ---------- Escaping ---------- */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  /** Escape any value for safe insertion into HTML text or attribute context. */
  function esc(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"'`]/g, (c) => ESC_MAP[c]);
  }

  /** Highlight a query inside text — escapes first, then wraps matches in <mark>. */
  function highlight(text, query) {
    const safe = esc(text);
    const q = String(query || '').trim();
    if (!q) return safe;
    const escQ = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp('(' + escQ + ')', 'ig'), '<mark>$1</mark>');
  }

  /* ---------- IDs ---------- */
  function uid(prefix) {
    let rand;
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      rand = global.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    } else {
      rand = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    return (prefix ? prefix + '_' : '') + rand;
  }

  /* ---------- Dates ----------
     Calendar dates are stored as local "YYYY-MM-DD" strings (no timezone drift).
     Timestamps are stored as full ISO strings (toISOString). */
  const pad = (n) => String(n).padStart(2, '0');

  function toISODate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function today() { return toISODate(new Date()); }
  function nowISO() { return new Date().toISOString(); }

  /** Parse "YYYY-MM-DD" as a local date at midnight. Returns null if invalid. */
  function parseDate(str) {
    if (typeof str !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
    return d;
  }
  function isValidDate(str) { return parseDate(str) !== null; }

  function addDays(dateStr, n) {
    const d = parseDate(dateStr);
    d.setDate(d.getDate() + n);
    return toISODate(d);
  }

  function daysInMonth(year, monthIndex) { return new Date(year, monthIndex + 1, 0).getDate(); }

  /**
   * Add months while handling month-end correctly.
   * anchorDay keeps the intended day-of-month: Jan 31 → Feb 28 → Mar 31.
   */
  function addMonths(dateStr, n, anchorDay) {
    const d = parseDate(dateStr);
    const day = anchorDay || d.getDate();
    const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const dim = daysInMonth(target.getFullYear(), target.getMonth());
    target.setDate(Math.min(day, dim));
    return toISODate(target);
  }

  /** Whole-day difference b − a for two "YYYY-MM-DD" strings. */
  function diffDays(a, b) {
    const da = parseDate(a), db = parseDate(b);
    return Math.round((db - da) / 86400000);
  }

  /** Start of the week containing dateStr. weekStart: 0=Sun … 6=Sat. */
  function startOfWeek(dateStr, weekStart) {
    const d = parseDate(dateStr);
    const diff = (d.getDay() - (weekStart || 0) + 7) % 7;
    d.setDate(d.getDate() - diff);
    return toISODate(d);
  }

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function settings() {
    return (HRP.db && HRP.db.state && HRP.db.state.settings) || {};
  }

  /** Format a calendar date according to the user's date-format preference. */
  function formatDate(dateStr, opts) {
    const d = parseDate(dateStr);
    if (!d) return '';
    const fmt = settings().dateFormat || 'MMM D, YYYY';
    const o = opts || {};
    const short = o.short;
    const sameYear = d.getFullYear() === new Date().getFullYear();
    switch (fmt) {
      case 'DD/MM/YYYY': return short ? pad(d.getDate()) + '/' + pad(d.getMonth() + 1) : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
      case 'MM/DD/YYYY': return short ? pad(d.getMonth() + 1) + '/' + pad(d.getDate()) : pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + '/' + d.getFullYear();
      case 'YYYY-MM-DD': return short ? pad(d.getMonth() + 1) + '-' + pad(d.getDate()) : dateStr;
      case 'D MMM YYYY': return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()] + (short && sameYear ? '' : ' ' + d.getFullYear());
      default: return MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate() + (short && sameYear ? '' : ', ' + d.getFullYear());
    }
  }

  /** Human-friendly relative label for a due date: Today, Tomorrow, 3 days overdue… */
  function relativeDay(dateStr) {
    if (!isValidDate(dateStr)) return '';
    const n = diffDays(today(), dateStr);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    if (n < 0) return Math.abs(n) + ' days overdue';
    if (n < 7) return WEEKDAYS[parseDate(dateStr).getDay()];
    return formatDate(dateStr, { short: true });
  }

  function formatTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const h24 = settings().timeFormat === '24h';
    if (h24) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    const h = d.getHours() % 12 || 12;
    return h + ':' + pad(d.getMinutes()) + (d.getHours() < 12 ? ' AM' : ' PM');
  }

  function formatDateTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return formatDate(toISODate(d), { short: true }) + ', ' + formatTime(iso);
  }

  function longToday() {
    const d = new Date();
    return WEEKDAYS[d.getDay()] + ', ' + formatDate(today());
  }

  function formatDuration(min) {
    const m = Math.round(Number(min) || 0);
    if (m <= 0) return '';
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + r + ' min' : '');
  }

  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return 'Good evening';
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  /* ---------- Icons (Lucide) ---------- */
  function toPascal(name) {
    return String(name).split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
  }
  const iconCache = {};
  /** Return an inline SVG string for a Lucide icon (kebab-case name). */
  function icon(name, cls) {
    const key = name + '|' + (cls || '');
    if (iconCache[key]) return iconCache[key];
    const lib = global.lucide && global.lucide.icons;
    const node = lib && (lib[toPascal(name)] || lib[name]);
    let inner = '';
    if (node) {
      // Lucide ships either [[tag, attrs], …] or the older ['svg', attrs, [[tag, attrs], …]].
      const children = typeof node[0] === 'string' ? node[2] : node;
      inner = children.map(([tag, attrs]) =>
        '<' + tag + ' ' + Object.keys(attrs).map((k) => k + '="' + esc(attrs[k]) + '"').join(' ') + '/>'
      ).join('');
    } else {
      if (lib) console.warn('[HRP] missing icon:', name);
      inner = '<circle cx="12" cy="12" r="9"/>';
    }
    const svg = '<svg class="svg-icon' + (cls ? ' ' + cls : '') + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + inner + '</svg>';
    iconCache[key] = svg;
    return svg;
  }

  /** Replace every [data-icon] placeholder inside root with its SVG. */
  function hydrateIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => {
      const svg = icon(el.getAttribute('data-icon'));
      if (el.hasAttribute('data-replace')) { el.outerHTML = svg; return; }
      el.innerHTML = svg;
      el.removeAttribute('data-icon');
    });
  }

  /* ---------- DOM helpers ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function debounce(fn, ms) {
    let t;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(ctx, args), ms);
    };
  }

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const pct = (done, total) => (total > 0 ? Math.round((done / total) * 100) : 0);

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function download(filename, text, type) {
    const blob = new Blob([text], { type: type || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Read a CSS custom property (used to theme Chart.js). */
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  /** Format money in the user's chosen currency (falls back gracefully). */
  function money(amount, currency) {
    const cur = currency || settings().currency || 'USD';
    const n = Number(amount) || 0;
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(n); }
    catch (e) { return cur + ' ' + n.toFixed(2); }
  }

  HRP.util = {
    money,
    esc, highlight, uid,
    today, nowISO, toISODate, parseDate, isValidDate, addDays, addMonths, diffDays, daysInMonth, startOfWeek,
    formatDate, relativeDay, formatTime, formatDateTime, longToday, formatDuration, greeting,
    MONTHS, MONTHS_SHORT, WEEKDAYS,
    icon, hydrateIcons, $, $$, debounce, clamp, pct, initials, plural, deepClone, download, cssVar,
  };
})(window);
