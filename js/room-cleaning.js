/* ==========================================================================
   room-cleaning.js — Room-by-Room deep-clean checklists.

   • Each room gets a checklist (state.roomChecklists), seeded from the
     defaults for its room type the first time you interact with it.
   • Ticking items records when each was done. "Finish session" logs a
     'room.reset' entry to history (counts toward "last cleaned"), then
     clears the ticks for next time. Undo is offered.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui, T = HRP.tasks;
  const { esc, icon } = U;
  const db = () => HRP.db;

  /* ---------- Model ---------- */
  function defaultItems(room) {
    const list = db().ROOM_CHECKLISTS[room.type] || db().ROOM_CHECKLISTS.other;
    return list.map(([title, duration], i) => ({ id: room.id + '-c' + i, title, duration, checkedAt: null }));
  }

  /** Stored checklist, or a virtual one from defaults (not saved until used). */
  function checklistFor(roomId, s) {
    const st = s || db().state;
    const stored = st.roomChecklists.find((c) => c.roomId === roomId);
    if (stored) return stored;
    const room = st.rooms.find((r) => r.id === roomId);
    return room ? { roomId, items: defaultItems(room), startedAt: null, virtual: true } : null;
  }

  function ensure(draft, roomId) {
    let c = draft.roomChecklists.find((x) => x.roomId === roomId);
    if (!c) {
      const room = draft.rooms.find((r) => r.id === roomId);
      c = { roomId, items: defaultItems(room), startedAt: null, updatedAt: U.nowISO() };
      draft.roomChecklists.push(c);
    }
    return c;
  }

  function stats(roomId, s) {
    const c = checklistFor(roomId, s);
    if (!c) return { done: 0, total: 0, pct: 0, minutes: 0, left: 0 };
    const done = c.items.filter((i) => i.checkedAt).length;
    const minutes = c.items.reduce((a, i) => a + (i.duration || 0), 0);
    const left = c.items.filter((i) => !i.checkedAt).reduce((a, i) => a + (i.duration || 0), 0);
    return { done, total: c.items.length, pct: U.pct(done, c.items.length), minutes, left };
  }

  function lastSession(roomId, s) {
    let last = null;
    (s || db().state).history.forEach((h) => { if (h.type === 'room.reset' && h.roomId === roomId && (!last || h.at > last.at)) last = h; });
    return last;
  }

  function toggle(roomId, itemId) {
    db().update((s) => {
      const c = ensure(s, roomId);
      const it = c.items.find((i) => i.id === itemId);
      if (!it) return;
      it.checkedAt = it.checkedAt ? null : U.nowISO();
      if (it.checkedAt && !c.startedAt) c.startedAt = it.checkedAt;
      if (!c.items.some((i) => i.checkedAt)) c.startedAt = null;
      c.updatedAt = U.nowISO();
    }, { scope: 'room-checklist' });
    const st = stats(roomId);
    if (st.total && st.done === st.total) UI.toast('Every item done! Tap “Finish session” to log it.', { icon: 'party-popper' });
  }

  function finish(roomId) {
    const s = db().state;
    const c = checklistFor(roomId, s);
    const room = s.rooms.find((r) => r.id === roomId);
    if (!c || !room) return;
    const checked = c.items.filter((i) => i.checkedAt);
    if (!checked.length) { UI.toast('Tick at least one item first'); return; }
    const snapshot = c.items.map((i) => ({ id: i.id, checkedAt: i.checkedAt }));
    const startedAt = c.startedAt;
    const entryId = U.uid('h');
    db().update((st) => {
      const cl = ensure(st, roomId);
      st.history.push({
        id: entryId, type: 'room.reset', at: U.nowISO(), date: U.today(), taskId: null, roomId,
        title: room.name + ' checklist', roomName: room.name,
        duration: checked.reduce((a, i) => a + (i.duration || 0), 0),
        itemsDone: checked.length, itemsTotal: cl.items.length,
      });
      cl.items.forEach((i) => { i.checkedAt = null; });
      cl.startedAt = null;
      cl.updatedAt = U.nowISO();
    }, { scope: 'room-checklist' });
    UI.celebrate({ size: checked.length === c.items.length ? 'big' : 'small' });
    UI.toast(room.name + ' session logged — ' + checked.length + '/' + c.items.length + ' items', {
      icon: 'circle-check',
      action: { label: 'Undo', onClick: () => db().update((st) => {
        st.history = st.history.filter((h) => h.id !== entryId);
        const cl = ensure(st, roomId);
        snapshot.forEach((sn) => { const it = cl.items.find((i) => i.id === sn.id); if (it) it.checkedAt = sn.checkedAt; });
        cl.startedAt = startedAt;
      }, { scope: 'room-checklist' }) },
    });
  }

  async function resetChecks(roomId) {
    const st = stats(roomId);
    if (!st.done) return;
    const ok = await UI.confirm({ title: 'Reset this checklist?', message: 'All ticks will be cleared without logging a session. Your history stays.', confirmLabel: 'Reset checklist' });
    if (!ok) return;
    db().update((s) => { const c = ensure(s, roomId); c.items.forEach((i) => { i.checkedAt = null; }); c.startedAt = null; }, { scope: 'room-checklist' });
  }

  function openItemForm(roomId, itemId) {
    const c = checklistFor(roomId);
    const existing = itemId ? c.items.find((i) => i.id === itemId) : null;
    UI.modal({
      size: 'sm',
      title: existing ? 'Edit checklist item' : 'Add checklist item',
      body: '<form id="rcForm" novalidate><div class="field"><label class="label" for="rc-title">Item</label><input class="input" id="rc-title" name="title" maxlength="120" value="' + esc(existing ? existing.title : '') + '" placeholder="e.g. Wipe light switches"></div>' +
        '<div class="field" style="margin-top:14px"><label class="label" for="rc-dur">Estimated minutes</label><input class="input" type="number" min="0" max="480" id="rc-dur" name="duration" value="' + esc(existing ? existing.duration : 10) + '"></div></form>',
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="rcForm">' + (existing ? 'Save' : 'Add item') + '</button>',
      initialFocus: '#rc-title',
      onMount(el, close) {
        el.querySelector('#rcForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const title = String(f.get('title') || '').trim();
          if (!title) { UI.fieldError(e.target, 'title', 'Describe the item.'); return; }
          const duration = U.clamp(Math.round(Number(f.get('duration')) || 0), 0, 480);
          db().update((s) => {
            const cl = ensure(s, roomId);
            if (existing) Object.assign(cl.items.find((i) => i.id === itemId), { title: title.slice(0, 120), duration });
            else cl.items.push({ id: U.uid('ci'), title: title.slice(0, 120), duration, checkedAt: null });
            cl.updatedAt = U.nowISO();
          }, { scope: 'room-checklist' });
          close('saved');
        });
      },
    });
  }

  async function removeItem(roomId, itemId) {
    const it = checklistFor(roomId).items.find((i) => i.id === itemId);
    if (!it) return;
    const ok = await UI.confirm({ title: 'Remove “' + it.title + '”?', message: 'It will be removed from this room’s checklist. Past sessions stay in history.', confirmLabel: 'Remove' });
    if (!ok) return;
    db().update((s) => { const cl = ensure(s, roomId); cl.items = cl.items.filter((i) => i.id !== itemId); }, { scope: 'room-checklist' });
  }

  function move(roomId, itemId, dir) {
    db().update((s) => {
      const cl = ensure(s, roomId);
      const i = cl.items.findIndex((x) => x.id === itemId), j = i + dir;
      if (i < 0 || j < 0 || j >= cl.items.length) return;
      const tmp = cl.items[i]; cl.items[i] = cl.items[j]; cl.items[j] = tmp;
    }, { scope: 'room-checklist' });
  }

  function addMissingDefaults(roomId) {
    const room = db().state.rooms.find((r) => r.id === roomId);
    const c = checklistFor(roomId);
    const have = new Set(c.items.map((i) => i.title.toLowerCase()));
    const missing = defaultItems(room).filter((i) => !have.has(i.title.toLowerCase()));
    if (!missing.length) { UI.toast('All default items are already on the list'); return; }
    db().update((s) => { const cl = ensure(s, roomId); missing.forEach((m) => cl.items.push(Object.assign({}, m, { id: U.uid('ci') }))); }, { scope: 'room-checklist' });
    UI.toast(U.plural(missing.length, 'default item') + ' added back');
  }

  /* ---------- Views ---------- */
  let editing = false;

  const overview = {
    title: 'Room-by-Room',
    nav: 'room-cleaning',
    render(el) {
      const s = db().state;
      el.innerHTML = '<div class="view" id="rcList">' +
        '<div class="page-head"><div class="page-head-text"><h1>Room-by-Room Cleaning</h1><p class="page-sub">Pick one room and work through its checklist. Finishing even part of it counts.</p></div></div>' +
        (s.rooms.length ? '<div class="room-grid">' + s.rooms.map((r) => {
          const st = stats(r.id, s);
          const last = lastSession(r.id, s);
          return '<article class="card room-card ' + HRP.rooms.tint(r) + '">' +
            '<div class="room-card-head">' + HRP.rooms.roomIcon(r) + '<div style="min-width:0"><h2 class="room-name"><a class="stretched" style="color:inherit" href="#/room-cleaning/' + esc(r.id) + '">' + esc(r.name) + '</a></h2>' +
              '<div class="room-cat">' + U.plural(st.total, 'item') + ' · about ' + esc(U.formatDuration(st.minutes) || '0 min') + '</div></div></div>' +
            '<div><div class="room-progress-row"><span>' + (st.done ? st.done + ' of ' + st.total + ' ticked' : 'Not started') + '</span><strong>' + st.pct + '%</strong></div>' + UI.progressBar(st.pct, { cls: 'success' }) + '</div>' +
            '<div class="room-facts"><div class="room-fact"><span>Last session</span><strong>' + esc(last ? HRP.rooms.lastCleanedLabel(last.at) : 'Not yet') + '</strong></div>' +
              '<div class="room-fact"><span>Time left</span><strong>' + esc(st.left ? U.formatDuration(st.left) : '—') + '</strong></div></div>' +
          '</article>';
        }).join('') + '</div>'
        : '<div class="card">' + UI.emptyState({ icon: 'house', title: 'Add a room first', text: 'Room checklists appear once you have rooms.', action: { id: 'add-room', label: 'Add a room', icon: 'plus' } }) + '</div>') +
      '</div>';
      const v = el.querySelector('#rcList');
      v.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="add-room"]')) { HRP.rooms.openForm(); return; }
        const card = e.target.closest('.room-card');
        if (card && !e.target.closest('a, button')) card.querySelector('a.stretched').click();
      });
    },
  };

  const detail = {
    title(params) { const r = db().state.rooms.find((x) => x.id === params.id); return r ? r.name + ' checklist' : 'Room checklist'; },
    nav: 'room-cleaning',
    render(el, params) {
      const s = db().state;
      const room = s.rooms.find((r) => r.id === params.id);
      if (!room) {
        el.innerHTML = '<div class="card">' + UI.emptyState({ icon: 'door-closed', title: 'Room not found', text: 'It may have been deleted.' }) + '</div>';
        return;
      }
      const c = checklistFor(room.id, s);
      const st = stats(room.id, s);
      const sessions = s.history.filter((h) => h.type === 'room.reset' && h.roomId === room.id).sort((a, b) => (a.at < b.at ? 1 : -1));
      const roomSt = T.roomStats(room.id, s);
      const allDone = st.total && st.done === st.total;

      el.innerHTML = '<div class="view" id="rcView">' +
        '<div class="page-head"><div class="page-head-text"><nav class="crumbs" aria-label="Breadcrumb"><a href="#/room-cleaning">Room-by-Room</a>' + icon('chevron-right') + '<span aria-current="page">' + esc(room.name) + '</span></nav>' +
          '<h1>' + esc(room.name) + ' checklist</h1></div>' +
          '<div class="page-actions"><a class="btn" href="#/rooms/' + esc(room.id) + '">' + icon('door-open') + 'Room page</a>' +
            '<button class="btn' + (editing ? ' btn-primary' : '') + '" type="button" data-rc="edit" aria-pressed="' + editing + '">' + icon(editing ? 'check' : 'settings-2') + (editing ? 'Done editing' : 'Edit list') + '</button></div></div>' +

        '<div class="grid grid-dash" style="align-items:start">' +
          '<section class="card"><div class="card-head"><div><h2>' + st.done + ' of ' + st.total + ' done</h2><p class="card-sub">' + (st.left ? 'About ' + esc(U.formatDuration(st.left)) + ' left' : st.total ? 'Everything ticked' : 'Empty checklist') + (c.startedAt ? ' · started ' + esc(U.formatTime(c.startedAt)) : '') + '</p></div>' +
            (editing ? '<button class="btn btn-sm btn-sage" type="button" data-rc="add">' + icon('plus') + 'Add item</button>' : '') + '</div>' +
            '<div class="card-body">' + UI.progressBar(st.pct, { cls: 'success', label: 'Checklist progress' }) +
              (c.items.length ? '<ul class="task-list" style="margin-top:8px">' + c.items.map((i, idx) =>
                '<li class="task-item' + (i.checkedAt ? ' done' : '') + '">' +
                  '<label class="check check-lg"><input type="checkbox" data-rc-toggle="' + esc(i.id) + '" data-fk="rc-' + esc(i.id) + '"' + (i.checkedAt ? ' checked' : '') + ' aria-label="' + esc(i.title) + '">' + icon('check') + '</label>' +
                  '<div class="task-main"><span class="task-title">' + esc(i.title) + '</span><div class="task-meta">' +
                    (i.checkedAt ? '<span class="m today">' + icon('circle-check') + 'Done ' + esc(U.formatTime(i.checkedAt)) + '</span>' : '') +
                    (i.duration ? '<span class="m">' + icon('clock') + esc(U.formatDuration(i.duration)) + '</span>' : '') + '</div></div>' +
                  (editing ? '<div class="task-actions">' +
                    '<button class="icon-btn icon-btn-sm" type="button" data-rc-move="' + esc(i.id) + '" data-dir="-1" aria-label="Move up"' + (idx === 0 ? ' disabled' : '') + '>' + icon('arrow-up') + '</button>' +
                    '<button class="icon-btn icon-btn-sm" type="button" data-rc-move="' + esc(i.id) + '" data-dir="1" aria-label="Move down"' + (idx === c.items.length - 1 ? ' disabled' : '') + '>' + icon('arrow-down') + '</button>' +
                    '<button class="icon-btn icon-btn-sm" type="button" data-rc-edit="' + esc(i.id) + '" aria-label="Edit ' + esc(i.title) + '">' + icon('pencil') + '</button>' +
                    '<button class="icon-btn icon-btn-sm danger" type="button" data-rc-del="' + esc(i.id) + '" aria-label="Remove ' + esc(i.title) + '">' + icon('trash-2') + '</button></div>' : '') +
                '</li>').join('') + '</ul>'
              : UI.emptyState({ compact: true, icon: 'list-checks', title: 'No items', text: 'Add items, or bring back the defaults.', action: { id: 'defaults', label: 'Add default items', icon: 'list-plus' } })) +
              '<div class="row" style="margin-top:16px;flex-wrap:wrap">' +
                '<button class="btn ' + (allDone ? 'btn-primary' : 'btn-sage') + '" type="button" data-rc="finish"' + (st.done ? '' : ' disabled') + '>' + icon('circle-check') + (allDone ? 'Finish — room done!' : 'Finish session') + '</button>' +
                '<button class="btn btn-ghost" type="button" data-rc="reset"' + (st.done ? '' : ' disabled') + '>' + icon('rotate-ccw') + 'Reset checklist</button>' +
                (editing ? '<button class="btn btn-ghost" type="button" data-rc="defaults">' + icon('list-plus') + 'Add missing defaults</button>' : '') +
              '</div>' +
            '</div></section>' +
          '<div class="stack">' +
            '<section class="card card-pad"><div class="row" style="gap:16px">' + UI.ring(st.pct, 84, 9) +
              '<div class="stack" style="gap:8px;flex:1"><div class="row-between text-sm"><span class="muted">Last cleaned</span><strong>' + esc(HRP.rooms.lastCleanedLabel(roomSt.lastCleaned)) + '</strong></div>' +
              '<div class="row-between text-sm"><span class="muted">Full checklist</span><strong>' + esc(U.formatDuration(st.minutes) || '—') + '</strong></div>' +
              '<div class="row-between text-sm"><span class="muted">Sessions logged</span><strong>' + sessions.length + '</strong></div></div></div></section>' +
            '<section class="card"><div class="card-head"><div><h2>Cleaning history</h2><p class="card-sub">Finished sessions for this room</p></div></div><div class="card-body">' +
              (sessions.length ? '<div class="timeline">' + sessions.slice(0, 10).map((h) => '<div class="tl-item"><span class="tl-icon">' + icon('sparkles') + '</span><div><div class="tl-title">' + h.itemsDone + ' of ' + h.itemsTotal + ' items</div><div class="tl-meta">' + esc(U.formatDateTime(h.at)) + (h.duration ? ' · ~' + esc(U.formatDuration(h.duration)) : '') + '</div></div></div>').join('') + '</div>'
                : UI.emptyState({ compact: true, icon: 'history', title: 'No sessions yet', text: 'Tick some items and press Finish session.' })) +
            '</div></section>' +
          '</div>' +
        '</div></div>';

      const v = el.querySelector('#rcView');
      v.addEventListener('change', (e) => { const t = e.target.closest('[data-rc-toggle]'); if (t) toggle(room.id, t.getAttribute('data-rc-toggle')); });
      v.addEventListener('click', (e) => {
        const a = e.target.closest('[data-rc], [data-action]');
        if (a) {
          const act = a.getAttribute('data-rc') || a.getAttribute('data-action');
          if (act === 'edit') { editing = !editing; HRP.router.render(false); }
          else if (act === 'add') openItemForm(room.id);
          else if (act === 'finish') finish(room.id);
          else if (act === 'reset') resetChecks(room.id);
          else if (act === 'defaults') addMissingDefaults(room.id);
          return;
        }
        const ed = e.target.closest('[data-rc-edit]'); if (ed) { openItemForm(room.id, ed.getAttribute('data-rc-edit')); return; }
        const del = e.target.closest('[data-rc-del]'); if (del) { removeItem(room.id, del.getAttribute('data-rc-del')); return; }
        const mv = e.target.closest('[data-rc-move]'); if (mv) move(room.id, mv.getAttribute('data-rc-move'), Number(mv.getAttribute('data-dir')));
      });
    },
  };

  HRP.roomCleaning = { overview, detail, stats, checklistFor, finish, toggle };
})(window);
