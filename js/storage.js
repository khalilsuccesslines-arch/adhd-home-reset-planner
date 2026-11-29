/* ==========================================================================
   storage.js — low-level persistence adapter around localStorage.
   Only database.js talks to this; modules never touch storage directly.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});

  const KEY = 'hrp:data';
  const BACKUP_KEY = 'hrp:data:previous'; // last known-good copy, kept for recovery

  let available = false;
  try {
    const probe = '__hrp_probe__';
    global.localStorage.setItem(probe, '1');
    global.localStorage.removeItem(probe);
    available = true;
  } catch (e) {
    available = false;
  }

  function isQuotaError(err) {
    return err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014);
  }

  /** Returns { ok, data, error } — never throws. */
  function load() {
    if (!available) return { ok: false, data: null, error: 'unavailable' };
    try {
      const raw = global.localStorage.getItem(KEY);
      if (!raw) return { ok: true, data: null };
      return { ok: true, data: JSON.parse(raw) };
    } catch (err) {
      // Main copy is corrupted — try the previous good copy.
      try {
        const prev = global.localStorage.getItem(BACKUP_KEY);
        if (prev) return { ok: true, data: JSON.parse(prev), recovered: true };
      } catch (e) { /* fall through */ }
      return { ok: false, data: null, error: 'corrupt' };
    }
  }

  /** Persist the full state. Returns { ok, error, bytes }. */
  function save(state) {
    if (!available) return { ok: false, error: 'unavailable' };
    let json;
    try {
      json = JSON.stringify(state);
    } catch (err) {
      return { ok: false, error: 'serialize' };
    }
    try {
      const current = global.localStorage.getItem(KEY);
      if (current) {
        try { global.localStorage.setItem(BACKUP_KEY, current); } catch (e) { /* backup is best-effort */ }
      }
      global.localStorage.setItem(KEY, json);
      return { ok: true, bytes: json.length };
    } catch (err) {
      if (isQuotaError(err)) {
        // Free the backup slot and retry once.
        try {
          global.localStorage.removeItem(BACKUP_KEY);
          global.localStorage.setItem(KEY, json);
          return { ok: true, bytes: json.length, droppedBackup: true };
        } catch (e2) {
          return { ok: false, error: 'quota' };
        }
      }
      return { ok: false, error: 'unknown' };
    }
  }

  function clear() {
    if (!available) return;
    try {
      global.localStorage.removeItem(KEY);
      global.localStorage.removeItem(BACKUP_KEY);
    } catch (e) { /* ignore */ }
  }

  HRP.storage = { KEY, load, save, clear, get available() { return available; } };
})(window);
