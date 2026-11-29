/* ==========================================================================
   decluttering.js — 30-day (or custom) decluttering challenge.

   • One challenge can be in progress (active or paused) at a time.
   • Each day keeps a scheduled date. Pausing and resuming shifts every
     pending day by the length of the pause; "Reschedule" moves one day.
   • The current day is the first day not yet done or skipped — falling
     behind never locks you out, you simply carry on where you left off.
   • Restarting or ending keeps the old challenge as history (never erased).
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const DEFAULT_NAME = '30-Day Decluttering Challenge';
  const WEEK_NAMES = ['Small Spaces', 'Everyday Spaces', 'Storage & Organization', 'Whole-Home Reset', 'Finale'];

  /* ---------- Model ---------- */
  const current = (s) => (s || db().state).challenges.find((c) => c.status === 'active' || c.status === 'paused') || null;
  const findIn = (draft, id) => draft.challenges.find((c) => c.id === id);

  function buildDays(source, start) {
    return source.map((d, i) => ({ day: i + 1, title: d.title, instructions: d.instructions || '', duration: d.duration || 15, status: 'pending', completedAt: null, scheduledDate: U.addDays(start, i) }));
  }
  function defaultSource() { return db().CHALLENGE_DAYS.map(([title, instructions, duration]) => ({ title, instructions, duration })); }

  function progress(c) {
    if (!c) return { done: 0, skipped: 0, total: 0, pct: 0, remaining: 0 };
    const done = c.days.filter((d) => d.status === 'completed').length;
    const skipped = c.days.filter((d) => d.status === 'skipped').length;
    return { done, skipped, total: c.days.length, pct: U.pct(done, c.days.length), remaining: c.days.length - done - skipped };
  }
  const currentDay = (c) => (c ? c.days.find((d) => d.status === 'pending') || null : null);
  const behindBy = (c) => { const d = currentDay(c); return d && d.scheduledDate && d.scheduledDate < U.today() ? U.diffDays(d.scheduledDate, U.today()) : 0; };

  function create(name, kind, source) {
    const id = U.uid('ch');
    db().update((s) => {
      s.challenges.forEach((c) => { if (c.status === 'active' || c.status === 'paused') { c.status = 'ended'; c.endedAt = U.nowISO(); } });
      s.challenges.push({ id, name, kind, status: 'active', days: buildDays(source, U.today()), createdAt: U.nowISO(), startedAt: U.today(), pausedAt: null, endedAt: null, completedAt: null });
    }, { scope: 'challenge' });
    return id;
  }

  async function start() {
    if (current()) { UI.toast('You already have a challenge in progress'); return; }
    create(DEFAULT_NAME, 'default', defaultSource());
    UI.toast('Challenge started. Day 1 is ready — about 15 minutes.', { icon: 'package-open' });
  }

  function pause() {
    const c = current(); if (!c || c.status !== 'active') return;
    db().update((s) => { const x = findIn(s, c.id); x.status = 'paused'; x.pausedAt = U.today(); }, { scope: 'challenge' });
    UI.toast('Challenge paused. Your days will wait for you.', { icon: 'pause' });
  }

  function resume() {
    const c = current(); if (!c || c.status !== 'paused') return;
    const shift = Math.max(0, U.diffDays(c.pausedAt || U.today(), U.today()));
    db().update((s) => {
      const x = findIn(s, c.id);
      if (shift) x.days.forEach((d) => { if (d.status === 'pending' && d.scheduledDate) d.scheduledDate = U.addDays(d.scheduledDate, shift); });
      x.status = 'active'; x.pausedAt = null;
    }, { scope: 'challenge' });
    UI.toast(shift ? 'Welcome back! Remaining days moved ' + U.plural(shift, 'day') + ' later.' : 'Challenge resumed', { icon: 'play' });
  }

  function finishIfDone(x) {
    if (x.days.every((d) => d.status !== 'pending')) { x.status = 'completed'; x.completedAt = U.nowISO(); x.pausedAt = null; return true; }
    return false;
  }

  function setDayStatus(dayNum, status) {
    const c = current() || db().state.challenges.filter((x) => x.status === 'completed').sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1))[0];
    if (!c) return;
    let finished = false;
    db().update((s) => {
      const x = findIn(s, c.id);
      const d = x.days.find((y) => y.day === dayNum);
      if (!d) return;
      d.status = status;
      d.completedAt = status === 'completed' ? U.nowISO() : null;
      if (x.status === 'completed' && status === 'pending') { x.status = 'active'; x.completedAt = null; }
      else if (x.status === 'active' || x.status === 'paused') finished = finishIfDone(x);
    }, { scope: 'challenge' });
    if (finished) UI.celebrate({ size: 'big' });
    else if (status === 'completed') UI.celebrate();
    if (finished) UI.toast('Challenge complete! Take a moment to notice what changed.', { icon: 'party-popper', duration: 6000 });
    else if (status === 'completed') UI.toast('Day ' + dayNum + ' done', { icon: 'circle-check', action: { label: 'Undo', onClick: () => setDayStatus(dayNum, 'pending') } });
    else if (status === 'skipped') UI.toast('Day ' + dayNum + ' skipped — that’s allowed', { icon: 'skip-forward', action: { label: 'Undo', onClick: () => setDayStatus(dayNum, 'pending') } });
  }

  function reschedule(dayNum, date) {
    const c = current(); if (!c || !U.isValidDate(date)) return;
    db().update((s) => {
      const x = findIn(s, c.id);
      const d = x.days.find((y) => y.day === dayNum);
      if (!d || d.status !== 'pending') return;
      d.scheduledDate = date;
      // Keep the order: later pending days are pushed forward (never pulled back) to follow it.
      let prev = date;
      x.days.filter((y) => y.day > dayNum && y.status === 'pending').forEach((y) => {
        if (!y.scheduledDate || y.scheduledDate <= prev) y.scheduledDate = U.addDays(prev, 1);
        prev = y.scheduledDate;
      });
    }, { scope: 'challenge' });
    UI.toast('Day ' + dayNum + ' moved to ' + U.formatDate(date, { short: true }), { icon: 'calendar-clock' });
  }

  async function restart() {
    const c = current(); if (!c) return;
    const p = progress(c);
    const ok = await UI.confirm({ title: 'Restart from day 1?', message: 'A fresh copy of “' + c.name + '” starts today. Your current progress (' + p.done + ' of ' + p.total + ' days) is kept in your challenge history.', confirmLabel: 'Restart challenge', danger: false, icon: 'rotate-ccw' });
    if (!ok) return;
    create(c.name, c.kind, c.days);
    UI.toast('Fresh start — day 1 is ready', { icon: 'rotate-ccw' });
  }

  async function end() {
    const c = current(); if (!c) return;
    const ok = await UI.confirm({ title: 'End this challenge?', message: 'It will move to your history with the progress you made. You can start a new one any time.', confirmLabel: 'End challenge' });
    if (!ok) return;
    db().update((s) => { const x = findIn(s, c.id); x.status = 'ended'; x.endedAt = U.nowISO(); x.pausedAt = null; }, { scope: 'challenge' });
  }

  function openCustom() {
    const lines = defaultSource().slice(0, 7).map((d) => d.title).join('\n');
    UI.modal({
      title: 'Create a custom challenge',
      subtitle: 'One line per day. Keep each day small.',
      body: '<form id="ccForm" novalidate>' +
        '<div class="field"><label class="label" for="cc-name">Challenge name</label><input class="input" id="cc-name" name="name" maxlength="80" placeholder="e.g. 7-Day Wardrobe Reset"></div>' +
        '<div class="field" style="margin-top:14px"><label class="label" for="cc-days">Days <span class="opt">(one task per line, up to 90)</span></label><textarea class="textarea" id="cc-days" name="days" rows="9" placeholder="Day 1 task&#10;Day 2 task">' + esc(lines) + '</textarea><span class="hint" id="cc-count"></span></div>' +
        '<div class="field" style="margin-top:14px"><label class="label" for="cc-dur">Minutes per day</label><input class="input" type="number" min="5" max="120" id="cc-dur" name="duration" value="15"></div>' +
        (current() ? '<div class="banner" style="margin:14px 0 0">' + icon('info') + '<span>Starting this ends your current challenge. Its progress stays in your history.</span></div>' : '') +
      '</form>',
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="ccForm">Start challenge</button>',
      initialFocus: '#cc-name',
      onMount(el, close) {
        const ta = el.querySelector('#cc-days'), cnt = el.querySelector('#cc-count');
        const count = () => { const n = ta.value.split('\n').map((x) => x.trim()).filter(Boolean).length; cnt.textContent = U.plural(n, 'day'); };
        ta.addEventListener('input', count); count();
        el.querySelector('#ccForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const name = String(f.get('name') || '').trim();
          const days = String(f.get('days') || '').split('\n').map((x) => x.trim().slice(0, 120)).filter(Boolean).slice(0, 90);
          let ok = true;
          if (!name) ok = UI.fieldError(e.target, 'name', 'Give your challenge a name.');
          if (days.length < 2) ok = UI.fieldError(e.target, 'days', 'Add at least two days, one per line.');
          if (!ok) return;
          const dur = U.clamp(Math.round(Number(f.get('duration')) || 15), 5, 120);
          create(name.slice(0, 80), 'custom', days.map((t) => ({ title: t, instructions: '', duration: dur })));
          close('saved');
          UI.toast('“' + name + '” started — ' + U.plural(days.length, 'day'), { icon: 'package-open' });
        });
      },
    });
  }

  function openDay(dayNum) {
    const c = current();
    if (!c) return;
    const d = c.days.find((x) => x.day === dayNum);
    if (!d) return;
    const today = U.today();
    UI.modal({
      size: 'sm',
      title: 'Day ' + d.day + ': ' + d.title,
      subtitle: d.status === 'completed' ? 'Done ' + U.formatDateTime(d.completedAt) : d.status === 'skipped' ? 'Skipped' : (d.scheduledDate ? 'Planned for ' + U.formatDate(d.scheduledDate) : ''),
      body: (d.instructions ? '<p>' + esc(d.instructions) + '</p>' : '') + '<p class="muted text-sm">' + icon('clock') + ' About ' + esc(U.formatDuration(d.duration)) + '</p>' +
        (d.status === 'pending' && c.status === 'active' ? '<form id="cdForm" novalidate><div class="field"><label class="label" for="cd-date">Reschedule to</label><input class="input" type="date" id="cd-date" name="date" min="' + today + '" value="' + esc(d.scheduledDate && d.scheduledDate >= today ? d.scheduledDate : today) + '"></div></form>' : ''),
      footer: (d.status === 'pending'
        ? '<button class="btn btn-ghost" type="button" data-cd="skip">' + icon('skip-forward') + 'Skip</button>' + (c.status === 'active' ? '<button class="btn" type="submit" form="cdForm">Move day</button>' : '') + '<button class="btn btn-primary" type="button" data-cd="done">' + icon('check') + 'Mark done</button>'
        : '<button class="btn" type="button" data-close>Close</button><button class="btn btn-primary" type="button" data-cd="undo">' + icon('undo-2') + (d.status === 'completed' ? 'Mark not done' : 'Unskip') + '</button>'),
      onMount(el, close) {
        el.querySelectorAll('[data-cd]').forEach((b) => b.addEventListener('click', () => {
          const a = b.getAttribute('data-cd');
          close('action');
          setDayStatus(d.day, a === 'done' ? 'completed' : a === 'skip' ? 'skipped' : 'pending');
        }));
        const f = el.querySelector('#cdForm');
        if (f) f.addEventListener('submit', (e) => { e.preventDefault(); const v = f.querySelector('#cd-date').value; if (!U.isValidDate(v) || v < today) { UI.fieldError(f, 'date', 'Pick today or a later date.'); return; } close('saved'); reschedule(d.day, v); });
      },
    });
  }

  function challengeMenu(anchor) {
    const c = current();
    UI.menu(anchor, [
      c && c.status === 'active' ? { label: 'Pause challenge', icon: 'pause', onClick: pause } : { label: 'Resume challenge', icon: 'play', onClick: resume },
      { label: 'Restart from day 1', icon: 'rotate-ccw', onClick: restart },
      { label: 'Create custom challenge', icon: 'list-plus', onClick: openCustom },
      { sep: true },
      { label: 'End challenge', icon: 'flag', danger: true, onClick: end },
    ]);
  }

  /* ---------- View ---------- */
  function weeksOf(c) {
    const out = [];
    for (let i = 0; i < c.days.length; i += 7) out.push(c.days.slice(i, i + 7));
    return out;
  }

  function historyCard(s) {
    const past = s.challenges.filter((c) => c.status === 'completed' || c.status === 'ended').sort((a, b) => ((a.completedAt || a.endedAt) < (b.completedAt || b.endedAt) ? 1 : -1));
    return '<section class="card"><div class="card-head"><div><h2>Challenge history</h2><p class="card-sub">Every challenge you’ve started, kept for good</p></div></div><div class="card-body">' +
      (past.length ? '<div class="rp-list">' + past.map((c) => { const p = progress(c); return '<div class="rp-item"><span class="room-icon ' + (c.status === 'completed' ? '' : 'tone-beige') + '" style="width:34px;height:34px;border-radius:10px">' + icon(c.status === 'completed' ? 'trophy' : 'flag') + '</span><div class="rp-body"><div class="rp-top"><span class="rp-name truncate">' + esc(c.name) + '</span><span class="rp-num">' + p.done + '/' + p.total + ' · ' + (c.status === 'completed' ? 'Completed ' : 'Ended ') + esc(U.formatDate(U.toISODate(new Date(c.completedAt || c.endedAt)), { short: true })) + '</span></div>' + UI.progressBar(p.pct, { cls: 'thin' + (c.status === 'completed' ? ' success' : '') }) + '</div></div>'; }).join('') + '</div>'
        : UI.emptyState({ compact: true, icon: 'history', title: 'No past challenges yet', text: 'Finished, restarted or ended challenges are kept here.' })) + '</div></section>';
  }

  const view = {
    title: 'Decluttering Challenge',
    nav: 'declutter',
    render(el) {
      const s = db().state;
      const c = current(s);
      const today = U.today();
      let html;

      if (!c) {
        const lastDone = s.challenges.filter((x) => x.status === 'completed').sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1))[0];
        html = '<div class="page-head"><div class="page-head-text"><h1>Decluttering Challenge</h1><p class="page-sub">One small space a day. Thirty days. No marathon sessions.</p></div></div>' +
          (lastDone && U.diffDays(U.toISODate(new Date(lastDone.completedAt)), today) <= 7 ? '<div class="banner" style="background:var(--success-soft);border-color:transparent">' + icon('trophy') + '<span>You finished “' + esc(lastDone.name) + '”. That’s a real achievement.</span></div>' : '') +
          '<section class="card ch-intro"><div><span class="badge badge-success">' + icon('package-open') + '30 days · about 15 min a day</span><h2>Clear the clutter without the overwhelm</h2>' +
            '<p class="muted">Each day has one small, specific space. Miss a day? The next task simply waits for you. You can pause, skip or move days whenever life gets busy.</p>' +
            '<div class="row" style="margin-top:18px;flex-wrap:wrap"><button class="btn btn-primary btn-lg" type="button" data-ch="start">' + icon('play') + 'Start the 30-day challenge</button><button class="btn btn-lg" type="button" data-ch="custom">' + icon('list-plus') + 'Create a custom challenge</button></div></div>' +
            '<ol class="ch-weeks">' + WEEK_NAMES.slice(0, 4).map((w, i) => '<li><span class="ch-wk">Week ' + (i + 1) + '</span><strong>' + w + '</strong><span class="text-xs muted">' + db().CHALLENGE_DAYS.slice(i * 7, i * 7 + 3).map((d) => d[0]).join(' · ') + '…</span></li>').join('') + '</ol>' +
          '</section>' +
          '<div style="margin-top:20px">' + historyCard(s) + '</div>';
      } else {
        const p = progress(c);
        const cur = currentDay(c);
        const behind = behindBy(c);
        const lastPending = c.days.filter((d) => d.status === 'pending').map((d) => d.scheduledDate).filter(Boolean).sort().pop();
        const paused = c.status === 'paused';
        const due = c.days.filter((d) => d.status === 'pending' && d.scheduledDate && d.scheduledDate <= today).length;

        html = '<div class="page-head"><div class="page-head-text"><h1>' + esc(c.name) + '</h1><p class="page-sub">' + (paused ? 'Paused since ' + esc(U.formatDate(c.pausedAt, { short: true })) : 'Started ' + esc(U.formatDate(c.startedAt, { short: true }))) + ' · ' + p.done + ' of ' + p.total + ' days done</p></div>' +
          '<div class="page-actions">' + (paused ? '<button class="btn btn-primary" type="button" data-ch="resume">' + icon('play') + 'Resume</button>' : '<button class="btn" type="button" data-ch="pause">' + icon('pause') + 'Pause</button>') +
            '<button class="icon-btn bordered" type="button" data-ch="menu" aria-label="Challenge options" aria-haspopup="menu">' + icon('ellipsis') + '</button></div></div>' +
          (paused ? '<div class="banner">' + icon('pause') + '<span>Paused. When you resume, the remaining days move later by however long you were away.</span><button class="btn btn-sm" type="button" data-ch="resume" style="margin-left:auto">Resume</button></div>' : '') +

          '<div class="grid grid-dash" style="align-items:start">' +
            '<div class="stack">' +
              (cur ? '<section class="card ch-today"><div class="ch-today-top"><span class="badge ' + (behind ? 'badge-warn' : 'badge-success') + '">Day ' + cur.day + ' of ' + p.total + '</span>' +
                  '<span class="text-xs muted">' + (cur.scheduledDate ? (cur.scheduledDate < today ? 'Planned ' + esc(U.formatDate(cur.scheduledDate, { short: true })) : cur.scheduledDate === today ? 'Planned for today' : 'Planned ' + esc(U.relativeDay(cur.scheduledDate))) : '') + '</span></div>' +
                  '<h2>' + esc(cur.title) + '</h2>' + (cur.instructions ? '<p class="ch-instr">' + esc(cur.instructions) + '</p>' : '') +
                  '<div class="task-meta" style="margin-top:10px"><span class="m">' + icon('clock') + 'About ' + esc(U.formatDuration(cur.duration)) + '</span>' + (behind ? '<span class="m" style="color:var(--warn-ink)">' + icon('info') + U.plural(behind, 'day') + ' behind plan — no problem, just carry on</span>' : '') + '</div>' +
                  '<div class="row" style="margin-top:18px;flex-wrap:wrap"><button class="btn btn-primary btn-lg" type="button" data-ch-done="' + cur.day + '"' + (paused ? ' disabled' : '') + '>' + icon('check') + 'Mark day ' + cur.day + ' done</button>' +
                  '<button class="btn" type="button" data-ch-skip="' + cur.day + '"' + (paused ? ' disabled' : '') + '>' + icon('skip-forward') + 'Skip</button>' +
                  '<button class="btn btn-ghost" type="button" data-ch-day="' + cur.day + '"' + (paused ? ' disabled' : '') + '>' + icon('calendar-clock') + 'Reschedule</button>' +
                  '<a class="btn btn-ghost" href="#/low-energy">' + icon('timer') + 'Use a timer</a></div></section>'
                : '<section class="card">' + UI.emptyState({ icon: 'trophy', title: 'All days handled', text: 'Every day is done or skipped.' }) + '</section>') +

              '<section class="card"><div class="card-head"><div><h2>Challenge calendar</h2><p class="card-sub">Tap a day to see it, mark it, skip it or move it</p></div></div><div class="card-body">' +
                '<div class="ch-grid">' + c.days.map((d) => {
                  const cls = d.status === 'completed' ? 'is-done' : d.status === 'skipped' ? 'is-skipped' : (cur && d.day === cur.day ? 'is-current' : (d.scheduledDate && d.scheduledDate < today ? 'is-late' : ''));
                  return '<button class="ch-tile ' + cls + '" type="button" data-ch-day="' + d.day + '"><span class="sr-only">Day </span>' +
                    '<span class="ch-n">' + d.day + '</span>' + (d.status === 'completed' ? icon('check') : d.status === 'skipped' ? icon('skip-forward') : '<span class="ch-d">' + (d.scheduledDate ? esc(U.formatDate(d.scheduledDate, { short: true })) : '') + '</span>') +
                    '<span class="ch-t">' + esc(d.title) + '</span><span class="sr-only">, ' + (d.status === 'completed' ? 'done' : d.status === 'skipped' ? 'skipped' : cur && d.day === cur.day ? 'current day' : 'upcoming') + '</span></button>';
                }).join('') + '</div>' +
                '<div class="cal-legend" style="border:0;padding:12px 0 0"><span><i class="lg" style="background:var(--success)"></i>Done</span><span><i class="lg lg-due"></i>Current</span><span><i class="lg" style="background:var(--bg-2);border:1px dashed var(--text-3)"></i>Skipped</span><span><i class="lg lg-projected"></i>Upcoming</span></div>' +
              '</div></section>' +
            '</div>' +
            '<div class="stack">' +
              '<section class="card card-pad"><div class="row" style="gap:18px">' + UI.ring(p.pct, 96, 10) +
                '<div class="stack" style="gap:8px;flex:1"><div class="row-between text-sm"><span class="muted">Completed</span><strong>' + p.done + '</strong></div><div class="row-between text-sm"><span class="muted">Skipped</span><strong>' + p.skipped + '</strong></div>' +
                '<div class="row-between text-sm"><span class="muted">Remaining</span><strong>' + p.remaining + '</strong></div><div class="row-between text-sm"><span class="muted">Planned finish</span><strong>' + (lastPending ? esc(U.formatDate(lastPending, { short: true })) : '—') + '</strong></div></div></div>' +
                (due > 1 ? '<p class="hint" style="margin-top:12px">' + U.plural(due, 'day') + ' are ready now. Do one, skip what doesn’t apply, or move days to later.</p>' : '') + '</section>' +
              '<section class="card"><div class="card-head"><div><h2>Weekly progress</h2></div></div><div class="card-body"><div class="rp-list">' +
                weeksOf(c).map((wk, i) => { const dn = wk.filter((d) => d.status === 'completed').length; return '<div><div class="rp-top text-sm"><span class="rp-name">Week ' + (i + 1) + (c.kind === 'default' && WEEK_NAMES[i] ? ' · ' + WEEK_NAMES[i] : '') + '</span><span class="rp-num">' + dn + '/' + wk.length + '</span></div>' + UI.progressBar(U.pct(dn, wk.length), { cls: 'thin success' }) + '</div>'; }).join('') +
              '</div></div></section>' +
              historyCard(s) +
            '</div>' +
          '</div>';
      }

      el.innerHTML = '<div class="view" id="chView">' + html + '</div>';
      const v = el.querySelector('#chView');
      v.addEventListener('click', (e) => {
        const a = e.target.closest('[data-ch]');
        if (a) {
          const act = a.getAttribute('data-ch');
          if (act === 'start') start();
          else if (act === 'custom') openCustom();
          else if (act === 'pause') pause();
          else if (act === 'resume') resume();
          else if (act === 'menu') challengeMenu(a);
          return;
        }
        const dn = e.target.closest('[data-ch-done]'); if (dn) { setDayStatus(Number(dn.getAttribute('data-ch-done')), 'completed'); return; }
        const sk = e.target.closest('[data-ch-skip]'); if (sk) { setDayStatus(Number(sk.getAttribute('data-ch-skip')), 'skipped'); return; }
        const dy = e.target.closest('[data-ch-day]'); if (dy) openDay(Number(dy.getAttribute('data-ch-day')));
      });
    },
  };

  HRP.declutter = { view, current, progress, currentDay, start, pause, resume, setDayStatus, reschedule, restart, end };
})(window);
