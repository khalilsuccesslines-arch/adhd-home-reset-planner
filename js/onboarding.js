/* ==========================================================================
   onboarding.js — first-run setup (8 short steps, all optional after step 1).
   Can be re-run from Settings; re-running never duplicates rooms.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});
  const U = HRP.util;
  const { esc, icon } = U;
  const db = () => HRP.db;

  const SIZES = [
    { value: 'small', label: 'Small', desc: 'Studio or 1 bedroom', icon: 'house', rooms: ['living-room', 'kitchen', 'bedroom', 'bathroom'] },
    { value: 'medium', label: 'Medium', desc: '2–3 bedrooms', icon: 'house-plus', rooms: ['living-room', 'kitchen', 'bedroom', 'bathroom', 'dining-room', 'home-office', 'hallway'] },
    { value: 'large', label: 'Large', desc: '4+ rooms, extra spaces', icon: 'building-2', rooms: ['living-room', 'kitchen', 'bedroom', 'bathroom', 'dining-room', 'home-office', 'laundry-room', 'hallway', 'garage'] },
    { value: 'custom', label: 'Custom', desc: 'I’ll pick my rooms', icon: 'shapes', rooms: [] },
  ];
  const FREQUENCIES = [
    { value: 'daily', label: 'Little and often', desc: 'Short daily touches, weekly basics', icon: 'sparkles' },
    { value: 'weekly', label: 'Weekly', desc: 'Basics once a week', icon: 'calendar-check' },
    { value: 'biweekly', label: 'Every two weeks', desc: 'A lighter rhythm', icon: 'calendar-range' },
    { value: 'monthly', label: 'Monthly', desc: 'Minimal upkeep', icon: 'calendar' },
  ];
  const WEEK_STARTS = [{ value: 0, label: 'Sunday' }, { value: 1, label: 'Monday' }, { value: 6, label: 'Saturday' }];
  const TOTAL = 8;

  let root = null;
  let step = 1;
  let draft = null;
  let rerun = false;

  function open(opts) {
    rerun = !!(opts && opts.rerun);
    const st = db().state.settings;
    const existingTypes = new Set(db().state.rooms.map((r) => r.type));
    draft = {
      displayName: st.displayName, homeName: st.homeName, homeSize: st.homeSize || '',
      rooms: rerun ? [] : SIZES[1].rooms.slice(),
      starter: true, cleaningFrequency: st.cleaningFrequency || 'weekly', weekStart: st.weekStart,
      existingTypes,
    };
    step = 1;
    if (root) root.remove();
    root = document.createElement('div');
    root.className = 'onboarding';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Set up your planner');
    document.body.appendChild(root);
    document.body.style.overflow = 'hidden';
    root.addEventListener('keydown', onKey);
    render();
  }

  function close() {
    if (!root) return;
    root.remove();
    root = null;
    document.body.style.overflow = '';
  }

  function onKey(e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); next(); }
    if (e.key === 'Escape' && rerun) close();
  }

  function aside() {
    return '<aside class="ob-aside"><div class="brand"><span class="brand-mark">' + icon('house-heart') + '</span><span class="brand-text"><span class="brand-name">Home Reset</span><span class="brand-sub">ADHD-friendly planner</span></span></div>' +
      '<div class="ob-art">' + HRP.art.home() + '</div>' +
      '<div class="ob-quote"><h2>A calmer home, one small step at a time.</h2><p>Big cleaning jobs become short, doable actions — with gentle reminders and progress you can see.</p>' +
      '<ul class="ob-points"><li>' + icon('check') + 'Break rooms into tiny tasks</li><li>' + icon('check') + 'Repeating tasks schedule themselves</li><li>' + icon('check') + 'Your data stays in this browser</li></ul></div>' +
      '<p style="font-size:.75rem;color:#9FB39C">Step ' + step + ' of ' + TOTAL + '</p></aside>';
  }

  function stepBody() {
    switch (step) {
      case 1: return {
        eyebrow: rerun ? 'Setup' : 'Welcome',
        title: rerun ? 'Let’s update your setup' : 'Welcome to your Home Reset Planner',
        lead: rerun ? 'Change your details or add more rooms. Nothing you already have will be removed.' : 'Let’s set things up in about a minute. Every step after this one is optional — skip anything you like and change it later in Settings.',
        html: '<div class="ob-note">' + icon('shield-check') + '<span>Everything you enter is saved privately in this browser. Nothing is sent anywhere.</span></div>',
      };
      case 2: return {
        eyebrow: 'About you', title: 'What should we call you?', lead: 'Used for your greeting on the dashboard.',
        html: '<div class="field"><label class="label sr-only" for="ob-name">Display name</label><input class="input" type="text" id="ob-name" maxlength="40" placeholder="Your first name" value="' + esc(draft.displayName) + '" autocomplete="given-name"></div>',
      };
      case 3: return {
        eyebrow: 'Your home', title: 'Give your home a name', lead: 'Something friendly — “The Flat”, “Casa Rivera”, or just “Home”.',
        html: '<div class="field"><label class="label sr-only" for="ob-home">Home name</label><input class="input" type="text" id="ob-home" maxlength="60" placeholder="e.g. Our Apartment" value="' + esc(draft.homeName) + '"></div>',
      };
      case 4: return {
        eyebrow: 'Your home', title: 'How big is your home?', lead: 'We’ll suggest rooms to match. You can adjust them next.',
        html: '<div class="choice-grid" role="radiogroup" aria-label="Home size">' + SIZES.map((s) =>
          '<label class="choice choice-tall"><input type="radio" name="ob-size" value="' + s.value + '"' + (draft.homeSize === s.value ? ' checked' : '') + '>' + icon(s.icon) + '<span>' + s.label + '<span class="choice-desc">' + s.desc + '</span></span></label>').join('') + '</div>',
      };
      case 5: {
        const types = Object.keys(db().ROOM_TYPES);
        return {
          eyebrow: 'Rooms', title: rerun ? 'Add more rooms' : 'Which rooms do you have?', lead: 'Pick the spaces you want to look after. You can add custom rooms any time.',
          html: '<div class="choice-grid">' + types.map((t) => {
            const meta = db().ROOM_TYPES[t];
            const has = draft.existingTypes.has(t) && rerun;
            return '<label class="choice"><input type="checkbox" name="ob-room" value="' + t + '"' + (has || draft.rooms.indexOf(t) !== -1 ? ' checked' : '') + (has ? ' disabled' : '') + '>' + icon(meta.icon) + '<span>' + meta.name + (has ? '<span class="choice-desc">Already added</span>' : '') + '</span></label>';
          }).join('') + '</div>' +
          '<label class="toggle-row"><span class="grow"><strong class="text-sm">Add starter checklists</strong><span class="choice-desc">2–5 gentle repeating tasks per room, spread across the week so nothing piles up.</span></span>' +
          '<span class="switch"><input type="checkbox" id="ob-starter"' + (draft.starter ? ' checked' : '') + '><span></span></span></label>',
        };
      }
      case 6: return {
        eyebrow: 'Rhythm', title: 'How often do you like to clean?', lead: 'This sets how often starter tasks repeat. There’s no wrong answer.',
        html: '<div class="choice-grid" role="radiogroup" aria-label="Cleaning frequency">' + FREQUENCIES.map((f) =>
          '<label class="choice choice-tall"><input type="radio" name="ob-freq" value="' + f.value + '"' + (draft.cleaningFrequency === f.value ? ' checked' : '') + '>' + icon(f.icon) + '<span>' + f.label + '<span class="choice-desc">' + f.desc + '</span></span></label>').join('') + '</div>',
      };
      case 7: return {
        eyebrow: 'Calendar', title: 'When does your week start?', lead: 'Used for weekly resets and charts.',
        html: '<div class="choice-grid" role="radiogroup" aria-label="First day of the week">' + WEEK_STARTS.map((w) =>
          '<label class="choice"><input type="radio" name="ob-week" value="' + w.value + '"' + (Number(draft.weekStart) === w.value ? ' checked' : '') + '>' + icon('calendar-days') + '<span>' + w.label + '</span></label>').join('') + '</div>',
      };
      default: {
        const newRooms = draft.rooms.filter((t) => !(rerun && draft.existingTypes.has(t)));
        const taskCount = draft.starter ? newRooms.reduce((a, t) => a + (db().STARTER_TASKS[t] || []).length, 0) : 0;
        return {
          eyebrow: 'All set', title: (draft.displayName ? 'You’re ready, ' + esc(draft.displayName) + '!' : 'You’re ready!'), lead: 'Here’s what we’ll set up. Start with just one task today — that’s plenty.', raw: true,
          html: '<div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">' +
            '<div class="row">' + icon('house') + '<span>' + esc(draft.homeName || 'My Home') + '</span></div>' +
            '<div class="row">' + icon('door-open') + '<span>' + (newRooms.length ? U.plural(newRooms.length, 'new room') : (rerun ? 'No new rooms' : 'No rooms yet — add them any time')) + '</span></div>' +
            (taskCount ? '<div class="row">' + icon('list-checks') + '<span>' + U.plural(taskCount, 'starter task') + ', repeating ' + esc((FREQUENCIES.find((f) => f.value === draft.cleaningFrequency) || {}).label.toLowerCase()) + '</span></div>' : '') +
            '<div class="row">' + icon('calendar-days') + '<span>Weeks start on ' + U.WEEKDAYS[Number(draft.weekStart)] + '</span></div>' +
          '</div>',
        };
      }
    }
  }

  function render() {
    const b = stepBody();
    root.innerHTML = aside() +
      '<div class="ob-main">' +
        '<div class="ob-progress" aria-hidden="true">' + Array.from({ length: TOTAL }, (_, i) => '<span class="' + (i < step ? 'on' : '') + '"></span>').join('') + '</div>' +
        '<div class="ob-step">' +
          '<p class="ob-eyebrow">' + esc(b.eyebrow) + ' · Step ' + step + ' of ' + TOTAL + '</p>' +
          '<h1 tabindex="-1" id="ob-title">' + (b.raw ? b.title : esc(b.title)) + '</h1>' +
          '<p class="lead">' + esc(b.lead) + '</p>' + b.html +
        '</div>' +
        '<div class="ob-actions">' +
          (step > 1 ? '<button class="btn btn-ghost" type="button" data-ob="back">' + icon('chevron-left') + 'Back</button>' : (rerun ? '<button class="btn btn-ghost" type="button" data-ob="cancel">Cancel</button>' : '<button class="btn btn-ghost" type="button" data-ob="skip-all">Skip setup</button>')) +
          '<span class="spacer"></span>' +
          (step > 1 && step < TOTAL ? '<button class="btn btn-ghost" type="button" data-ob="skip">Skip</button>' : '') +
          '<button class="btn btn-primary btn-lg" type="button" data-ob="next">' + (step === 1 ? 'Get started' : step === TOTAL ? 'Go to dashboard' : 'Continue') + icon(step === TOTAL ? 'arrow-right' : 'chevron-right') + '</button>' +
        '</div>' +
      '</div>';
    root.querySelector('.ob-actions').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ob]');
      if (!btn) return;
      const a = btn.getAttribute('data-ob');
      if (a === 'next') next();
      else if (a === 'back') { collect(); step--; render(); }
      else if (a === 'skip') { step++; render(); }
      else if (a === 'skip-all') finish(true);
      else if (a === 'cancel') close();
    });
    if (step === 4) {
      root.querySelectorAll('input[name="ob-size"]').forEach((r) => r.addEventListener('change', () => {
        draft.homeSize = r.value;
        const size = SIZES.find((s) => s.value === r.value);
        if (size && size.value !== 'custom') draft.rooms = size.rooms.slice();
      }));
    }
    root.scrollTop = 0;
    requestAnimationFrame(() => {
      const input = root.querySelector('.ob-step input[type="text"]');
      (input || root.querySelector('#ob-title')).focus();
    });
  }

  function collect() {
    const q = (sel) => root.querySelector(sel);
    if (step === 2) draft.displayName = q('#ob-name').value.trim().slice(0, 40);
    if (step === 3) draft.homeName = q('#ob-home').value.trim().slice(0, 60);
    if (step === 4) { const r = q('input[name="ob-size"]:checked'); if (r) draft.homeSize = r.value; }
    if (step === 5) {
      draft.rooms = Array.from(root.querySelectorAll('input[name="ob-room"]:checked:not(:disabled)')).map((i) => i.value);
      draft.starter = q('#ob-starter').checked;
    }
    if (step === 6) { const r = q('input[name="ob-freq"]:checked'); if (r) draft.cleaningFrequency = r.value; }
    if (step === 7) { const r = q('input[name="ob-week"]:checked'); if (r) draft.weekStart = Number(r.value); }
  }

  function next() {
    collect();
    if (step < TOTAL) { step++; render(); return; }
    finish(false);
  }

  function finish(skipped) {
    const types = skipped ? [] : draft.rooms.filter((t) => !(rerun && draft.existingTypes.has(t)));
    db().update((s) => {
      if (!skipped) {
        s.settings.displayName = draft.displayName;
        s.settings.homeName = draft.homeName;
        s.settings.homeSize = draft.homeSize;
        s.settings.cleaningFrequency = draft.cleaningFrequency;
        s.settings.weekStart = Number(draft.weekStart);
      }
      s.meta.onboarded = true;
    }, { scope: 'onboarding' });
    if (types.length) HRP.rooms.seed(types, draft.starter, draft.cleaningFrequency);
    close();
    HRP.router.go('/dashboard');
    HRP.ui.toast(skipped ? 'Setup skipped — you can run it again from Settings' : 'Your planner is ready', { icon: 'sparkles' });
  }

  HRP.onboarding = { open, close, FREQUENCIES, SIZES };
})(window);
