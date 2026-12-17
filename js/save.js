/* 最小存檔：一個對話一份，綁定卡片，附回溯快照 */
window.XXSave = function (opt) {
  var GAME = opt.game, MAX = 10, VER = 1, SEP = '|';
  var mem = {}, dbp = null, cur = null, role = '', conv = '', S = { onError: opt.onError || function () {} };
  var cp = function (v) { return JSON.parse(JSON.stringify(v)); };

  /* ---------- 儲存層：IndexedDB，打不開時只存記憶體並通知 ---------- */
  function db() {
    return dbp || (dbp = new Promise(function (ok, no) {
      var r = indexedDB.open('my-panel-save', 1);             // 打不開會直接丟錯，也算失敗
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { no(r.error); };
    }));
  }
  function run(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, no) {
        var tx = d.transaction('kv', mode), q = fn(tx.objectStore('kv'));
        tx.oncomplete = function () { ok(q.result); };
        tx.onerror = tx.onabort = function () { no(tx.error); };
      });
    });
  }
  function put(k, v) {
    mem[k] = cp(v);
    return run('readwrite', function (s) { return s.put(cp(v), k); }).catch(function (e) { S.onError(e); });
  }
  function get(k) {
    if (mem[k]) return Promise.resolve(cp(mem[k]));
    return run('readonly', function (s) { return s.get(k); }).catch(function (e) { S.onError(e); return null; });
  }
  var key = function () { return [GAME, role, conv].join(SEP); };

  /* ---------- 檢查：遊戲、卡片、版本都要對 ---------- */
  function check(x) {
    if (!x || x.game !== GAME || !x.s || !Array.isArray(x.log)) return '存檔格式不對';
    if (x.role !== role) return '這是另一張卡的存檔，不能使用';
    if (x.v > VER) return '存檔來自較新的版本，請重新整理頁面';
    return '';
  }
  function fresh() { return { v: VER, game: GAME, role: role, at: Date.now(), full: true, log: [], s: opt.blank() }; }

  S.data = function () { return cur && cur.s; };
  S.file = function () { return cur && cp(cur); };
  S.commit = function () {
    if (!cur) return Promise.resolve();
    cur.at = Date.now();
    if (!conv) { S.onError(new Error('讀不到對話編號')); return Promise.resolve(); }   // 不要存進共用的位置
    return put(key(), cur).then(function () { if (opt.onSaved) opt.onSaved(conv, cp(cur)); });
  };
  /* 換對話。bakFile 是放在聊天頁的備份（可沒有） */
  S.open = function (r, c, bakFile) {
    role = r; conv = c; cur = null;
    var k = key();
    return (c ? get(k) : Promise.resolve(null)).then(function (x) {
      if (k !== key()) return;                                // 讀取途中又換了對話
      if (!x || check(x)) x = bakFile && !check(bakFile) ? bakFile : null;
      cur = x || fresh();
    });
  };
  /* 以畫面上最後一則回覆為起點：之前的都當成已經算過，不再入帳 */
  function from(x, list) {
    var n = list.length;
    x.log = n ? [{ id: list[n - 1].id, pre: cp(x.s) }] : []; x.full = !n;
    cur = x;
  }
  function keepOld() { return conv && cur ? put(key() + SEP + 'old', cur) : Promise.resolve(); }
  S.restart = function (list) { var p = keepOld(); from(fresh(), list); return p.then(S.commit); };
  /* 匯入存檔碼或載入雲端存檔。list 是目前畫面上的回覆 */
  S.adopt = function (x, list) {
    var e = check(x); if (e) return e;
    keepOld(); from(cp(x), list); S.commit(); return '';
  };

  /* ---------- 對照畫面上的回覆：新回覆入帳，消失的回覆退回 ---------- */
  S.sync = function (list, apply) {
    if (!cur) return '';
    var log = cur.log, ids = list.map(function (x) { return x.id; }), res = '', i, p = -1;
    for (i = log.length - 1; i >= 0; i--) if ((p = ids.lastIndexOf(log[i].id)) >= 0) break;
    if (i < log.length - 1) {                                 // 最後幾筆不在畫面上：被回溯、重說或改寫
      if (i < 0 && !cur.full) return 'far';                   // 超過快照範圍，不動數值，交給玩家決定
      keepOld();
      cur.s = cp(log[i + 1].pre); cur.log = log = log.slice(0, i + 1); res = 'rewind';
    }
    list.slice(p + 1).forEach(function (x) {
      log.push({ id: x.id, pre: cp(cur.s) });
      if (x.ev) apply(cur.s, x.ev);
      if (log.length > MAX) { log.shift(); cur.full = false; }
      res = res || 'new';
    });
    if (res) S.commit();
    return res;
  };

  /* ---------- 存檔碼：JSON → 壓縮 → base64 ---------- */
  function pipe(u8, T) { return new Response(new Blob([u8]).stream().pipeThrough(new T('deflate-raw'))).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  S.encode = function (x) {
    return pipe(new TextEncoder().encode(JSON.stringify(x)), CompressionStream).then(function (u) {
      var t = ''; for (var i = 0; i < u.length; i += 32768) t += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
      return 'XS1.' + btoa(t);
    });
  };
  S.decode = function (code) {
    return Promise.resolve().then(function () {
      var c = String(code).replace(/\s+/g, '');
      if (c.indexOf('XS1.') !== 0) throw new Error('不是這款遊戲的存檔碼');
      return pipe(Uint8Array.from(atob(c.slice(4)), function (ch) { return ch.charCodeAt(0); }), DecompressionStream);
    }).then(function (u) { return JSON.parse(new TextDecoder().decode(u)); });
  };
  return S;
};
