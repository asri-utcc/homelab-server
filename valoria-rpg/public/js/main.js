// Valoria Online — Main 60 FPS App Bootstrap, Ragnarok HUD Sync, Radial Wheel, Joystick & Hotkeys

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
import { renderHeroPortraitUrl } from './engine/sprites.js';
import { WorldEngine } from './engine/world.js';
import { GameUI, renderClassPickerCards } from './ui.js';
import { sfx } from './engine/audio.js';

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
    this.showLog = true;
    this.showFarm = true;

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

    this.bindEvents();
    this.showTitleScreen();
    requestAnimationFrame((t) => this.loop(t));
  }

  async showTitleScreen() {
    document.getElementById('titleScreen').classList.remove('hidden');
    document.getElementById('gameApp').classList.add('hidden');
    document.getElementById('btnTitleLang').textContent = `🌐 ${getLang().toUpperCase()}`;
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
        <div>
          <div style="font-weight:800;color:var(--gold-bright);font-size:15px">⚔️ Continue Adventure: ${sm.name} (${sm.className} · Base Lv.${sm.lv} / Job Lv.${sm.jobLv || 1})</div>
          <div style="font-size:12px;color:#cfe0ff">Location: ${sm.zoneName} · 🪙 ${Number(sm.gold || 0).toLocaleString()} Silver · Bestiary ${sm.codexCount || 0}/${TOTAL_MONSTERS}</div>
        </div>
        <button id="btnContinueLatest" class="btn btn-gold btn-lg">▶ Continue Now</button>
      `;
      document.getElementById('btnContinueLatest').onclick = async () => {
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
    this.world.currentZoneId = null;
    this.world.ensureLoaded();
    this.resizeCanvas();
    this.syncHud();
  }

  resizeCanvas() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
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
    this.toast(`Gathered ${item?.icon || ''} ${item?.name || node.itemId} x${node.qty}`, 'ok');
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
    if (eff.status) {
      this.world.buffs[eff.status] = eff.duration || 30;
    }
    sfx.heal();
    if (!silent) this.toast(`Used ${item.name}`, 'ok');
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
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.28s'; }, 2400);
    setTimeout(() => el.remove(), 2750);
  }

  // ============================================================================
  // SYNC FULL RAGNAROK HUD, TARGET BAR, FARM METER, SKILL WHEEL & SYSTEM LOG
  // ============================================================================
  syncHud() {
    if (!this.state) return;
    const st = this.state;
    const h = st.hero;
    const d = computeDerivedStats(st);
    const z = ZONE_MAP[st.world.zoneId];

    // Top-Left Portrait & Bars
    const portraitImg = document.getElementById('hudPortraitImg');
    const nextPortrait = renderHeroPortraitUrl(h.classId, null, 64);
    if (portraitImg.src !== nextPortrait) portraitImg.src = nextPortrait;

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

    // Active Buff Icons
    const buffRow = document.getElementById('buffRow');
    let buffHtml = `<div class="buff-chip" title="Bonus EXP +${Math.round(d.expPct * 100)}%">✨<em>EXP</em></div>`;
    if ((h.innBuffSec || 0) > 0) {
      buffHtml += `<div class="buff-chip" title="Royal Feast (+12% HP/ATK/MATK)">🍖<em>${Math.ceil(h.innBuffSec / 60)}m</em></div>`;
    }
    for (const [sid, dur] of Object.entries(this.world.buffs)) {
      const info = STATUS_INFO[sid];
      if (!info) continue;
      buffHtml += `<div class="buff-chip" title="${info.name}: ${info.desc}">${info.icon}<em>${Math.ceil(dur)}s</em></div>`;
    }
    buffRow.innerHTML = buffHtml;

    // Target Monster HP Plate (just like Screenshot 1!)
    const tgt = this.world.getSelectedTarget();
    const targetBar = document.getElementById('targetBar');
    if (tgt && tgt.alive) {
      const m = MONSTERS[tgt.monsterId];
      targetBar.classList.remove('hidden');
      document.getElementById('targetIcon').textContent = m.tier === 'boss' ? '👑' : m.tier === 'miniboss' ? '⭐' : (ELEMENTS[m.element]?.icon || '👾');
      document.getElementById('targetName').textContent = pickName(m);
      document.getElementById('targetLv').textContent = `Lv.${m.lv}`;
      const tp = Math.max(0, Math.min(100, (tgt.hp / Math.max(1, tgt.maxHp)) * 100));
      document.getElementById('targetHpFill').style.width = `${tp}%`;
      document.getElementById('targetHpTxt').textContent = `${tgt.hp.toLocaleString()} / ${tgt.maxHp.toLocaleString()} ${Math.round(tp)}%`;
    } else {
      targetBar.classList.add('hidden');
    }

    // F6 - F9 Mercenary Party Circles
    const mercRow = document.getElementById('mercPartyRow');
    mercRow.innerHTML = MERCENARIES.map((mc) => {
      const hired = st.mercenaries.hired.includes(mc.id);
      const active = st.mercenaries.active.includes(mc.id);
      return `
        <button class="merc-slot ${active ? 'active' : ''} ${!hired ? 'locked' : ''}" data-mercbtn="${mc.id}" title="${mc.name} (${mc.role}) [${mc.hotkey}] — Click to ${active ? 'Rest' : hired ? 'Deploy' : `Recruit (${mc.hireCost} Silver)`}">
          <img src="${renderHeroPortraitUrl(mc.classId, mc.palette, 48)}" alt="${mc.name}" />
          ${active ? '<span class="merc-dot"></span>' : ''}
          <kbd>${mc.hotkey}</kbd>
        </button>
      `;
    }).join('');
    mercRow.querySelectorAll('[data-mercbtn]').forEach((b) => {
      b.onclick = () => this.triggerMercenarySlot(b.dataset.mercbtn);
    });

    // Top-Right Badges
    const setBadge = (id, val, show) => {
      const el = document.getElementById(id);
      el.textContent = val;
      el.classList.toggle('hidden', !show);
    };
    setBadge('badgeStats', `+${h.statPoints}`, h.statPoints > 0);
    setBadge('badgeSkills', `+${h.skillPoints}`, h.skillPoints > 0);
    const hasClaimable = st.contracts.active.some((c) => getContractProgress(st, c).done);
    setBadge('badgeQuests', '!', hasClaimable);
    setBadge('badgeBag', `${Math.min(99, st.bag.equips.length + Object.keys(st.bag.stack).length)}`, st.bag.equips.length > 0);
    setBadge('badgeBot', 'ON', !!st.bot.enabled);

    // Minimap Zone + Monster Count + Coords
    document.getElementById('hudZoneName').textContent = pickName(z);
    document.getElementById('hudMobCount').textContent = this.world.roamers.filter((r) => r.alive).length;
    document.getElementById('minimapCoords').textContent = `${Math.floor(st.world.x / TILE_SIZE)}, ${Math.floor(st.world.y / TILE_SIZE)}`;

    // Farm Meter
    const fm = this.world.getFarmSummary();
    const mm = String(Math.floor(fm.elapsedSec / 60)).padStart(2, '0');
    const ss = String(fm.elapsedSec % 60).padStart(2, '0');
    document.getElementById('farmClock').textContent = `${mm}:${ss}`;
    document.getElementById('farmSilver').innerHTML = `+${formatNum(fm.silver)} <em>${formatNum(fm.silverPerMin)}/m</em>`;
    document.getElementById('farmExp').innerHTML = `+${formatNum(fm.exp)} <em>${formatNum(fm.expPerMin)}/m</em>`;
    document.getElementById('farmDps').innerHTML = `${formatNum(fm.damage)} <em>${formatNum(fm.dps)}/s</em>`;
    document.getElementById('farmKills').innerHTML = `${fm.kills} <em>${fm.killsPerMin}/m</em>`;

    // Mini Quest Tracker
    const tracker = document.getElementById('trackerBody');
    let qHtml = '';
    const storyQ = STORY_QUESTS[st.story.chapterIndex];
    if (storyQ) {
      qHtml += `<div style="font-weight:800;color:var(--gold-bright)">👑 ${storyQ.title.replace(/^Chapter \d+:\s*/, '')}</div>`;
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
    tracker.innerHTML = qHtml || '<div style="color:#9eb3d6">Visit Guildmaster Elena for quests!</div>';

    // Action Wheel & Skill Slots (1-4, F1, F, Shift, 5-8)
    const unlocked = this.world.getUnlockedActiveSkills(st);
    for (let i = 0; i < 4; i++) {
      const btn = document.getElementById(`skSlot${i}`);
      const sk = unlocked[i];
      if (!sk) {
        btn.classList.add('locked'); btn.classList.remove('on-cd');
        btn.title = `Slot ${i + 1}: Unlock in Skills (K)`;
        btn.querySelector('.sk-ico').textContent = '🔒';
        btn.querySelector('.sk-meta').textContent = 'Lock';
      } else {
        btn.classList.remove('locked');
        const cd = this.world.skillCds[sk.id] || 0;
        btn.classList.toggle('on-cd', cd > 0);
        btn.title = `${sk.name} (SP ${sk.mp}, CD ${sk.cd}s) — ${sk.desc}`;
        btn.querySelector('.sk-ico').textContent = ELEMENTS[sk.element]?.icon || '⚔️';
        btn.querySelector('.sk-meta').textContent = cd > 0 ? `${cd.toFixed(1)}s` : `SP ${sk.mp}`;
      }
    }

    // Ultimate, Auto-Bot, Dash, Sit & Consumable counts
    const ultPct = Math.floor(h.ult || 0);
    const ultBtn = document.getElementById('btnUltimate');
    ultBtn.classList.toggle('ready', ultPct >= 100);
    document.getElementById('ultPctTxt').textContent = ultPct >= 100 ? 'READY' : `${ultPct}%`;

    const autoBtn = document.getElementById('btnAutoToggle');
    autoBtn.classList.toggle('on', !!st.bot.enabled);
    document.getElementById('autoStateTxt').textContent = st.bot.enabled ? 'ON' : 'OFF';

    const dashBtn = document.getElementById('btnDash');
    dashBtn.classList.toggle('on-cd', this.world.dashCd > 0);
    document.getElementById('dashCdTxt').textContent = this.world.dashCd > 0 ? `${this.world.dashCd.toFixed(1)}s` : 'DASH';

    document.getElementById('btnSitRest').classList.toggle('active', this.world.sitting);

    const hpCount = (st.bag.stack.hp_pot_s || 0) + (st.bag.stack.hp_pot_m || 0) + (st.bag.stack.hp_pot_l || 0) + (st.bag.stack.hp_pot_max || 0);
    const mpCount = (st.bag.stack.mp_pot_s || 0) + (st.bag.stack.mp_pot_m || 0) + (st.bag.stack.mp_pot_l || 0);
    document.getElementById('qHpCount').textContent = hpCount;
    document.getElementById('qMpCount').textContent = mpCount;
    document.getElementById('qFlyCount').textContent = st.bag.stack.fly_wing || 0;
    document.getElementById('qBflyCount').textContent = st.bag.stack.return_scroll || 0;

    // Live System Combat & Loot Log
    const logBox = document.getElementById('systemLogBox');
    logBox.classList.toggle('hidden', !this.showLog);
    logBox.innerHTML = st.logs.slice(0, 5).map((l) => `<div class="sys-line"><span class="sys-tag">[System]</span>${l.text}</div>`).join('');

    // Status Bar
    const now = new Date();
    document.getElementById('statusClock').textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    document.getElementById('statusFps').textContent = this.world.fps;
    document.getElementById('hudGuildRank').textContent = `Rank ${d.guildRank.rank}`;
    document.getElementById('hudCodex').textContent = `${getCodexCount(st)}/${TOTAL_MONSTERS}`;
    document.getElementById('btnToggleLangHud').textContent = `🌐 ${getLang().toUpperCase()}`;
    document.getElementById('farmMeterCard').classList.toggle('hidden', !this.showFarm);
    document.getElementById('btnTogglePet').classList.toggle('active', st.pet.enabled !== false);
    document.getElementById('btnToggleMute').textContent = sfx.muted ? '🔇' : '🔊';
    document.getElementById('btnToggleMute').classList.toggle('active', !sfx.muted);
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
      this.toast(`Welcome to Valoria Online, ${st.hero.name}!`, 'ok');
    };
    document.getElementById('btnTitleLoad').onclick = () => this.ui.open('saves');
    document.getElementById('btnTitleLang').onclick = () => {
      setLang(getLang() === 'en' ? 'th' : 'en');
      document.getElementById('btnTitleLang').textContent = `🌐 ${getLang().toUpperCase()}`;
      this.renderClassPicker();
    };

    // Top-Right Ornate Menu Buttons
    document.querySelectorAll('.top-ico-btn').forEach((btn) => {
      btn.onclick = () => this.ui.open(btn.dataset.modal);
    });
    document.getElementById('btnOpenStatsPortrait').onclick = () => this.ui.open('stats');
    document.getElementById('btnOpenWorldMap').onclick = () => this.ui.open('map');
    document.getElementById('minimapCanvas').onclick = () => this.ui.open('map');
    document.getElementById('btnQuickSaveTop').onclick = () => this.quickSave(false);
    document.getElementById('btnOpenContractsMini').onclick = () => this.ui.open('contracts');
    document.getElementById('btnResetFarm').onclick = () => { this.world.resetFarmStats(); sfx.click(); };
    document.getElementById('btnToggleLangHud').onclick = () => {
      setLang(getLang() === 'en' ? 'th' : 'en');
      this.syncHud();
    };

    // Left Utility Circles
    document.getElementById('btnToggleLog').onclick = () => {
      this.showLog = !this.showLog;
      document.getElementById('btnToggleLog').classList.toggle('active', this.showLog);
      this.syncHud();
    };
    document.getElementById('btnToggleZoom').onclick = () => {
      this.world.zoom = this.world.zoom === 1.0 ? 1.25 : 1.0;
      document.getElementById('btnToggleZoom').classList.toggle('active', this.world.zoom > 1.0);
      sfx.click();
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

    // Action Wheel Buttons
    document.getElementById('btnBasicAttack').onclick = () => this.world.performBasicAttack();
    document.getElementById('btnDash').onclick = () => this.world.performDash();
    document.getElementById('btnAutoToggle').onclick = () => this.world.toggleAutoBot();
    document.getElementById('btnUltimate').onclick = () => this.world.castUltimate();
    document.getElementById('btnTargetCycle').onclick = () => this.world.cycleTarget();
    document.getElementById('btnTargetLock').onclick = () => { this.world.lockNearestTarget(); this.syncHud(); };
    document.getElementById('btnSitRest').onclick = () => this.world.toggleSit();
    document.getElementById('btnPotHp').onclick = () => this.quickUsePotion('hp');
    document.getElementById('btnPotMp').onclick = () => this.quickUsePotion('mp');
    document.getElementById('btnFlyWing').onclick = () => this.world.useFlyWing();
    document.getElementById('btnBflyWing').onclick = () => this.useFieldConsumable('return_scroll');
    for (let i = 0; i < 4; i++) {
      document.getElementById(`skSlot${i}`).onclick = () => this.world.castSkillSlot(i);
    }

    // Canvas Click-to-Move / Click-to-Attack
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.state || this.ui.activeModal) return;
      const rect = this.canvas.getBoundingClientRect();
      this.world.handleCanvasClick(e.clientX - rect.left, e.clientY - rect.top);
    });

    // Virtual Compass Joystick (Pointer Drag — Touch & Mouse!)
    const joy = document.getElementById('virtualJoy');
    const knob = document.getElementById('joyKnob');
    let joyDragging = false;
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
      joyDragging = true;
      joy.setPointerCapture(e.pointerId);
      updateJoy(e.clientX, e.clientY);
    });
    joy.addEventListener('pointermove', (e) => { if (joyDragging) updateJoy(e.clientX, e.clientY); });
    const endJoy = () => {
      joyDragging = false;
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
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    if (this.state) {
      this.resizeCanvas();
      this.world.update(dt, this.canvas.width, this.canvas.height, !!this.ui.activeModal);
      this.world.render(this.ctx, this.canvas.width, this.canvas.height, now);
      this.world.renderMinimap(this.miniCtx, this.miniCanvas.width, this.miniCanvas.height);

      // Refresh live HUD (HP/SP regen, cooldowns, Farm Meter, target bar, clock) at ~6Hz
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
    }
    requestAnimationFrame((t) => this.loop(t));
  }
}

window.__valoria = new ValoriaApp();
