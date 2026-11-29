/* ==========================================================================
   goals.js — personal home-management goals.

   Progress is either manual, or tracked automatically from real data since
   the goal's start date (daily reset days, tasks completed, room sessions,
   the decluttering challenge, or overall home progress). A goal is never
   completed behind your back: when tracking reaches 100% it shows
   "Ready to complete" and you confirm.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const TEMPLATES = [
    { title: 'Maintain a clean kitchen for seven days', category: 'Cleaning', tracking: 'manual', days: 7, description: 'A quick kitchen reset every evening for a week.' },
    { title: 'Declutter bedroom', category: 'Decluttering', tracking: 'manual', days: 14, description: 'Surfaces, wardrobe and under the bed — one area at a time.' },
    { title: 'Complete the 30-day challenge', category: 'Decluttering', tracking: 'challenge', days: 35, description: 'Finish the decluttering challenge, skips allowed.' },
    { title: 'Complete daily resets for one week', category: 'Routines', tracking: 'daily-reset', target: 7, days: 7, description: 'Seven days at 50% or more of the daily reset.' },
    { title: 'Organize the entire home', category: 'Organizing', tracking: 'home', days: 60, description: 'Get every room’s tasks up to date.' },
  ];

  /* ---------- Progress ---------- */
  function measure(g, s) {
    const st = s || db().state;
    const from = g.startDate;
    const to = g.targetDate && g.targetDate < U.today() ? g.targetDate : U.today();
    switch (g.tracking) {
      case 'daily-reset': {
        let n = 0;
        for (let d = from; d <= to; d = U.addDays(d, 1)) { const p = HRP.daily.progress(d, st); if (p.done && p.pct >= HRP.daily.STREAK_THRESHOLD) n++; if (n > 10000) break; }
        return { value: U.clamp(U.pct(n, g.target), 0, 100), label: n + ' of ' + U.plural(g.target, 'day') };
      }
      case 'tasks': {
        const n = st.history.filter((h) => h.type === 'task.completed' && h.date >= from && h.date <= to && (!g.roomId || h.roomId === g.roomId)).length;
        return { value: U.clamp(U.pct(n, g.target), 0, 100), label: n + ' of ' + U.plural(g.target, 'task') + (g.roomId ? ' in ' + T.roomName(g.roomId, st) : '') };
      }
      case 'room-sessions': {
        const n = st.history.filter((h) => h.type === 'room.reset' && h.date >= from && h.date <= to && (!g.roomId || h.roomId === g.roomId)).length;
        return { value: U.clamp(U.pct(n, g.target), 0, 100), label: n + ' of ' + U.plural(g.target, 'session') + (g.roomId ? ' in ' + T.roomName(g.roomId, st) : '') };
      }
      case 'challenge': {
        const list = st.challenges.filter((c) => c.startedAt && c.startedAt >= from);
        if (list.some((c) => c.status === 'completed')) return { value: 100, label: 'Challenge completed' };
        const cur = HRP.declutter.current(st);
        if (cur && cur.startedAt >= from) { const p = HRP.declutter.progress(cur); return { value: p.pct, label: p.done + ' of ' + p.total + ' challenge days' }; }
        return { value: 0, label: 'Start a challenge to track this' };
      }
      case 'home': {
        const sum = T.summary(st);
        return { value: sum.pct, label: sum.done + ' of ' + U.plural(sum.total, 'task') + ' up to date' };
      }
      default: return { value: g.progress, label: g.progress + '% (updated by you)' };
    }
  }

  const progressOf = (g, s) => (g.status === 'completed' ? { value: 100, label: 'Completed ' + U.formatDate(U.toISODate(new Date(g.completedAt)), { short: true }) } : measure(g, s));

  /* ---------- Actions ---------- */
  function setStatus(id, status) {
    db().update((s) => { const g = s.goals.find((x) => x.id === id); if (!g) return; g.status = status; g.completedAt = status === 'completed' ? U.nowISO() : null; if (status === 'completed' && g.tracking === 'manual') g.progress = 100; g.updatedAt = U.nowISO(); }, { scope: 'goals' });
    if (status === 'completed') UI.celebrate({ size: 'big' });
    if (status === 'completed') UI.toast('Goal complete! That’s worth celebrating.', { icon: 'trophy', duration: 5000, action: { label: 'Undo', onClick: () => setStatus(id, 'active') } });
  }

  function setManual(id, value) {
    db().update((s) => { const g = s.goals.find((x) => x.id === id); if (g) { g.progress = U.clamp(Math.round(value), 0, 100); g.updatedAt = U.nowISO(); } }, { scope: 'goals' });
  }

  async function remove(id) {
    const g = db().state.goals.find((x) => x.id === id);
    if (!g) return;
    const ok = await UI.confirm({ title: 'Delete “' + g.title + '”?', message: 'This goal and its progress will be removed.', confirmLabel: 'Delete goal' });
    if (!ok) return;
    db().update((s) => { s.goals = s.goals.filter((x) => x.id !== id); }, { scope: 'goals' });
  }

  function openForm(id, tpl) {
    const s = db().state;
    const existing = id ? s.goals.find((x) => x.id === id) : null;
    const base = existing || Object.assign({ title: '', description: '', category: 'Cleaning', startDate: U.today(), targetDate: U.addDays(U.today(), 14), tracking: 'manual', target: 7, roomId: null, progress: 0 },
      tpl ? { title: tpl.title, description: tpl.description, category: tpl.category, tracking: tpl.tracking, target: tpl.target || 7, targetDate: U.addDays(U.today(), tpl.days || 14) } : {});
    const roomOpts = [{ value: '', label: 'Any room' }].concat(s.rooms.map((r) => ({ value: r.id, label: r.name })));
    UI.modal({
      title: existing ? 'Edit goal' : 'New goal',
      subtitle: existing ? null : 'Specific and small enough to finish beats big and vague.',
      body: (existing ? '' : '<div class="goal-tpls"><span class="text-xs muted">Start from an example:</span>' + TEMPLATES.map((t, k) => '<button class="badge badge-outline idea" type="button" data-tpl="' + k + '">' + esc(t.title) + '</button>').join('') + '</div>') +
        '<form id="glForm" novalidate>' +
        '<div class="field"><label class="label" for="gl-title">Goal</label><input class="input" id="gl-title" name="title" maxlength="120" value="' + esc(base.title) + '" placeholder="e.g. Clear the spare room"></div>' +
        '<div class="field" style="margin-top:14px"><label class="label" for="gl-desc">Description <span class="opt">(optional)</span></label><textarea class="textarea" id="gl-desc" name="description" rows="2" maxlength="600" placeholder="What does done look like?">' + esc(base.description) + '</textarea></div>' +
        '<div class="field-row-3" style="margin-top:14px"><div class="field"><label class="label" for="gl-cat">Category</label><select class="select" id="gl-cat" name="category">' + UI.options(db().GOAL_CATEGORIES, base.category) + '</select></div>' +
          '<div class="field"><label class="label" for="gl-start">Start date</label><input class="input" type="date" id="gl-start" name="startDate" value="' + esc(base.startDate) + '"></div>' +
          '<div class="field"><label class="label" for="gl-target">Target date <span class="opt">(optional)</span></label><input class="input" type="date" id="gl-target" name="targetDate" value="' + esc(base.targetDate || '') + '"></div></div>' +
        '<div class="field" style="margin-top:14px"><label class="label" for="gl-track">Track progress by</label><select class="select" id="gl-track" name="tracking">' + UI.options(db().GOAL_TRACKING, base.tracking) + '</select><span class="hint" id="gl-hint"></span></div>' +
        '<div class="field-row" id="gl-count" style="margin-top:14px"><div class="field"><label class="label" for="gl-num">Target number</label><input class="input" type="number" min="1" max="10000" id="gl-num" name="target" value="' + esc(base.target) + '"></div>' +
          '<div class="field" id="gl-room-f"><label class="label" for="gl-room">Room</label><select class="select" id="gl-room" name="roomId">' + UI.options(roomOpts, base.roomId || '') + '</select></div></div>' +
        '<div class="field" id="gl-manual" style="margin-top:14px"><label class="label" for="gl-prog">Progress: <span id="gl-prog-v">' + base.progress + '</span>%</label><input type="range" class="range" min="0" max="100" step="5" id="gl-prog" name="progress" value="' + esc(base.progress) + '"></div>' +
      '</form>',
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="glForm">' + (existing ? 'Save goal' : 'Create goal') + '</button>',
      initialFocus: '#gl-title',
      onMount(el, close) {
        const form = el.querySelector('#glForm');
        const track = form.querySelector('#gl-track');
        const hints = { manual: 'Move the slider as you go.', 'daily-reset': 'Counts days since the start date where you completed at least half of your daily reset.', tasks: 'Counts tasks you complete from the start date.', 'room-sessions': 'Counts finished Room-by-Room sessions from the start date.', challenge: 'Follows a decluttering challenge started on or after the start date.', home: 'Follows the share of all your tasks that are up to date.' };
        const sync = () => {
          const t = track.value;
          form.querySelector('#gl-count').hidden = ['daily-reset', 'tasks', 'room-sessions'].indexOf(t) === -1;
          form.querySelector('#gl-room-f').hidden = ['tasks', 'room-sessions'].indexOf(t) === -1;
          form.querySelector('#gl-manual').hidden = t !== 'manual';
          form.querySelector('#gl-hint').textContent = hints[t];
        };
        track.addEventListener('change', sync); sync();
        form.querySelector('#gl-prog').addEventListener('input', (e) => { form.querySelector('#gl-prog-v').textContent = e.target.value; });
        el.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', () => {
          const t = TEMPLATES[Number(b.getAttribute('data-tpl'))];
          form.querySelector('#gl-title').value = t.title; form.querySelector('#gl-desc').value = t.description;
          form.querySelector('#gl-cat').value = t.category; track.value = t.tracking; form.querySelector('#gl-num').value = t.target || 7;
          form.querySelector('#gl-target').value = U.addDays(form.querySelector('#gl-start').value || U.today(), t.days || 14);
          sync();
        }));
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(form);
          const title = String(f.get('title') || '').trim();
          const start = String(f.get('startDate') || ''), target = String(f.get('targetDate') || '');
          let ok = true;
          if (!title) ok = UI.fieldError(form, 'title', 'Name your goal.');
          if (!U.isValidDate(start)) ok = UI.fieldError(form, 'startDate', 'Pick a start date.');
          if (target && (!U.isValidDate(target) || target < start)) ok = UI.fieldError(form, 'targetDate', 'The target date must be on or after the start date.');
          if (!ok) { const bad = form.querySelector('[aria-invalid="true"]'); if (bad) bad.focus(); return; }
          const data = { title: title.slice(0, 120), description: String(f.get('description') || '').slice(0, 600), category: String(f.get('category')), startDate: start, targetDate: target || null,
            tracking: String(f.get('tracking')), target: U.clamp(Math.round(Number(f.get('target')) || 1), 1, 10000), roomId: String(f.get('roomId') || '') || null, progress: U.clamp(Math.round(Number(f.get('progress')) || 0), 0, 100) };
          db().update((st) => {
            if (existing) Object.assign(st.goals.find((x) => x.id === id), data, { updatedAt: U.nowISO() });
            else st.goals.push(Object.assign({ id: U.uid('goal'), status: 'active', completedAt: null, createdAt: U.nowISO(), updatedAt: U.nowISO() }, data));
          }, { scope: 'goals' });
          UI.toast(existing ? 'Goal saved' : 'Goal created', { icon: 'target' });
          close('saved');
        });
      },
    });
  }

  /* ---------- View ---------- */
  let tab = 'active';

  function card(g, s) {
    const p = progressOf(g, s);
    const today = U.today();
    const ready = g.status === 'active' && p.value >= 100;
    const late = g.status === 'active' && g.targetDate && g.targetDate < today && !ready;
    const left = g.targetDate && g.status === 'active' ? U.diffDays(today, g.targetDate) : null;
    return '<article class="card goal-card' + (g.status === 'completed' ? ' is-complete' : '') + '">' +
      '<div class="row-between" style="align-items:flex-start"><div class="row" style="gap:6px;flex-wrap:wrap"><span class="badge">' + esc(g.category) + '</span>' +
        (g.status === 'completed' ? '<span class="badge badge-success">' + icon('trophy') + 'Completed</span>' : ready ? '<span class="badge badge-success">' + icon('sparkles') + 'Ready to complete</span>' : late ? '<span class="badge badge-warn">Past target date</span>' : '') +
        (g.tracking !== 'manual' && g.status === 'active' ? '<span class="badge badge-outline">' + icon('activity') + 'Auto-tracked</span>' : '') + '</div>' +
        '<button class="icon-btn icon-btn-sm" type="button" data-gl-menu="' + esc(g.id) + '" aria-label="Actions for ' + esc(g.title) + '" aria-haspopup="menu">' + icon('ellipsis') + '</button></div>' +
      '<div class="goal-main">' + UI.ring(p.value, 76, 8) + '<div style="min-width:0"><h2 class="goal-title">' + esc(g.title) + '</h2>' + (g.description ? '<p class="text-sm muted">' + esc(g.description) + '</p>' : '') + '</div></div>' +
      '<p class="text-sm"><strong>' + esc(p.label) + '</strong></p>' +
      (g.tracking === 'manual' && g.status === 'active' ? '<div class="goal-manual"><button class="icon-btn icon-btn-sm bordered" type="button" data-gl-step="' + esc(g.id) + '" data-d="-10" aria-label="Decrease progress">' + icon('minus') + '</button>' +
        '<input type="range" class="range" min="0" max="100" step="5" value="' + g.progress + '" data-gl-range="' + esc(g.id) + '" data-fk="glr-' + esc(g.id) + '" aria-label="Progress for ' + esc(g.title) + '">' +
        '<button class="icon-btn icon-btn-sm bordered" type="button" data-gl-step="' + esc(g.id) + '" data-d="10" aria-label="Increase progress">' + icon('plus') + '</button></div>' : '') +
      '<div class="goal-foot"><span class="text-xs muted">' + icon('calendar') + ' ' + esc(U.formatDate(g.startDate, { short: true })) + (g.targetDate ? ' → ' + esc(U.formatDate(g.targetDate, { short: true })) : '') +
        (left !== null ? ' · ' + (left > 0 ? U.plural(left, 'day') + ' left' : left === 0 ? 'due today' : Math.abs(left) + ' days past target') : '') + '</span>' +
        (g.status === 'active' ? '<button class="btn btn-sm ' + (ready ? 'btn-primary' : 'btn-ghost') + '" type="button" data-gl-done="' + esc(g.id) + '">' + icon('check') + 'Complete</button>' : '<button class="btn btn-sm btn-ghost" type="button" data-gl-reopen="' + esc(g.id) + '">' + icon('undo-2') + 'Reopen</button>') + '</div>' +
    '</article>';
  }

  const view = {
    title: 'My Goals',
    nav: 'goals',
    render(el) {
      const s = db().state;
      const active = s.goals.filter((g) => g.status === 'active');
      const done = s.goals.filter((g) => g.status === 'completed');
      const list = (tab === 'active' ? active : done).slice().sort((a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999'));
      el.innerHTML = '<div class="view" id="glView">' +
        '<div class="page-head"><div class="page-head-text"><h1>My Goals</h1><p class="page-sub">' + (s.goals.length ? active.length + ' active · ' + done.length + ' completed' : 'Bigger intentions, broken into progress you can see.') + '</p></div>' +
          '<div class="page-actions"><button class="btn btn-primary" type="button" data-gl="new">' + icon('plus') + 'New goal</button></div></div>' +
        (s.goals.length ? '<div class="tabs" role="tablist" aria-label="Goal status" style="margin-bottom:18px">' +
          '<button class="tab" type="button" role="tab" data-gl-tab="active" aria-selected="' + (tab === 'active') + '">Active <span class="tab-count">' + active.length + '</span></button>' +
          '<button class="tab" type="button" role="tab" data-gl-tab="completed" aria-selected="' + (tab === 'completed') + '">Completed <span class="tab-count">' + done.length + '</span></button></div>' : '') +
        (list.length ? '<div class="room-grid goal-grid">' + list.map((g) => card(g, s)).join('') + '</div>'
          : s.goals.length ? '<div class="card">' + UI.emptyState({ icon: tab === 'active' ? 'target' : 'trophy', title: tab === 'active' ? 'No active goals' : 'No completed goals yet', text: tab === 'active' ? 'Set one small goal to work toward.' : 'Completed goals will be celebrated here.' }) + '</div>'
          : '<section class="card card-pad"><div class="empty" style="padding:20px 0 8px"><div class="empty-icon">' + icon('target') + '</div><h3>Set your first goal</h3><p>Pick an example to start quickly — you can change anything.</p></div>' +
            '<div class="grid grid-2" style="margin-top:12px">' + TEMPLATES.map((t, k) => '<button class="qa" type="button" data-gl-tpl="' + k + '" style="min-height:0"><span class="qa-icon">' + icon(t.tracking === 'manual' ? 'target' : 'activity') + '</span><span>' + esc(t.title) + '<span class="qa-sub">' + esc(t.description) + (t.tracking !== 'manual' ? ' · tracked automatically' : '') + '</span></span></button>').join('') + '</div></section>') +
      '</div>';
      const v = el.querySelector('#glView');
      v.addEventListener('click', (e) => {
        if (e.target.closest('[data-gl="new"]')) { openForm(); return; }
        const tp = e.target.closest('[data-gl-tpl]'); if (tp) { openForm(null, TEMPLATES[Number(tp.getAttribute('data-gl-tpl'))]); return; }
        const tb = e.target.closest('[data-gl-tab]'); if (tb) { tab = tb.getAttribute('data-gl-tab'); HRP.router.render(false); return; }
        const dn = e.target.closest('[data-gl-done]'); if (dn) { setStatus(dn.getAttribute('data-gl-done'), 'completed'); return; }
        const ro = e.target.closest('[data-gl-reopen]'); if (ro) { setStatus(ro.getAttribute('data-gl-reopen'), 'active'); return; }
        const stp = e.target.closest('[data-gl-step]');
        if (stp) { const g = db().state.goals.find((x) => x.id === stp.getAttribute('data-gl-step')); if (g) setManual(g.id, g.progress + Number(stp.getAttribute('data-d'))); return; }
        const m = e.target.closest('[data-gl-menu]');
        if (m) {
          const id = m.getAttribute('data-gl-menu'); const g = db().state.goals.find((x) => x.id === id);
          UI.menu(m, [
            { label: 'Edit', icon: 'pencil', onClick: () => openForm(id) },
            g.status === 'active' ? { label: 'Mark complete', icon: 'trophy', onClick: () => setStatus(id, 'completed') } : { label: 'Reopen', icon: 'undo-2', onClick: () => setStatus(id, 'active') },
            { sep: true }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(id) },
          ]);
        }
      });
      v.addEventListener('change', (e) => { const r = e.target.closest('[data-gl-range]'); if (r) setManual(r.getAttribute('data-gl-range'), Number(r.value)); });
    },
  };

  HRP.goals = { view, progressOf, openForm, setStatus, TEMPLATES };
})(window);
