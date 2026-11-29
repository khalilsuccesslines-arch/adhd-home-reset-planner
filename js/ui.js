/* ==========================================================================
   ui.js — reusable interface components: modal, confirm dialog, toast,
   popover menu, progress bar/ring, badges, empty states, form helpers.
   (Added to the suggested file list so every module shares one component set.)
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util;
  const { esc, icon } = U;

  /* ---------- Focus management ---------- */
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function trapFocus(container, e) {
    if (e.key !== 'Tab') return;
    const items = Array.from(container.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ---------- Modal ---------- */
  const openModals = [];

  /**
   * Open a modal dialog.
   * opts: { title, subtitle, body, footer, size: 'sm'|'lg', onMount(el, close), onClose(), initialFocus }
   */
  function modal(opts) {
    const host = document.getElementById('modalHost');
    const previous = document.activeElement;
    const id = U.uid('dlg');
    const root = document.createElement('div');
    root.className = 'modal-root';
    root.innerHTML =
      '<div class="modal-backdrop" data-close></div>' +
      '<div class="modal ' + (opts.size ? 'modal-' + opts.size : '') + '" role="dialog" aria-modal="true" aria-labelledby="' + id + '-t">' +
        '<div class="modal-head"><div>' +
          (opts.leadIcon || '') +
          '<h2 id="' + id + '-t">' + esc(opts.title) + '</h2>' +
          (opts.subtitle ? '<p>' + esc(opts.subtitle) + '</p>' : '') +
        '</div><button class="icon-btn icon-btn-sm" type="button" data-close aria-label="Close">' + icon('x') + '</button></div>' +
        '<div class="modal-body">' + (opts.body || '') + '</div>' +
        (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    host.appendChild(root);
    document.body.style.overflow = 'hidden';

    let closed = false;
    function close(reason) {
      if (closed) return;
      closed = true;
      root.removeEventListener('keydown', onKey);
      root.remove();
      openModals.splice(openModals.indexOf(api), 1);
      if (!openModals.length) document.body.style.overflow = '';
      if (opts.onClose) opts.onClose(reason);
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus();
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close('escape'); }
      else trapFocus(root.querySelector('.modal'), e);
    }
    root.addEventListener('keydown', onKey);
    root.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close('dismiss'); });

    const api = { el: root, close };
    openModals.push(api);
    if (opts.onMount) opts.onMount(root, close);

    requestAnimationFrame(() => {
      const target = (opts.initialFocus && root.querySelector(opts.initialFocus)) ||
        root.querySelector('.modal-body ' + FOCUSABLE) || root.querySelector(FOCUSABLE);
      if (target) target.focus();
    });
    return api;
  }

  /**
   * Confirmation dialog. Resolves with an object of any extra input values
   * (truthy) when confirmed, or null when cancelled.
   */
  function confirm(opts) {
    return new Promise((resolve) => {
      let result = null;
      modal({
        size: 'sm',
        title: opts.title,
        leadIcon: '<div class="confirm-icon ' + (opts.danger === false ? 'neutral' : '') + '">' + icon(opts.icon || (opts.danger === false ? 'info' : 'triangle-alert')) + '</div>',
        body: '<p class="muted">' + esc(opts.message) + '</p>' + (opts.extra || ''),
        footer:
          '<button class="btn" type="button" data-close>' + esc(opts.cancelLabel || 'Cancel') + '</button>' +
          '<button class="btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger') + '" type="button" data-confirm>' + esc(opts.confirmLabel || 'Delete') + '</button>',
        initialFocus: '[data-confirm]',
        onMount(el, close) {
          el.querySelector('[data-confirm]').addEventListener('click', () => {
            const values = {};
            el.querySelectorAll('input, select, textarea').forEach((i) => {
              if (!i.name) return;
              if (i.type === 'radio') { if (i.checked) values[i.name] = i.value; }
              else if (i.type === 'checkbox') values[i.name] = i.checked;
              else values[i.name] = i.value;
            });
            result = values;
            close('confirm');
          });
        },
        onClose() { resolve(result); },
      });
    });
  }

  /* ---------- Toasts ---------- */
  function toast(message, opts) {
    const o = opts || {};
    const host = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = 'toast' + (o.type === 'error' ? ' error' : '');
    el.setAttribute('role', o.type === 'error' ? 'alert' : 'status');
    el.innerHTML = icon(o.icon || (o.type === 'error' ? 'circle-alert' : 'circle-check')) +
      '<span class="toast-msg">' + esc(message) + '</span>' +
      (o.action ? '<button class="toast-action" type="button">' + esc(o.action.label) + '</button>' : '');
    host.appendChild(el);
    while (host.children.length > 3) host.firstChild.remove();
    let timer;
    const dismiss = () => {
      clearTimeout(timer);
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 200);
    };
    if (o.action) {
      el.querySelector('.toast-action').addEventListener('click', () => { o.action.onClick(); dismiss(); });
    }
    timer = setTimeout(dismiss, o.duration || (o.action ? 6000 : 3200));
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 2000); });
    return dismiss;
  }

  /* ---------- Popover menu ---------- */
  let activeMenu = null;
  function closeMenu() {
    if (!activeMenu) return;
    const m = activeMenu;
    activeMenu = null;
    m.el.remove();
    document.removeEventListener('mousedown', m.outside, true);
    document.removeEventListener('keydown', m.key, true);
    if (m.anchor) {
      m.anchor.setAttribute('aria-expanded', 'false');
      if (m.restoreFocus) m.anchor.focus();
    }
  }
  /**
   * items: [{ label, icon, onClick, danger }] or { sep: true }
   */
  function menu(anchor, items, opts) {
    if (activeMenu && activeMenu.anchor === anchor) { closeMenu(); return; }
    closeMenu();
    const el = document.createElement('div');
    el.className = 'popover menu';
    el.setAttribute('role', 'menu');
    el.innerHTML = (opts && opts.header ? '<div class="menu-head">' + opts.header + '</div><div class="menu-sep"></div>' : '') +
      items.map((it, i) => it.sep ? '<div class="menu-sep" role="separator"></div>' :
        '<button class="menu-item' + (it.danger ? ' danger' : '') + '" type="button" role="menuitem" data-i="' + i + '">' + (it.icon ? icon(it.icon) : '') + '<span>' + esc(it.label) + '</span></button>'
      ).join('');
    document.body.appendChild(el);

    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = r.right - w + window.scrollX;
    if (left < 8) left = Math.min(r.left + window.scrollX, window.innerWidth - w - 8);
    let top = r.bottom + 6 + window.scrollY;
    if (r.bottom + h + 12 > window.innerHeight && r.top - h - 6 > 0) top = r.top - h - 6 + window.scrollY;
    el.style.left = Math.max(8, left) + 'px';
    el.style.top = top + 'px';
    anchor.setAttribute('aria-expanded', 'true');

    el.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-i]');
      if (!btn) return;
      const it = items[+btn.dataset.i];
      closeMenu();
      it.onClick && it.onClick();
    });
    const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
    const key = (e) => {
      const btns = Array.from(el.querySelectorAll('.menu-item'));
      const idx = btns.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); activeMenu.restoreFocus = true; closeMenu(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); btns[(idx + 1) % btns.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(idx - 1 + btns.length) % btns.length].focus(); }
      else if (e.key === 'Tab') closeMenu();
    };
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', key, true);
    activeMenu = { el, anchor, outside, key };
    const first = el.querySelector('.menu-item');
    if (first) first.focus();
  }
  window.addEventListener('resize', closeMenu);
  window.addEventListener('hashchange', closeMenu);

  /* ---------- Small render helpers (return HTML strings) ---------- */
  function progressBar(value, opts) {
    const v = U.clamp(Math.round(value || 0), 0, 100);
    const o = opts || {};
    return '<div class="progress ' + (o.cls || '') + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + v + '"' +
      ' aria-label="' + esc(o.label || 'Progress') + '"><span style="width:' + v + '%"></span></div>';
  }

  function ring(value, size, stroke, labelHtml) {
    const v = U.clamp(Math.round(value || 0), 0, 100);
    const s = size || 96, sw = stroke || 9;
    const r = (s - sw) / 2, c = 2 * Math.PI * r;
    return '<div class="progress-ring" style="width:' + s + 'px;height:' + s + 'px" role="img" aria-label="' + v + '% complete">' +
      '<svg width="' + s + '" height="' + s + '"><circle class="ring-track" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke-width="' + sw + '"/>' +
      '<circle class="ring-fill" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - v / 100)).toFixed(2) + '"/></svg>' +
      '<div class="ring-label">' + (labelHtml || v + '%') + '</div></div>';
  }

  function priorityBadge(p) {
    const label = { high: 'High', medium: 'Medium', low: 'Low' }[p] || 'Medium';
    return '<span class="badge badge-dot badge-' + esc(p || 'medium') + '">' + label + '</span>';
  }

  function emptyState(opts) {
    const art = HRP.art ? ((opts.art === 'done' || opts.icon === 'check-check') ? HRP.art.done() : HRP.art.spot(icon(opts.icon || 'sparkles'))) : '<div class="empty-icon">' + icon(opts.icon || 'sparkles') + '</div>';
    return '<div class="empty ' + (opts.compact ? 'compact' : '') + '">' + art +
      '<h3>' + esc(opts.title) + '</h3>' +
      (opts.text ? '<p>' + esc(opts.text) + '</p>' : '') +
      (opts.action ? '<button class="btn btn-primary btn-sm" type="button" data-action="' + esc(opts.action.id) + '">' + (opts.action.icon ? icon(opts.action.icon) : '') + esc(opts.action.label) + '</button>' : '') +
      '</div>';
  }

  function options(list, selected) {
    return list.map((o) => {
      const v = typeof o === 'object' ? o.value : o;
      const l = typeof o === 'object' ? o.label : o;
      return '<option value="' + esc(v) + '"' + (String(v) === String(selected) ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
  }

  /** Mark a field invalid and show its message. Returns false for chaining. */
  function fieldError(form, name, message) {
    const input = form.querySelector('[name="' + name + '"]');
    if (!input) return false;
    const field = input.closest('.field');
    field.classList.add('invalid');
    let err = field.querySelector('.field-error');
    if (!err) { err = document.createElement('span'); err.className = 'field-error'; field.appendChild(err); }
    err.id = err.id || U.uid('err');
    err.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', err.id);
    input.addEventListener('input', () => { field.classList.remove('invalid'); input.removeAttribute('aria-invalid'); }, { once: true });
    return false;
  }

  /* ---------- Celebration (confetti burst) ----------
     Short, light and skipped entirely for prefers-reduced-motion. */
  let lastPointer = null;
  document.addEventListener('pointerdown', (e) => { lastPointer = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
  function celebrate(opts) {
    const o = opts || {};
    if (global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const big = o.size === 'big';
    let x = o.x, y = o.y;
    if (x === undefined) {
      if (!big && lastPointer && Date.now() - lastPointer.t < 4000) { x = lastPointer.x; y = lastPointer.y; }
      else { x = global.innerWidth / 2; y = global.innerHeight * (big ? 0.35 : 0.5); }
    }
    const canvas = document.createElement('canvas');
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    canvas.className = 'confetti';
    canvas.width = global.innerWidth * dpr; canvas.height = global.innerHeight * dpr;
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const colors = ['--sage', '--success', '--warning', '--beige', '--forest'].map(U.cssVar).concat(['#E8B4A0', '#B9CBE0']);
    const n = big ? 110 : 26;
    const parts = Array.from({ length: n }, () => {
      const a = big ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const sp = (big ? 6 : 3.4) + Math.random() * (big ? 7 : 3);
      return { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (big ? 3 : 1.5), r: 3 + Math.random() * 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
        c: colors[Math.floor(Math.random() * colors.length)], shape: Math.random() < 0.5 ? 0 : 1, life: 0 };
    });
    const total = big ? 1500 : 900;
    const start = performance.now();
    function frame(now) {
      const t = now - start;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts.forEach((p) => {
        p.vy += 0.22; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.globalAlpha = Math.max(0, 1 - t / total); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
        if (p.shape) ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.7, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      });
      if (t < total) requestAnimationFrame(frame); else canvas.remove();
    }
    requestAnimationFrame(frame);
  }

  HRP.ui = { celebrate, modal, confirm, toast, menu, closeMenu, progressBar, ring, priorityBadge, emptyState, options, fieldError };
})(window);
