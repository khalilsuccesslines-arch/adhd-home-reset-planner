/* ==========================================================================
   low-energy.js — Low-Energy Mode: 5 / 10 / 15-minute resets with a timer.

   Timer design (correct in background tabs and across refreshes):
   • The running session is stored in state.activeSession as
       { accumulatedMs, runStartedAt }   (runStartedAt = epoch ms, or null when paused)
   • Elapsed = accumulatedMs + (now − runStartedAt). Nothing depends on
     setInterval firing on time, so throttled/inactive tabs stay accurate.
   • Pausing folds the running stretch into accumulatedMs, so paused time is
     never counted.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const PRESETS = {
    5: ['Pick up five items', 'Clear one small surface', 'Put away visible clutter'],
    10: ['Clean one small area', 'Organize one drawer', 'Wipe kitchen counters'],
    15: ['Reset one room', 'Organize a shelf', 'Vacuum one area'],
  };
  const POOLS = {
    5: PRESETS[5].concat(['Load or unload a few dishes', 'Take out one bag of trash', 'Put shoes away', 'Wipe the bathroom sink', 'Fold one small pile of laundry']),
    10: PRESETS[10].concat(['Empty the dish rack', 'Tidy the entryway', 'Clear the coffee table', 'Sort today’s mail', 'Wipe the stovetop']),
    15: PRESETS[15].concat(['Change the bedsheets', 'Clean the bathroom mirror and sink', 'Fold and put away one load', 'Clear the dining table', 'Fill one bag to donate']),
  };
  const ENERGY = [
    { value: 'low', label: 'Low', desc: 'Running on empty', icon: 'battery-low', minutes: 5 },
    { value: 'medium', label: 'Medium', desc: 'Some energy to spare', icon: 'battery-medium', minutes: 10 },
    { value: 'high', label: 'High', desc: 'Ready to get going', icon: 'battery-full', minutes: 15 },
  ];

  /* ---------- Timer model ---------- */
  const active = () => db().state.activeSession;
  const elapsedMs = (a) => (a ? a.accumulatedMs + (a.runStartedAt ? Math.max(0, Date.now() - a.runStartedAt) : 0) : 0);
  const plannedMs = (a) => (a ? a.minutes * 60000 : 0);
  function clock(ms) {
    const total = Math.round(Math.abs(ms) / 1000);
    const m = Math.floor(total / 60), sec = total % 60;
    return (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
  }

  function start(minutes, energy, tasks) {
    if (active()) { UI.toast('A session is already running'); HRP.router.go('/low-energy'); return; }
    db().update((s) => {
      s.activeSession = { id: U.uid('ses'), minutes, energy, tasks: tasks.map((t) => ({ id: U.uid('st'), title: t.title, done: false, taskId: t.taskId || null })), startedAt: U.nowISO(), runStartedAt: Date.now(), accumulatedMs: 0, alerted: false };
    }, { scope: 'session' });
    HRP.router.go('/low-energy');
  }

  function pause() {
    db().update((s) => { const a = s.activeSession; if (a && a.runStartedAt) { a.accumulatedMs += Math.max(0, Date.now() - a.runStartedAt); a.runStartedAt = null; } }, { scope: 'session' });
  }
  function resume() {
    db().update((s) => { const a = s.activeSession; if (a && !a.runStartedAt) a.runStartedAt = Date.now(); }, { scope: 'session' });
  }

  function toggleTask(id) {
    db().update((s) => { const a = s.activeSession; const t = a && a.tasks.find((x) => x.id === id); if (t) t.done = !t.done; }, { scope: 'session' });
  }

  /** Save the session to history. status: 'completed' | 'stopped'. */
  function finish(status) {
    const a = active();
    if (!a) return;
    const ms = elapsedMs(a);
    const done = a.tasks.filter((t) => t.done);
    db().update((s) => {
      s.cleaningSessions.push({ id: a.id, minutes: a.minutes, energy: a.energy, tasks: a.tasks.map((t) => ({ id: t.id, title: t.title, done: t.done, taskId: t.taskId })),
        plannedSec: a.minutes * 60, elapsedSec: Math.round(ms / 1000), startedAt: a.startedAt, endedAt: U.nowISO(), status });
      // Ticked tasks that came from the Task Manager are completed there too.
      done.forEach((t) => { if (t.taskId) T._completeInDraft(s, t.taskId); });
      s.activeSession = null;
    }, { scope: 'session' });
    document.title = 'Low-Energy Mode · ADHD Home Reset Planner';
    UI.celebrate({ size: status === 'completed' ? 'big' : 'small' });
    const mins = Math.round(ms / 60000);
    const dur = mins < 1 ? 'under a minute' : U.plural(mins, 'minute');
    UI.toast(status === 'completed' ? 'Session done — ' + dur + ' of progress. Well done.' : 'Session saved: ' + dur + ', ' + done.length + ' of ' + a.tasks.length + ' tasks. Stopping early still counts.', { icon: status === 'completed' ? 'party-popper' : 'circle-check', duration: 5000 });
  }

  async function stopEarly() {
    const a = active(); if (!a) return;
    const ok = await UI.confirm({ title: 'End the session now?', message: 'You’ve done ' + clock(elapsedMs(a)) + '. It will be saved to your history — stopping early is completely fine.', confirmLabel: 'End session', danger: false, icon: 'square' });
    if (ok) finish('stopped');
  }

  async function discard() {
    const ok = await UI.confirm({ title: 'Discard this session?', message: 'The timer stops and nothing is saved to your history.', confirmLabel: 'Discard' });
    if (!ok) return;
    db().update((s) => { s.activeSession = null; }, { scope: 'session' });
  }

  /* ---------- Ticker: updates the clock display, title and header pill ---------- */
  function chime() {
    try {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [660, 880].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.25);
        g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.25 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.25 + 0.6);
        o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + i * 0.25); o.stop(ctx.currentTime + i * 0.25 + 0.65);
      });
      setTimeout(() => ctx.close(), 1500);
    } catch (e) { /* audio not available: the toast is enough */ }
  }

  function tick() {
    const a = active();
    const pill = document.getElementById('timerPill');
    const run = db().state.activeRoutineRun;
    if (a) {
      const el = elapsedMs(a), rem = plannedMs(a) - el;
      const over = rem <= 0;
      const label = over ? '+' + clock(-rem) : clock(rem);
      document.querySelectorAll('[data-timer-text]').forEach((n) => { n.textContent = label; });
      document.querySelectorAll('[data-timer-elapsed]').forEach((n) => { n.textContent = clock(el); });
      document.querySelectorAll('[data-timer-ring]').forEach((c) => {
        const len = Number(c.getAttribute('data-len'));
        c.style.strokeDashoffset = (len * Math.max(0, rem) / plannedMs(a)).toFixed(2);
      });
      document.querySelectorAll('[data-timer-state]').forEach((n) => { n.textContent = !a.runStartedAt ? 'Paused' : over ? 'Time’s up — finish up or keep going' : 'Focus on one task at a time'; });
      if (pill) { pill.hidden = false; pill.innerHTML = icon(a.runStartedAt ? 'timer' : 'pause') + '<span>' + label + '</span>'; pill.href = '#/low-energy'; pill.setAttribute('aria-label', label + (a.runStartedAt ? ' remaining' : ' — paused') + ' in low-energy session'); }
      if (a.runStartedAt) document.title = label + ' · Low-Energy session';
      if (over && !a.alerted && a.runStartedAt) {
        db().update((s) => { if (s.activeSession) s.activeSession.alerted = true; }, { scope: 'session', noRender: true });
        chime();
        UI.toast('Time’s up! Finish what you’re doing, or keep going if it feels good.', { icon: 'bell', duration: 7000, action: { label: 'Complete', onClick: () => finish('completed') } });
      }
    } else if (run && pill) {
      const total = run.steps.length, doneN = Object.keys(run.done).length + Object.keys(run.skipped).length;
      pill.hidden = false; pill.href = '#/routines/run'; pill.innerHTML = icon('repeat') + '<span>' + doneN + '/' + total + '</span>';
      pill.setAttribute('aria-label', doneN + '/' + total + ' steps — ' + run.name + ' in progress');
    } else if (pill) pill.hidden = true;
  }
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });

  /* ---------- Planning state (not persisted) ---------- */
  const plan = { energy: null, custom: { 5: null, 10: null, 15: null }, picked: new Set() };

  function suggestionsFor(minutes) {
    const d = U.today();
    return db().state.tasks.filter((t) => !T.isDone(t, d) && t.duration > 0 && t.duration <= minutes && (!t.dueDate || t.dueDate <= U.addDays(d, 2)))
      .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 4);
  }

  function shuffleTasks(minutes) {
    const pool = POOLS[minutes].slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    plan.custom[minutes] = pool.slice(0, 3);
  }

  /* ---------- Views ---------- */
  function renderActive(a) {
    const R = 112, len = 2 * Math.PI * R;
    const el = elapsedMs(a), rem = plannedMs(a) - el;
    const doneN = a.tasks.filter((t) => t.done).length;
    return '<div class="le-focus">' +
      '<section class="card le-timer-card">' +
        '<div class="le-ring" role="timer" aria-live="off">' +
          '<svg viewBox="0 0 260 260" width="260" height="260" aria-hidden="true"><circle cx="130" cy="130" r="' + R + '" class="ring-track" fill="none" stroke-width="14"/>' +
          '<circle cx="130" cy="130" r="' + R + '" class="le-ring-fill' + (a.runStartedAt ? '' : ' paused') + '" fill="none" stroke-width="14" stroke-linecap="round" stroke-dasharray="' + len.toFixed(2) + '" data-len="' + len.toFixed(2) + '" data-timer-ring style="stroke-dashoffset:' + (len * Math.max(0, rem) / plannedMs(a)).toFixed(2) + '"/></svg>' +
          '<div class="le-ring-label"><span class="le-time" data-timer-text>' + (rem <= 0 ? '+' + clock(-rem) : clock(rem)) + '</span><span class="le-sub">' + a.minutes + '-minute reset</span></div>' +
        '</div>' +
        '<p class="le-state" data-timer-state>' + (a.runStartedAt ? 'Focus on one task at a time' : 'Paused') + '</p>' +
        '<p class="text-xs muted">Time worked: <strong data-timer-elapsed>' + clock(el) + '</strong> · paused time isn’t counted</p>' +
        '<div class="row le-controls">' +
          (a.runStartedAt ? '<button class="btn btn-lg" type="button" data-le="pause">' + icon('pause') + 'Pause</button>' : '<button class="btn btn-lg btn-sage" type="button" data-le="resume">' + icon('play') + 'Resume</button>') +
          '<button class="btn btn-lg btn-primary" type="button" data-le="complete">' + icon('check') + 'Complete</button>' +
        '</div>' +
        '<div class="row" style="justify-content:center;gap:4px;margin-top:6px"><button class="btn btn-sm btn-ghost" type="button" data-le="stop">' + icon('square') + 'End early</button><button class="btn btn-sm btn-ghost" type="button" data-le="discard">' + icon('x') + 'Discard</button></div>' +
      '</section>' +
      '<section class="card"><div class="card-head"><div><h2>This session</h2><p class="card-sub">' + doneN + ' of ' + a.tasks.length + ' done · any amount counts</p></div></div><div class="card-body">' +
        '<ul class="task-list">' + a.tasks.map((t) => '<li class="task-item' + (t.done ? ' done' : '') + '"><label class="check check-lg"><input type="checkbox" data-le-task="' + esc(t.id) + '" data-fk="le-' + esc(t.id) + '"' + (t.done ? ' checked' : '') + ' aria-label="' + esc(t.title) + '">' + icon('check') + '</label><div class="task-main"><span class="task-title">' + esc(t.title) + '</span>' + (t.taskId ? '<div class="task-meta"><span class="m">' + icon('list-todo') + 'From your tasks — completes it there too</span></div>' : '') + '</div></li>').join('') + '</ul>' +
        '<div class="ob-note" style="margin-top:16px">' + icon('heart') + '<span>Not feeling it? Ending early is a win, not a failure. You showed up.</span></div>' +
      '</div></section>' +
    '</div>';
  }

  function renderPlanner(s) {
    const energy = plan.energy;
    const rec = energy ? ENERGY.find((e) => e.value === energy).minutes : null;
    return '<section class="card card-pad"><h2>How’s your energy right now?</h2><p class="muted text-sm" style="margin-top:4px">Be honest — there’s a reset for every level.</p>' +
      '<div class="choice-grid" role="radiogroup" aria-label="Energy level" style="margin-top:14px;grid-template-columns:repeat(3,minmax(0,1fr))">' +
        ENERGY.map((e) => '<label class="choice choice-tall"><input type="radio" name="le-energy" value="' + e.value + '"' + (energy === e.value ? ' checked' : '') + '>' + icon(e.icon) + '<span>' + e.label + '<span class="choice-desc">' + e.desc + '</span></span></label>').join('') +
      '</div></section>' +
      '<div class="grid grid-3 le-sessions" style="margin-top:20px;align-items:stretch">' + [5, 10, 15].map((m) => {
        const tasks = plan.custom[m] || PRESETS[m];
        const sugg = suggestionsFor(m);
        return '<section class="card le-session' + (rec === m ? ' is-recommended' : '') + '">' +
          '<div class="card-head"><div><h2>' + m + '-Minute Reset</h2><p class="card-sub">' + (rec === m ? 'Recommended for your energy' : m === 5 ? 'Tiny wins' : m === 10 ? 'One small area' : 'A real dent') + '</p></div>' +
            (rec === m ? '<span class="badge badge-success">' + icon('sparkles') + 'Best fit</span>' : '') + '</div>' +
          '<div class="card-body" style="display:flex;flex-direction:column;gap:12px;height:100%">' +
            '<ul class="le-list">' + tasks.map((t) => '<li>' + icon('circle') + esc(t) + '</li>').join('') + '</ul>' +
            '<button class="btn btn-sm btn-ghost" type="button" data-le-shuffle="' + m + '" style="align-self:flex-start">' + icon('shuffle') + 'Suggest different tasks</button>' +
            (sugg.length ? '<div class="le-sugg"><span class="text-xs muted">Add from your tasks:</span>' + sugg.map((t) => '<label class="le-chip"><input type="checkbox" data-le-pick="' + esc(t.id) + '"' + (plan.picked.has(t.id) ? ' checked' : '') + '><span>' + esc(t.title) + ' · ' + t.duration + 'm</span></label>').join('') + '</div>' : '') +
            '<button class="btn ' + (rec === m ? 'btn-primary' : 'btn-sage') + ' btn-block" type="button" data-le-start="' + m + '" style="margin-top:auto">' + icon('play') + 'Start ' + m + ' minutes</button>' +
          '</div></section>';
      }).join('') + '</div>';
  }

  function renderHistory(s) {
    const list = s.cleaningSessions.slice().sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
    const totalSec = list.reduce((a, x) => a + x.elapsedSec, 0);
    const ws = HRP.weekly.weekStartOf(U.today());
    const week = list.filter((x) => U.toISODate(new Date(x.startedAt)) >= ws);
    return '<div class="grid grid-dash" style="margin-top:20px;align-items:start">' +
      '<section class="card"><div class="card-head"><div><h2>Session history</h2><p class="card-sub">Every reset you’ve done, saved with its real time</p></div></div><div class="card-body">' +
        (list.length ? '<ul class="task-list">' + list.slice(0, 12).map((x) => {
          const doneN = x.tasks.filter((t) => t.done).length;
          return '<li class="task-item"><span class="tl-icon"' + (x.status === 'stopped' ? ' style="background:var(--beige);color:var(--forest)"' : '') + '>' + icon(x.status === 'completed' ? 'check' : 'square') + '</span>' +
            '<div class="task-main"><span class="task-title">' + x.minutes + '-minute reset · ' + esc(clock(x.elapsedSec * 1000)) + ' worked</span>' +
            '<div class="task-meta"><span class="m">' + icon('calendar') + esc(U.formatDateTime(x.startedAt)) + '</span><span class="m">' + doneN + '/' + x.tasks.length + ' tasks</span><span class="m">' + icon('battery-medium') + esc(x.energy) + ' energy</span>' +
            (x.status === 'stopped' ? '<span class="badge">Ended early</span>' : '<span class="badge badge-success">Completed</span>') + '</div></div></li>';
        }).join('') + '</ul>'
          : UI.emptyState({ compact: true, icon: 'timer', title: 'No sessions yet', text: 'Your first five minutes will show up here.' })) +
      '</div></section>' +
      '<div class="stack"><section class="card card-pad"><h2>Time tracked</h2><div class="grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px">' +
        '<div class="mini-stat"><span>All time</span><strong>' + esc(U.formatDuration(Math.round(totalSec / 60)) || '0 min') + '</strong></div>' +
        '<div class="mini-stat"><span>This week</span><strong>' + esc(U.formatDuration(Math.round(week.reduce((a, x) => a + x.elapsedSec, 0) / 60)) || '0 min') + '</strong></div>' +
        '<div class="mini-stat"><span>Sessions</span><strong>' + list.length + '</strong></div>' +
        '<div class="mini-stat"><span>This week</span><strong>' + U.plural(week.length, 'session') + '</strong></div>' +
      '</div></section>' +
      '<section class="card card-pad"><h2>Why short sessions work</h2><ul class="tips">' +
        '<li>' + icon('timer') + '<span>A clear finish line makes starting easier.</span></li>' +
        '<li>' + icon('target') + '<span>Three tiny tasks means no decisions in the moment.</span></li>' +
        '<li>' + icon('sparkles') + '<span>Momentum is welcome — but stopping at the bell is a full success.</span></li></ul></section></div>' +
    '</div>';
  }

  const view = {
    title: 'Low-Energy Mode',
    nav: 'low-energy',
    render(el) {
      const s = db().state;
      const a = s.activeSession;
      el.innerHTML = '<div class="view" id="leView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Low-Energy Mode</h1><p class="page-sub">' + (a ? 'You’re doing it. One thing at a time.' : 'For days when everything feels like too much. Pick a tiny reset and a timer does the rest.') + '</p></div></div>' +
        (a ? renderActive(a) : renderPlanner(s)) +
        renderHistory(s) +
      '</div>';
      const v = el.querySelector('#leView');
      v.addEventListener('change', (e) => {
        const en = e.target.closest('input[name="le-energy"]'); if (en) { plan.energy = en.value; HRP.router.render(false); return; }
        const tk = e.target.closest('[data-le-task]'); if (tk) { toggleTask(tk.getAttribute('data-le-task')); return; }
        const pk = e.target.closest('[data-le-pick]'); if (pk) { const id = pk.getAttribute('data-le-pick'); if (pk.checked) plan.picked.add(id); else plan.picked.delete(id); }
      });
      v.addEventListener('click', (e) => {
        const a2 = e.target.closest('[data-le]');
        if (a2) {
          const act = a2.getAttribute('data-le');
          if (act === 'pause') pause(); else if (act === 'resume') resume();
          else if (act === 'complete') finish('completed'); else if (act === 'stop') stopEarly(); else if (act === 'discard') discard();
          return;
        }
        const sh = e.target.closest('[data-le-shuffle]'); if (sh) { shuffleTasks(Number(sh.getAttribute('data-le-shuffle'))); HRP.router.render(false); return; }
        const st = e.target.closest('[data-le-start]');
        if (st) {
          const m = Number(st.getAttribute('data-le-start'));
          const picked = Array.from(v.querySelectorAll('[data-le-start="' + m + '"]')[0].closest('.le-session').querySelectorAll('[data-le-pick]:checked')).map((i) => db().state.tasks.find((t) => t.id === i.getAttribute('data-le-pick'))).filter(Boolean);
          const tasks = (plan.custom[m] || PRESETS[m]).map((title) => ({ title })).concat(picked.map((t) => ({ title: t.title, taskId: t.id })));
          start(m, plan.energy || ENERGY.find((x) => x.minutes === m).value, tasks);
          plan.picked.clear();
        }
      });
      tick();
    },
  };

  HRP.lowEnergy = { view, start, pause, resume, finish, elapsedMs, clock, tick };
})(window);
