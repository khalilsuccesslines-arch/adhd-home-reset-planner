/* ==========================================================================
   routines.js — reusable routine builder + step-by-step run mode.

   • Routines live in state.routines (six defaults are seeded once).
   • Starting a routine snapshots its steps into state.activeRoutineRun, so
     editing the routine mid-run can't break the run, and a refresh resumes.
   • Finishing (or ending early) saves a summary to state.routineRuns.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  /* ---------- Model ---------- */
  const byId = (id, s) => (s || db().state).routines.find((r) => r.id === id) || null;
  const totalMin = (steps) => steps.reduce((a, x) => a + (x.duration || 0), 0);

  function stats(id, s) {
    const runs = (s || db().state).routineRuns.filter((r) => r.routineId === id);
    const completed = runs.filter((r) => r.status === 'completed').length;
    const last = runs.reduce((m, r) => (!m || r.endedAt > m ? r.endedAt : m), null);
    const avgPct = runs.length ? Math.round(runs.reduce((a, r) => a + (r.totalSteps ? r.completedSteps / r.totalSteps : 0), 0) / runs.length * 100) : null;
    return { runs: runs.length, completed, last, avgPct };
  }

  function start(id) {
    const s = db().state;
    if (s.activeRoutineRun) {
      UI.toast('Finish or end “' + s.activeRoutineRun.name + '” first', { action: { label: 'Open', onClick: () => HRP.router.go('/routines/run') } });
      return;
    }
    const r = byId(id);
    if (!r || !r.steps.length) { UI.toast('Add at least one step to this routine first'); return; }
    db().update((st) => {
      st.activeRoutineRun = { routineId: r.id, name: r.name, icon: r.icon, steps: U.deepClone(r.steps), index: 0, done: {}, skipped: {}, startedAt: U.nowISO() };
    }, { scope: 'routine-run' });
    HRP.router.go('/routines/run');
  }

  function nextOpenIndex(run, from) {
    for (let i = from; i < run.steps.length; i++) { const id = run.steps[i].id; if (!run.done[id] && !run.skipped[id]) return i; }
    for (let i = 0; i < from; i++) { const id = run.steps[i].id; if (!run.done[id] && !run.skipped[id]) return i; }
    return -1;
  }

  function act(kind) {
    let finished = false;
    db().update((s) => {
      const run = s.activeRoutineRun;
      if (!run) return;
      const step = run.steps[run.index];
      if (kind === 'done') { run.done[step.id] = U.nowISO(); delete run.skipped[step.id]; }
      if (kind === 'skip') { run.skipped[step.id] = true; delete run.done[step.id]; }
      if (kind === 'back') { run.index = Math.max(0, run.index - 1); return; }
      const next = nextOpenIndex(run, run.index + 1);
      if (next === -1) finished = true; else run.index = next;
    }, { scope: 'routine-run' });
    if (finished) finish('completed');
  }

  function jumpTo(i) {
    db().update((s) => { const run = s.activeRoutineRun; if (run && i >= 0 && i < run.steps.length) { const id = run.steps[i].id; delete run.done[id]; delete run.skipped[id]; run.index = i; } }, { scope: 'routine-run' });
  }

  function finish(status) {
    const run = db().state.activeRoutineRun;
    if (!run) return;
    const doneN = Object.keys(run.done).length, skipN = Object.keys(run.skipped).length;
    const elapsedSec = Math.max(0, Math.round((Date.now() - Date.parse(run.startedAt)) / 1000));
    db().update((s) => {
      s.routineRuns.push({ id: U.uid('run'), routineId: run.routineId, name: run.name, startedAt: run.startedAt, endedAt: U.nowISO(), completedSteps: doneN, skippedSteps: skipN, totalSteps: run.steps.length, elapsedSec, plannedMin: totalMin(run.steps), status });
      s.activeRoutineRun = null;
    }, { scope: 'routine-run' });
    HRP.router.go('/routines');
    if (status === 'completed') UI.celebrate({ size: 'big' });
    UI.toast(status === 'completed' ? run.name + ' complete! ' + doneN + ' of ' + run.steps.length + ' steps in ' + HRP.lowEnergy.clock(elapsedSec * 1000) + '.' : run.name + ' saved — ' + doneN + ' of ' + run.steps.length + ' steps. Partial counts!', { icon: status === 'completed' ? 'party-popper' : 'circle-check', duration: 5000 });
  }

  async function endEarly() {
    const ok = await UI.confirm({ title: 'End the routine now?', message: 'What you’ve done so far is saved to your history.', confirmLabel: 'End routine', danger: false, icon: 'square' });
    if (ok) finish('stopped');
  }
  async function discardRun() {
    const ok = await UI.confirm({ title: 'Discard this run?', message: 'Nothing from this run will be saved.', confirmLabel: 'Discard' });
    if (!ok) return;
    db().update((s) => { s.activeRoutineRun = null; }, { scope: 'routine-run' });
    HRP.router.go('/routines');
  }

  function duplicate(id) {
    const r = byId(id); if (!r) return;
    const copy = U.deepClone(r);
    copy.id = U.uid('rt'); copy.name = (r.name + ' (copy)').slice(0, 80);
    copy.steps.forEach((x) => { x.id = U.uid('rs'); });
    copy.createdAt = copy.updatedAt = U.nowISO();
    db().update((s) => { s.routines.push(copy); }, { scope: 'routines' });
    UI.toast('Routine duplicated', { icon: 'copy' });
  }

  async function remove(id) {
    const r = byId(id); if (!r) return;
    const ok = await UI.confirm({ title: 'Delete “' + r.name + '”?', message: 'The routine is removed. Its past runs stay in your history.', confirmLabel: 'Delete routine' });
    if (!ok) return;
    db().update((s) => { s.routines = s.routines.filter((x) => x.id !== id); }, { scope: 'routines' });
    UI.toast('Routine deleted', { icon: 'trash-2' });
  }

  /* ---------- Builder (modal) ---------- */
  function stepRow(st, roomOpts) {
    return '<li class="rb-step" data-step-id="' + esc(st.id) + '">' +
      '<span class="rb-num"></span>' +
      '<div class="rb-fields"><label class="sr-only">Step</label><input class="input" name="title" maxlength="120" value="' + esc(st.title) + '" placeholder="Step, e.g. Wipe counters" aria-label="Step name">' +
        '<div class="rb-sub"><select class="select" name="roomId" aria-label="Room">' + UI.options(roomOpts, st.roomId || '') + '</select>' +
        '<input class="input" type="number" name="duration" min="0" max="480" value="' + esc(st.duration) + '" aria-label="Minutes"><span class="text-xs muted">min</span></div></div>' +
      '<div class="rb-actions"><button class="icon-btn icon-btn-sm" type="button" data-rb="up" aria-label="Move step up">' + icon('arrow-up') + '</button>' +
        '<button class="icon-btn icon-btn-sm" type="button" data-rb="down" aria-label="Move step down">' + icon('arrow-down') + '</button>' +
        '<button class="icon-btn icon-btn-sm danger" type="button" data-rb="del" aria-label="Delete step">' + icon('trash-2') + '</button></div></li>';
  }

  function openEditor(id) {
    const s = db().state;
    const existing = id ? byId(id) : null;
    const r = existing || { name: '', icon: 'sparkles', description: '', steps: [{ id: U.uid('rs'), title: '', duration: 5, roomId: null }] };
    const roomOpts = [{ value: '', label: 'Any room' }].concat(s.rooms.map((x) => ({ value: x.id, label: x.name })));
    UI.modal({
      size: 'lg',
      title: existing ? 'Edit routine' : 'New routine',
      subtitle: 'Short steps in the order you’d do them.',
      body: '<form id="rbForm" novalidate>' +
        '<div class="field-row"><div class="field"><label class="label" for="rb-name">Name</label><input class="input" id="rb-name" name="name" maxlength="80" value="' + esc(r.name) + '" placeholder="e.g. After-dinner reset"></div>' +
          '<div class="field"><label class="label" for="rb-desc">Description <span class="opt">(optional)</span></label><input class="input" id="rb-desc" name="description" maxlength="300" value="' + esc(r.description) + '"></div></div>' +
        '<fieldset class="field" style="border:0;padding:0;margin-top:14px"><legend class="label" style="margin-bottom:6px">Icon</legend><div class="icon-picker">' +
          db().ROUTINE_ICONS.map((ic) => '<label><input type="radio" name="icon" value="' + ic + '"' + (ic === r.icon ? ' checked' : '') + ' aria-label="' + ic.replace(/-/g, ' ') + '"><span>' + icon(ic) + '</span></label>').join('') + '</div></fieldset>' +
        '<div class="row-between" style="margin-top:18px"><span class="label">Steps</span><span class="text-xs muted" id="rb-total"></span></div>' +
        '<ol class="rb-steps" id="rbSteps">' + r.steps.map((st) => stepRow(st, roomOpts)).join('') + '</ol>' +
        '<button class="btn btn-sm btn-sage" type="button" data-rb="add" style="margin-top:10px">' + icon('plus') + 'Add step</button>' +
        '<span class="field-error" id="rb-steps-err" style="display:none;margin-top:8px"></span>' +
      '</form>',
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="rbForm">' + (existing ? 'Save routine' : 'Create routine') + '</button>',
      initialFocus: '#rb-name',
      onMount(el, close) {
        const list = el.querySelector('#rbSteps');
        const refresh = () => {
          const rows = Array.from(list.children);
          rows.forEach((row, i) => { row.querySelector('.rb-num').textContent = i + 1; row.querySelector('[data-rb="up"]').disabled = i === 0; row.querySelector('[data-rb="down"]').disabled = i === rows.length - 1; });
          const total = rows.reduce((a, row) => a + (Number(row.querySelector('[name="duration"]').value) || 0), 0);
          el.querySelector('#rb-total').textContent = U.plural(rows.length, 'step') + ' · about ' + (U.formatDuration(total) || '0 min');
        };
        refresh();
        list.addEventListener('input', refresh);
        el.querySelector('#rbForm').addEventListener('click', (e) => {
          const b = e.target.closest('[data-rb]');
          if (!b) return;
          const kind = b.getAttribute('data-rb');
          if (kind === 'add') {
            list.insertAdjacentHTML('beforeend', stepRow({ id: U.uid('rs'), title: '', duration: 5, roomId: null }, roomOpts));
            refresh(); list.lastElementChild.querySelector('[name="title"]').focus(); return;
          }
          const row = b.closest('.rb-step');
          if (kind === 'up' && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
          if (kind === 'down' && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
          if (kind === 'del') { const nxt = row.nextElementSibling || row.previousElementSibling; row.remove(); if (nxt) nxt.querySelector('[name="title"]').focus(); }
          refresh();
          if (kind !== 'del') b.focus();
        });
        el.querySelector('#rbForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const f = e.target;
          const name = f.querySelector('#rb-name').value.trim();
          const steps = Array.from(list.children).map((row) => ({
            id: row.getAttribute('data-step-id'),
            title: row.querySelector('[name="title"]').value.trim().slice(0, 120),
            duration: U.clamp(Math.round(Number(row.querySelector('[name="duration"]').value) || 0), 0, 480),
            roomId: row.querySelector('[name="roomId"]').value || null,
          })).filter((x) => x.title);
          const err = el.querySelector('#rb-steps-err');
          err.style.display = 'none';
          if (!name) { UI.fieldError(f, 'name', 'Give your routine a name.'); f.querySelector('#rb-name').focus(); return; }
          if (!steps.length) { err.textContent = 'Add at least one step with a name.'; err.style.display = 'block'; return; }
          const data = { name: name.slice(0, 80), description: f.querySelector('#rb-desc').value.trim().slice(0, 300), icon: (f.querySelector('input[name="icon"]:checked') || {}).value || 'repeat', steps };
          db().update((st) => {
            if (existing) Object.assign(st.routines.find((x) => x.id === id), data, { updatedAt: U.nowISO() });
            else st.routines.push(Object.assign({ id: U.uid('rt'), createdAt: U.nowISO(), updatedAt: U.nowISO() }, data));
          }, { scope: 'routines' });
          UI.toast(existing ? 'Routine saved' : 'Routine created', { icon: 'repeat' });
          close('saved');
        });
      },
    });
  }

  /* ---------- Views ---------- */
  const listView = {
    title: 'Cleaning Routines',
    nav: 'routines',
    render(el) {
      const s = db().state;
      const run = s.activeRoutineRun;
      el.innerHTML = '<div class="view" id="rtView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Cleaning Routines</h1><p class="page-sub">The same steps in the same order — so you don’t have to decide what’s next.</p></div>' +
          '<div class="page-actions"><button class="btn btn-primary" type="button" data-rt="new">' + icon('plus') + 'New routine</button></div></div>' +
        (run ? '<a class="banner" href="#/routines/run" style="background:var(--sage-soft);border-color:transparent;color:var(--text);text-decoration:none">' + icon('repeat') + '<span><strong>' + esc(run.name) + '</strong> is in progress — ' + (Object.keys(run.done).length + Object.keys(run.skipped).length) + ' of ' + run.steps.length + ' steps</span><span class="btn btn-sm btn-primary" style="margin-left:auto">Continue</span></a>' : '') +
        (s.routines.length ? '<div class="room-grid">' + s.routines.map((r) => {
          const st = stats(r.id, s);
          return '<article class="card rt-card">' +
            '<div class="room-card-head"><span class="room-icon">' + icon(r.icon) + '</span><div style="min-width:0;flex:1"><h2 class="room-name">' + esc(r.name) + '</h2><div class="room-cat">' + U.plural(r.steps.length, 'step') + ' · about ' + esc(U.formatDuration(totalMin(r.steps)) || '0 min') + '</div></div>' +
              '<button class="icon-btn icon-btn-sm" type="button" data-rt-menu="' + esc(r.id) + '" aria-label="Actions for ' + esc(r.name) + '" aria-haspopup="menu">' + icon('ellipsis') + '</button></div>' +
            (r.description ? '<p class="text-sm muted">' + esc(r.description) + '</p>' : '') +
            '<ol class="rt-preview">' + r.steps.slice(0, 4).map((x) => '<li>' + esc(x.title) + (x.roomId ? ' <span class="muted">· ' + esc(T.roomName(x.roomId)) + '</span>' : '') + '</li>').join('') + (r.steps.length > 4 ? '<li class="muted">+ ' + (r.steps.length - 4) + ' more</li>' : '') + '</ol>' +
            '<div class="row-between" style="margin-top:auto;padding-top:14px;border-top:1px solid var(--border)"><span class="text-xs muted">' + (st.runs ? 'Done ' + U.plural(st.completed, 'time') + ' · last ' + esc(HRP.rooms.lastCleanedLabel(st.last)) : 'Not run yet') + '</span>' +
              '<button class="btn btn-sm btn-primary" type="button" data-rt-start="' + esc(r.id) + '">' + icon('play') + 'Start</button></div>' +
          '</article>';
        }).join('') + '</div>'
        : '<div class="card">' + UI.emptyState({ icon: 'repeat', title: 'No routines', text: 'Create a routine for something you do often, like an after-dinner reset.', action: { id: 'new', label: 'Create a routine', icon: 'plus' } }) + '</div>') +
        runHistory(s) +
      '</div>';
      const v = el.querySelector('#rtView');
      v.addEventListener('click', (e) => {
        if (e.target.closest('[data-rt="new"], [data-action="new"]')) { openEditor(); return; }
        const stt = e.target.closest('[data-rt-start]'); if (stt) { start(stt.getAttribute('data-rt-start')); return; }
        const m = e.target.closest('[data-rt-menu]');
        if (m) {
          const id = m.getAttribute('data-rt-menu');
          UI.menu(m, [
            { label: 'Start', icon: 'play', onClick: () => start(id) },
            { label: 'Edit', icon: 'pencil', onClick: () => openEditor(id) },
            { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(id) },
            { sep: true }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(id) },
          ]);
        }
      });
    },
  };

  function runHistory(s) {
    const runs = s.routineRuns.slice().sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1)).slice(0, 8);
    return '<section class="card" style="margin-top:20px"><div class="card-head"><div><h2>Recent runs</h2><p class="card-sub">Completion tracking for every routine</p></div></div><div class="card-body">' +
      (runs.length ? '<ul class="task-list">' + runs.map((r) => '<li class="task-item"><span class="tl-icon"' + (r.status === 'stopped' ? ' style="background:var(--beige);color:var(--forest)"' : '') + '>' + icon(r.status === 'completed' ? 'check' : 'square') + '</span><div class="task-main"><span class="task-title">' + esc(r.name) + '</span>' +
        '<div class="task-meta"><span class="m">' + icon('calendar') + esc(U.formatDateTime(r.endedAt)) + '</span><span class="m">' + r.completedSteps + '/' + r.totalSteps + ' steps' + (r.skippedSteps ? ' · ' + r.skippedSteps + ' skipped' : '') + '</span><span class="m">' + icon('clock') + esc(HRP.lowEnergy.clock(r.elapsedSec * 1000)) + '</span></div></div>' +
        '<div style="width:90px" class="hide-sm">' + UI.progressBar(U.pct(r.completedSteps, r.totalSteps), { cls: 'thin success' }) + '</div></li>').join('') + '</ul>'
        : UI.emptyState({ compact: true, icon: 'history', title: 'No runs yet', text: 'Start a routine and your progress is tracked here.' })) + '</div></section>';
  }

  const runView = {
    title: 'Routine in progress',
    nav: 'routines',
    render(el) {
      const run = db().state.activeRoutineRun;
      if (!run) {
        el.innerHTML = '<div class="card">' + UI.emptyState({ icon: 'repeat', title: 'No routine running', text: 'Pick a routine to start.', action: { id: 'back', label: 'Go to routines' } }) + '</div>';
        el.querySelector('[data-action="back"]').addEventListener('click', () => HRP.router.go('/routines'));
        return;
      }
      const cur = run.steps[run.index];
      const nextI = nextOpenIndex(run, run.index + 1);
      const next = nextI !== -1 && nextI !== run.index ? run.steps[nextI] : null;
      const handled = Object.keys(run.done).length + Object.keys(run.skipped).length;
      const remaining = run.steps.filter((x) => !run.done[x.id] && !run.skipped[x.id]);
      const remMin = totalMin(remaining);
      const pct = U.pct(handled, run.steps.length);
      const curState = run.done[cur.id] ? 'done' : run.skipped[cur.id] ? 'skipped' : 'open';

      el.innerHTML = '<div class="view" id="runView">' +
        '<div class="page-head"><div class="page-head-text"><nav class="crumbs" aria-label="Breadcrumb"><a href="#/routines">Routines</a>' + icon('chevron-right') + '<span aria-current="page">In progress</span></nav><h1>' + esc(run.name) + '</h1></div>' +
          '<div class="page-actions"><button class="btn" type="button" data-run="end">' + icon('square') + 'End early</button><button class="icon-btn bordered" type="button" data-run="discard" aria-label="Discard run">' + icon('x') + '</button></div></div>' +
        '<section class="card card-pad run-progress"><div class="row-between text-sm"><strong>Step ' + (run.index + 1) + ' of ' + run.steps.length + '</strong><span class="muted">' + handled + ' handled · about ' + esc(U.formatDuration(remMin) || '0 min') + ' left of ' + esc(U.formatDuration(totalMin(run.steps))) + ' · <span data-run-elapsed>' + HRP.lowEnergy.clock(Date.now() - Date.parse(run.startedAt)) + '</span> elapsed</span></div>' +
          UI.progressBar(pct, { cls: 'success', label: 'Routine progress' }) + '</section>' +
        '<div class="grid grid-dash" style="margin-top:20px;align-items:start">' +
          '<div class="stack">' +
            '<section class="card run-current"><span class="badge ' + (curState === 'open' ? 'badge-success' : 'badge-outline') + '">' + (curState === 'open' ? 'Now' : curState === 'done' ? 'Done' : 'Skipped') + '</span>' +
              '<h2>' + esc(cur.title) + '</h2><div class="task-meta" style="justify-content:center">' + (cur.roomId ? '<span class="m">' + icon('house') + esc(T.roomName(cur.roomId)) + '</span>' : '') + (cur.duration ? '<span class="m">' + icon('clock') + 'About ' + esc(U.formatDuration(cur.duration)) + '</span>' : '') + '</div>' +
              '<div class="row" style="justify-content:center;margin-top:20px;flex-wrap:wrap">' +
                '<button class="btn btn-ghost" type="button" data-run="back"' + (run.index === 0 ? ' disabled' : '') + '>' + icon('chevron-left') + 'Back</button>' +
                '<button class="btn" type="button" data-run="skip">' + icon('skip-forward') + 'Skip</button>' +
                '<button class="btn btn-primary btn-lg" type="button" data-run="done">' + icon('check') + (remaining.length <= 1 && curState === 'open' ? 'Done — finish routine' : 'Done') + '</button></div>' +
            '</section>' +
            (next ? '<section class="card card-pad run-next"><span class="text-xs muted">Up next</span><div class="row-between"><strong>' + esc(next.title) + '</strong><span class="text-xs muted">' + (next.duration ? esc(U.formatDuration(next.duration)) : '') + '</span></div></section>' : '') +
          '</div>' +
          '<section class="card"><div class="card-head"><div><h2>All steps</h2><p class="card-sub">' + Object.keys(run.done).length + ' done · ' + remaining.length + ' remaining · tap a step to jump to it</p></div></div><div class="card-body"><ol class="run-steps">' +
            run.steps.map((x, i) => {
              const stt = run.done[x.id] ? 'done' : run.skipped[x.id] ? 'skipped' : i === run.index ? 'current' : 'todo';
              return '<li><button class="run-step is-' + stt + '" type="button" data-run-jump="' + i + '"' + (i === run.index ? ' aria-current="step"' : '') + '><span class="rs-dot">' + (stt === 'done' ? icon('check') : stt === 'skipped' ? icon('skip-forward') : i + 1) + '</span><span class="rs-title">' + esc(x.title) + '</span><span class="text-xs muted">' + (x.duration ? x.duration + 'm' : '') + '</span></button></li>';
            }).join('') + '</ol></div></section>' +
        '</div></div>';

      const v = el.querySelector('#runView');
      v.addEventListener('click', (e) => {
        const a = e.target.closest('[data-run]');
        if (a) {
          const k = a.getAttribute('data-run');
          if (k === 'done' || k === 'skip' || k === 'back') act(k); else if (k === 'end') endEarly(); else if (k === 'discard') discardRun();
          return;
        }
        const j = e.target.closest('[data-run-jump]'); if (j) jumpTo(Number(j.getAttribute('data-run-jump')));
      });
    },
  };
  setInterval(() => {
    const run = db().state && db().state.activeRoutineRun;
    if (!run) return;
    document.querySelectorAll('[data-run-elapsed]').forEach((n) => { n.textContent = HRP.lowEnergy.clock(Date.now() - Date.parse(run.startedAt)); });
  }, 1000);

  HRP.routines = { listView, runView, openEditor, start, act, finish, stats, duplicate, remove, totalMin };
})(window);
