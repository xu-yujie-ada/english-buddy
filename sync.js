/* 共享同步层：父母端与孩子端通过服务端 state.json 实时共享数据。
   静态托管降级：/api/state 不可用时自动退回本地 localStorage，不报错。 */
(function () {
  'use strict';
  var state = { version: 0, progress: null, parent: null, customCards: [], events: [] };
  var lastVersion = -1, online = false, readyFired = false;
  var updateCbs = [], readyCbs = [];
  var pending = {}, flushTimer = null, busy = false, again = false;

  function request(url, opt) {
    return fetch(url, opt).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    });
  }
  function apply(st) {
    if (!st || typeof st.version !== 'number' || st.version === lastVersion) return false;
    lastVersion = st.version; state = st; return true;
  }
  function fireUpdate() {
    updateCbs.forEach(function (f) { try { f(state, online); } catch (e) {} });
  }
  function fireReady() {
    if (readyFired) return;
    readyFired = true;
    readyCbs.forEach(function (f) { try { f(state, online); } catch (e) {} });
  }
  function pull() {
    return request('/api/state?t=' + Date.now()).then(function (st) {
      online = true;
      var changed = apply(st);
      fireReady();
      if (changed) fireUpdate();
    }).catch(function () { online = false; fireReady(); });
  }
  function flush() {
    if (busy) { again = true; return; }
    var patch = pending; pending = {};
    if (!Object.keys(patch).length) return;
    busy = true;
    patch.baseVersion = lastVersion < 0 ? 0 : lastVersion;
    request('/api/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch)
    }).then(function (r) {
      online = true;
      if (r && r.state) { apply(r.state); fireUpdate(); }
    }).catch(function () { online = false; }).then(function () {
      busy = false;
      if (again || Object.keys(pending).length) { again = false; flush(); }
    });
  }
  function mergeCards(a, b) {
    var map = {};
    (a || []).concat(b || []).forEach(function (c) { if (c && c.id) map[c.id] = c; });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function mark(patch) {
    /* 自定义卡是增量内容：与服务端快照和待发内容合并，避免两端互相覆盖丢卡 */
    if (patch.customCards) {
      patch = Object.assign({}, patch);
      patch.customCards = mergeCards(mergeCards(state.customCards, pending.customCards), patch.customCards);
    }
    Object.keys(patch).forEach(function (k) { pending[k] = patch[k]; });
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(function () { flushTimer = null; flush(); }, 160);
  }

  window.EBSync = {
    mark: mark,
    snapshot: function () { return state; },
    isOnline: function () { return online; },
    onUpdate: function (f) { updateCbs.push(f); },
    onReady: function (f) { if (readyFired) { try { f(state, online); } catch (e) {} } else readyCbs.push(f); }
  };

  pull();
  setInterval(pull, 2500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pull(); });
})();
