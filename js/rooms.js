/* ==========================================================================
   rooms.js — My Home: room management, room detail view, starter checklists.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  /* Each room type has its own soft colour (see .rt-* in components.css). */
  const tint = (room) => 'rt rt-' + (room.type || 'other');
  const roomIcon = (room, cls) => '<span class="room-icon ' + tint(room) + ' ' + (cls || '') + '">' + icon(room.icon || 'house') + '</span>';

  /* ---------- Starter checklists ---------- */
  function starterRecurrence(kind, pref) {
    if (kind === 'routine') return { daily: 'weekly', weekly: 'weekly', biweekly: 'biweekly', monthly: 'monthly' }[pref] || 'weekly';
    return pref === 'monthly' ? 'quarterly' : 'monthly';
  }
  const spreadFor = (type) => ({ weekly: 7, biweekly: 14, monthly: 28, quarterly: 60 }[type] || 7);

  /** Build starter task records for a room (inside a db.update draft). */
  function starterTasksFor(room, pref, offsetStart) {
    const list = db().STARTER_TASKS[room.type] || [];
    const now = U.nowISO();
    let i = offsetStart || 0;
    return list.map(([title, duration, kind, category]) => {
      const type = starterRecurrence(kind, pref);
      const offset = kind === 'routine' ? (i % spreadFor(type)) : 7 + ((i * 5) % spreadFor(type));
      i++;
      const due = U.addDays(U.today(), offset);
      const rec = { type };
      if (type === 'monthly' || type === 'quarterly') rec.anchorDay = U.parseDate(due).getDate();
      return {
        id: U.uid('task'), title, description: '', roomId: room.id, category, priority: kind === 'routine' ? 'medium' : 'low',
        dueDate: due, duration, recurrence: rec, status: 'not_started', notes: '',
        createdAt: now, updatedAt: now, completedAt: null, lastCompletedAt: null, source: 'starter',
      };
    });
  }

  function newRoomRecord(type, overrides) {
    const base = db().ROOM_TYPES[type] || db().ROOM_TYPES.other;
    const now = U.nowISO();
    return Object.assign({
      id: U.uid('room'), name: base.name, type: db().ROOM_TYPES[type] ? type : 'other', icon: base.icon, category: base.category,
      description: '', priority: 'medium', notes: '', notesUpdatedAt: null, createdAt: now, updatedAt: now,
    }, overrides || {});
  }

  /** Create several rooms at once (used by onboarding). */
  function seed(types, withStarter, pref) {
    db().update((s) => {
      let offset = 0;
      types.forEach((type) => {
        const room = newRoomRecord(type);
        s.rooms.push(room);
        if (withStarter) {
          const tasks = starterTasksFor(room, pref, offset);
          offset += tasks.length;
          s.tasks.push.apply(s.tasks, tasks);
        }
      });
    }, { scope: 'rooms' });
  }

  function addStarterChecklist(roomId) {
    const room = db().state.rooms.find((r) => r.id === roomId);
    if (!room) return;
    const existing = new Set(db().state.tasks.filter((t) => t.roomId === roomId).map((t) => t.title.toLowerCase()));
    const fresh = starterTasksFor(room, db().state.settings.cleaningFrequency).filter((t) => !existing.has(t.title.toLowerCase()));
    if (!fresh.length) { UI.toast('This room already has every starter task'); return; }
    db().update((s) => { s.tasks.push.apply(s.tasks, fresh); }, { scope: 'tasks' });
    UI.toast(U.plural(fresh.length, 'starter task') + ' added');
  }

  /* ---------- Room form ---------- */
  function openForm(id) {
    const s = db().state;
    const existing = id ? s.rooms.find((r) => r.id === id) : null;
    const r = existing || newRoomRecord('other', { name: '' });
    const typeOpts = Object.keys(db().ROOM_TYPES).map((k) => ({ value: k, label: db().ROOM_TYPES[k].name }));
    const hasStarter = (type) => (db().STARTER_TASKS[type] || []).length > 0;

    const body =
      '<form id="roomForm" novalidate>' +
        (existing ? '' :
          '<div class="field"><label class="label" for="rf-type">Room type</label><select class="select" id="rf-type" name="type">' + UI.options(typeOpts, 'other') + '</select>' +
          '<span class="hint">Picking a type fills in a name, icon and category you can change.</span></div>') +
        '<div class="field"' + (existing ? '' : ' style="margin-top:16px"') + '><label class="label" for="rf-name">Room name</label>' +
          '<input class="input" id="rf-name" name="name" maxlength="60" required placeholder="e.g. Kids’ Room" value="' + esc(r.name) + '"></div>' +
        '<div class="field-row" style="margin-top:16px">' +
          '<div class="field"><label class="label" for="rf-cat">Category</label><select class="select" id="rf-cat" name="category">' + UI.options(db().ROOM_CATEGORIES, r.category) + '</select></div>' +
          '<div class="field"><label class="label" for="rf-pri">Cleaning priority</label><select class="select" id="rf-pri" name="priority">' + UI.options(db().PRIORITIES, r.priority) + '</select></div>' +
        '</div>' +
        '<fieldset class="field" style="margin-top:16px;border:0;padding:0"><legend class="label" style="margin-bottom:6px">Icon</legend><div class="icon-picker">' +
          db().ROOM_ICONS.map((ic) => '<label><input type="radio" name="icon" value="' + ic + '"' + (ic === r.icon ? ' checked' : '') + ' aria-label="' + ic.replace(/-/g, ' ') + '"><span>' + icon(ic) + '</span></label>').join('') +
        '</div></fieldset>' +
        '<div class="field" style="margin-top:16px"><label class="label" for="rf-desc">Description <span class="opt">(optional)</span></label>' +
          '<textarea class="textarea" id="rf-desc" name="description" rows="2" maxlength="400" placeholder="What matters most in this room?">' + esc(r.description) + '</textarea></div>' +
        (existing ? '' :
          '<label class="toggle-row" id="rf-starter-row"><span class="grow"><strong class="text-sm">Add a starter checklist</strong><span class="choice-desc">A few gentle, repeating tasks to get you going.</span></span>' +
          '<span class="switch"><input type="checkbox" name="starter" checked><span></span></span></label>') +
      '</form>';

    UI.modal({
      title: existing ? 'Edit room' : 'Add a room',
      body,
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="roomForm">' + (existing ? 'Save changes' : 'Add room') + '</button>',
      initialFocus: existing ? '#rf-name' : '#rf-type',
      onMount(el, close) {
        const form = el.querySelector('#roomForm');
        const typeSel = form.querySelector('#rf-type');
        const nameIn = form.querySelector('#rf-name');
        let nameTouched = !!existing;
        nameIn.addEventListener('input', () => { nameTouched = true; });
        if (typeSel) {
          const syncType = () => {
            const t = db().ROOM_TYPES[typeSel.value];
            if (!nameTouched || !nameIn.value.trim()) { nameIn.value = typeSel.value === 'other' ? '' : t.name; nameTouched = false; }
            form.querySelector('#rf-cat').value = t.category;
            const radio = form.querySelector('input[name="icon"][value="' + t.icon + '"]');
            if (radio) radio.checked = true;
            form.querySelector('#rf-starter-row').hidden = !hasStarter(typeSel.value);
          };
          typeSel.addEventListener('change', syncType);
          form.querySelector('#rf-starter-row').hidden = !hasStarter(typeSel.value);
        }
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(form);
          const name = String(f.get('name') || '').trim();
          if (!name) { UI.fieldError(form, 'name', 'Give the room a name.'); nameIn.focus(); return; }
          const dupe = db().state.rooms.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase());
          if (dupe) { UI.fieldError(form, 'name', 'You already have a room with this name.'); nameIn.focus(); return; }
          const data = {
            name, category: String(f.get('category')), priority: String(f.get('priority')),
            icon: String(f.get('icon') || 'shapes'), description: String(f.get('description') || '').slice(0, 400),
          };
          if (existing) {
            db().update((s) => { Object.assign(s.rooms.find((x) => x.id === id), data, { updatedAt: U.nowISO() }); }, { scope: 'rooms' });
            UI.toast('Room updated');
          } else {
            const type = String(f.get('type') || 'other');
            const room = newRoomRecord(type, data);
            const starter = f.get('starter') === 'on' && hasStarter(type);
            db().update((s) => {
              s.rooms.push(room);
              if (starter) s.tasks.push.apply(s.tasks, starterTasksFor(room, s.settings.cleaningFrequency));
            }, { scope: 'rooms' });
            UI.toast(room.name + ' added' + (starter ? ' with a starter checklist' : ''), { icon: 'house-plus' });
          }
          close('saved');
        });
      },
    });
  }

  /* ---------- Delete (tasks handled safely) ---------- */
  async function remove(id) {
    const s = db().state;
    const room = s.rooms.find((r) => r.id === id);
    if (!room) return false;
    const count = s.tasks.filter((t) => t.roomId === id).length;
    const extra = count
      ? '<fieldset style="border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:8px"><legend class="label" style="margin-bottom:8px">This room has ' + U.plural(count, 'task') + '. What should happen to them?</legend>' +
        '<label class="choice"><input type="radio" name="taskMode" value="keep" checked>' + icon('inbox') + '<span>Keep them as unassigned tasks<span class="choice-desc">Recommended — nothing is lost.</span></span></label>' +
        '<label class="choice"><input type="radio" name="taskMode" value="delete">' + icon('trash-2') + '<span>Delete them too</span></label></fieldset>'
      : '';
    const res = await UI.confirm({
      title: 'Delete ' + room.name + '?',
      message: 'The room and its notes will be removed. Your cleaning history is kept.',
      confirmLabel: 'Delete room',
      extra,
    });
    if (!res) return false;
    const mode = res.taskMode || 'keep';
    db().update((st) => {
      st.rooms = st.rooms.filter((r) => r.id !== id);
      if (mode === 'delete') st.tasks = st.tasks.filter((t) => t.roomId !== id);
      else st.tasks.forEach((t) => { if (t.roomId === id) { t.roomId = null; t.updatedAt = U.nowISO(); } });
    }, { scope: 'rooms' });
    UI.toast(room.name + ' deleted', { icon: 'trash-2' });
    return true;
  }

  function roomMenu(anchor, id, inDetail) {
    const items = [];
    if (!inDetail) items.push({ label: 'Open room', icon: 'door-open', onClick: () => HRP.router.go('/rooms/' + id) });
    items.push(
      { label: 'Add task', icon: 'plus', onClick: () => T.openForm(null, { roomId: id }) },
      { label: 'Edit room', icon: 'pencil', onClick: () => openForm(id) },
    );
    const room = db().state.rooms.find((r) => r.id === id);
    if (room && (db().STARTER_TASKS[room.type] || []).length) items.push({ label: 'Add starter checklist', icon: 'list-plus', onClick: () => addStarterChecklist(id) });
    items.push({ sep: true }, { label: 'Delete room', icon: 'trash-2', danger: true, onClick: () => remove(id).then((ok) => { if (ok && inDetail) HRP.router.go('/rooms'); }) });
    UI.menu(anchor, items);
  }

  /* ---------- Rooms list view ---------- */
  function lastCleanedLabel(iso) {
    if (!iso) return 'Not yet';
    const d = U.toISODate(new Date(iso));
    const n = U.diffDays(d, U.today());
    if (n === 0) return 'Today';
    if (n === 1) return 'Yesterday';
    if (n < 7) return n + ' days ago';
    return U.formatDate(d, { short: true });
  }

  const listView = {
    title: 'My Home',
    nav: 'rooms',
    render(el) {
      const s = db().state;
      const sort = { high: 0, medium: 1, low: 2 };
      const rooms = s.rooms.slice().sort((a, b) => sort[a.priority] - sort[b.priority] || a.name.localeCompare(b.name));
      const sum = T.summary(s);
      const unassigned = s.tasks.filter((t) => !t.roomId).length;

      el.innerHTML =
        '<div class="view" id="roomsView">' +
          '<div class="page-head"><div class="page-head-text"><h1>' + esc(s.settings.homeName || 'My Home') + '</h1>' +
            '<p class="page-sub">' + (rooms.length ? U.plural(rooms.length, 'room') + ' · ' + sum.pct + '% of tasks up to date' : 'Add the rooms you want to look after.') + '</p></div>' +
            '<div class="page-actions"><button class="btn btn-primary" type="button" data-action="add-room">' + icon('plus') + 'Add room</button></div></div>' +
          (unassigned ? '<div class="banner" style="background:var(--sage-soft);border-color:transparent">' + icon('inbox') + '<span>' + U.plural(unassigned, 'task') + ' not assigned to a room.</span><a class="card-link" style="margin-left:auto" href="#/tasks?room=__none">Review' + icon('chevron-right') + '</a></div>' : '') +
          (rooms.length
            ? '<div class="room-grid">' + rooms.map((r) => {
                const st = T.roomStats(r.id, s);
                return '<article class="card room-card ' + tint(r) + '">' +
                  '<div class="room-card-head">' + roomIcon(r) +
                    '<div style="min-width:0;padding-right:28px"><h2 class="room-name"><a href="#/rooms/' + esc(r.id) + '" style="color:inherit" class="stretched">' + esc(r.name) + '</a></h2>' +
                    '<div class="room-cat">' + esc(r.category) + (r.priority === 'high' ? ' · High priority' : '') + '</div></div></div>' +
                  '<button class="icon-btn icon-btn-sm room-menu" type="button" data-room-menu="' + esc(r.id) + '" aria-label="Actions for ' + esc(r.name) + '" aria-haspopup="menu">' + icon('ellipsis') + '</button>' +
                  '<div><div class="room-progress-row"><span>' + (st.total ? st.done + ' of ' + st.total + ' tasks done' : 'No tasks yet') + (st.overdue ? ' · <span style="color:var(--danger-ink)">' + st.overdue + ' overdue</span>' : '') + '</span><strong>' + st.pct + '%</strong></div>' +
                    UI.progressBar(st.pct, { label: r.name + ' progress' }) + '</div>' +
                  '<div class="room-facts">' +
                    '<div class="room-fact"><span>Last cleaned</span><strong>' + esc(lastCleanedLabel(st.lastCleaned)) + '</strong></div>' +
                    '<div class="room-fact"><span>Next up</span><strong' + (st.nextDue && st.nextDue < U.today() ? ' style="color:var(--danger-ink)"' : '') + '>' + esc(st.nextDue ? U.relativeDay(st.nextDue) : '—') + '</strong></div>' +
                  '</div></article>';
              }).join('') +
              '<button class="card room-card room-card-add" type="button" data-action="add-room">' + '<span class="empty-icon" style="margin:0">' + icon('plus') + '</span><strong>Add a room</strong><span class="text-xs muted">Custom rooms welcome</span></button>' +
              '</div>'
            : '<div class="card">' + UI.emptyState({ icon: 'house', title: 'No rooms yet', text: 'Rooms help you see progress around your home. Start with the room that bothers you most.', action: { id: 'add-room', label: 'Add your first room', icon: 'plus' } }) + '</div>') +
        '</div>';

      const view = el.querySelector('#roomsView');
      view.addEventListener('click', (e) => {
        const m = e.target.closest('[data-room-menu]');
        if (m) { e.preventDefault(); roomMenu(m, m.getAttribute('data-room-menu')); return; }
        if (e.target.closest('[data-action="add-room"]')) { openForm(); return; }
        // Whole card is clickable (but keep inner controls working).
        const card = e.target.closest('.room-card:not(.room-card-add)');
        if (card && !e.target.closest('a, button')) card.querySelector('a.stretched').click();
      });
    },
  };

  /* ---------- Room detail view ---------- */
  function last7Days(roomId, s) {
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(U.addDays(U.today(), -i));
    const counts = days.map((d) => s.history.filter((h) => h.roomId === roomId && h.type === 'task.completed' && h.date === d).length);
    return { days, counts };
  }

  const detailView = {
    title(params) { const r = db().state.rooms.find((x) => x.id === params.id); return r ? r.name : 'Room'; },
    nav: 'rooms',
    render(el, params) {
      const s = db().state;
      const room = s.rooms.find((r) => r.id === params.id);
      if (!room) {
        el.innerHTML = '<div class="card">' + UI.emptyState({ icon: 'door-closed', title: 'Room not found', text: 'It may have been deleted.', action: { id: 'back', label: 'Back to My Home' } }) + '</div>';
        el.querySelector('[data-action="back"]').addEventListener('click', () => HRP.router.go('/rooms'));
        return;
      }
      const st = T.roomStats(room.id, s);
      const d = U.today();
      const tasks = s.tasks.filter((t) => t.roomId === room.id);
      const byDue = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      const checklist = tasks.filter((t) => t.source === 'starter');
      const custom = tasks.filter((t) => t.source !== 'starter');
      const section = (list) => {
        const open = list.filter((t) => !T.isDone(t, d)).sort(byDue);
        const done = list.filter((t) => T.isDone(t, d)).sort(byDue);
        return '<ul class="task-list">' + open.concat(done).map((t) => T.renderItem(t, { showRoom: false, compact: true })).join('') + '</ul>';
      };
      const history = s.history.filter((h) => h.roomId === room.id && (h.type === 'task.completed' || h.type === 'room.reset')).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8);
      const week = last7Days(room.id, s);
      const max = Math.max(1, ...week.counts);
      const minutes = s.history.filter((h) => h.roomId === room.id && h.type === 'task.completed').reduce((a, h) => a + (h.duration || 0), 0);

      el.innerHTML =
        '<div class="view" id="roomView">' +
          '<div class="page-head"><div class="page-head-text">' +
            '<nav class="crumbs" aria-label="Breadcrumb"><a href="#/rooms">My Home</a>' + icon('chevron-right') + '<span aria-current="page">' + esc(room.name) + '</span></nav>' +
            '<h1>' + esc(room.name) + '</h1></div>' +
            '<div class="page-actions">' +
              '<button class="btn" type="button" data-action="edit">' + icon('pencil') + 'Edit</button>' +
              '<button class="btn btn-primary" type="button" data-action="add-task">' + icon('plus') + 'Add task</button>' +
              '<button class="icon-btn bordered" type="button" data-action="menu" aria-label="More room actions" aria-haspopup="menu">' + icon('ellipsis') + '</button>' +
            '</div></div>' +

          '<section class="card room-hero ' + tint(room) + '" aria-label="Room overview">' + roomIcon(room, 'lg') +
            '<div style="min-width:0"><div class="row" style="flex-wrap:wrap;gap:8px"><span class="badge">' + esc(room.category) + '</span>' + UI.priorityBadge(room.priority) + '</div>' +
              '<p class="muted" style="margin-top:8px">' + (room.description ? esc(room.description) : 'No description yet.') + '</p></div>' +
            '<div class="room-hero-stats">' +
              '<div class="hero-stat"><span>Progress</span><strong>' + st.pct + '%</strong></div>' +
              '<div class="hero-stat"><span>Tasks done</span><strong>' + st.done + '/' + st.total + '</strong></div>' +
              '<div class="hero-stat"><span>Last cleaned</span><strong>' + esc(lastCleanedLabel(st.lastCleaned)) + '</strong></div>' +
              '<div class="hero-stat"><span>Next up</span><strong>' + esc(st.nextDue ? U.relativeDay(st.nextDue) : '—') + '</strong></div>' +
            '</div></section>' +

          '<div class="grid grid-dash" style="margin-top:20px">' +
            '<div class="stack">' +
              '<section class="card"><div class="card-head"><div><h2>Repeating tasks</h2><p class="card-sub">' + (checklist.length ? 'Basics that schedule themselves' : 'No repeating basics yet') + '</p></div>' +
                ((db().STARTER_TASKS[room.type] || []).length ? '<button class="btn btn-sm btn-ghost" type="button" data-action="starter">' + icon('list-plus') + 'Add starter tasks</button>' : '') + '</div>' +
                '<div class="card-body">' + (checklist.length ? section(checklist) : UI.emptyState({ compact: true, icon: 'list-checks', title: 'No repeating tasks', text: (db().STARTER_TASKS[room.type] || []).length ? 'Add the starter checklist, or create your own tasks below.' : 'Create your own tasks for this room below.' })) + '</div></section>' +
              '<section class="card"><div class="card-head"><div><h2>Custom tasks</h2><p class="card-sub">Anything else for this room</p></div>' +
                '<button class="btn btn-sm btn-sage" type="button" data-action="add-task">' + icon('plus') + 'Add</button></div>' +
                '<div class="card-body">' + (custom.length ? section(custom) : UI.emptyState({ compact: true, icon: 'sparkles', title: 'No custom tasks', text: 'Add something specific, like “clear the chair pile”.' })) + '</div></section>' +
            '</div>' +
            '<div class="stack">' +
              (function () { const rc = HRP.roomCleaning.stats(room.id, s); return '<a class="card card-pad rc-link" href="#/room-cleaning/' + esc(room.id) + '"><span class="stat-icon">' + icon('list-checks') + '</span><div style="flex:1;min-width:0"><strong class="text-sm">Deep-clean checklist</strong><div class="text-xs muted">' + (rc.done ? rc.done + ' of ' + rc.total + ' ticked' : rc.total + ' items · about ' + esc(U.formatDuration(rc.minutes))) + '</div>' + UI.progressBar(rc.pct, { cls: 'thin success' }) + '</div>' + icon('chevron-right') + '</a>'; })() +
              '<section class="card"><div class="card-head"><div><h2>Progress</h2><p class="card-sub">Completions in the last 7 days</p></div></div>' +
                '<div class="card-body"><div class="row" style="gap:20px;align-items:center">' + UI.ring(st.pct, 88, 9) +
                  '<div style="flex:1;min-width:0"><div class="row" style="align-items:flex-end;gap:6px;height:72px" role="img" aria-label="Completions per day over the last 7 days: ' + week.counts.join(', ') + '">' +
                    week.counts.map((c, i) => '<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end">' +
                      '<div style="width:100%;max-width:18px;border-radius:5px;background:' + (c ? 'var(--sage)' : 'var(--bg-2)') + ';height:' + Math.max(6, (c / max) * 56) + 'px" title="' + c + ' on ' + esc(U.formatDate(week.days[i], { short: true })) + '"></div>' +
                      '<span class="text-xs muted">' + U.WEEKDAYS[U.parseDate(week.days[i]).getDay()][0] + '</span></div>').join('') +
                  '</div><p class="text-xs muted" style="margin-top:8px">' + (minutes ? U.formatDuration(minutes) + ' of cleaning logged here' : 'Time is logged as you complete tasks') + '</p></div></div></div></section>' +
              '<section class="card"><div class="card-head"><div><h2>Room notes</h2><p class="card-sub">Ideas, supplies, things to fix</p></div></div>' +
                '<div class="card-body"><label class="sr-only" for="roomNotes">Room notes</label><textarea class="textarea notes-area" id="roomNotes" maxlength="5000" placeholder="e.g. Need a basket for the remote controls">' + esc(room.notes) + '</textarea>' +
                '<div class="notes-foot"><span id="notesState">' + (room.notesUpdatedAt ? 'Saved ' + esc(U.formatDateTime(room.notesUpdatedAt)) : 'Saves automatically') + '</span><span id="notesCount">' + room.notes.length + '/5000</span></div></div></section>' +
              '<section class="card"><div class="card-head"><div><h2>Cleaning history</h2><p class="card-sub">Recently completed here</p></div></div>' +
                '<div class="card-body">' + (history.length
                  ? '<div class="timeline">' + history.map((h) => '<div class="tl-item"><span class="tl-icon">' + icon(h.type === 'room.reset' ? 'sparkles' : 'check') + '</span><div><div class="tl-title">' + esc(h.title) + (h.type === 'room.reset' ? ' · ' + h.itemsDone + '/' + h.itemsTotal : '') + '</div><div class="tl-meta">' + esc(U.formatDateTime(h.at)) + (h.duration ? ' · ' + esc(U.formatDuration(h.duration)) : '') + '</div></div></div>').join('') + '</div>'
                  : UI.emptyState({ compact: true, icon: 'history', title: 'No history yet', text: 'Completed tasks for this room will appear here.' })) + '</div></section>' +
            '</div>' +
          '</div>' +
        '</div>';

      const view = el.querySelector('#roomView');
      view.addEventListener('click', (e) => {
        const a = e.target.closest('[data-action]');
        if (!a) return;
        const act = a.getAttribute('data-action');
        if (act === 'edit') openForm(room.id);
        else if (act === 'add-task') T.openForm(null, { roomId: room.id });
        else if (act === 'starter') addStarterChecklist(room.id);
        else if (act === 'menu') roomMenu(a, room.id, true);
      });

      const notes = view.querySelector('#roomNotes');
      const stateEl = view.querySelector('#notesState');
      const countEl = view.querySelector('#notesCount');
      const saveNotes = U.debounce(() => {
        const value = notes.value;
        db().update((st2) => {
          const r = st2.rooms.find((x) => x.id === room.id);
          if (r) { r.notes = value; r.notesUpdatedAt = U.nowISO(); }
        }, { scope: 'room-notes', noRender: true });
        stateEl.textContent = 'Saved ' + U.formatTime(U.nowISO());
      }, 600);
      notes.addEventListener('input', () => { stateEl.textContent = 'Saving…'; countEl.textContent = notes.value.length + '/5000'; saveNotes(); });
    },
  };

  HRP.rooms = { tint, listView, detailView, openForm, remove, seed, addStarterChecklist, roomIcon, lastCleanedLabel };
})(window);
