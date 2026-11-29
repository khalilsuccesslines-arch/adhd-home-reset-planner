/* ==========================================================================
   shopping.js — household shopping & supplies.

   Prices: estPrice is the estimated price *each*; estimated cost of a line
   is quantity × estPrice. actualPrice is the *total actually paid* for the
   line, entered when (or after) you buy it. Spending totals only ever use
   real actual prices — items bought without a price are counted separately
   rather than guessed. Currency comes from Settings.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util, UI = HRP.ui;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const CAT_ICONS = { 'Cleaning Supplies': 'spray-can', 'Laundry Supplies': 'washing-machine', 'Kitchen Essentials': 'cooking-pot', 'Bathroom Supplies': 'bath', 'Storage & Organization': 'archive', 'Other': 'package' };
  const lineEst = (i) => (i.estPrice === null ? null : i.estPrice * i.quantity);
  const monthKey = (iso) => U.toISODate(new Date(iso)).slice(0, 7);

  function totals(s) {
    const st = s || db().state;
    const items = st.shoppingItems;
    const toBuy = items.filter((i) => !i.purchased);
    const thisMonth = U.today().slice(0, 7);
    const boughtMonth = items.filter((i) => i.purchased && monthKey(i.purchasedAt) === thisMonth);
    return {
      toBuy: toBuy.length,
      est: toBuy.reduce((a, i) => a + (lineEst(i) || 0), 0),
      noEst: toBuy.filter((i) => i.estPrice === null).length,
      spentMonth: boughtMonth.reduce((a, i) => a + (i.actualPrice || 0), 0),
      estMonth: boughtMonth.reduce((a, i) => a + (lineEst(i) || 0), 0),
      boughtMonth: boughtMonth.length,
      noPriceMonth: boughtMonth.filter((i) => i.actualPrice === null).length,
      spentAll: items.filter((i) => i.purchased).reduce((a, i) => a + (i.actualPrice || 0), 0),
    };
  }

  /* ---------- Actions ---------- */
  function add(data) {
    const now = U.nowISO();
    const item = Object.assign({ id: U.uid('shop'), quantity: 1, estPrice: null, actualPrice: null, purchased: false, purchasedAt: null, notes: '', category: 'Other', createdAt: now, updatedAt: now }, data);
    db().update((s) => { s.shoppingItems.push(item); }, { scope: 'shopping' });
    return item.id;
  }

  function togglePurchased(id) {
    let nowBought = false;
    db().update((s) => {
      const i = s.shoppingItems.find((x) => x.id === id);
      if (!i) return;
      i.purchased = !i.purchased;
      i.purchasedAt = i.purchased ? U.nowISO() : null;
      if (!i.purchased) i.actualPrice = null;
      i.updatedAt = U.nowISO();
      nowBought = i.purchased;
    }, { scope: 'shopping' });
    if (nowBought) UI.toast('Got it! Add what you paid any time.', { icon: 'shopping-basket', action: { label: 'Undo', onClick: () => togglePurchased(id) } });
  }

  function setActual(id, value) {
    const v = value === '' ? null : Math.round(U.clamp(Number(value), 0, 1e7) * 100) / 100;
    if (value !== '' && !Number.isFinite(Number(value))) return;
    db().update((s) => { const i = s.shoppingItems.find((x) => x.id === id); if (i) { i.actualPrice = v; i.updatedAt = U.nowISO(); } }, { scope: 'shopping' });
  }

  function buyAgain(id) {
    const i = db().state.shoppingItems.find((x) => x.id === id);
    if (!i) return;
    add({ name: i.name, category: i.category, quantity: i.quantity, estPrice: i.estPrice, notes: i.notes });
    UI.toast(i.name + ' added to your list again', { icon: 'rotate-ccw' });
  }

  async function remove(id) {
    const i = db().state.shoppingItems.find((x) => x.id === id);
    if (!i) return;
    const ok = await UI.confirm({ title: 'Delete “' + i.name + '”?', message: i.purchased ? 'It will also be removed from your spending history.' : 'It will be removed from your list.', confirmLabel: 'Delete' });
    if (!ok) return;
    db().update((s) => { s.shoppingItems = s.shoppingItems.filter((x) => x.id !== id); }, { scope: 'shopping' });
  }

  async function clearPurchased() {
    const n = db().state.shoppingItems.filter((i) => i.purchased).length;
    if (!n) return;
    const ok = await UI.confirm({ title: 'Clear ' + U.plural(n, 'purchased item') + '?', message: 'They’ll be removed, along with their spending history. Consider exporting a backup first.', confirmLabel: 'Clear purchased' });
    if (!ok) return;
    db().update((s) => { s.shoppingItems = s.shoppingItems.filter((i) => !i.purchased); }, { scope: 'shopping' });
  }

  function openForm(id, defaults) {
    const existing = id ? db().state.shoppingItems.find((x) => x.id === id) : null;
    const i = existing || Object.assign({ name: '', category: 'Cleaning Supplies', quantity: 1, estPrice: null, actualPrice: null, purchased: false, notes: '' }, defaults || {});
    const cur = db().state.settings.currency;
    UI.modal({
      title: existing ? 'Edit item' : 'Add item',
      body: '<form id="shForm" novalidate>' +
        '<div class="field"><label class="label" for="sh-name">Item</label><input class="input" id="sh-name" name="name" maxlength="100" value="' + esc(i.name) + '" placeholder="e.g. All-purpose spray"></div>' +
        '<div class="field-row" style="margin-top:14px"><div class="field"><label class="label" for="sh-cat">Category</label><select class="select" id="sh-cat" name="category">' + UI.options(db().SHOPPING_CATEGORIES, i.category) + '</select></div>' +
          '<div class="field"><label class="label" for="sh-qty">Quantity</label><input class="input" type="number" min="1" max="9999" id="sh-qty" name="quantity" value="' + esc(i.quantity) + '"></div></div>' +
        '<div class="field-row" style="margin-top:14px"><div class="field"><label class="label" for="sh-est">Estimated price each <span class="opt">(' + esc(cur) + ')</span></label><input class="input" type="number" min="0" step="0.01" inputmode="decimal" id="sh-est" name="estPrice" value="' + esc(i.estPrice === null ? '' : i.estPrice) + '" placeholder="Optional"></div>' +
          '<div class="field"><label class="label" for="sh-act">Actual price paid, total <span class="opt">(' + esc(cur) + ')</span></label><input class="input" type="number" min="0" step="0.01" inputmode="decimal" id="sh-act" name="actualPrice" value="' + esc(i.actualPrice === null ? '' : i.actualPrice) + '" placeholder="After buying"></div></div>' +
        '<label class="toggle-row"><span class="grow"><strong class="text-sm">Purchased</strong><span class="choice-desc">Bought items count toward spending.</span></span><span class="switch"><input type="checkbox" name="purchased"' + (i.purchased ? ' checked' : '') + '><span></span></span></label>' +
        '<div class="field" style="margin-top:14px"><label class="label" for="sh-notes">Notes <span class="opt">(optional)</span></label><textarea class="textarea" id="sh-notes" name="notes" rows="2" maxlength="500" placeholder="Brand, size, store…">' + esc(i.notes) + '</textarea></div>' +
      '</form>',
      footer: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="shForm">' + (existing ? 'Save' : 'Add item') + '</button>',
      initialFocus: '#sh-name',
      onMount(el, close) {
        el.querySelector('#shForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const name = String(f.get('name') || '').trim();
          if (!name) { UI.fieldError(e.target, 'name', 'Name the item.'); return; }
          const money = (v) => { const t = String(v || '').trim(); return t === '' ? null : Math.round(U.clamp(Number(t), 0, 1e7) * 100) / 100; };
          const est = money(f.get('estPrice')), act = money(f.get('actualPrice'));
          if ((est !== null && !Number.isFinite(est)) || (act !== null && !Number.isFinite(act))) { UI.fieldError(e.target, 'estPrice', 'Use numbers only.'); return; }
          const purchased = f.get('purchased') === 'on';
          const data = { name: name.slice(0, 100), category: String(f.get('category')), quantity: U.clamp(Math.round(Number(f.get('quantity')) || 1), 1, 9999), estPrice: est, actualPrice: purchased ? act : null, purchased, notes: String(f.get('notes') || '').slice(0, 500) };
          if (existing) {
            db().update((s) => { const x = s.shoppingItems.find((y) => y.id === id); const wasBought = x.purchased; Object.assign(x, data, { updatedAt: U.nowISO() }); x.purchasedAt = purchased ? (wasBought ? x.purchasedAt : U.nowISO()) : null; }, { scope: 'shopping' });
          } else add(Object.assign(data, { purchasedAt: purchased ? U.nowISO() : null }));
          close('saved');
        });
      },
    });
  }

  /* ---------- View ---------- */
  const sv = { tab: 'tobuy', q: '', cat: '' };

  function row(i) {
    const est = lineEst(i);
    return '<li class="task-item shop-item' + (i.purchased ? ' done' : '') + '">' +
      '<label class="check check-lg"><input type="checkbox" data-sh-toggle="' + esc(i.id) + '" data-fk="sh-' + esc(i.id) + '"' + (i.purchased ? ' checked' : '') + ' aria-label="' + esc(i.name) + (i.purchased ? ' purchased' : ' — mark purchased') + '">' + icon('check') + '</label>' +
      '<div class="task-main"><button class="task-title-btn task-title" type="button" data-sh-edit="' + esc(i.id) + '">' + U.highlight(i.name, sv.q) + (i.quantity > 1 ? ' <span class="muted">× ' + i.quantity + '</span>' : '') + '</button>' +
        '<div class="task-meta">' + (!sv.cat ? '<span class="m">' + icon(CAT_ICONS[i.category] || 'package') + esc(i.category) + '</span>' : '') +
          (est !== null ? '<span class="m">Est. ' + esc(U.money(est)) + (i.quantity > 1 ? ' (' + esc(U.money(i.estPrice)) + ' each)' : '') + '</span>' : '') +
          (i.purchased ? '<span class="m">' + icon('calendar') + 'Bought ' + esc(U.formatDate(U.toISODate(new Date(i.purchasedAt)), { short: true })) + '</span>' : '') +
          (i.notes ? '<span class="m">' + icon('sticky-note') + esc(i.notes.slice(0, 60)) + '</span>' : '') + '</div></div>' +
      (i.purchased ? '<label class="shop-paid"><span class="sr-only">Actual price paid for ' + esc(i.name) + '</span><span class="shop-cur" aria-hidden="true">' + esc(db().state.settings.currency) + '</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" data-sh-paid="' + esc(i.id) + '" data-fk="shp-' + esc(i.id) + '" value="' + esc(i.actualPrice === null ? '' : i.actualPrice) + '" placeholder="Paid?"></label>' : '') +
      '<div class="task-actions"><button class="icon-btn icon-btn-sm" type="button" data-sh-menu="' + esc(i.id) + '" aria-label="More actions for ' + esc(i.name) + '" aria-haspopup="menu">' + icon('ellipsis') + '</button></div></li>';
  }

  function monthOverview(s) {
    const months = [];
    for (let k = 5; k >= 0; k--) months.push(U.addMonths(U.today().slice(0, 7) + '-01', -k).slice(0, 7));
    const spent = months.map((m) => s.shoppingItems.filter((i) => i.purchased && monthKey(i.purchasedAt) === m).reduce((a, i) => a + (i.actualPrice || 0), 0));
    const max = Math.max(1, ...spent);
    const cur = U.today().slice(0, 7);
    const byCat = db().SHOPPING_CATEGORIES.map((c) => ({ c, v: s.shoppingItems.filter((i) => i.purchased && monthKey(i.purchasedAt) === cur && i.category === c).reduce((a, i) => a + (i.actualPrice || 0), 0) })).filter((x) => x.v > 0);
    const catMax = Math.max(1, ...byCat.map((x) => x.v));
    return '<section class="card"><div class="card-head"><div><h2>Monthly overview</h2><p class="card-sub">Actual spending, last 6 months</p></div></div><div class="card-body">' +
      (spent.some((v) => v > 0) ? '<div class="bars" role="img" aria-label="Spending per month: ' + months.map((m, k) => U.MONTHS_SHORT[Number(m.slice(5)) - 1] + ' ' + U.money(spent[k])).join(', ') + '">' +
        months.map((m, k) => '<div class="bar-col' + (m === cur ? ' is-current' : '') + '"><span class="bar-v">' + (spent[k] ? esc(U.money(spent[k])) : '') + '</span><div class="bar" style="height:' + Math.max(4, spent[k] / max * 110) + 'px"></div><span class="bar-k">' + U.MONTHS_SHORT[Number(m.slice(5)) - 1] + '</span></div>').join('') + '</div>' +
        (byCat.length ? '<h3 class="text-sm" style="margin:18px 0 10px">This month by category</h3><div class="rp-list">' + byCat.map((x) => '<div><div class="rp-top text-sm"><span>' + esc(x.c) + '</span><span class="rp-num">' + esc(U.money(x.v)) + '</span></div>' + UI.progressBar(x.v / catMax * 100, { cls: 'thin' }) + '</div>').join('') + '</div>' : '')
        : UI.emptyState({ compact: true, icon: 'chart-column', title: 'No spending recorded yet', text: 'Mark items as bought and add what you paid to see your monthly overview.' })) +
    '</div></section>';
  }

  const view = {
    title: 'Shopping & Supplies',
    nav: 'shopping',
    render(el) {
      const s = db().state;
      const t = totals(s);
      el.innerHTML = '<div class="view" id="shView">' +
        '<div class="page-head"><div class="page-head-text"><h1>Shopping &amp; Supplies</h1><p class="page-sub">Everything your home needs, with costs in ' + esc(s.settings.currency) + ' (change it in <a href="#/settings">Settings</a>).</p></div>' +
          '<div class="page-actions"><button class="btn btn-primary" type="button" data-sh="add">' + icon('plus') + 'Add item</button></div></div>' +
        '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">' +
          '<div class="card stat"><span class="stat-label">To buy</span><div class="stat-value">' + t.toBuy + '</div><div class="stat-foot">' + U.plural(t.toBuy, 'item') + ' on the list</div></div>' +
          '<div class="card stat"><span class="stat-label">Estimated cost</span><div class="stat-value stat-money">' + esc(U.money(t.est)) + '</div><div class="stat-foot">' + (t.noEst ? t.noEst + ' without an estimate' : 'For items still to buy') + '</div></div>' +
          '<div class="card stat"><span class="stat-label">Spent this month</span><div class="stat-value stat-money">' + esc(U.money(t.spentMonth)) + '</div><div class="stat-foot">' + (t.boughtMonth ? U.plural(t.boughtMonth, 'purchase') + (t.noPriceMonth ? ' · ' + t.noPriceMonth + ' without a price' : '') : 'Nothing bought yet') + '</div></div>' +
          '<div class="card stat"><span class="stat-label">Estimate vs actual</span><div class="stat-value stat-money">' + (t.boughtMonth && t.estMonth ? esc(U.money(t.spentMonth - t.estMonth)) : '—') + '</div><div class="stat-foot">' + (t.boughtMonth && t.estMonth ? (t.spentMonth <= t.estMonth ? 'Under estimate this month' : 'Over estimate this month') : 'Needs estimates and prices') + '</div></div>' +
        '</div>' +
        '<div class="grid grid-dash" style="margin-top:20px;align-items:start">' +
          '<section class="card card-pad">' +
            '<form class="shop-quick" id="shQuick" novalidate><label class="sr-only" for="shQuickName">Quick add item</label><input class="input" id="shQuickName" data-fk="sh-quick" maxlength="100" placeholder="Quick add — e.g. Sponges" autocomplete="off">' +
              '<label class="sr-only" for="shQuickCat">Category</label><select class="select" id="shQuickCat">' + UI.options(db().SHOPPING_CATEGORIES, sv.cat || 'Cleaning Supplies') + '</select><button class="btn btn-sage" type="submit">' + icon('plus') + '<span class="hide-sm">Add</span></button></form>' +
            '<div class="tabs" role="tablist" aria-label="Filter by status" style="margin:16px 0 12px">' +
              [['tobuy', 'To buy'], ['bought', 'Purchased'], ['all', 'All']].map(([k, l]) => '<button class="tab" type="button" role="tab" data-sh-tab="' + k + '" aria-selected="' + (sv.tab === k) + '">' + l + ' <span class="tab-count">' + (k === 'tobuy' ? t.toBuy : k === 'bought' ? s.shoppingItems.length - t.toBuy : s.shoppingItems.length) + '</span></button>').join('') + '</div>' +
            '<div class="toolbar"><div class="search-field input-icon">' + icon('search') + '<label class="sr-only" for="shSearch">Search items</label><input class="input" id="shSearch" type="search" placeholder="Search items" value="' + esc(sv.q) + '" autocomplete="off"></div>' +
              '<label class="sr-only" for="shCat">Filter by category</label><select class="select" id="shCat">' + UI.options([{ value: '', label: 'All categories' }].concat(db().SHOPPING_CATEGORIES), sv.cat) + '</select>' +
              (s.shoppingItems.some((i) => i.purchased) ? '<button class="btn btn-sm btn-ghost" type="button" data-sh="clear">' + icon('trash-2') + 'Clear purchased</button>' : '') + '</div>' +
            '<div id="shList"></div>' +
          '</section>' +
          '<div class="stack">' + monthOverview(s) +
            '<section class="card card-pad"><h2>Running low?</h2><p class="muted text-sm" style="margin-top:6px">Your weekly reset includes “Check cleaning supplies” — tick items here as you notice them, and they’ll be ready for your next shop.</p><a class="btn btn-sm btn-sage" style="margin-top:12px" href="#/weekly-reset">' + icon('calendar-check') + 'Open weekly reset</a></section>' +
          '</div>' +
        '</div></div>';

      const v = el.querySelector('#shView');
      const renderList = () => {
        const q = sv.q.trim().toLowerCase();
        const list = db().state.shoppingItems
          .filter((i) => sv.tab === 'all' || (sv.tab === 'tobuy' ? !i.purchased : i.purchased))
          .filter((i) => !sv.cat || i.category === sv.cat)
          .filter((i) => !q || (i.name + ' ' + i.notes + ' ' + i.category).toLowerCase().indexOf(q) !== -1)
          .sort((a, b) => Number(a.purchased) - Number(b.purchased) || (a.purchased ? (a.purchasedAt < b.purchasedAt ? 1 : -1) : a.name.localeCompare(b.name)));
        const box = v.querySelector('#shList');
        if (!db().state.shoppingItems.length) { box.innerHTML = UI.emptyState({ icon: 'shopping-basket', title: 'Your list is empty', text: 'Add supplies as you notice them running low — future you will thank you.', action: { id: 'add', label: 'Add an item', icon: 'plus' } }); return; }
        if (!list.length) { box.innerHTML = UI.emptyState({ compact: true, icon: q || sv.cat ? 'search-x' : 'check-check', title: q || sv.cat ? 'No matching items' : sv.tab === 'tobuy' ? 'Nothing left to buy' : 'No purchases yet', text: q || sv.cat ? 'Try another search or category.' : '' }); return; }
        if (!sv.cat && sv.tab !== 'bought') {
          box.innerHTML = db().SHOPPING_CATEGORIES.map((c) => { const items = list.filter((i) => i.category === c); return items.length ? '<h2 class="shop-group">' + icon(CAT_ICONS[c]) + esc(c) + ' <span class="muted">' + items.length + '</span></h2><ul class="task-list">' + items.map(row).join('') + '</ul>' : ''; }).join('');
        } else box.innerHTML = '<ul class="task-list">' + list.map(row).join('') + '</ul>';
      };
      renderList();
      v.querySelector('#shSearch').addEventListener('input', U.debounce((e) => { sv.q = e.target.value; renderList(); }, 120));
      v.querySelector('#shCat').addEventListener('change', (e) => { sv.cat = e.target.value; renderList(); });
      v.querySelector('#shQuick').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = v.querySelector('#shQuickName').value.trim();
        if (!name) { v.querySelector('#shQuickName').focus(); return; }
        sv.tab = sv.tab === 'bought' ? 'tobuy' : sv.tab;
        add({ name: name.slice(0, 100), category: v.querySelector('#shQuickCat').value });
        UI.toast(name + ' added', { icon: 'plus' });
      });
      v.addEventListener('change', (e) => {
        const tg = e.target.closest('[data-sh-toggle]'); if (tg) { togglePurchased(tg.getAttribute('data-sh-toggle')); return; }
        const pd = e.target.closest('[data-sh-paid]'); if (pd) setActual(pd.getAttribute('data-sh-paid'), pd.value.trim());
      });
      v.addEventListener('click', (e) => {
        const tb = e.target.closest('[data-sh-tab]'); if (tb) { sv.tab = tb.getAttribute('data-sh-tab'); HRP.router.render(false); return; }
        const a = e.target.closest('[data-sh], [data-action="add"]');
        if (a) { const k = a.getAttribute('data-sh') || 'add'; if (k === 'add') openForm(null, sv.cat ? { category: sv.cat } : null); else if (k === 'clear') clearPurchased(); return; }
        const ed = e.target.closest('[data-sh-edit]'); if (ed) { openForm(ed.getAttribute('data-sh-edit')); return; }
        const m = e.target.closest('[data-sh-menu]');
        if (m) {
          const id = m.getAttribute('data-sh-menu');
          const it = db().state.shoppingItems.find((x) => x.id === id);
          UI.menu(m, [
            { label: 'Edit', icon: 'pencil', onClick: () => openForm(id) },
            { label: it.purchased ? 'Mark as not bought' : 'Mark as bought', icon: it.purchased ? 'undo-2' : 'check', onClick: () => togglePurchased(id) },
            it.purchased ? { label: 'Buy again', icon: 'rotate-ccw', onClick: () => buyAgain(id) } : null,
            { sep: true }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(id) },
          ].filter(Boolean));
        }
      });
    },
  };

  HRP.shopping = { view, totals, add, togglePurchased, openForm };
})(window);
