/* 最小載入器：跑在聊天頁，負責開面板、讀回覆、附資料、代送訊息 */
(function () {
  if (window.XXP) return;
  var PANEL = 'https://yenshijeng.github.io/lt-demo-panel/';          // 改成自己的面板網址
  var ORI = new URL(PANEL).origin, OPEN = '[[XX]]', CLOSE = '[[/XX]]';
  var roleNow = function () { return new URL(location.href).searchParams.get('roleId') || ''; };
  var ROLE = roleNow(), BAK = 'xx.bak.' + ROLE;
  var root, frame, fail, timer, ready = false, gone = false, armed = '', failT = 0;

  /* ---------- 小工具 ---------- */
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
  function seen(e) { return e.getClientRects().length > 0; }
  function post(m) { if (frame && frame.contentWindow) frame.contentWindow.postMessage(Object.assign({ xx: 1 }, m), ORI); }
  function baks() { try { return JSON.parse(localStorage.getItem(BAK)) || {}; } catch (e) { return {}; } }
  function bakPut(conv, code) {
    if (!conv) return;
    var a = baks(); a[conv] = { at: Date.now(), code: code };
    Object.keys(a).sort(function (x, y) { return a[y].at - a[x].at; }).slice(12).forEach(function (k) { delete a[k]; });
    try { localStorage.setItem(BAK, JSON.stringify(a)); } catch (e) {}
  }

  /* ---------- 讀對話 ---------- */
  function isUser(e) { return e.classList.contains('is-user') || e.getAttribute('data-lt-role') === 'user'; }
  function msgs() {
    var a = [].slice.call(document.querySelectorAll('.message-item,[data-lt="message"]')).filter(function (e) {
      return !root.contains(e) && !e.matches('.summary-message,.is-system-only') && !(e.parentElement && e.parentElement.closest('.message-item,[data-lt="message"]'));
    });
    if (a.some(seen)) a = a.filter(seen);
    for (var i = a.length - 1; i >= 0; i--) if (a[i].querySelector('.xx-op')) return { op: true, a: a.slice(i + 1) };
    return { op: false, a: a };
  }
  function busy() {
    if (document.querySelector('[data-lt="send"].is-stop')) return true;
    if ((document.body.innerText || '').indexOf('正在回覆') >= 0) return true;
    return [].some.call(document.querySelectorAll('uni-text span'), function (e) { return e.textContent.trim() === '思考中'; });
  }
  function atEnd(m) {                                         // 往上捲看舊訊息時，不收事件也不判斷回溯
    for (var e = m && m.parentElement; e && e !== document.body; e = e.parentElement) {
      var o = getComputedStyle(e).overflowY;
      if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 20) return near(e);
    }
    return near(document.scrollingElement);                   // 手機是整頁捲動，body 的 scrollTop 永遠是 0，不能用
  }
  function near(e) { return e.scrollHeight - e.scrollTop - e.clientHeight < Math.max(1200, e.clientHeight * 2); }
  function plain(m) {                                         // 正文的中文字，排除事件區塊與思考內容
    var t = '';
    m = m.querySelector('.message-bubble,.msg-content-wrap') || m;   // 只取正文。手機版外層還有卡名與按鈕文字
    (function walk(n) {
      if (n.nodeType === 3) { t += n.nodeValue; return; }
      if (n.nodeType !== 1 || n.matches('pre,.xx-ev,.thinking-panel,.message-actions,.action-buttons')) return;
      [].forEach.call(n.childNodes, walk);
    })(m);
    return (t.match(/[\u3400-\u9fff]/g) || []).join('');
  }
  function replies(list) {                                    // 每則 AI 回覆 → { id: 指紋, ev: 事件或 null }
    var u = '', out = [];
    list.forEach(function (m) {
      if (isUser(m)) { u = plain(m).slice(0, 80); return; }
      var c = m.querySelector('.xx-ev'), raw = c ? c.textContent.replace(/\s+/g, '') : '', ev = null;
      try { ev = c ? JSON.parse(c.textContent) : null; } catch (e) {}
      out.push({ id: hash(u + '|' + raw + '|' + plain(m).slice(0, 60)), ev: ev });
    });
    return out;
  }

  /* ---------- 對話編號：rw-chatDetail 切換對話後會停在舊編號，只當最後備援 ---------- */
  var SRC = ['conversation-notepad-modal', 'user-directive-modal', 'MemoryPanel', 'rw-chatDetail'];
  function convId() {
    try {
      var got = {};
      (function walk(v, d) {
        if (!v || typeof v !== 'object' || d > 400) return;
        var c = v.component;
        if (c) {
          var name = c.type && (c.type.name || c.type.__name), p = c.props || {};
          if (p.conversationId && SRC.indexOf(name) >= 0) {
            var rid = '', off = false;
            for (var q = c; q; q = q.parent) {                // 往上找：頁面有沒有停用、屬於哪張卡
              if (q.isDeactivated || q.isUnmounted) off = true;
              if (!rid) rid = (q.props && q.props.roleId) || (q.attrs && q.attrs.roleId) || '';
            }
            if (!off && (!rid || String(rid) === ROLE)) got[name] = String(p.conversationId);
          }
          walk(c.subTree, d + 1);
        }
        if (v.suspense) walk(v.suspense.activeBranch, d + 1);
        if (Array.isArray(v.children)) v.children.forEach(function (x) { walk(x, d + 1); });
      })({ component: document.querySelector('#app').__vue_app__._instance }, 0);
      for (var i = 0; i < SRC.length; i++) if (got[SRC[i]]) return got[SRC[i]];
    } catch (e) {}
    return '';
  }

  /* ---------- 填入與送出 ---------- */
  function fill(text, go) {
    var ta = [].slice.call(document.querySelectorAll('textarea.uni-textarea-textarea')).filter(seen)[0];
    if (!ta) return '找不到輸入框，請回聊天自行輸入';
    if (ta.value.trim() && ta.value !== text) return '輸入框已有草稿，請先送出或清掉';
    if (go && busy()) return 'AI 還在回覆，請稍候';
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, text);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (!go) return '已填入輸入框';
    var left = function () { return ta.isConnected && ta.value === text; };
    var click = function () { var b = document.querySelector('[data-lt="send"]'); if (b) b.click(); };
    setTimeout(click, 150);
    setTimeout(function () { if (left()) click(); }, 1350);
    setTimeout(function () { if (left()) post({ t: 'note', s: '沒有自動送出，請回聊天按送出' }); }, 2550);
    return '送出中';
  }

  /* ---------- 面板外殼 ---------- */
  function setOpen(v) {
    frame.style.display = v ? 'block' : 'none';
    root.querySelector('.xx-fab').style.display = v ? 'none' : 'block';
    root.style.cssText = 'position:fixed;z-index:9999;' + (v ? 'inset:0;background:#15181c;padding-top:env(safe-area-inset-top,0px)' : 'right:10px;bottom:120px');
    clearTimeout(failT); fail.style.display = 'none';
    if (v && !ready) failT = setTimeout(function () { if (!ready) fail.style.display = 'block'; }, 12000);
  }
  function loadFrame() { ready = false; frame.src = PANEL + '?_=' + Date.now(); }
  function onMsg(e) {
    var d = e.data;
    if (!d || d.xx !== 1 || e.source !== frame.contentWindow || e.origin !== ORI) return;
    if (d.t === 'hello') { ready = true; last = ''; clearTimeout(failT); fail.style.display = 'none'; }
    else if (d.t === 'arm') armed = String(d.text || '');
    else if (d.t === 'fill') post({ t: 'note', s: fill(String(d.text || ''), !!d.send) });
    else if (d.t === 'bak') bakPut(d.conv, d.code);
    else if (d.t === 'min') setOpen(false);
  }

  /* ---------- 每秒檢查 ---------- */
  var last = '', prev = '', same = 0;
  function tick() {
    var r = roleNow();
    if (r && r !== ROLE) { dispose(); rearm(); return; }      // 換到別張卡：拆掉
    var on = !!r && !/historySelect|modelSelect/.test(location.pathname);
    root.hidden = !on;                                        // 離開聊天頁：只隱藏
    if (!on || !ready || document.hidden) return;
    var b = busy(), m = msgs();
    post({ t: 'busy', on: b });
    if (b || !atEnd(m.a[m.a.length - 1])) { prev = ''; return; }
    var s = { t: 'state', role: ROLE, conv: convId(), op: m.op, u: m.a.filter(isUser).length, list: replies(m.a) };
    var k = JSON.stringify(s);
    if (k !== prev) { prev = k; same = 0; return; }           // 連續三次相同才通報，避開畫面重畫
    if (++same < 2 || k === last) return;
    last = k;
    var bk = s.conv && baks()[s.conv]; s.bak = bk ? bk.code : '';
    post(s);
  }
  function dispose() {
    if (gone) return; gone = true;
    clearInterval(timer); clearTimeout(failT);
    window.removeEventListener('message', onMsg);
    if (root) root.remove();
    delete window.XXP;
  }
  function rearm() {                                          // 新卡的啟動碼可能在舊載入器還在時就跑過，補跑一次
    var n = 0, t = setInterval(function () {
      if (window.XXP || ++n > 40) { clearInterval(t); return; }
      var im = [].slice.call(document.querySelectorAll('img[onerror*="XX_LOADER"]')).filter(function (i) { return i.parentElement && seen(i.parentElement); }).pop();
      if (!im) return;
      clearInterval(t);
      var h = im.getAttribute('onerror'); im.removeAttribute('onerror'); im.setAttribute('onerror', h);
      im.src = 'data:,' + Date.now();
    }, 500);
  }

  /* ---------- 啟動 ---------- */
  root = document.createElement('div');
  root.innerHTML = '<iframe title="面板" allow="clipboard-write" style="width:100%;height:100%;border:0"></iframe>' +
    '<button class="xx-fab" style="height:52px;border-radius:26px;padding:0 14px">面板</button>' +
    '<div class="xx-fail" style="display:none;position:absolute;left:10%;right:10%;top:35%;background:#fff;color:#222;padding:16px;border-radius:10px;text-align:center">面板載入不出來，可能是網路連不到面板網站。<br><button data-a="retry">重試</button> <button data-a="back">回聊天</button></div>';
  frame = root.querySelector('iframe'); fail = root.querySelector('.xx-fail');
  root.addEventListener('click', function (e) {
    var a = e.target.getAttribute('data-a');
    if (a === 'back') setOpen(false);
    else if (a === 'retry') { loadFrame(); setOpen(true); }
    else if (e.target.className === 'xx-fab') setOpen(true);
  });
  document.body.appendChild(root);
  window.addEventListener('message', onMsg);
  window.XXP = { ver: '1.2', dispose: dispose };
  loadFrame(); setOpen(true);
  var L = window.luna;
  if (L && L.beforeSend) L.beforeSend(function (t) {
    if (gone || !armed || typeof t !== 'string' || t.indexOf(OPEN) >= 0 || roleNow() !== ROLE) return t;
    return OPEN + armed + CLOSE + '\n\n' + t;                 // 玩家的話放最後，AI 才會接著演
  });
  timer = setInterval(function () { try { tick(); } catch (e) {} }, 1000);
})();
