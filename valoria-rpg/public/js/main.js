// Valoria Online v4.0 — 60 FPS App Bootstrap, HD Pixel-Art HUD, Skill Pages (P1/P2),
// Class Trait Indicators, Mobile-First Touch Ergonomics, Virtual Joystick & RO Hotkeys

import { CLASSES, MERCENARIES, ELEMENTS, STATUS_INFO } from './data/classes.js';
import { ITEMS } from './data/items.js';
import { ZONE_MAP, TILE_SIZE } from './data/maps.js';
import { MONSTERS, TOTAL_MONSTERS } from './data/monsters.js';
import { STORY_QUESTS, CONTRACT_TEMPLATES } from './data/quests.js';
import { getLang, setLang, pickName, formatNum } from './data/i18n.js';
import {
  createNewGameState, computeDerivedStats, expForLevel, getCodexCount,
  addItemToBag, removeStackItem, respecHero, getContractProgress, toggleMercenary,
  saveToSlot, listAllSaves, loadFromSlot, addLog
} from './engine/state.js';
import { renderHeroPortraitUrl, renderMonsterDataUrl } from './engine/sprites.js';
import { hudIconUrl, actionIconUrl, skillIconUrl } from './engine/art-icons.js';
import { WorldEngine } from './engine/world.js';
import { GameUI, renderClassPickerCards } from './ui.js';
import { sfx } from './engine/audio.js';

const ZOOM_STEPS = [1.0, 1.2, 0.9];

class ValoriaApp {
  constructor() {
    this.state = null;
    this.selectedClassId = 'swordsman';
    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.miniCanvas = document.getElementById('minimapCanvas');
    this.miniCtx = this.miniCanvas.getContext('2d');
    this.lastFrame = performance.now();
    this.autoSaveTimer = 0;
    this.hudTickTimer = 0;
    this.heartbeatTimer = 0;
    this.sleeping = false;
    this.rafId = null;
    this.bgBotTimer = null;
    this.lastUserActivity = performance.now();
    this.IDLE_SLEEP_MS = 3 * 60 * 1000;
    this.showLog = true;
    this.showFarm = true;
    this.zoomIdx = 0;
    this.atkHoldActive = false;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;

    // DOM diff caches to keep 60 FPS buttery smooth on mobile (zero innerHTML thrash)
    this._portraitKey = '';
    this._targetThumbCache = new Map();
    this._lastTargetThumbId = '';
    this._lastMercKey = '';
    this._lastBuffHtml = '';
    this._lastLogHtml = '';
    this._lastTrackerHtml = '';

    this.ui = new GameUI(this);

    this.world = new WorldEngine({
      getState: () => this.state,
      onOpenNpc: (npc) => this.handleNpcInteract(npc),
      onOpenMap: () => this.ui.open('map'),
      onUseShrine: () => this.useHealingShrine(),
      onOpenChest: (chest) => this.openChest(chest),
      onGatherNode: (node) => this.gatherNode(node),
      onUseConsumable: (itemId, silent) => this.useFieldConsumable(itemId, silent),
      onToast: (msg, kind) => this.toast(msg, kind),
      onZoneChange: () => { this.syncHud(); this.quickSave(true); },
      onHudSync: () => this.syncHud(),
      onQuickSave: (silent) => this.quickSave(silent)
    });

    this.hydratePixelIcons();
    this.bindEvents();
    this.initAutoSleep();
    this.showTitleScreen();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  isAutoBotRunning() {
    return Boolean(this.state && this.state.bot && this.state.bot.enabled);
  }

  sendServerHeartbeat(sleeping = false) {
    try {
      const payload = JSON.stringify({ autoBot: this.isAutoBotRunning(), sleeping: Boolean(sleeping) });
      fetch('api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    } catch (_) {}
  }

  initAutoSleep() {
    const onActivity = () => {
      this.lastUserActivity = performance.now();
      if (this.sleeping && !document.hidden) this.wakeFromSleep();
    };
    let lastMove = 0;
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    window.addEventListener('wheel', onActivity, { passive: true });
    window.addEventListener('mousemove', () => {
      const n = performance.now();
      if (n - lastMove > 1500) {
        lastMove = n;
        this.lastUserActivity = n;
      }
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.isAutoBotRunning()) {
          this.startBackgroundBotLoop();
        } else {
          this.enterSleep('hidden');
        }
      } else {
        this.stopBackgroundBotLoop();
        if (this.sleeping) {
          this.wakeFromSleep();
        } else {
          this.lastUserActivity = performance.now();
          this.lastFrame = performance.now();
        }
      }
    });

    window.addEventListener('pagehide', () => {
      this.stopBackgroundBotLoop();
      if (!this.isAutoBotRunning()) this.sendServerHeartbeat(true);
    });
  }

  startBackgroundBotLoop() {
    if (this.bgBotTimer) return;
    this.sendServerHeartbeat(false);
    this.bgBotTimer = setInterval(() => {
      if (!this.state || !this.isAutoBotRunning()) {
        this.stopBackgroundBotLoop();
        if (document.hidden) this.enterSleep('bot-stopped');
        return;
      }
      // Step Auto-Bot simulation in background (5 ticks x 0.05s = 0.25s)
      for (let i = 0; i < 5; i++) {
        this.world.update(0.05, this.viewW, this.viewH, false);
      }
      this.autoSaveTimer += 0.25;
      if (this.autoSaveTimer >= 45) {
        this.autoSaveTimer = 0;
        this.quickSave(true);
      }
      this.heartbeatTimer += 0.25;
      if (this.heartbeatTimer >= 55) {
        this.heartbeatTimer = 0;
        this.sendServerHeartbeat(false);
      }
    }, 250);
  }

  stopBackgroundBotLoop() {
    if (this.bgBotTimer) {
      clearInterval(this.bgBotTimer);
      this.bgBotTimer = null;
    }
  }

  ensureSleepOverlay() {
    let el = document.getElementById('valoriaSleepOverlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'valoriaSleepOverlay';
    el.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:99999', 'display:none',
      'align-items:center', 'justify-content:center', 'flex-direction:column',
      'gap:14px', 'background:rgba(8,12,24,0.84)', 'backdrop-filter:blur(8px)',
      'color:#f1f5f9', 'font-family:system-ui,-apple-system,sans-serif',
      'text-align:center', 'padding:24px', 'cursor:pointer'
    ].join(';');
    el.innerHTML = `
      <div style="font-size:48px;line-height:1;">💤</div>
      <div style="font-size:20px;font-weight:700;color:#fbbf24;">โหมดพักประหยัดพลังงาน (Sleep Mode)</div>
      <div style="font-size:14px;color:#cbd5e1;max-width:360px;line-height:1.5;">
        หยุดการประมวลผลชั่วคราวเพื่อประหยัด RAM และแบตเตอรี่<br>
        (หากเปิด Auto-Bot ระบบจะไม่เข้าโหมดพัก)
      </div>
      <button type="button" style="margin-top:6px;padding:10px 22px;border-radius:999px;border:1px solid rgba(251,191,36,0.5);background:rgba(251,191,36,0.18);color:#fde68a;font-size:14px;font-weight:700;cursor:pointer;">
        ▶ แตะหรือกดปุ่มใดก็ได้เพื่อเล่นต่อ
      </button>
    `;
    el.addEventListener('click', () => this.wakeFromSleep());
    document.body.appendChild(el);
    return el;
  }

  enterSleep(reason = 'idle') {
    if (this.sleeping || this.isAutoBotRunning()) return;
    this.sleeping = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.atkHoldActive = false;
    if (this.state) this.quickSave(true);
    this.sendServerHeartbeat(true);
    const el = this.ensureSleepOverlay();
    el.style.display = 'flex';
  }

  wakeFromSleep() {
    if (!this.sleeping) return;
    this.sleeping = false;
    this.lastUserActivity = performance.now();
    this.lastFrame = performance.now();
    const el = document.getElementById('valoriaSleepOverlay');
    if (el) el.style.display = 'none';
    this.sendServerHeartbeat(false);
    if (!this.rafId) {
      this.rafId = requestAnimationFrame((t) => this.loop(t));
    }
  }

  // Hydrate all static HD pixel-art icons from art-icons.js once on startup
  hydratePixelIcons() {
    document.querySelectorAll('.px-hud-ico[data-hudico]').forEach((img) => {
      img.src = hudIconUrl(img.dataset.hudico);
    });
    document.querySelectorAll('.px-act-ico[data-actico]').forEach((img) => {
      img.src = actionIconUrl(img.dataset.actico);
    });
  }

  getMonsterThumbCached(m) {
    if (!m) return '';
    if (!this._targetThumbCache.has(m.id)) {
      this._targetThumbCache.set(m.id, renderMonsterDataUrl(m, 48));
    }
    return this._targetThumbCache.get(m.id);
  }

  async showTitleScreen() {
    document.getElementById('titleScreen').classList.remove('hidden');
    document.getElementById('gameApp').classList.add('hidden');
    document.getElementById('btnTitleLang').textContent = getLang().toUpperCase();
    this.renderClassPicker();

    const saves = await listAllSaves();
    const contBar = document.getElementById('continueBar');
    let latest = null;
    for (const s of ['0', '1', '2', '3']) {
      if (saves[s] && (!latest || (saves[s].savedAt || '') > (latest.savedAt || ''))) {
        latest = saves[s];
      }
    }
    if (latest?.summary) {
      const sm = latest.summary;
      contBar.classList.remove('hidden');
      contBar.innerHTML = `
        <div class="continue-info">
          <img class="continue-portrait" src="${renderHeroPortraitUrl(sm.classId || 'swordsman', null, 52)}" alt="${sm.name}" />
          <div>
            <div class="continue-title">Continue Adventure: ${sm.name} (${sm.className} · Base Lv.${sm.lv} / Job Lv.${sm.jobLv || 1})</div>
            <div class="continue-meta">${sm.zoneName} · ${Number(sm.gold || 0).toLocaleString()} Silver · Bestiary ${sm.codexCount || 0}/${TOTAL_MONSTERS}</div>
          </div>
        </div>
        <button id="btnContinueLatest" class="btn btn-gold btn-lg">▶ Continue Now</button>
      `;
      document.getElementById('btnContinueLatest').onclick = async () => {
        sfx.unlock();
        const loaded = await loadFromSlot(latest.slot);
        if (loaded) { sfx.portal(); this.startWithState(loaded); }
      };
    } else {
      contBar.classList.add('hidden');
    }
  }

  renderClassPicker() {
    renderClassPickerCards(document.getElementById('classGrid'), this.selectedClassId, (cid) => {
      this.selectedClassId = cid;
      this.renderClassPicker();
    });
  }

  startWithState(state) {
    this.state = state;
    document.getElementById('titleScreen').classList.add('hidden');
    document.getElementById('gameApp').classList.remove('hidden');

    // Wider tactical framing automatically on compact mobile screens
    if (window.innerWidth <= 860 || window.innerHeight <= 480) {
      this.zoomIdx = 2;
      this.world.zoom = ZOOM_STEPS[this.zoomIdx];
    } else {
      this.zoomIdx = 0;
      this.world.zoom = ZOOM_STEPS[this.zoomIdx];
    }

    this._portraitKey = '';
    this._lastMercKey = '';
    this._lastBuffHtml = '';
    this._lastLogHtml = '';
    this._lastTrackerHtml = '';

    this.world.currentZoneId = null;
    this.world.ensureLoaded();
    this.resizeCanvas();
    this.syncHud();
  }

  resizeCanvas() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(320, window.innerWidth);
    const cssH = Math.max(240, window.innerHeight);
    this.viewW = cssW;
    this.viewH = cssH;
    const bw = Math.round(cssW * this.dpr);
    const bh = Math.round(cssH * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
  }

  handleNpcInteract(npc) {
    if (npc.role === 'contracts') this.ui.open('contracts');
    else if (npc.role === 'forge') this.ui.open('forge');
    else if (npc.role === 'shop') this.ui.open('shop');
    else if (npc.role === 'inn') this.ui.open('inn');
    else if (npc.role === 'class') this.ui.open('class');
    else this.ui.open('npc', npc);
  }

  useHealingShrine() {
    const d = computeDerivedStats(this.state);
    this.state.hero.hp = d.maxHp;
    this.state.hero.mp = d.maxMp;
    sfx.heal();
    this.toast('Holy Fountain: Restored 100% HP & SP!', 'ok');
    this.syncHud();
  }

  openChest(chest) {
    this.state.world.openedChests[chest.id] = true;
    this.state.hero.gold += chest.gold;
    this.state.statsLog.goldEarned += chest.gold;
    this.world.farm.silver += chest.gold;
    const names = [];
    for (const it of chest.items || []) {
      addItemToBag(this.state, it.id, it.qty, { bonusAffixRoll: true });
      const base = ITEMS[it.id];
      if (base) names.push(`${base.name} x${it.qty}`);
    }
    sfx.chest();
    const msg = `Opened ${chest.label}: +${chest.gold} Silver${names.length ? ` & ${names.join(', ')}` : ''}`;
    addLog(this.state, msg);
    this.toast(msg, 'ok');
    this.syncHud();
  }

  gatherNode(node) {
    this.state.world.nodeCooldowns[node.id] = Date.now() + 45000;
    addItemToBag(this.state, node.itemId, node.qty);
    const item = ITEMS[node.itemId];
    sfx.coin();
    addLog(this.state, `Gathered ${item?.name || node.itemId} x${node.qty}.`);
    this.toast(`Gathered ${item?.name || node.itemId} x${node.qty}`, 'ok');
    this.syncHud();
  }

  useFieldConsumable(itemId, silent = false) {
    const item = ITEMS[itemId];
    if (!item || (this.state.bag.stack[itemId] || 0) <= 0) {
      if (!silent) { sfx.fail(); this.toast('Out of this item!', 'err'); }
      return false;
    }
    const d = computeDerivedStats(this.state);
    const eff = item.effect || {};
    if (eff.flyWing) return this.world.useFlyWing();
    if (eff.teleportTown) {
      removeStackItem(this.state, itemId, 1);
      this.ui.close();
      this.world.enterZone('town');
      this.syncHud();
      return true;
    }
    if (eff.respec) {
      removeStackItem(this.state, itemId, 1);
      respecHero(this.state);
      sfx.levelUp();
      this.toast('All Stat & Skill Points reset!', 'ok');
      this.syncHud();
      return true;
    }
    removeStackItem(this.state, itemId, 1);
    if (eff.healHp) {
      this.state.hero.hp = Math.min(d.maxHp, this.state.hero.hp + eff.healHp);
      this.world.addFloatingText(this.state.world.x, this.state.world.y - 28, `+${eff.healHp} HP`, '#63f09b', 13);
    }
    if (eff.healHpPct) {
      const amt = Math.round(d.maxHp * eff.healHpPct);
      this.state.hero.hp = Math.min(d.maxHp, this.state.hero.hp + amt);
      this.world.addFloatingText(this.state.world.x, this.state.world.y - 28, `+${amt} HP`, '#63f09b', 14);
    }
    if (eff.healMp) {
      this.state.hero.mp = Math.min(d.maxMp, this.state.hero.mp + eff.healMp);
      this.world.addFloatingText(this.state.world.x, this.state.world.y - 28, `+${eff.healMp} SP`, '#66c9ff', 13);
    }
    if (eff.healMpPct) {
      const amt = Math.round(d.maxMp * eff.healMpPct);
      this.state.hero.mp = Math.min(d.maxMp, this.state.hero.mp + amt);
    }
    if (eff.cleanse) {
      for (const bad of ['burn', 'poison', 'bleed', 'freeze', 'stun', 'defDown']) {
        delete this.world.buffs[bad];
      }
    }
    if (eff.status) {
      this.world.buffs[eff.status] = eff.duration || 30;
    }
    sfx.heal();
    if (!silent) this.toast(`Used ${pickName(item)}`, 'ok');
    this.syncHud();
    return true;
  }

  quickUsePotion(kind) {
    if (!this.state) return;
    const ids = kind === 'hp'
      ? ['hp_pot_s', 'hp_pot_m', 'hp_pot_l', 'hp_pot_max']
      : ['mp_pot_s', 'mp_pot_m', 'mp_pot_l'];
    const found = ids.find((id) => (this.state.bag.stack[id] || 0) > 0);
    if (!found) {
      sfx.fail();
      this.toast(kind === 'hp' ? 'No HP Potions left! Visit Kafra Shop.' : 'No SP Potions left!', 'err');
      return;
    }
    this.useFieldConsumable(found);
  }

  async quickSave(silent = false) {
    if (!this.state) return;
    const res = await saveToSlot('0', this.state);
    if (!silent) {
      sfx.coin();
      this.toast(`Quick Saved${res.cloudOk ? ' (Cloud Synced ☁)' : ' (Local)'}!`, 'ok');
    }
  }

  toast(msg, kind = 'info') {
    const stack = document.getElementById('toastStack');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    stack.appendChild(el);
    while (stack.children.length > 4) stack.firstElementChild.remove();
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.28s'; }, 2300);
    setTimeout(() => el.remove(), 2650);
  }

  // ============================================================================
  // SYNC FULL v4.0 RAGNAROK HUD, TARGET BAR, CLASS TRAIT, SKILL PAGES & LOG
  // ============================================================================
  syncHud() {
    if (!this.state) return;
    const st = this.state;
    const h = st.hero;
    const cls = CLASSES[h.classId] || CLASSES.swordsman;
    const d = computeDerivedStats(st);
    const z = ZONE_MAP[st.world.zoneId] || ZONE_MAP.town;

    // 1. Top-Left Portrait (reflects Class, Job Tier & Equipped Gear!)
    const pKey = `${h.classId}|${d.tierLevel}|${st.equipment?.helmet?.itemId || ''}|${st.equipment?.armor?.itemId || ''}|${st.equipment?.weapon?.itemId || ''}`;
    if (pKey !== this._portraitKey) {
      this._portraitKey = pKey;
      document.getElementById('hudPortraitImg').src = renderHeroPortraitUrl(h.classId, null, 64, d.tierLevel, st.equipment);
    }

    document.getElementById('hudHeroName').textContent = h.name;
    document.getElementById('hudLvBadge').textContent = `Lv.${h.lv}`;
    document.getElementById('hudJobTitle').textContent = d.jobTitle;
    document.getElementById('hudGold').textContent = formatNum(h.gold);

    const hpPct = Math.max(0, Math.min(100, (h.hp / Math.max(1, d.maxHp)) * 100));
    const mpPct = Math.max(0, Math.min(100, (h.mp / Math.max(1, d.maxMp)) * 100));
    const expPct = Math.max(0, Math.min(100, (h.exp / Math.max(1, expForLevel(h.lv))) * 100));
    document.getElementById('barHp').style.width = `${hpPct}%`;
    document.getElementById('txtHp').textContent = `${h.hp.toLocaleString()} / ${d.maxHp.toLocaleString()}`;
    document.getElementById('barMp').style.width = `${mpPct}%`;
    document.getElementById('txtMp').textContent = `${h.mp.toLocaleString()} / ${d.maxMp.toLocaleString()}`;
    document.getElementById('txtExp').textContent = `${expPct.toFixed(1)}%`;
    document.getElementById('txtJobLv').textContent = `Job Lv.${h.jobLv || 1}`;
    const microExp = document.getElementById('barExpMicro');
    if (microExp) microExp.style.width = `${expPct}%`;

    // 2. Active Buffs + Class Trait Stacks + Equipment Set Indicator (clean — no EXP +0% clutter!)
    let buffHtml = '';
    if (Math.round(d.expPct * 100) > 0) {
      buffHtml += `<div class="buff-chip" title="Bonus EXP +${Math.round(d.expPct * 100)}% · Silver +${Math.round(d.goldPct * 100)}%">✨<em>EXP +${Math.round(d.expPct * 100)}%</em></div>`;
    }
    if (cls.trait && this.world.classStacks > 0) {
      buffHtml += `<div class="buff-chip trait-chip" title="${cls.trait.name}: ${cls.trait.desc}">${cls.trait.icon}<em>${this.world.classStacks}/${cls.trait.maxStacks || 5}</em></div>`;
    }
    if (d.activeSets.length > 0) {
      buffHtml += `<div class="buff-chip set-chip" title="${d.activeSets.map((s) => `${s.name} (${s.count}pc)`).join(', ')}">⚜️<em>Set×${d.activeSets.length}</em></div>`;
    }
    if ((h.innBuffSec || 0) > 0) {
      buffHtml += `<div class="buff-chip" title="Royal Feast (+12% HP/ATK/MATK)">🍖<em>${Math.ceil(h.innBuffSec / 60)}m</em></div>`;
    }
    for (const [sid, dur] of Object.entries(this.world.buffs)) {
      const info = STATUS_INFO[sid];
      if (!info) continue;
      buffHtml += `<div class="buff-chip" title="${info.name}: ${info.desc}">${info.icon}<em>${Math.ceil(dur)}s</em></div>`;
    }
    if (buffHtml !== this._lastBuffHtml) {
      this._lastBuffHtml = buffHtml;
      document.getElementById('buffRow').innerHTML = buffHtml;
    }

    // 3. Razor-Slim Top-Center Target Monster Pill (with Affix + Guard/Break Gauge!)
    const tgt = this.world.getSelectedTarget();
    const targetBar = document.getElementById('targetBar');
    if (tgt && tgt.alive) {
      const m = MONSTERS[tgt.monsterId];
      targetBar.classList.remove('hidden');
      targetBar.classList.toggle('is-boss', m.tier === 'boss');
      targetBar.classList.toggle('is-miniboss', m.tier === 'miniboss');
      const thumbImg = document.getElementById('targetThumbImg');
      if (thumbImg && this._lastTargetThumbId !== m.id) {
        this._lastTargetThumbId = m.id;
        thumbImg.src = this.getMonsterThumbCached(m);
      }
      const tierPrefix = m.tier === 'boss' ? '👑 ' : m.tier === 'miniboss' ? '⭐ ' : '';
      document.getElementById('targetName').textContent = `${tierPrefix}${pickName(m)}`;
      document.getElementById('targetLv').textContent = `Lv.${m.lv}`;
      const affixEl = document.getElementById('targetAffix');
      if (affixEl) {
        if (tgt.affix) {
          affixEl.classList.remove('hidden');
          affixEl.textContent = `${tgt.affix.icon} ${pickName(tgt.affix)}`;
          affixEl.style.color = tgt.affix.color;
        } else if (tgt.breakTimer > 0) {
          affixEl.classList.remove('hidden');
          affixEl.textContent = '💥 BREAK';
          affixEl.style.color = '#78e6ff';
        } else {
          affixEl.classList.add('hidden');
        }
      }
      const tp = Math.max(0, Math.min(100, (tgt.hp / Math.max(1, tgt.maxHp)) * 100));
      document.getElementById('targetHpFill').style.width = `${tp}%`;
      document.getElementById('targetHpTxt').textContent = `${tgt.hp.toLocaleString()} / ${tgt.maxHp.toLocaleString()} (${Math.round(tp)}%)`;
      const guardRow = document.getElementById('targetGuardRow');
      const guardFill = document.getElementById('targetGuardFill');
      if (guardRow && guardFill) {
        if (tgt.guardMax > 0) {
          guardRow.classList.remove('hidden');
          const gp = tgt.breakTimer > 0 ? (tgt.breakTimer / 3.6) * 100 : (tgt.guard / tgt.guardMax) * 100;
          guardFill.style.width = `${Math.max(0, Math.min(100, gp))}%`;
          guardFill.classList.toggle('broken', tgt.breakTimer > 0);
        } else {
          guardRow.classList.add('hidden');
        }
      }
    } else {
      targetBar.classList.add('hidden');
    }

    // 4. F6 - F9 Mercenary Party Circles (cached so touch taps never flicker)
    const mercKey = `${st.mercenaries.hired.join(',')}|${st.mercenaries.active.join(',')}|${h.lv}`;
    if (mercKey !== this._lastMercKey) {
      this._lastMercKey = mercKey;
      const mercRow = document.getElementById('mercPartyRow');
      mercRow.innerHTML = MERCENARIES.map((mc) => {
        const hired = st.mercenaries.hired.includes(mc.id);
        const active = st.mercenaries.active.includes(mc.id);
        return `
          <button class="merc-slot ${active ? 'active' : ''} ${!hired ? 'locked' : 'inactive'}" data-mercbtn="${mc.id}" title="${mc.name} (${mc.role}) [${mc.hotkey}] — Click to ${active ? 'Rest' : hired ? 'Deploy' : `Recruit (${mc.hireCost} Silver)`}">
            <img src="${renderHeroPortraitUrl(mc.classId, mc.palette, 48)}" alt="${mc.name}" />
            ${active ? '<span class="merc-dot"></span>' : ''}
            <kbd>${mc.hotkey}</kbd>
          </button>
        `;
      }).join('');
      mercRow.querySelectorAll('[data-mercbtn]').forEach((b) => {
        b.onclick = () => this.triggerMercenarySlot(b.dataset.mercbtn);
      });
    }

    // 5. Top-Right Badges
    const setBadge = (id, val, show) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = val;
      el.classList.toggle('hidden', !show);
    };
    setBadge('badgeStats', `+${h.statPoints}`, h.statPoints > 0);
    setBadge('badgeSkills', `+${h.skillPoints}`, h.skillPoints > 0);
    const hasClaimable = st.contracts.active.some((c) => getContractProgress(st, c).done);
    setBadge('badgeQuests', '!', hasClaimable);
    const cardCount = Object.entries(st.bag.stack || {}).reduce((acc, [id, q]) => acc + (ITEMS[id]?.type === 'card' ? q : 0), 0);
    const bagItems = Math.min(99, st.bag.equips.length + cardCount);
    setBadge('badgeBag', `${bagItems}`, bagItems > 0);
    setBadge('badgeBot', 'ON', !!st.bot.enabled);

    // Mobile compact badges & Royal Menu Drawer badges
    setBadge('mobBadgeBag', `${bagItems}`, bagItems > 0);
    setBadge('mobBadgeQuests', '!', hasClaimable);
    const pendingPts = (h.statPoints > 0 ? 1 : 0) + (h.skillPoints > 0 ? 1 : 0);
    setBadge('mobBadgeMenu', pendingPts > 0 ? '!' : '', pendingPts > 0);
    setBadge('drBadgeStats', `+${h.statPoints}`, h.statPoints > 0);
    setBadge('drBadgeSkills', `+${h.skillPoints}`, h.skillPoints > 0);
    setBadge('drBadgeQuests', '!', hasClaimable);
    setBadge('drBadgeBot', 'ON', !!st.bot.enabled);
    const activeMercs = st.mercenaries?.active?.length || 0;
    setBadge('drBadgeParty', `${activeMercs}`, activeMercs > 0);
    const drInfo = document.getElementById('drawerInfoTxt');
    if (drInfo) drInfo.textContent = `Guild Rank ${d.guildRank.rank} · Bestiary ${getCodexCount(st)}/${TOTAL_MONSTERS}`;

    // 6. Minimap Zone + Monster Count + Coords
    document.getElementById('hudZoneName').textContent = pickName(z);
    document.getElementById('hudMobCount').textContent = this.world.roamers.filter((r) => r.alive).length;
    document.getElementById('minimapCoords').textContent = `${Math.floor(st.world.x / TILE_SIZE)}, ${Math.floor(st.world.y / TILE_SIZE)}`;

    // 7. Farm Meter
    const fm = this.world.getFarmSummary();
    const mm = String(Math.floor(fm.elapsedSec / 60)).padStart(2, '0');
    const ss = String(fm.elapsedSec % 60).padStart(2, '0');
    document.getElementById('farmClock').textContent = `${mm}:${ss}`;
    document.getElementById('farmSilver').innerHTML = `+${formatNum(fm.silver)} <em>${formatNum(fm.silverPerMin)}/m</em>`;
    document.getElementById('farmExp').innerHTML = `+${formatNum(fm.exp)} <em>${formatNum(fm.expPerMin)}/m</em>`;
    document.getElementById('farmDps').innerHTML = `${formatNum(fm.damage)} <em>${formatNum(fm.dps)}/s</em>`;
    document.getElementById('farmKills').innerHTML = `${fm.kills} <em>${fm.killsPerMin}/m</em>`;

    // 8. Mini Quest Tracker
    let qHtml = '';
    const storyQ = STORY_QUESTS[st.story.chapterIndex];
    if (storyQ) {
      qHtml += `<div class="mq-story-title">👑 ${storyQ.title.replace(/^Chapter \d+:\s*/, '')}</div>`;
      storyQ.objectives.forEach((o, i) => {
        const cur = st.story.progress[i] || 0;
        qHtml += `<div class="mq-line ${cur >= o.target ? 'mq-done' : ''}"><span>${o.label}</span><span>${cur}/${o.target}</span></div>`;
      });
    }
    for (const ct of st.contracts.active.slice(0, 2)) {
      const tpl = CONTRACT_TEMPLATES.find((t) => t.id === ct.templateId);
      const prog = getContractProgress(st, ct);
      if (tpl) qHtml += `<div class="mq-line ${prog.done ? 'mq-done' : ''}"><span>[${tpl.rank}] ${tpl.title.slice(0, 20)}</span><span>${prog.cur}/${prog.target}</span></div>`;
    }
    const finalTrackerHtml = qHtml || '<div style="color:#9eb3d6">Visit Guildmaster Elena for quests!</div>';
    if (finalTrackerHtml !== this._lastTrackerHtml) {
      this._lastTrackerHtml = finalTrackerHtml;
      document.getElementById('trackerBody').innerHTML = finalTrackerHtml;
    }

    // 9. Action Wheel & Skill Slots (P1 / P2 supporting all 7 Active Skills!)
    const unlocked = this.world.getUnlockedActiveSkills(st);
    const page = h.skillPage || 0;
    const pageBtn = document.getElementById('btnSkillPage');
    const pageLbl = document.getElementById('skillPageLabel');
    if (pageLbl) pageLbl.textContent = page === 0 ? 'P1' : 'P2';
    if (pageBtn) {
      pageBtn.classList.toggle('page-p2', page === 1);
      pageBtn.classList.toggle('has-p2', unlocked.length > 4);
    }

    for (let i = 0; i < 4; i++) {
      const btn = document.getElementById(`skSlot${i}`);
      if (!btn) continue;
      const sk = unlocked[page * 4 + i];
      const img = btn.querySelector('.sk-px-img');
      const lockEl = btn.querySelector('.sk-lock');
      const metaEl = btn.querySelector('.sk-meta');
      if (!sk) {
        btn.classList.add('locked');
        btn.classList.remove('on-cd', 'no-sp');
        btn.title = `Slot ${i + 1} (P${page + 1}): Unlock in Skills (K)`;
        if (img) { img.classList.add('hidden'); img.dataset.skid = ''; }
        if (lockEl) lockEl.classList.remove('hidden');
        if (metaEl) metaEl.textContent = 'Lock';
      } else {
        btn.classList.remove('locked');
        const cd = this.world.skillCds[sk.id] || 0;
        btn.classList.toggle('on-cd', cd > 0);
        btn.classList.toggle('no-sp', h.mp < sk.mp);
        btn.title = `${pickName(sk)} (SP ${sk.mp}, CD ${sk.cd}s) — ${sk.desc}`;
        if (img) {
          img.classList.remove('hidden');
          if (img.dataset.skid !== sk.id) {
            img.dataset.skid = sk.id;
            img.src = skillIconUrl(sk);
          }
        }
        if (lockEl) lockEl.classList.add('hidden');
        if (metaEl) metaEl.textContent = cd > 0 ? `${cd.toFixed(1)}s` : `SP ${sk.mp}`;
      }
    }

    // 10. Ultimate, Auto-Bot, Dash, Sit & Consumable counts
    const ultPct = Math.floor(h.ult || 0);
    const ultBtn = document.getElementById('btnUltimate');
    ultBtn.classList.toggle('ready', ultPct >= 100);
    document.getElementById('ultPctTxt').textContent = ultPct >= 100 ? 'READY' : `${ultPct}%`;

    const autoBtn = document.getElementById('btnAutoToggle');
    autoBtn.classList.toggle('on', !!st.bot.enabled);
    autoBtn.classList.toggle('active', !!st.bot.enabled);
    document.getElementById('autoStateTxt').textContent = st.bot.enabled ? 'ON' : 'OFF';

    const dashBtn = document.getElementById('btnDash');
    dashBtn.classList.toggle('on-cd', this.world.dashCd > 0);
    document.getElementById('dashCdTxt').textContent = this.world.dashCd > 0 ? `${this.world.dashCd.toFixed(1)}s` : 'DASH';

    document.getElementById('btnSitRest').classList.toggle('active', this.world.sitting);

    const hpCount = (st.bag.stack.hp_pot_s || 0) + (st.bag.stack.hp_pot_m || 0) + (st.bag.stack.hp_pot_l || 0) + (st.bag.stack.hp_pot_max || 0);
    const mpCount = (st.bag.stack.mp_pot_s || 0) + (st.bag.stack.mp_pot_m || 0) + (st.bag.stack.mp_pot_l || 0);
    const flyCount = st.bag.stack.fly_wing || 0;
    document.getElementById('qHpCount').textContent = hpCount;
    document.getElementById('qMpCount').textContent = mpCount;
    document.getElementById('qFlyCount').textContent = flyCount;
    document.getElementById('qBflyCount').textContent = st.bag.stack.return_scroll || 0;

    // Mobile Bottom-Center Quick Bar sync
    const mobAutoBtn = document.getElementById('mobAutoBtn');
    const mobAutoLbl = document.getElementById('mobAutoLbl');
    if (mobAutoBtn) mobAutoBtn.classList.toggle('on', !!st.bot.enabled);
    if (mobAutoLbl) {
      const shortSt = st.bot.enabled
        ? (this.world.botStatusText === 'Dodging!' ? 'DODGE' : this.world.botStatusText === 'Kiting' ? 'KITE' : 'AUTO')
        : 'AUTO';
      mobAutoLbl.textContent = shortSt;
    }
    const mobHpEl = document.getElementById('mobHpCount');
    const mobMpEl = document.getElementById('mobMpCount');
    const mobFlyEl = document.getElementById('mobFlyCount');
    if (mobHpEl) mobHpEl.textContent = hpCount;
    if (mobMpEl) mobMpEl.textContent = mpCount;
    if (mobFlyEl) mobFlyEl.textContent = flyCount;
    document.getElementById('mobSitBtn')?.classList.toggle('active', this.world.sitting);
    const mobLang = document.getElementById('mobToggleLang');
    if (mobLang) mobLang.textContent = getLang().toUpperCase();
    document.getElementById('mobToggleSound')?.classList.toggle('off', sfx.muted);
    document.getElementById('mobTogglePet')?.classList.toggle('off', st.pet.enabled === false);

    // 11. Live System Combat & Loot Log (newest at bottom, zero top clipping!)
    const logBox = document.getElementById('systemLogBox');
    logBox.classList.toggle('hidden', !this.showLog);
    const nextLogHtml = st.logs.slice(0, 4).reverse().map((l) => `<div class="sys-line"><span class="sys-tag">[System]</span> ${l.text}</div>`).join('');
    if (nextLogHtml !== this._lastLogHtml) {
      this._lastLogHtml = nextLogHtml;
      logBox.innerHTML = nextLogHtml;
    }

    // 12. Footer Status Bar & Utility Toggles
    const now = new Date();
    document.getElementById('statusClock').textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    document.getElementById('statusFps').textContent = this.world.fps;
    document.getElementById('hudGuildRank').textContent = `Rank ${d.guildRank.rank}`;
    document.getElementById('hudCodex').textContent = `${getCodexCount(st)}/${TOTAL_MONSTERS}`;
    document.getElementById('btnToggleLangHud').textContent = getLang().toUpperCase();
    document.getElementById('farmMeterCard').classList.toggle('hidden', !this.showFarm);
    document.getElementById('btnTogglePet').classList.toggle('active', st.pet.enabled !== false);
    document.getElementById('btnToggleZoom').classList.toggle('active', this.world.zoom !== 1.0);

    const muteBtn = document.getElementById('btnToggleMute');
    muteBtn.classList.toggle('active', !sfx.muted);
    muteBtn.classList.toggle('muted', sfx.muted);
  }

  triggerMercenarySlot(mercId) {
    if (!this.state) return;
    const res = toggleMercenary(this.state, mercId);
    this.toast(res.msg, res.ok ? 'ok' : 'err');
    if (res.ok) {
      sfx.heal();
      this.world.syncMercenaries(false);
      this.syncHud();
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => this.resizeCanvas());

    // Title Screen
    document.getElementById('btnStartGame').onclick = () => {
      sfx.unlock(); sfx.portal();
      const name = document.getElementById('heroNameInput').value.trim() || 'Arthur';
      const st = createNewGameState(name, this.selectedClassId);
      this.startWithState(st);
      this.quickSave(true);
      this.toast(`Welcome to Valoria Online v5.0, ${st.hero.name}!`, 'ok');
    };
    document.getElementById('btnTitleLoad').onclick = () => this.ui.open('saves');
    document.getElementById('btnTitleLang').onclick = () => {
      setLang(getLang() === 'en' ? 'th' : 'en');
      document.getElementById('btnTitleLang').textContent = getLang().toUpperCase();
      this.renderClassPicker();
    };

    // Top-Right Ornate Floating Pixel-Art Menu + Mobile Shortcuts & Royal Drawer
    const drawerEl = document.getElementById('mobileMenuDrawer');
    const closeDrawer = () => drawerEl?.classList.add('hidden');
    document.querySelectorAll('.top-ico-btn, .mob-pill-btn[data-modal], .drawer-tile[data-modal]').forEach((btn) => {
      btn.onclick = () => { closeDrawer(); this.ui.open(btn.dataset.modal); };
    });
    document.getElementById('btnMobileMenu')?.addEventListener('click', () => {
      sfx.click();
      drawerEl?.classList.toggle('hidden');
    });
    document.getElementById('btnCloseDrawer')?.addEventListener('click', closeDrawer);
    document.getElementById('btnClearTarget')?.addEventListener('click', () => {
      this.world.selectedTargetUid = null;
      this.syncHud();
    });
    document.getElementById('mobQuickSaveBtn')?.addEventListener('click', () => { closeDrawer(); this.quickSave(false); });
    document.getElementById('mobToggleSound')?.addEventListener('click', () => { sfx.toggleMute(); this.syncHud(); });
    document.getElementById('mobToggleZoom')?.addEventListener('click', () => {
      this.zoomIdx = (this.zoomIdx + 1) % ZOOM_STEPS.length;
      this.world.zoom = ZOOM_STEPS[this.zoomIdx];
      sfx.click();
      this.toast(`Camera Zoom: ${this.world.zoom}x`, 'info');
      this.syncHud();
    });
    document.getElementById('mobTogglePet')?.addEventListener('click', () => {
      if (!this.state) return;
      this.state.pet.enabled = !this.state.pet.enabled;
      this.state.bot.autoLootPet = this.state.pet.enabled;
      sfx.click();
      this.toast(`Auto-Loot Pet ${this.state.pet.enabled ? 'ON' : 'OFF'}`, 'info');
      this.syncHud();
    });
    document.getElementById('mobToggleLang')?.addEventListener('click', () => {
      setLang(getLang() === 'en' ? 'th' : 'en');
      this._lastTrackerHtml = '';
      this.syncHud();
    });
    // Mobile Bottom-Center Quick Bar
    document.getElementById('mobAutoBtn')?.addEventListener('click', () => { sfx.unlock(); this.world.toggleAutoBot(); });
    document.getElementById('mobBotGear')?.addEventListener('click', () => { closeDrawer(); this.ui.open('bot'); });
    document.getElementById('mobPotHp')?.addEventListener('click', () => { sfx.unlock(); this.quickUsePotion('hp'); });
    document.getElementById('mobPotMp')?.addEventListener('click', () => { sfx.unlock(); this.quickUsePotion('mp'); });
    document.getElementById('mobFlyBtn')?.addEventListener('click', () => { sfx.unlock(); this.world.useFlyWing(); });
    document.getElementById('mobSitBtn')?.addEventListener('click', () => { sfx.unlock(); this.world.toggleSit(); });
    document.getElementById('btnOpenStatsPortrait').onclick = () => this.ui.open('stats');
    document.getElementById('btnOpenWorldMap').onclick = () => this.ui.open('map');
    document.getElementById('minimapCanvas').onclick = () => this.ui.open('map');
    document.getElementById('btnQuickSaveTop').onclick = () => this.quickSave(false);
    document.getElementById('btnOpenContractsMini').onclick = () => this.ui.open('contracts');
    document.getElementById('btnResetFarm').onclick = () => { this.world.resetFarmStats(); sfx.click(); };
    document.getElementById('btnToggleLangHud').onclick = () => {
      setLang(getLang() === 'en' ? 'th' : 'en');
      this._lastTrackerHtml = '';
      this.syncHud();
    };

    // Left Utility Circles
    document.getElementById('btnToggleLog').onclick = () => {
      this.showLog = !this.showLog;
      document.getElementById('btnToggleLog').classList.toggle('active', this.showLog);
      this.syncHud();
    };
    document.getElementById('btnToggleZoom').onclick = () => {
      this.zoomIdx = (this.zoomIdx + 1) % ZOOM_STEPS.length;
      this.world.zoom = ZOOM_STEPS[this.zoomIdx];
      sfx.click();
      this.toast(`Camera Zoom: ${this.world.zoom}x`, 'info');
      this.syncHud();
    };
    document.getElementById('btnTogglePet').onclick = () => {
      if (!this.state) return;
      this.state.pet.enabled = !this.state.pet.enabled;
      this.state.bot.autoLootPet = this.state.pet.enabled;
      sfx.click();
      this.toast(`Auto-Loot Pet ${this.state.pet.enabled ? 'ON' : 'OFF'}`, 'info');
      this.syncHud();
    };
    document.getElementById('btnToggleFarm').onclick = () => {
      this.showFarm = !this.showFarm;
      document.getElementById('btnToggleFarm').classList.toggle('active', this.showFarm);
      this.syncHud();
    };
    document.getElementById('btnToggleMute').onclick = () => {
      sfx.toggleMute();
      this.syncHud();
    };

    // Action Wheel Buttons (with Touch Hold-to-Attack for mobile ergonomics!)
    const atkBtn = document.getElementById('btnBasicAttack');
    atkBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sfx.unlock();
      this.atkHoldActive = true;
      this.world.performBasicAttack();
    });
    const stopAtkHold = () => { this.atkHoldActive = false; };
    atkBtn.addEventListener('pointerup', stopAtkHold);
    atkBtn.addEventListener('pointercancel', stopAtkHold);
    atkBtn.addEventListener('pointerleave', stopAtkHold);

    document.getElementById('btnDash').onclick = () => { sfx.unlock(); this.world.performDash(); };
    document.getElementById('btnAutoToggle').onclick = () => { sfx.unlock(); this.world.toggleAutoBot(); };
    document.getElementById('btnUltimate').onclick = () => { sfx.unlock(); this.world.castUltimate(); };
    document.getElementById('btnSkillPage').onclick = () => { sfx.unlock(); this.world.toggleSkillPage(); };
    document.getElementById('btnTargetCycle').onclick = () => { sfx.unlock(); this.world.cycleTarget(); };
    document.getElementById('btnTargetLock').onclick = () => { sfx.unlock(); this.world.lockNearestTarget(); this.syncHud(); };
    document.getElementById('btnSitRest').onclick = () => { sfx.unlock(); this.world.toggleSit(); };
    document.getElementById('btnPotHp').onclick = () => { sfx.unlock(); this.quickUsePotion('hp'); };
    document.getElementById('btnPotMp').onclick = () => { sfx.unlock(); this.quickUsePotion('mp'); };
    document.getElementById('btnFlyWing').onclick = () => { sfx.unlock(); this.world.useFlyWing(); };
    document.getElementById('btnBflyWing').onclick = () => { sfx.unlock(); this.useFieldConsumable('return_scroll'); };
    for (let i = 0; i < 4; i++) {
      document.getElementById(`skSlot${i}`).onclick = () => { sfx.unlock(); this.world.castSkillSlot(i); };
    }

    // Canvas Tap-to-Move / Tap-to-Attack / Tap-to-Interact
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.state || this.ui.activeModal) return;
      const rect = this.canvas.getBoundingClientRect();
      this.world.handleCanvasClick(e.clientX - rect.left, e.clientY - rect.top);
    });

    // Virtual Compass Joystick (Smooth Multi-Touch Pointer Drag!)
    const joy = document.getElementById('virtualJoy');
    const knob = document.getElementById('joyKnob');
    let joyPointerId = null;
    const updateJoy = (clientX, clientY) => {
      const rect = joy.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.36;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.world.joy.x = dx / maxR;
      this.world.joy.y = dy / maxR;
    };
    joy.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sfx.unlock();
      joyPointerId = e.pointerId;
      joy.setPointerCapture(e.pointerId);
      joy.classList.add('dragging');
      updateJoy(e.clientX, e.clientY);
    });
    joy.addEventListener('pointermove', (e) => {
      if (joyPointerId === e.pointerId) updateJoy(e.clientX, e.clientY);
    });
    const endJoy = (e) => {
      if (joyPointerId !== null && e && e.pointerId !== undefined && e.pointerId !== joyPointerId) return;
      joyPointerId = null;
      joy.classList.remove('dragging');
      this.world.joy.x = 0; this.world.joy.y = 0;
      knob.style.transform = 'translate(-50%, -50%)';
    };
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);

    // Keyboard Controls (Full Ragnarok + ARPG Hotkeys)
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (!this.state) return;

      if (e.code === 'Escape') {
        if (this.ui.activeModal) this.ui.close();
        else this.ui.open('saves');
        return;
      }
      if (this.ui.activeModal) return;

      this.world.keys.add(e.code);

      if (e.code === 'Space') { e.preventDefault(); this.world.performBasicAttack(); }
      else if (e.code === 'KeyE') { e.preventDefault(); this.world.triggerNearestInteract(); }
      else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); this.world.performDash(); }
      else if (e.code === 'KeyF') { e.preventDefault(); this.world.toggleAutoBot(); }
      else if (e.code === 'KeyR') { e.preventDefault(); this.world.toggleSit(); }
      else if (e.code === 'Tab') { e.preventDefault(); this.world.cycleTarget(); }
      else if (e.code === 'ControlLeft' || e.code === 'ControlRight') { this.world.lockNearestTarget(); this.syncHud(); }
      else if (e.code === 'Digit1') this.world.castSkillSlot(0);
      else if (e.code === 'Digit2') this.world.castSkillSlot(1);
      else if (e.code === 'Digit3') this.world.castSkillSlot(2);
      else if (e.code === 'Digit4') this.world.castSkillSlot(3);
      else if (e.code === 'Digit5') this.quickUsePotion('hp');
      else if (e.code === 'Digit6') this.quickUsePotion('mp');
      else if (e.code === 'Digit7') this.world.useFlyWing();
      else if (e.code === 'Digit8') this.useFieldConsumable('return_scroll');
      else if (e.code === 'F1') { e.preventDefault(); this.world.castUltimate(); }
      else if (e.code === 'F4') { e.preventDefault(); this.world.toggleSkillPage(); }
      else if (e.code === 'F6') { e.preventDefault(); this.triggerMercenarySlot(MERCENARIES[0].id); }
      else if (e.code === 'F7') { e.preventDefault(); this.triggerMercenarySlot(MERCENARIES[1].id); }
      else if (e.code === 'F8') { e.preventDefault(); this.triggerMercenarySlot(MERCENARIES[2].id); }
      else if (e.code === 'F9') { e.preventDefault(); this.triggerMercenarySlot(MERCENARIES[3].id); }
      else if (e.code === 'KeyC') this.ui.open('stats');
      else if (e.code === 'KeyK') this.ui.open('skills');
      else if (e.code === 'KeyI') this.ui.open('bag');
      else if (e.code === 'KeyQ') this.ui.open('contracts');
      else if (e.code === 'KeyB') this.ui.open('codex');
      else if (e.code === 'KeyO') this.ui.open('bot');
      else if (e.code === 'KeyM') this.ui.open('map');
    });

    window.addEventListener('keyup', (e) => {
      this.world.keys.delete(e.code);
    });
  }

  loop(now) {
    if (this.sleeping) {
      this.rafId = null;
      return;
    }

    // Auto-sleep if idle >3 min and Auto-Bot is OFF
    if (!this.isAutoBotRunning() && (now - this.lastUserActivity) >= this.IDLE_SLEEP_MS) {
      this.enterSleep('idle');
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    if (this.state) {
      this.resizeCanvas();
      if (this.atkHoldActive && !this.ui.activeModal) {
        this.world.performBasicAttack();
      }
      this.world.update(dt, this.viewW, this.viewH, !!this.ui.activeModal);
      this.world.render(this.ctx, this.viewW, this.viewH, now, this.dpr);
      this.world.renderMinimap(this.miniCtx, this.miniCanvas.width, this.miniCanvas.height);

      // Refresh live HUD at ~6Hz
      this.hudTickTimer += dt;
      if (this.hudTickTimer >= 0.16) {
        this.hudTickTimer = 0;
        this.syncHud();
      }

      // Auto-save every 45s
      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 45) {
        this.autoSaveTimer = 0;
        this.quickSave(true);
      }

      // Keep server awake while actively playing or running Auto-Bot
      this.heartbeatTimer += dt;
      if (this.heartbeatTimer >= 60) {
        this.heartbeatTimer = 0;
        this.sendServerHeartbeat(false);
      }
    }
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }
}

window.__valoria = new ValoriaApp();
