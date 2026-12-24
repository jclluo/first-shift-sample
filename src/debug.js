// Debug menu: time control, scenario jumps, cheats, live tuning, overlays, playtest metrics.
import { ITEMS, BUILD, TECH, UPGRADES, ENEMY, ZONES, TUNE_DEF, LOOT_ITEMS } from './data.js';
import { Sim } from './sim.js';
import { trackNames } from './tracks.js';
import { makeScenario, SCENARIOS } from './scenario.js';

const $ = id => document.getElementById(id);
const btn = (a, label, v = '', w = '') => `<button data-act="${a}" data-v="${v}" data-w="${w}">${label}</button>`;
import { ARMS } from './data.js';
const CHEATS = { god: '无敌', air: '无限滤芯余量', ammo: '无限弹药', weight: '无视负重', speed: '高速移动', free: '免费建造与研究', anywhere: '任意位置建造', reveal: '驱散风雪' };
const FIELDS = { '': '关闭', B: ENEMY.spitter.n + ' → 任意建筑', L: ENEMY.runner.n + ' → 物流', T: ENEMY.brute.n + ' → ' + BUILD.gun.n, P: '追踪 → 玩家', S: '围攻 → 信标' };
const OVERLAYS = { range: '射程', hit: '碰撞体与索敌连线', zone: '区域边界', load: '传送带负载', id: '建筑编号与状态' };
const FIRSTS = [['crate', '开箱'], ['autoLoot', '自动回收'], ['claim', '首次接管'], ['offline', '离线']];
const clock = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const avg = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);

export class Debug {
  constructor(app, api) { this.app = app; this.api = api; this.open = false; this.el = $('dbg'); this.build(); }
  toggle() { this.open = !this.open; this.el.hidden = !this.open; this.sync(); }
  build() {
    const chk = (group, k, label) => `<label><input type="checkbox" data-chk="${group}" data-k="${k}">${label}</label>`;
    this.el.innerHTML = `<div class="row" style="justify-content:space-between"><b>Debug 菜单</b>${btn('debug', '关闭 ~')}</div>
    <pre id="d_perf"></pre>
    <details open><summary>演出预览 · 临时副本</summary>
      <div class="row">${btn('d_preview','片尾预告片','film')}${btn('d_preview','片尾交接单','report')}${btn('d_preview','失败画面','loss')}${btn('d_preview','乘车进场','ride')}</div>
      <div class="row">解放 ${[1,2,3].map(z=>btn('d_preview',ZONES[z].n,z)).join('')}</div>
      <div class="dim">演出按 Esc 返回原局</div>
    </details>
    <details><summary>声音试听</summary>
      <div class="row">${trackNames.map((name,i)=>btn('d_track',name,i)).join('')}</div>
      <div class="row">${btn('d_zone','封冬淡出','frost')}${btn('d_zone','基地渐入','home')}${btn('d_zone','跟随位置','auto')}</div>
      <div class="row"><select id="d_sound">${Object.keys(ENEMY).map(k=>`<option value="${k}">${ENEMY[k].n}</option>`).join('')}</select>
      ${['Move','Idle','Wind','Strike','Rouse'].map((e,i)=>btn('d_listen',['移动','待机','蓄力','攻击','唤醒'][i],e)).join('')}</div>
    </details>
    <details open><summary>时间</summary><div class="row">${btn('pause', '暂停 / 继续')}${btn('d_step', '单步 1 帧', 1)}${btn('d_step', '快进 10 秒', 600)}${btn('d_step', '快进 60 秒', 3600)}</div><div class="row" id="d_speed">${[0.25, 0.5, 1, 2, 4, 8].map(v => btn('d_speed', v + '×', v)).join('')}</div></details>
    <details open><summary>场景跳转</summary><div class="row">${SCENARIOS.map((s, i) => btn('d_scn', s.n, i)).join('')}</div><div class="row">种子 <input type="number" id="d_seed" value="1337">${btn('d_scn', '用此种子重开', 0)}</div></details>
    <details open><summary>玩家</summary><div class="row">${Object.keys(CHEATS).map(k => chk('cheat', k, CHEATS[k])).join('')}</div><div class="row">${btn('d_heal', '回满状态')}${btn('d_kill', '机身损毁')}${btn('d_alert', '警戒拉满')}${btn('d_calm', '警戒清零')}</div><div class="row">传送 ${btn('d_tp', '维修站', 0)}${[1, 2, 3].map(z => btn('d_tp', ZONES[z].n, z)).join('')}</div><div class="dim">菜单打开时，Alt + 左键可传送到任意位置。</div></details>
    <details><summary>物资</summary><div class="row">${btn('d_pack', '基础物资包', 'basic')}${btn('d_pack', '稀有物资包', 'rare')}${btn('d_pack', ITEMS.relay_kit.n + ' +1', 'kit')}${btn('d_pack', ITEMS.purifier.n + ' +1', 'pur')}${btn('d_pack', '清空库存', 'clear')}</div><div class="row"><select id="d_item">${Object.keys(ITEMS).map(k => `<option value="${k}">${ITEMS[k].n}</option>`).join('')}</select><input type="number" id="d_n" value="50">${btn('d_give', '给予')}</div></details>
    <details><summary>科技与区域</summary><div class="row">${btn('d_tech', '解锁全部科技', 'all')}${btn('d_tech', '重置科技', 'none')}${btn('d_tech', '装备满级', 'up')}</div><div class="row">接管 ${[1, 2].map(z => btn('d_claim', ZONES[z].n, z)).join('')}</div><div class="row">失守 ${[1, 2].map(z => btn('d_relapse', ZONES[z].n, z)).join('')}</div><div class="row">${btn('d_stab', '已接管区域立即稳固')}${btn('d_crates', '刷新箱子')}${btn('d_rebuild', '重建全部损毁设施')}</div></details>
    <details open><summary>拆除机</summary><div class="row">${chk('cheat', 'noWaves', '禁用波次')}${chk('cheat', 'freeze', '冻结 AI')}</div><div class="row">${btn('d_last','信标防守剩 5 秒')}${btn('d_wave', '立即来下一波')}<input type="number" id="d_wn" value="10" min="1">${btn('d_waveN', '来第 N 波')}${btn('d_killall', '清除全部')}</div><div class="row" id="d_squad">出勤规模 ${[1, 2, 3, 4].map(n => btn('d_squad', n + ' 人', n)).join('')}<span class="dim">立即生效，不联网</span></div><div class="row"><select id="d_ek">${Object.keys(ENEMY).map(k => `<option value="${k}">${ENEMY[k].n}</option>`).join('')}</select>× <input type="number" id="d_en" value="5" min="1" max="60"><select id="d_target"><option value="">自动目标</option><option value="hunt">追玩家</option><option value="wave">攻建筑</option><option value="siege">攻信标</option></select>${btn('d_spawn', '点地图生成')}</div></details>
    <details><summary>平衡参数（实时生效）</summary><div class="sl">${Object.keys(TUNE_DEF).map(k => { const [, a, b, st, n] = TUNE_DEF[k]; return `<span>${n}</span><input type="range" data-tune="${k}" min="${a}" max="${b}" step="${st}"><span class="num" data-tv="${k}"></span>`; }).join('')}</div><div class="row">${btn('d_treset', '恢复默认')}${btn('d_tout', '导出 JSON')}${btn('d_tin', '从文本框导入')}</div></details>
    <details><summary>可视化</summary><div class="row">拆除机流场 <select id="d_field">${Object.keys(FIELDS).map(k => `<option value="${k}">${FIELDS[k]}</option>`).join('')}</select></div><div class="row">${Object.keys(OVERLAYS).map(k => chk('over', k, OVERLAYS[k])).join('')}</div></details>
    <details open><summary>试玩指标</summary><pre id="d_met"></pre><div class="row">${btn('d_mout', '复制试玩数据')}</div></details>
    <details><summary>存档</summary><div class="row">${btn('d_save', '保存')}${btn('d_load', '读取')}${btn('d_sout', '导出到文本框')}${btn('d_sin', '从文本框导入')}</div></details>
    <textarea id="d_text" placeholder="导出与导入的 JSON 会出现在这里" spellcheck="false"></textarea>`;
    this.el.addEventListener('input', e => {
      const d = e.target.dataset, s = this.app.sim;
      if (d.tune) { s.tune[d.tune] = +e.target.value; this.syncTune(d.tune); if (d.tune === 'waveInterval') s.wave.next = Math.min(s.wave.next, s.tune.waveInterval); }
      else if (d.chk) (d.chk === 'cheat' ? s.cheat : this.app.over)[d.k] = e.target.checked;
      else if (e.target.id === 'd_field') this.app.over.field = e.target.value;
    });
    // Release focus so movement keys keep working after a control is used.
    this.el.addEventListener('change', e => { if (e.target.type !== 'number' && e.target.tagName !== 'TEXTAREA') e.target.blur(); });
  }
  syncTune(k) { const v = this.app.sim.tune[k]; this.el.querySelector(`[data-tv="${k}"]`).textContent = +v.toFixed(2); const i = this.el.querySelector(`[data-tune="${k}"]`); if (+i.value !== v) i.value = v; }
  sync() {
    const s = this.app.sim; if (!s) return;
    for (const k in TUNE_DEF) this.syncTune(k);
    for (const c of this.el.querySelectorAll('[data-chk]')) c.checked = !!(c.dataset.chk === 'cheat' ? s.cheat : this.app.over)[c.dataset.k];
    for (const b of this.el.querySelectorAll('#d_speed button')) b.classList.toggle('on', +b.dataset.v === this.app.speed && !this.app.paused);
    for (const b of this.el.querySelectorAll('#d_squad button')) b.classList.toggle('on', +b.dataset.v === s.squad);
    $('d_seed').value = s.seed;
  }
  report() {
    const s = this.app.sim, m = s.metrics, ok = m.raids.filter(r => !r.died), man = LOOT_ITEMS.reduce((n, k) => n + (s.stats.manual[k] || 0), 0);
    return { mode: m.mode || 'old save', seed: s.seed, guided: !!s.guided, cheats: Object.keys(CHEATS).concat('noWaves', 'freeze').filter(k => s.cheat[k]), firstSeconds: m.first || null, minutes: +(s.played() / 60).toFixed(1), raids: m.raids.length, raidsSurvived: ok.length, avgRaidSeconds: avg(m.raids.map(r => r.dur)), avgLootWeight: avg(ok.map(r => r.value)), gapBetweenRaidsSeconds: m.gaps, avgGapSeconds: avg(m.gaps), deaths: m.deaths, idleSeconds: m.idle, idlePercent: Math.round(s.idleShare() * 100), manualLoot: man, autoLoot: s.lootAuto(), waves: s.wave.n, lostBuildings: s.stats.lostBuildings, timeline: m.timeline, raidLog: m.raids, tune: s.tune };
  }
  tick() {
    if (!this.open) return;
    const s = this.app.sim, m = s.metrics, v = this.app.view, r = this.report(), n = s.countBuildings(() => true), aw = s.enemies.filter(e => e.mode !== 'sleep').length;
    this.api.setHTML($('d_perf'), `FPS ${Math.round(v.fps)} · 模拟 ${v.ms.toFixed(2)} ms/步 · ${this.app.speed}×${this.app.paused ? ' 暂停' : ''}\n建筑 ${n} · 拆除机 ${aw}/${s.enemies.length} · 子弹 ${s.bullets.length}\n坐标 ${s.player.x.toFixed(1)}, ${s.player.y.toFixed(1)} · 时间 ${(s.t / 60).toFixed(1)} 分\n下一波预算 ${s.waveBudget(s.wave.n + 1).toFixed(1)} · 热度 ${s.heat.toFixed(1)}`);
    this.api.setHTML($('d_met'), `① 回来后会不会立刻再出去\n   出击 ${r.raids} 次，生还 ${r.raidsSurvived}，平均 ${r.avgRaidSeconds} 秒\n   两趟间隔平均 ${r.avgGapSeconds} 秒\n② 有没有事可做\n   无操作累计 ${r.idleSeconds} 秒（${s.played() ? Math.round(r.idleSeconds / s.played() * 100) : 0}%）\n③ 搜刮自动化后还想不想玩\n   手动 ${r.manualLoot} · 自动 ${r.autoLoot}\n死亡 ${r.deaths} · 损失建筑 ${r.lostBuildings}\n④ 第一次发生在（从本局开始算）\n   ${m.first ? FIRSTS.map(([k, t]) => t + ' ' + (k in m.first ? clock(m.first[k]) : '—')).join(' · ').replace(' · 首次接管', '\n   首次接管') : '这份旧存档没有记录'}`);
  }
  out(o) { const t = $('d_text'); t.value = typeof o === 'string' ? o : JSON.stringify(o, null, 1); t.focus(); t.select(); if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(() => this.api.flash('已写入文本框并复制', 'good'), () => this.api.flash('已写入文本框', 'good')); else this.api.flash('已写入文本框', 'good'); }
  preview(kind) {
    const {app,api} = this, original = app.sim;
    if (this.snapshot || app.modal || original.player.enter) return;
    const zone = Number(kind) || 0;
    // The quick yard has no third district.
    const copy = original.Y && zone ? makeScenario(1, original.seed) : Sim.load(original.serialize());
    this.snapshot = {sim:original, cam:{...app.cam}, paused:app.paused, speed:app.speed,
      zoom:app.zoom, landed:app.landed, rode:app.rode, placeAt:app.placeAt, zoneMode:app.zoneMode,
      musicRequest:app.musicRequest, endShown:app.endShown, endAt:app.endAt};
    this.kind = kind;
    this.toggle();
    app.paused = false; app.zoom = 0; app.speed = 1;
    app.keys.clear(); app.mouse.down = false;
    this.until = Infinity;
    if (kind === 'ride') {
      api.startScenario(0,original.seed);
      this.until = performance.now()+22000;
      return;
    }
    copy.won = copy.lost = false;
    if (zone) {
      const [px,py] = copy.Z[zone].pad;
      Object.assign(copy.player,{x:px-.5,y:py+1,dead:0,enter:null,hp:copy.maxHp()});
      Object.assign(copy.cheat,{god:true,air:true,noWaves:true,freeze:true});
      for (const z of copy.zones) z.deploy=null;
      copy.zones[zone].claimed = false;
      copy._bub = null;
      this.pending = zone;
    }
    api.setSim(copy);
    app.endShown = true;
    if (!zone) {
      app.paused = true;
      copy.won = kind !== 'loss'; copy.lost = !copy.won;
      api.openEnd();
      this.previewControls();
      if (kind === 'report') api.finishFilm();
    }
  }
  afterScore() {
    if (this.pending) {
      this.app.sim.claim(this.pending); this.pending = 0;
      this.until = performance.now()+8000;
    }
  }
  previewControls() {
    if (!this.snapshot) return;
    const nav = $('sheet').querySelector('#handoff nav, .go');
    if (nav) nav.innerHTML = btn('close','返回原局 · Esc');
    if ($('skipFilm')) $('skipFilm').textContent = '返回原局 · Esc';
  }
  restore() {
    if (!this.snapshot) return;
    const old = this.snapshot;
    this.snapshot = null; this.kind = null; this.pending = 0;
    this.api.closeModal(); this.api.hush('truck');
    this.api.setSim(old.sim);
    Object.assign(this.app,old);
    this.app.keys.clear(); this.app.mouse.down = false;
    $('place').style.opacity = 0;
    if (!this.open) this.toggle();
  }
  spawn(x,y) {
    const {app} = this, s = app.sim, target = app.spawnTarget;
    if (target==='siege' && !s.bubble()) return this.api.flash('先部署信标再测试围攻','bad');
    for (let i=0;i<app.spawnN;i++) {
      const e = s.spawnEnemy(app.spawnK,x+Math.random()-.5,y+Math.random()-.5,target || (s.clean(x,y)?'wave':'hunt'));
      if (e && target==='hunt') s.remember(e,s.player.x,s.player.y,true);
    }
  }
  act(a, v) {
    const app = this.app, s = app.sim, p = s.player, api = this.api, give = o => { for (const k in o) s.stock[k] = Math.min(2000, (s.stock[k] || 0) + o[k]); };
    switch (a) {
      case 'd_preview': this.preview(v); break;
      case 'd_last': {
        const z = s.zones.find(z=>z.deploy);
        if (z) z.deploy.t = Math.max(z.deploy.t,z.deploy.dur-5);
        else api.flash('本局没有正在防守的信标');
        break;
      }
      case 'd_track': app.musicRequest = {track:+v}; app.zoneMode='home'; api.flash('试听 · '+trackNames[v]); break;
      case 'd_zone': app.zoneMode = v==='auto'?null:v; break;
      case 'd_listen': api.cue($('d_sound').value+v); break;
      case 'd_step': api.stepOnce(+v); break;
      case 'd_speed': app.speed = +v; app.paused = false; this.sync(); break;
      case 'd_scn': api.startScenario(+v, (+$('d_seed').value >>> 0) || 1337); break;
      case 'd_heal': p.hp = s.maxHp(); p.air = s.maxAir(); p.ammo = ARMS.reserve * ARMS.box; p.filter = 3; p.mag = s.magSize(); break;
      case 'd_kill': { const g = s.cheat.god; s.cheat.god = false; s.hurtPlayer(1e6, true); s.cheat.god = g; break; }
      case 'd_alert': s.addAlert(1000); if (s.clean(p.x, p.y)) api.flash('警戒只在封冬区内生效', 'info'); break;
      case 'd_calm': p.alert = 0; p.alertStage = 0; break;
      case 'd_tp': if (p.dead) break; if (+v) { p.x = s.Z[v].pad[0] - 1.5; p.y = s.Z[v].pad[1] + 1; } else { p.x = 19.5; p.y = 38; } app.cam.x = p.x; app.cam.y = p.y; break;
      case 'd_pack': if (v === 'basic') give({ iron: 500, copper: 300, coal: 100, ammo: 100, filter: 30, circuit: 60 }); else if (v === 'rare') give({ core: 20, data: 40, scrap: 60, alloy: 60, catalyst: 40, ap: 40 }); else if (v === 'kit') give({ relay_kit: 1 }); else if (v === 'pur') give({ purifier: 1 }); else s.stock = {}; break;
      case 'd_give': give({ [$('d_item').value]: +$('d_n').value || 0 }); break;
      case 'd_tech': if (v === 'all') for (const k in TECH) s.tech[k] = true; else if (v === 'none') s.tech = {}; else for (const k in UPGRADES) s.up[k] = UPGRADES[k].max; break;
      case 'd_claim': if (!s.zones[v].claimed) s.claim(+v); break;
      case 'd_relapse': { const b = s.zones[v].claimed && s.at(...s.Z[v].pad); if (b) s.hurtBuilding(b, 1e6); break; }
      case 'd_stab': for (const z of s.zones) if (z.claimed) z.stab = 100; break;
      case 'd_crates': for (let z = 1; z < 4; z++) if (!s.zones[z].claimed) { s.populate(z, false); s.populate(z, false); } break;
      case 'd_rebuild': { const f = s.cheat.free; s.cheat.free = true; for (const g of [...s.ghosts]) s.cmdBuild(g.type, g.x, g.y, g.dir, g); s.cheat.free = f; break; }
      case 'd_squad': s.squad = s.squadNext = +v; s.planWave(); this.sync(); break;
      case 'd_wave': s.fireWave(); this.sync(); break;
      case 'd_waveN': s.wave.n = Math.max(0, (+$('d_wn').value || 1) - 1); s.fireWave(); break;
      case 'd_killall': for (const e of s.enemies) if (e.mode !== 'sleep') e.hp = 0; s.enemies = s.enemies.filter(e => e.hp > 0); s.wave.queue = []; break;
      case 'd_spawn': app.spawnTarget = $('d_target').value; app.spawnK = $('d_ek').value; app.spawnN = Math.max(1, Math.min(60, +$('d_en').value || 1)); app.tool = null; api.setTool('spawn'); api.flash('左键点地图生成，右键结束', 'info'); break;
      case 'd_treset': for (const k in TUNE_DEF) s.tune[k] = TUNE_DEF[k][0]; this.sync(); break;
      case 'd_tout': this.out(s.tune); break;
      case 'd_tin': try { const o = JSON.parse($('d_text').value); for (const k in TUNE_DEF) if (Number.isFinite(o[k])) s.tune[k] = o[k]; this.sync(); api.flash('参数已导入', 'good'); } catch { api.flash('JSON 无法解析', 'bad'); } break;
      case 'd_mout': this.out(this.report()); break;
      case 'd_save': api.flash(api.save() ? '已保存' : '浏览器拒绝了本地存储', 'info'); break;
      case 'd_load': if (!api.loadSave()) api.flash('没有可用存档', 'bad'); break;
      case 'd_sout': this.out(s.serialize()); break;
      case 'd_sin': if (!api.loadSave($('d_text').value)) api.flash('存档无法解析', 'bad'); break;
    }
  }
}
