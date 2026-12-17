const fs = require('fs');
const SRC = 'https://yenshijeng.github.io/lt-demo-panel/loader/loader.js';   // 改成自己的網址
const boot = `<span hidden></span><img src="data:," alt="" style="display:none" onerror="this.onerror=null;window.XX_LOADER=1;if(!window.XXP&&!document.getElementById('xx-ld')){var s=document.createElement('script');s.id='xx-ld';s.src='${SRC}?v='+Math.floor(Date.now()/600000);s.onload=s.onerror=function(){s.remove()};document.head.appendChild(s)}">`;
const rules = [
  { id: 'xx-panel', name: '面板載入器', find: '[[XX_PANEL]]', replace: boot },
  { id: 'xx-state', name: '收起面板資料', find: '/\\[\\[XX\\]\\][\\s\\S]*?\\[\\[\\/XX\\]\\]/g', replace: '<small>（已附面板資料）</small>' },
  { id: 'xx-ev', name: '藏起 AI 事件', find: '/```xxe\\s*([^<>`]*)```/g', replace: '<div class="xx-ev" style="display:none">$1</div>' },
  { id: 'xx-op', name: '本局起點', find: '[[XX_OP]]', replace: '<span class="xx-op" style="display:none"></span>' }
].map(r => ({ ...r, enabled: true }));
fs.writeFileSync(__dirname + '/../loader/rules.json', JSON.stringify({ cardFormat: 'mmd', pageMode: 'classic', mountLayer: 'under', mountTrigger: '[[XX_PANEL]]', rules }, null, 1));
