/* ==========================================================================
   tasks.js — task model (selectors + actions), recurrence engine, shared task
   rendering, the task form, and the Task Manager view.

   Data model decision
   -------------------
   • A task record is the *definition* (title, room, recurrence…) and carries
     its *current occurrence* in dueDate.
   • Completing a recurring task writes an immutable entry to state.history
     (the occurrence that was done), then advances dueDate to the next
     occurrence. No new task rows are created, so duplicates are impossible.
   • Undo restores the previous occurrence from that history entry.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui;
  const { esc, icon } = U;
  const db = () => HRP.db;

  /* ======================= Selectors ======================= */
  const isRecurring = (t) => t.recurrence && t.recurrence.type !== 'none';

  /** Done "for now": one-off tasks marked completed, or recurring tasks whose
      current occurrence was completed (next one not yet due). */
  function isDone(t, today) {
    const d = today || U.today();
    if (!isRecurring(t)) return t.status === 'completed';
    return !!t.lastCompletedAt && (!t.dueDate || t.dueDate > d);
  }
  const isOverdue = (t, today) => { const d = today || U.today(); return !isDone(t, d) && !!t.dueDate && t.dueDate < d; };
  const isDueToday = (t, today) => { const d = today || U.today(); return !isDone(t, d) && t.dueDate === d; };
  const isUpcoming = (t, today) => { const d = today || U.today(); return !isDone(t, d) && !!t.dueDate && t.dueDate > d; };

  /** Effective status for display: completed / overdue / in_progress / not_started. */
  function statusOf(t, today) {
    if (isDone(t, today)) return 'completed';
    if (isOverdue(t, today)) return 'overdue';
    return t.status === 'in_progress' ? 'in_progress' : 'not_started';
  }

  function roomById(id, state) { return (state || db().state).rooms.find((r) => r.id === id) || null; }
  function roomName(id, state) { const r = roomById(id, state); return r ? r.name : 'Unassigned'; }

  function summary(state) {
    const s = state || db().state;
    const d = U.today();
    let done = 0, overdue = 0, today = 0, upcoming = 0;
    s.tasks.forEach((t) => {
      if (isDone(t, d)) done++;
      else if (t.dueDate && t.dueDate < d) overdue++;
      else if (t.dueDate === d) today++;
      else upcoming++;
    });
    const total = s.tasks.length;
    return { total, done, pending: total - done, overdue, today, upcoming, pct: U.pct(done, total) };
  }

  function roomStats(roomId, state) {
    const s = state || db().state;
    const d = U.today();
    const tasks = s.tasks.filter((t) => t.roomId === roomId);
    const done = tasks.filter((t) => isDone(t, d)).length;
    let last = null;
    s.history.forEach((h) => { if (h.roomId === roomId && (h.type === 'task.completed' || h.type === 'room.reset') && (!last || h.at > last)) last = h.at; });
    let next = null;
    tasks.forEach((t) => { if (!isDone(t, d) && t.dueDate && (!next || t.dueDate < next)) next = t.dueDate; });
    const overdue = tasks.filter((t) => isOverdue(t, d)).length;
    return { total: tasks.length, done, pct: U.pct(done, tasks.length), lastCleaned: last, nextDue: next, overdue };
  }

  function recurrenceLabel(r) {
    if (!r || r.type === 'none') return '';
    if (r.type === 'custom') {
      const n = r.interval || 1;
      return 'Every ' + (n === 1 ? r.unit : n + ' ' + r.unit + 's');
    }
    return (db().RECURRENCE.find((x) => x.value === r.type) || {}).label || '';
  }

  /* ======================= Recurrence engine ======================= */
  function step(dateStr, r) {
    const anchor = r.anchorDay;
    switch (r.type) {
      case 'daily': return U.addDays(dateStr, 1);
      case 'weekly': return U.addDays(dateStr, 7);
      case 'biweekly': return U.addDays(dateStr, 14);
      case 'monthly': return U.addMonths(dateStr, 1, anchor);
      case 'quarterly': return U.addMonths(dateStr, 3, anchor);
      case 'yearly': return U.addMonths(dateStr, 12, anchor);
      case 'custom': {
        const n = r.interval || 1;
        if (r.unit === 'day') return U.addDays(dateStr, n);
        if (r.unit === 'week') return U.addDays(dateStr, 7 * n);
        if (r.unit === 'month') return U.addMonths(dateStr, n, anchor);
        return U.addMonths(dateStr, 12 * n, anchor);
      }
      default: return null;
    }
  }

  /**
   * Next due date after completing the current occurrence.
   * Steps forward from the current due date and skips any dates that are
   * already in the past, so finishing a late task never schedules the next
   * one in the past (and never produces a backlog of duplicates).
   */
  function nextDueDate(task, todayStr) {
    const d = todayStr || U.today();
    const base = task.dueDate || d;
    let next = step(base, task.recurrence);
    let guard = 0;
    while (next && next <= d && guard++ < 2000) next = step(next, task.recurrence);
    return next;
  }

  function usesAnchor(r) {
    return r && (r.type === 'monthly' || r.type === 'quarterly' || r.type === 'yearly' || (r.type === 'custom' && (r.unit === 'month' || r.unit === 'year')));
  }

  /* ======================= Calendar occurrences =======================
     Pending items come from task definitions (current due date, plus projected
     future repeats); completed items come from history. Projections are
     display-only and never stored, so they can't create duplicates. */
  function occurrences(start, end, state) {
    const s = state || db().state;
    const d = U.today();
    const out = [];
    s.history.forEach((h) => {
      if (h.type !== 'task.completed' || h.date < start || h.date > end) return;
      out.push({ date: h.date, kind: 'done', history: h, task: s.tasks.find((t) => t.id === h.taskId) || null, title: h.title, roomId: h.roomId });
    });
    s.tasks.forEach((t) => {
      if (!t.dueDate) return;
      const rec = isRecurring(t);
      if (rec || !isDone(t, d)) {
        if (t.dueDate >= start && t.dueDate <= end) out.push({ date: t.dueDate, kind: t.dueDate < d ? 'overdue' : 'due', task: t, title: t.title, roomId: t.roomId });
      }
      if (rec) {
        let next = step(t.dueDate, t.recurrence);
        let guard = 0;
        while (next && next <= end && guard++ < 500) {
          if (next >= start) out.push({ date: next, kind: 'projected', task: t, title: t.title, roomId: t.roomId });
          next = step(next, t.recurrence);
        }
      }
    });
    const rank = { overdue: 0, due: 1, projected: 2, done: 3 };
    const pr = { high: 0, medium: 1, low: 2 };
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || rank[a.kind] - rank[b.kind] || ((a.task && b.task) ? pr[a.task.priority] - pr[b.task.priority] : 0));
  }

  /* ======================= Actions ======================= */
  function cleanInput(data) {
    const rec = Object.assign({ type: 'none' }, data.recurrence || {});
    return {
      title: String(data.title || '').trim().slice(0, 140),
      description: String(data.description || '').slice(0, 1000),
      roomId: data.roomId || null,
      category: data.category || 'Cleaning',
      priority: data.priority || 'medium',
      dueDate: U.isValidDate(data.dueDate) ? data.dueDate : null,
      duration: Math.max(0, Math.min(1440, Math.round(Number(data.duration) || 0))),
      recurrence: rec,
      status: data.status || 'not_started',
      notes: String(data.notes || '').slice(0, 2000),
    };
  }

  function applyRecurrenceDefaults(t) {
    if (isRecurring(t)) {
      if (!t.dueDate) t.dueDate = U.today();
      if (usesAnchor(t.recurrence)) t.recurrence.anchorDay = U.parseDate(t.dueDate).getDate();
      else delete t.recurrence.anchorDay;
    }
  }

  function create(data, opts) {
    const now = U.nowISO();
    const t = Object.assign({ id: U.uid('task'), createdAt: now, updatedAt: now, completedAt: null, lastCompletedAt: null, source: 'user' }, cleanInput(data));
    applyRecurrenceDefaults(t);
    const wantsComplete = t.status === 'completed';
    if (wantsComplete) t.status = 'not_started';
    db().update((s) => {
      s.tasks.push(t);
      if (wantsComplete) completeInDraft(s, t.id);
    }, { scope: 'tasks', silent: opts && opts.silent });
    return t.id;
  }

  function update(id, data) {
    const patch = cleanInput(data);
    db().update((s) => {
      const t = s.tasks.find((x) => x.id === id);
      if (!t) return;
      const wasDone = isDone(t);
      const wantsComplete = patch.status === 'completed';
      // Un-completing through the form behaves like Undo (restores the occurrence).
      if (wasDone && !wantsComplete) {
        const dateUnchanged = patch.dueDate === t.dueDate;
        undoInDraft(s, id);
        if (dateUnchanged) patch.dueDate = t.dueDate;
      }
      const keepCompleted = wasDone && wantsComplete && !isRecurring(Object.assign({}, t, patch));
      Object.assign(t, patch, { updatedAt: U.nowISO() });
      // "completed" is never stored on recurring tasks; completion goes through completeInDraft.
      if (t.status === 'completed' && !keepCompleted) t.status = 'not_started';
      applyRecurrenceDefaults(t);
      // (Rescheduling a recurring task to today or earlier re-opens it automatically,
      //  because isDone() requires its next due date to be in the future.)
      if (wantsComplete && !wasDone) completeInDraft(s, id);
    }, { scope: 'tasks' });
  }

  function completeInDraft(s, id) {
    const t = s.tasks.find((x) => x.id === id);
    if (!t || isDone(t)) return null;
    const now = U.nowISO();
    const room = s.rooms.find((r) => r.id === t.roomId);
    const entry = {
      id: U.uid('h'),
      type: 'task.completed',
      at: now,
      date: U.today(),
      taskId: t.id,
      roomId: t.roomId,
      title: t.title,
      roomName: room ? room.name : '',
      duration: t.duration,
      occurrenceDate: t.dueDate,
      prevDueDate: t.dueDate,
      prevLastCompletedAt: t.lastCompletedAt,
      prevStatus: t.status,
      recurring: isRecurring(t),
    };
    s.history.push(entry);
    t.lastCompletedAt = now;
    t.updatedAt = now;
    if (isRecurring(t)) {
      t.dueDate = nextDueDate(t);
      t.status = 'not_started';
      t.completedAt = null;
    } else {
      t.status = 'completed';
      t.completedAt = now;
    }
    return entry.id;
  }

  function undoInDraft(s, id) {
    const t = s.tasks.find((x) => x.id === id);
    if (!t) return false;
    let idx = -1;
    for (let i = s.history.length - 1; i >= 0; i--) {
      if (s.history[i].taskId === id && s.history[i].type === 'task.completed') { idx = i; break; }
    }
    const recurring = isRecurring(t);
    if (!recurring && t.status !== 'completed') return false;
    if (idx === -1) {
      if (recurring) return false;
      t.status = 'not_started'; t.completedAt = null; t.updatedAt = U.nowISO();
      return true;
    }
    const h = s.history[idx];
    s.history.splice(idx, 1);
    t.dueDate = h.prevDueDate;
    t.lastCompletedAt = h.prevLastCompletedAt || null;
    t.status = h.prevStatus && h.prevStatus !== 'completed' ? h.prevStatus : 'not_started';
    t.completedAt = null;
    t.updatedAt = U.nowISO();
    return true;
  }

  function complete(id, opts) {
    const t = db().state.tasks.find((x) => x.id === id);
    if (!t) return;
    db().update((s) => completeInDraft(s, id), { scope: 'tasks' });
    if (!opts || !opts.quiet) {
      UI.celebrate();
      const after = db().state.tasks.find((x) => x.id === id);
      const msg = isRecurring(after) ? 'Nice work. Next one: ' + nextLabel(after.dueDate) : 'Nice work — task done';
      UI.toast(msg, { action: { label: 'Undo', onClick: () => undo(id, { quiet: true }) } });
    }
  }

  function undo(id, opts) {
    let ok = false;
    db().update((s) => { ok = undoInDraft(s, id); }, { scope: 'tasks' });
    if (ok && (!opts || !opts.quiet)) UI.toast('Marked as not done', { icon: 'undo-2' });
  }

  function toggle(id) {
    const t = db().state.tasks.find((x) => x.id === id);
    if (!t) return;
    if (isDone(t)) undo(id); else complete(id);
  }

  function setStatus(id, status) {
    db().update((s) => {
      const t = s.tasks.find((x) => x.id === id);
      if (t && !isDone(t)) { t.status = status; t.updatedAt = U.nowISO(); }
    }, { scope: 'tasks' });
  }

  /** Move a task's current occurrence to a new date (future repeats follow it). */
  function reschedule(id, date, opts) {
    if (!U.isValidDate(date)) return;
    db().update((s) => {
      const t = s.tasks.find((x) => x.id === id);
      if (!t) return;
      t.dueDate = date;
      t.updatedAt = U.nowISO();
      applyRecurrenceDefaults(t);
    }, { scope: 'tasks' });
    if (!opts || !opts.quiet) UI.toast('Moved to ' + U.relativeDay(date).replace(/^(\d+) days overdue$/, U.formatDate(date, { short: true })), { icon: 'calendar-clock' });
  }

  function openReschedule(id) {
    const t = db().state.tasks.find((x) => x.id === id);
    if (!t) return;
    const d = U.today();
    const quick = [['Today', d], ['Tomorrow', U.addDays(d, 1)], ['In 3 days', U.addDays(d, 3)], ['Next week', U.addDays(d, 7)]];
    UI.modal({
      size: 'sm',
      title: 'Reschedule task',
      subtitle: t.title,
      body: '<div class="row" style="flex-wrap:wrap;gap:8px">' + quick.map(([l, v]) => '<button class="btn btn-sm" type="button" data-quick="' + v + '">' + l + '</button>').join('') + '</div>' +
        '<form id="rsForm" novalidate><div class="field"><label class="label" for="rs-date">Or pick a date</label><input class="input" type="date" id="rs-date" name="date" value="' + esc(t.dueDate || d) + '"></div></form>' +
        (isRecurring(t) ? '<p class="hint">' + icon('repeat') + ' Future repeats will follow the new date.</p>' : ''),
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="rsForm">Move task</button>',
      onMount(el, close) {
        el.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => { reschedule(id, b.getAttribute('data-quick')); close('saved'); }));
        el.querySelector('#rsForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const v = el.querySelector('#rs-date').value;
          if (!U.isValidDate(v)) { UI.fieldError(e.target, 'date', 'Pick a valid date.'); return; }
          reschedule(id, v); close('saved');
        });
      },
    });
  }

  function duplicate(id) {
    const t = db().state.tasks.find((x) => x.id === id);
    if (!t) return;
    const copy = U.deepClone(t);
    copy.title = (t.title + ' (copy)').slice(0, 140);
    copy.status = 'not_started';
    create(copy);
    UI.toast('Task duplicated', { icon: 'copy' });
  }

  async function remove(id) {
    const t = db().state.tasks.find((x) => x.id === id);
    if (!t) return;
    const ok = await UI.confirm({
      title: 'Delete this task?',
      message: '“' + t.title + '” will be removed. Its past completions stay in your history.',
      confirmLabel: 'Delete task',
    });
    if (!ok) return;
    db().update((s) => { s.tasks = s.tasks.filter((x) => x.id !== id); }, { scope: 'tasks' });
    UI.toast('Task deleted', { icon: 'trash-2' });
  }

  function bulkComplete(ids) {
    const done = [];
    db().update((s) => { ids.forEach((id) => { if (completeInDraft(s, id)) done.push(id); }); }, { scope: 'tasks' });
    if (done.length) {
      UI.toast(U.plural(done.length, 'task') + ' completed', {
        action: { label: 'Undo', onClick: () => db().update((s) => { done.slice().reverse().forEach((id) => undoInDraft(s, id)); }, { scope: 'tasks' }) },
      });
    }
    return done.length;
  }

  async function bulkDelete(ids) {
    const ok = await UI.confirm({ title: 'Delete ' + U.plural(ids.length, 'task') + '?', message: 'This cannot be undone. Past completions stay in your history.', confirmLabel: 'Delete' });
    if (!ok) return false;
    const set = new Set(ids);
    db().update((s) => { s.tasks = s.tasks.filter((t) => !set.has(t.id)); }, { scope: 'tasks' });
    UI.toast(U.plural(ids.length, 'task') + ' deleted', { icon: 'trash-2' });
    return true;
  }

  /* ======================= Task form ======================= */
  const DURATIONS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];

  function openForm(id, defaults) {
    const s = db().state;
    const existing = id ? s.tasks.find((t) => t.id === id) : null;
    const t = existing || Object.assign({
      title: '', description: '', roomId: '', category: 'Cleaning', priority: 'medium',
      dueDate: U.today(), duration: 10, recurrence: { type: 'none' }, status: 'not_started', notes: '',
    }, defaults || {});
    const rec = t.recurrence || { type: 'none' };
    const roomOpts = [{ value: '', label: 'No room' }].concat(s.rooms.map((r) => ({ value: r.id, label: r.name })));
    const durOpts = DURATIONS.indexOf(t.duration) === -1 ? DURATIONS.concat([t.duration]).sort((a, b) => a - b) : DURATIONS;
    const status = existing ? (isDone(existing) ? 'completed' : existing.status) : t.status;
    const hasMore = !!(t.description || t.notes || (existing && existing.status !== 'not_started'));

    const body =
      '<form id="taskForm" novalidate>' +
        '<div class="field"><label class="label" for="tf-title">Task</label>' +
          '<input class="input" id="tf-title" name="title" maxlength="140" required placeholder="e.g. Wipe kitchen counters" value="' + esc(t.title) + '"></div>' +
        '<div class="field-row" style="margin-top:16px">' +
          '<div class="field"><label class="label" for="tf-room">Room</label><select class="select" id="tf-room" name="roomId">' + UI.options(roomOpts, t.roomId || '') + '</select></div>' +
          '<div class="field"><label class="label" for="tf-priority">Priority</label><select class="select" id="tf-priority" name="priority">' + UI.options(db().PRIORITIES, t.priority) + '</select></div>' +
        '</div>' +
        '<div class="field-row" style="margin-top:16px">' +
          '<div class="field"><label class="label" for="tf-due">Due date <span class="opt">(optional)</span></label><input class="input" type="date" id="tf-due" name="dueDate" value="' + esc(t.dueDate || '') + '"></div>' +
          '<div class="field"><label class="label" for="tf-dur">Estimated time</label><select class="select" id="tf-dur" name="duration">' +
            UI.options(durOpts.map((m) => ({ value: m, label: m ? U.formatDuration(m) : 'Not set' })), t.duration) + '</select></div>' +
        '</div>' +
        '<div class="field" style="margin-top:16px"><label class="label" for="tf-rec">Repeat</label><select class="select" id="tf-rec" name="recType">' + UI.options(db().RECURRENCE, rec.type) + '</select>' +
          '<span class="hint" id="tf-rec-hint"></span></div>' +
        '<div class="field-row" id="tf-custom" style="margin-top:12px"' + (rec.type === 'custom' ? '' : ' hidden') + '>' +
          '<div class="field"><label class="label" for="tf-int">Every</label><input class="input" type="number" min="1" max="365" id="tf-int" name="recInterval" value="' + esc(rec.interval || 2) + '"></div>' +
          '<div class="field"><label class="label" for="tf-unit">Unit</label><select class="select" id="tf-unit" name="recUnit">' +
            UI.options([{ value: 'day', label: 'Days' }, { value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }, { value: 'year', label: 'Years' }], rec.unit || 'week') + '</select></div>' +
        '</div>' +
        '<details class="more" style="margin-top:18px"' + (hasMore ? ' open' : '') + '><summary>' + icon('chevron-right') + 'More details</summary><div class="more-body">' +
          '<div class="field-row">' +
            '<div class="field"><label class="label" for="tf-cat">Category</label><select class="select" id="tf-cat" name="category">' + UI.options(db().TASK_CATEGORIES, t.category) + '</select></div>' +
            '<div class="field"><label class="label" for="tf-status">Status</label><select class="select" id="tf-status" name="status">' + UI.options(db().STATUSES, status) + '</select></div>' +
          '</div>' +
          '<div class="field"><label class="label" for="tf-desc">Description <span class="opt">(optional)</span></label><textarea class="textarea" id="tf-desc" name="description" maxlength="1000" rows="2" placeholder="Break it down: what does “done” look like?">' + esc(t.description) + '</textarea></div>' +
          '<div class="field"><label class="label" for="tf-notes">Notes <span class="opt">(optional)</span></label><textarea class="textarea" id="tf-notes" name="notes" maxlength="2000" rows="2">' + esc(t.notes) + '</textarea></div>' +
        '</div></details>' +
      '</form>';

    UI.modal({
      title: existing ? 'Edit task' : 'New task',
      subtitle: existing ? null : 'Small and specific works best.',
      body,
      footer:
        (existing ? '<button class="btn btn-ghost" type="button" data-del>' + icon('trash-2') + 'Delete</button><span class="spacer"></span>' : '') +
        '<button class="btn" type="button" data-close>Cancel</button>' +
        '<button class="btn btn-primary" type="submit" form="taskForm">' + (existing ? 'Save changes' : 'Add task') + '</button>',
      initialFocus: '#tf-title',
      onMount(el, close) {
        const form = el.querySelector('#taskForm');
        const recSel = form.querySelector('#tf-rec');
        const hint = form.querySelector('#tf-rec-hint');
        const updateHint = () => {
          form.querySelector('#tf-custom').hidden = recSel.value !== 'custom';
          hint.textContent = recSel.value !== 'none' ? 'When you complete it, the next one is scheduled automatically.' : '';
        };
        recSel.addEventListener('change', updateHint);
        updateHint();
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', () => { close(); remove(id); });

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(form);
          const title = String(f.get('title') || '').trim();
          let valid = true;
          if (!title) valid = UI.fieldError(form, 'title', 'Give the task a short name.');
          const due = String(f.get('dueDate') || '');
          if (due && !U.isValidDate(due)) valid = UI.fieldError(form, 'dueDate', 'Enter a valid date.');
          const recType = String(f.get('recType'));
          const recurrence = { type: recType };
          if (recType === 'custom') {
            const n = Math.round(Number(f.get('recInterval')));
            if (!(n >= 1 && n <= 365)) valid = UI.fieldError(form, 'recInterval', 'Use a number from 1 to 365.');
            recurrence.interval = n; recurrence.unit = String(f.get('recUnit'));
          }
          if (!valid) { form.querySelector('[aria-invalid="true"]').focus(); return; }
          const data = {
            title, roomId: String(f.get('roomId') || '') || null, priority: String(f.get('priority')),
            dueDate: due || null, duration: Number(f.get('duration')), recurrence,
            category: String(f.get('category')), status: String(f.get('status')),
            description: String(f.get('description') || ''), notes: String(f.get('notes') || ''),
          };
          if (existing) { update(id, data); UI.toast('Task updated'); }
          else { create(data); UI.toast('Task added', { icon: 'plus' }); }
          close('saved');
        });
      },
    });
  }

  /* ======================= Shared rendering ======================= */
  /** "today"/"tomorrow" in running text; weekdays and dates keep their capitals. */
  function nextLabel(dateStr) {
    const r = U.relativeDay(dateStr);
    return r === 'Today' || r === 'Tomorrow' ? r.toLowerCase() : r;
  }

  function dueMeta(t, d) {
    if (isDone(t, d)) {
      if (isRecurring(t) && t.dueDate) return '<span class="m">' + icon('calendar-clock') + 'Next ' + esc(nextLabel(t.dueDate)) + '</span>';
      return t.completedAt ? '<span class="m">' + icon('circle-check') + 'Done ' + esc(U.formatDate(U.toISODate(new Date(t.completedAt)), { short: true })) + '</span>' : '';
    }
    if (!t.dueDate) return '';
    const cls = t.dueDate < d ? ' overdue' : (t.dueDate === d ? ' today' : '');
    return '<span class="m' + cls + '">' + icon(t.dueDate < d ? 'circle-alert' : 'calendar') + esc(U.relativeDay(t.dueDate)) + '</span>';
  }

  /**
   * Render one task row. opts: { showRoom, selecting, selected, compact }
   * Behaviour is wired by the global delegated handlers below.
   */
  function renderItem(t, opts) {
    const o = opts || {};
    const d = U.today();
    const done = isDone(t, d);
    const leading = o.selecting
      ? '<label class="check"><input type="checkbox" data-task-select="' + esc(t.id) + '" data-fk="sel-' + esc(t.id) + '"' + (o.selected ? ' checked' : '') + ' aria-label="Select ' + esc(t.title) + '">' + icon('check') + '</label>'
      : '<label class="check check-lg"><input type="checkbox" data-task-toggle="' + esc(t.id) + '" data-fk="chk-' + esc(t.id) + '"' + (done ? ' checked' : '') + ' aria-label="Mark ' + esc(t.title) + (done ? ' as not done' : ' as done') + '">' + icon('check') + '</label>';
    return '<li class="task-item' + (done ? ' done' : '') + (o.selected ? ' selected' : '') + '">' + leading +
      '<div class="task-main">' +
        '<button class="task-title-btn task-title" type="button" data-task-edit="' + esc(t.id) + '">' + esc(t.title) + '</button>' +
        '<div class="task-meta">' +
          (o.showRoom !== false ? '<span class="m">' + icon(t.roomId ? (roomById(t.roomId) || {}).icon || 'house' : 'inbox') + esc(roomName(t.roomId)) + '</span>' : '') +
          dueMeta(t, d) +
          (t.duration ? '<span class="m">' + icon('clock') + esc(U.formatDuration(t.duration)) + '</span>' : '') +
          (isRecurring(t) ? '<span class="m">' + icon('repeat') + esc(recurrenceLabel(t.recurrence)) + '</span>' : '') +
          (!done && t.status === 'in_progress' ? '<span class="badge badge-info">In progress</span>' : '') +
        '</div>' +
      '</div>' +
      (o.compact ? '' : '<span class="hide-sm">' + UI.priorityBadge(t.priority) + '</span>') +
      '<div class="task-actions">' +
        '<button class="icon-btn icon-btn-sm hide-sm" type="button" data-task-edit="' + esc(t.id) + '" aria-label="Edit ' + esc(t.title) + '">' + icon('pencil') + '</button>' +
        '<button class="icon-btn icon-btn-sm" type="button" data-task-menu="' + esc(t.id) + '" aria-label="More actions for ' + esc(t.title) + '" aria-haspopup="menu">' + icon('ellipsis') + '</button>' +
      '</div>' +
    '</li>';
  }

  function openTaskMenu(anchor, id) {
    const t = db().state.tasks.find((x) => x.id === id);
    if (!t) return;
    const done = isDone(t);
    const items = [
      { label: 'Edit', icon: 'pencil', onClick: () => openForm(id) },
      { label: done ? 'Mark as not done' : 'Mark as done', icon: done ? 'undo-2' : 'circle-check', onClick: () => toggle(id) },
    ];
    if (!done) items.push(t.status === 'in_progress'
      ? { label: 'Mark as not started', icon: 'circle', onClick: () => setStatus(id, 'not_started') }
      : { label: 'Mark as in progress', icon: 'loader', onClick: () => setStatus(id, 'in_progress') });
    items.push({ label: 'Reschedule', icon: 'calendar-clock', onClick: () => openReschedule(id) });
    items.push({ label: 'Duplicate', icon: 'copy', onClick: () => duplicate(id) });
    if (t.roomId) items.push({ label: 'Open room', icon: 'door-open', onClick: () => HRP.router.go('/rooms/' + t.roomId) });
    items.push({ sep: true }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(id) });
    UI.menu(anchor, items);
  }

  /* Global delegated handlers: any view rendering task items gets behaviour for free. */
  document.addEventListener('change', (e) => {
    const tog = e.target.closest('[data-task-toggle]');
    if (tog) toggle(tog.getAttribute('data-task-toggle'));
  });
  document.addEventListener('click', (e) => {
    const edit = e.target.closest('[data-task-edit]');
    if (edit) { openForm(edit.getAttribute('data-task-edit')); return; }
    const m = e.target.closest('[data-task-menu]');
    if (m) openTaskMenu(m, m.getAttribute('data-task-menu'));
  });

  /* ======================= Task Manager view ======================= */
  const tm = { filter: 'all', q: '', room: '', priority: '', sort: 'due', selecting: false, selected: new Set() };
  const FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'today', label: 'Today' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'completed', label: 'Completed' },
  ];
  const PRI_RANK = { high: 0, medium: 1, low: 2 };

  function filterFn(id, d) {
    switch (id) {
      case 'today': return (t) => isDueToday(t, d);
      case 'upcoming': return (t) => isUpcoming(t, d) || (!isDone(t, d) && !t.dueDate);
      case 'overdue': return (t) => isOverdue(t, d);
      case 'completed': return (t) => isDone(t, d);
      default: return () => true;
    }
  }

  function sorter(key, s) {
    const byDue = (a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : (a.dueDate || '9999') > (b.dueDate || '9999') ? 1 : 0;
    const byPri = (a, b) => PRI_RANK[a.priority] - PRI_RANK[b.priority];
    const d = U.today();
    const doneLast = (a, b) => Number(isDone(a, d)) - Number(isDone(b, d));
    switch (key) {
      case 'priority': return (a, b) => doneLast(a, b) || byPri(a, b) || byDue(a, b);
      case 'title': return (a, b) => a.title.localeCompare(b.title);
      case 'room': return (a, b) => roomName(a.roomId, s).localeCompare(roomName(b.roomId, s)) || byDue(a, b);
      case 'created': return (a, b) => (a.createdAt < b.createdAt ? 1 : -1);
      default: return (a, b) => doneLast(a, b) || byDue(a, b) || byPri(a, b);
    }
  }

  function visibleTasks() {
    const s = db().state;
    const d = U.today();
    const q = tm.q.trim().toLowerCase();
    return s.tasks
      .filter(filterFn(tm.filter, d))
      .filter((t) => !tm.room || (tm.room === '__none' ? !t.roomId : t.roomId === tm.room))
      .filter((t) => !tm.priority || t.priority === tm.priority)
      .filter((t) => !q || (t.title + ' ' + t.description + ' ' + t.notes + ' ' + t.category + ' ' + roomName(t.roomId, s)).toLowerCase().indexOf(q) !== -1)
      .sort(sorter(tm.sort, s));
  }

  function statusBadge(t) {
    const st = statusOf(t);
    const map = {
      completed: '<span class="badge badge-success">' + icon('check') + 'Completed</span>',
      overdue: '<span class="badge badge-danger">Overdue</span>',
      in_progress: '<span class="badge badge-info">In progress</span>',
      not_started: '<span class="badge badge-outline">Not started</span>',
    };
    return map[st];
  }

  function renderTable(list) {
    const d = U.today();
    const th = (key, label) => '<th scope="col"><button type="button" data-sort="' + key + '" aria-label="Sort by ' + label + '">' + label + (tm.sort === key ? icon('arrow-down') : '') + '</button></th>';
    return '<div class="table-wrap table-desktop"><table class="table"><thead><tr>' +
      '<th class="col-check" scope="col"><span class="sr-only">' + (tm.selecting ? 'Select' : 'Done') + '</span></th>' +
      th('title', 'Task') + th('room', 'Room') + th('priority', 'Priority') + th('due', 'Due') +
      '<th scope="col">Time</th><th scope="col">Status</th><th class="col-actions" scope="col"><span class="sr-only">Actions</span></th>' +
      '</tr></thead><tbody>' +
      list.map((t) => {
        const done = isDone(t, d);
        const sel = tm.selected.has(t.id);
        const lead = tm.selecting
          ? '<label class="check"><input type="checkbox" data-task-select="' + esc(t.id) + '" data-fk="tsel-' + esc(t.id) + '"' + (sel ? ' checked' : '') + ' aria-label="Select ' + esc(t.title) + '">' + icon('check') + '</label>'
          : '<label class="check"><input type="checkbox" data-task-toggle="' + esc(t.id) + '" data-fk="tchk-' + esc(t.id) + '"' + (done ? ' checked' : '') + ' aria-label="Mark ' + esc(t.title) + (done ? ' as not done' : ' as done') + '">' + icon('check') + '</label>';
        return '<tr class="' + (done ? 'done' : '') + (sel ? ' selected' : '') + '">' +
          '<td>' + lead + '</td>' +
          '<td><button class="task-title-btn" type="button" data-task-edit="' + esc(t.id) + '">' + U.highlight(t.title, tm.q) + '</button>' +
            '<div class="task-meta" style="margin-top:3px"><span class="m">' + esc(t.category) + '</span>' +
            (isRecurring(t) ? '<span class="m">' + icon('repeat') + esc(recurrenceLabel(t.recurrence)) + '</span>' : '') + '</div></td>' +
          '<td class="nowrap">' + esc(roomName(t.roomId)) + '</td>' +
          '<td>' + UI.priorityBadge(t.priority) + '</td>' +
          '<td class="nowrap"><div class="task-meta">' + (dueMeta(t, d) || '<span class="m">—</span>') + '</div></td>' +
          '<td class="nowrap muted">' + (t.duration ? esc(U.formatDuration(t.duration)) : '—') + '</td>' +
          '<td>' + statusBadge(t) + '</td>' +
          '<td class="col-actions"><div class="task-actions" style="justify-content:flex-end">' +
            '<button class="icon-btn icon-btn-sm" type="button" data-task-edit="' + esc(t.id) + '" aria-label="Edit ' + esc(t.title) + '">' + icon('pencil') + '</button>' +
            '<button class="icon-btn icon-btn-sm" type="button" data-task-menu="' + esc(t.id) + '" aria-label="More actions for ' + esc(t.title) + '" aria-haspopup="menu">' + icon('ellipsis') + '</button>' +
          '</div></td></tr>';
      }).join('') +
      '</tbody></table></div>';
  }

  function renderListArea(view) {
    const s = db().state;
    const list = visibleTasks();
    // Drop selections that are no longer visible.
    const visibleIds = new Set(list.map((t) => t.id));
    tm.selected.forEach((id) => { if (!visibleIds.has(id)) tm.selected.delete(id); });

    const bulk = view.querySelector('#tmBulk');
    bulk.hidden = !tm.selecting;
    if (tm.selecting) {
      bulk.querySelector('#tmSelCount').textContent = tm.selected.size + ' selected';
      bulk.querySelector('[data-bulk="complete"]').disabled = !tm.selected.size;
      bulk.querySelector('[data-bulk="delete"]').disabled = !tm.selected.size;
      bulk.querySelector('[data-bulk="all"]').textContent = tm.selected.size === list.length && list.length ? 'Clear selection' : 'Select all (' + list.length + ')';
    }

    const area = view.querySelector('#tmList');
    if (!s.tasks.length) {
      area.innerHTML = UI.emptyState({ icon: 'list-todo', title: 'No tasks yet', text: 'Start with one small thing — even “clear one surface” counts.', action: { id: 'add-task', label: 'Add your first task', icon: 'plus' } });
    } else if (!list.length) {
      const msg = { today: 'Nothing due today. Enjoy the breathing room.', overdue: 'Nothing overdue — you are caught up.', completed: 'Completed tasks will show up here.', upcoming: 'No upcoming tasks.' }[tm.filter];
      area.innerHTML = UI.emptyState({ compact: true, icon: tm.q ? 'search-x' : 'check-check', title: tm.q || tm.room || tm.priority ? 'No matching tasks' : (msg || 'No tasks'), text: tm.q || tm.room || tm.priority ? 'Try a different search or clear the filters.' : '' }) +
        (tm.q || tm.room || tm.priority ? '<div class="row" style="justify-content:center;margin-bottom:24px"><button class="btn btn-sm" type="button" data-action="clear-filters">Clear filters</button></div>' : '');
    } else {
      area.innerHTML = renderTable(list) +
        '<ul class="task-list cards-mobile">' + list.map((t) => renderItem(t, { selecting: tm.selecting, selected: tm.selected.has(t.id) })).join('') + '</ul>';
    }

    const d = U.today();
    view.querySelectorAll('[data-filter]').forEach((b) => {
      const id = b.getAttribute('data-filter');
      b.setAttribute('aria-selected', String(id === tm.filter));
      b.querySelector('.tab-count').textContent = s.tasks.filter(filterFn(id, d)).length;
    });
    view.querySelector('#tmCount').textContent = U.plural(list.length, 'task') + (list.length !== s.tasks.length ? ' of ' + s.tasks.length : '');
  }

  const managerView = {
    title: 'Task Manager',
    nav: 'tasks',
    render(el, params) {
      const s = db().state;
      const f = params.query.get('filter');
      if (f && FILTERS.some((x) => x.id === f)) tm.filter = f;
      const r = params.query.get('room');
      if (r !== null) tm.room = r;
      if (tm.room && tm.room !== '__none' && !s.rooms.some((x) => x.id === tm.room)) tm.room = '';
      const sum = summary(s);

      el.innerHTML =
        '<div class="view" id="tmView">' +
          '<div class="page-head"><div class="page-head-text"><h1>Task Manager</h1>' +
            '<p class="page-sub">' + (sum.total ? sum.pending + ' to do · ' + sum.done + ' done' + (sum.overdue ? ' · ' + sum.overdue + ' overdue' : '') : 'Every task in your home, in one calm list.') + '</p></div>' +
            '<div class="page-actions"><button class="btn btn-primary" type="button" data-action="add-task">' + icon('plus') + 'Add task</button></div></div>' +
          '<div class="card card-pad">' +
            '<div class="tabs" role="tablist" aria-label="Task filters" style="margin-bottom:16px">' +
              FILTERS.map((x) => '<button class="tab" type="button" role="tab" data-filter="' + x.id + '" aria-selected="false">' + x.label + ' <span class="tab-count"></span></button>').join('') +
            '</div>' +
            '<div class="toolbar">' +
              '<div class="search-field input-icon">' + icon('search') + '<label class="sr-only" for="tmSearch">Search tasks</label><input class="input" id="tmSearch" type="search" placeholder="Search tasks" value="' + esc(tm.q) + '" autocomplete="off"></div>' +
              '<label class="sr-only" for="tmRoom">Filter by room</label><select class="select" id="tmRoom">' + UI.options([{ value: '', label: 'All rooms' }, { value: '__none', label: 'Unassigned' }].concat(s.rooms.map((x) => ({ value: x.id, label: x.name }))), tm.room) + '</select>' +
              '<label class="sr-only" for="tmPri">Filter by priority</label><select class="select" id="tmPri">' + UI.options([{ value: '', label: 'Any priority' }].concat(db().PRIORITIES), tm.priority) + '</select>' +
              '<label class="sr-only" for="tmSort">Sort tasks</label><select class="select" id="tmSort">' + UI.options([{ value: 'due', label: 'Sort: Due date' }, { value: 'priority', label: 'Sort: Priority' }, { value: 'title', label: 'Sort: Title' }, { value: 'room', label: 'Sort: Room' }, { value: 'created', label: 'Sort: Newest' }], tm.sort) + '</select>' +
              '<button class="btn btn-sm' + (tm.selecting ? ' btn-sage' : '') + '" type="button" id="tmSelect" aria-pressed="' + tm.selecting + '">' + icon('list-checks') + (tm.selecting ? 'Done selecting' : 'Select') + '</button>' +
            '</div>' +
            '<div class="bulk-bar" id="tmBulk" hidden><strong id="tmSelCount">0 selected</strong>' +
              '<button class="btn btn-sm" type="button" data-bulk="all">Select all</button><span class="spacer"></span>' +
              '<button class="btn btn-sm" type="button" data-bulk="complete">' + icon('check-check') + 'Complete</button>' +
              '<button class="btn btn-sm" type="button" data-bulk="delete">' + icon('trash-2') + 'Delete</button></div>' +
            '<div id="tmList"></div>' +
            '<p class="text-xs muted" id="tmCount" style="margin-top:12px"></p>' +
          '</div>' +
        '</div>';

      const view = el.querySelector('#tmView');
      renderListArea(view);

      const rerender = () => renderListArea(view);
      view.querySelector('#tmSearch').addEventListener('input', U.debounce((e) => { tm.q = e.target.value; rerender(); }, 120));
      view.querySelector('#tmRoom').addEventListener('change', (e) => { tm.room = e.target.value; rerender(); });
      view.querySelector('#tmPri').addEventListener('change', (e) => { tm.priority = e.target.value; rerender(); });
      view.querySelector('#tmSort').addEventListener('change', (e) => { tm.sort = e.target.value; rerender(); });
      view.querySelector('#tmSelect').addEventListener('click', () => {
        tm.selecting = !tm.selecting; tm.selected.clear();
        HRP.router.render(false);
      });
      view.addEventListener('click', (e) => {
        const fb = e.target.closest('[data-filter]');
        if (fb) { tm.filter = fb.getAttribute('data-filter'); rerender(); return; }
        const sb = e.target.closest('[data-sort]');
        if (sb) { tm.sort = sb.getAttribute('data-sort'); view.querySelector('#tmSort').value = tm.sort; rerender(); return; }
        const a = e.target.closest('[data-action]');
        if (a && a.getAttribute('data-action') === 'add-task') { openForm(null, tm.room && tm.room !== '__none' ? { roomId: tm.room } : null); return; }
        if (a && a.getAttribute('data-action') === 'clear-filters') {
          tm.q = ''; tm.room = ''; tm.priority = '';
          view.querySelector('#tmSearch').value = ''; view.querySelector('#tmRoom').value = ''; view.querySelector('#tmPri').value = '';
          rerender(); return;
        }
        const b = e.target.closest('[data-bulk]');
        if (b) {
          const kind = b.getAttribute('data-bulk');
          const ids = Array.from(tm.selected);
          if (kind === 'all') {
            const list = visibleTasks();
            if (tm.selected.size === list.length) tm.selected.clear(); else list.forEach((t) => tm.selected.add(t.id));
            rerender();
          } else if (kind === 'complete') { bulkComplete(ids); tm.selected.clear(); rerender(); }
          else if (kind === 'delete') { bulkDelete(ids).then((ok) => { if (ok) { tm.selected.clear(); rerender(); } }); }
        }
      });
      view.addEventListener('change', (e) => {
        const sel = e.target.closest('[data-task-select]');
        if (!sel) return;
        const id = sel.getAttribute('data-task-select');
        if (sel.checked) tm.selected.add(id); else tm.selected.delete(id);
        rerender();
        const again = view.querySelector('[data-fk="' + CSS.escape(sel.getAttribute('data-fk')) + '"]');
        if (again) again.focus();
      });
    },
  };

  HRP.tasks = {
    isRecurring, isDone, isOverdue, isDueToday, isUpcoming, statusOf, summary, roomStats, roomById, roomName, recurrenceLabel,
    nextDueDate, step, occurrences, reschedule, openReschedule, nextLabel,
    create, update, complete, undo, toggle, duplicate, remove, setStatus, bulkComplete, bulkDelete,
    openForm, renderItem,
    managerView,
    _completeInDraft: completeInDraft,
  };
})(window);
