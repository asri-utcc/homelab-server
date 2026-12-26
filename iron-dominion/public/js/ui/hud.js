// Complete Tactical HUD, Menus, Campaign/Skirmish/Fortress Setup, Build Drawer, Inspector, Tech Tree & Cloud Saves
import { BUILDINGS, UNITS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS, TECH_UPGRADES, TACTICAL_POWERS, FORMATIONS } from '../config/factions.js';
import { MAPS, CAMPAIGN_MISSIONS } from '../config/maps.js';
import { SoundEngine } from '../engine/audio.js';
import { RTSGame } from '../engine/game.js';
import { BattlefieldRenderer } from '../engine/renderer3d.js';
import { getBuildingIconUrl, getUnitIconUrl } from '../engine/sprites3d.js';
import { InputController } from './input.js';

const PORTRAITS = {
  jade: 'assets/portrait-jade.jpg',
  siam: 'assets/portrait-siam.jpg',
  solar: 'assets/portrait-solar.jpg',
  crimson: 'assets/portrait-crimson.jpg',
  shogun: 'assets/portrait-shogun.jpg',
  sultan: 'assets/portrait-sultan.jpg'
};

const $ = (id) => document.getElementById(id);

class GameApp {
  constructor() {
    this.sound = new SoundEngine();
    this.uiState = {
      placingBuilding: null,
      ghostTile: null,
      wallLineTiles: null,
      targetingPower: null,
      boxSelect: null,
      boxSelectMode: false,
      attackMoveMode: false,
      rallyMode: false,
      toolMode: null, // 'repair' | 'sell' | null
      pointerWorld: null,
      activeTab: 'base', // 'base' | 'defense' | 'units' | 'powers'
      drawerOpen: true
    };

    this.profile = {
      commanderName: 'จอมทัพผู้พิชิต',
      unlockedMissions: 1,
      completedMissions: [],
      bestDefenseWave: 0,
      stats: { wins: 0, losses: 0, unitsDestroyed: 0, buildingsDestroyed: 0, superweaponsFired: 0 }
    };

    this.skirmishCfg = {
      playerFaction: 'siam',
      enemyFaction: 'shogun',
      mapId: 'twin_bridges',
      difficulty: 'normal',
      startCredits: 2800,
      fogOfWar: true,
      superweapons: true
    };

    this.fortressCfg = {
      playerFaction: 'siam',
      enemyFaction: 'crimson',
      mapId: 'highland_fortress',
      totalWaves: 8,
      prepSeconds: 50,
      startCredits: 3800
    };

    this.game = new RTSGame(this.sound, {
      onNotify: (text, tone, wx, wy) => this.pushAlert(text, tone, wx, wy),
      onHudSync: () => this.syncHud(),
      onGameOver: (winner, stats) => this.handleGameOver(winner, stats)
    });

    this.renderer = new BattlefieldRenderer($('gameCanvas'), $('minimapCanvas'));
    this.input = new InputController($('gameCanvas'), $('minimapCanvas'), this.game, this.renderer, this.uiState, {
      cancelMode: () => this.cancelActiveMode(),
      onSelectionChange: () => this.renderContextBar()
    });

    this._lastFrame = performance.now();
    this._bindStaticUI();
    this._loadProfile();
    this._renderMenus();
    this._loop();

    window.addEventListener('resize', () => {
      this.renderer.resize();
      this.game.clampCamera(this.renderer.width, this.renderer.height);
    });
  }

  async _loadProfile() {
    try {
      const res = await fetch('api/profile');
      if (res.ok) {
        const data = await res.json();
        if (data.ok && data.profile) this.profile = data.profile;
      }
    } catch { /* fallback local */ }
    this._renderMenus();
  }

  async _saveProfile(patch) {
    Object.assign(this.profile, patch);
    try {
      await fetch('api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.profile)
      });
    } catch { /* ignore */ }
  }

  _bindStaticUI() {
    // Menu Navigation
    if ($('btnQuickPlay')) {
      $('btnQuickPlay').onclick = () => {
        this.sound.unlock();
        this.sound.play('skill');
        this.startBattle({
          mode: 'skirmish',
          playerFaction: 'siam',
          enemyFaction: 'shogun',
          mapId: 'twin_bridges',
          difficulty: 'normal',
          startCredits: 2800,
          fogOfWar: true,
          superweapons: true
        });
      };
    }
    document.querySelectorAll('.warlord-chip').forEach(chip => {
      chip.onclick = () => {
        this.sound.unlock();
        this.sound.play('ui_click');
        this.skirmishCfg.playerFaction = chip.dataset.quickFaction || 'siam';
        if (this.skirmishCfg.enemyFaction === this.skirmishCfg.playerFaction) {
          this.skirmishCfg.enemyFaction = this.skirmishCfg.playerFaction === 'shogun' ? 'crimson' : 'shogun';
        }
        this._renderMenus();
        this.showScreen('skirmishScreen');
      };
    });
    $('btnOpenCampaign').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.showScreen('campaignScreen'); };
    $('btnOpenSkirmish').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.showScreen('skirmishScreen'); };
    $('btnOpenFortress').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.showScreen('fortressScreen'); };
    $('btnOpenSaves').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.openSavesModal(false); };
    $('btnOpenGuideTitle').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.openModal('guideModal'); };

    document.querySelectorAll('[data-back-title]').forEach(btn => {
      btn.onclick = () => { this.sound.play('ui_click'); this.showScreen('titleScreen'); };
    });

    $('btnLaunchSkirmish').onclick = () => {
      this.sound.unlock();
      this.sound.play('skill');
      this.startBattle({ mode: 'skirmish', ...this.skirmishCfg });
    };

    $('btnLaunchFortress').onclick = () => {
      this.sound.unlock();
      this.sound.play('skill');
      this.startBattle({
        mode: 'defense',
        ...this.fortressCfg,
        difficulty: 'normal',
        fogOfWar: false,
        superweapons: true
      });
    };

    // Top HUD Controls & 3D Camera Controls
    if ($('btnCamCloseup')) {
      $('btnCamCloseup').onclick = () => {
        const isClose = this.game.camera.zoom > 1.75;
        if (isClose) {
          this.game.camera.zoom = window.innerWidth < 768 ? 0.85 : 1.15;
          this.renderer.pitchMode = 0;
          this.renderer.targetPitch = this.renderer.pitchAngles[0];
          this.pushAlert('🗺 มุมมองยุทธศาสตร์มาตรฐาน', 'info');
        } else {
          this.game.camera.zoom = 2.45;
          this.renderer.pitchMode = 1;
          this.renderer.targetPitch = this.renderer.pitchAngles[1];
          const focus = this.game.getSelectedUnits()[0] || this.game.units.find(u => u.owner === 1 && u.isHero && u.hp > 0);
          if (focus) this.game.centerCameraOn(focus.x, focus.y, this.renderer.width, this.renderer.height);
          this.pushAlert('🔍 ซูมใกล้ชิดสมจริง! ชมทหาร ม้าศึก และช้างศึก 3D', 'gold');
        }
        this.sound.play('ui_click');
      };
    }
    if ($('btnCamPitch')) {
      $('btnCamPitch').onclick = () => {
        const label = this.renderer.cyclePitch();
        this.sound.play('ui_click');
        this.pushAlert(`🎥 มุมกล้อง 3D: ${label}`, 'info');
      };
    }
    if ($('btnCamRotate')) {
      $('btnCamRotate').onclick = () => {
        this.renderer.rotateCamera(Math.PI / 4);
        this.sound.play('ui_click');
      };
    }
    if ($('btnCommanderAvatar')) {
      $('btnCommanderAvatar').onclick = () => $('btnJumpHero')?.click();
    }
    $('btnMute').onclick = () => {
      this.sound.unlock();
      this.sound.muted = !this.sound.muted;
      $('btnMute').textContent = this.sound.muted ? '🔇' : '🔊';
    };
    $('btnSpeed').onclick = () => {
      const next = this.game.speedMult === 1 ? 1.5 : (this.game.speedMult === 1.5 ? 2 : 1);
      this.game.speedMult = next;
      $('btnSpeed').textContent = `${next}×`;
      this.sound.play('ui_click');
    };
    $('btnTechTree').onclick = () => { this.sound.play('ui_click'); this.openTechModal(); };
    $('btnPauseMenu').onclick = () => {
      this.sound.play('ui_click');
      this.game.paused = true;
      this.openModal('pauseModal');
    };

    // Defense Skip Prep button
    $('btnSkipPrep').onclick = () => {
      this.game.skipPrepPhase();
      this.syncHud();
    };

    // Quick Tactical Left Dock (Mobile & Desktop)
    $('btnToggleBox').onclick = () => {
      this.cancelActiveMode();
      this.uiState.boxSelectMode = !this.uiState.boxSelectMode;
      this.renderContextBar();
      this.sound.play('ui_click');
      if (this.uiState.boxSelectMode) this.pushAlert('▢ ลากนิ้วบนแผนที่เพื่อครอบเลือกกองทัพ', 'info');
    };
    $('btnSelectArmy').onclick = () => {
      this.cancelActiveMode();
      this.game.selectedBuildingId = null;
      this.game.selectedUnitIds.clear();
      for (const u of this.game.units) {
        if (u.owner === 1 && u.hp > 0 && !u.isHarvester) this.game.selectedUnitIds.add(u.id);
      }
      this.sound.play('ui_click');
      this.renderContextBar();
      this.pushAlert(`⚔ เลือกกองทัพรบทั้งหมด (${this.game.selectedUnitIds.size} หน่วย)`, 'info');
    };
    $('btnJumpHQ').onclick = () => {
      const hq = this.game.buildings.find(b => b.owner === 1 && b.type === 'hq');
      if (hq) {
        this.game.centerCameraOn(hq.x, hq.y, this.renderer.width, this.renderer.height);
        this.game.selectedUnitIds.clear();
        this.game.selectedBuildingId = hq.id;
        this.renderContextBar();
      }
    };
    $('btnJumpHero').onclick = () => {
      const hero = this.game.units.find(u => u.owner === 1 && u.isHero && u.hp > 0);
      if (hero) {
        this.game.centerCameraOn(hero.x, hero.y, this.renderer.width, this.renderer.height);
        this.game.selectedBuildingId = null;
        this.game.selectedUnitIds.clear();
        this.game.selectedUnitIds.add(hero.id);
        this.renderContextBar();
      } else {
        this.pushAlert('ยังไม่ได้สร้างรถบัญชาการแม่ทัพ (สร้างได้ที่โรงรถถังหลังมีเรดาร์)', 'warn');
      }
    };
    $('btnQuickFortify').onclick = () => {
      this.game.deployQuickFortress(1);
      this.syncHud();
    };
    $('btnToolRepair').onclick = () => {
      const next = this.uiState.toolMode === 'repair' ? null : 'repair';
      this.cancelActiveMode();
      this.uiState.toolMode = next;
      this.renderContextBar();
      if (next) this.pushAlert('🔧 แตะสิ่งก่อสร้างที่เสียหายเพื่อสั่งซ่อมแซม', 'info');
    };
    $('btnToolSell').onclick = () => {
      const next = this.uiState.toolMode === 'sell' ? null : 'sell';
      this.cancelActiveMode();
      this.uiState.toolMode = next;
      this.renderContextBar();
      if (next) this.pushAlert('💰 แตะสิ่งก่อสร้างเพื่อรื้อถอนคืนเงิน 60%', 'warn');
    };

    // Drawer toggle & tabs
    $('btnToggleDrawer').onclick = () => {
      this.uiState.drawerOpen = !this.uiState.drawerOpen;
      $('buildDrawer').classList.toggle('collapsed', !this.uiState.drawerOpen);
      $('btnToggleDrawer').textContent = this.uiState.drawerOpen ? '▼ ซ่อนแผง' : '▲ สร้าง/ทัพ';
    };
    document.querySelectorAll('.drawer-tab').forEach(tab => {
      tab.onclick = () => {
        this.uiState.activeTab = tab.dataset.tab;
        this.uiState.drawerOpen = true;
        $('buildDrawer').classList.remove('collapsed');
        $('btnToggleDrawer').textContent = '▼ ซ่อนแผง';
        document.querySelectorAll('.drawer-tab').forEach(t => t.classList.toggle('active', t === tab));
        this.renderDrawerItems();
        this.sound.play('ui_click');
      };
    });

    // Mobile Placement Confirm/Cancel Floating Bar
    $('btnConfirmPlace').onclick = () => {
      if (this.uiState.placingBuilding && this.uiState.ghostTile) {
        const ok = this.game.placeBuilding(1, this.uiState.placingBuilding, this.uiState.ghostTile.tx, this.uiState.ghostTile.ty);
        if (ok) {
          this.syncHud();
          // Keep turret/wall selected for rapid fortification, cancel base buildings
          const def = BUILDINGS[this.uiState.placingBuilding];
          if (def.category === 'base') this.cancelActiveMode();
        }
      }
    };
    $('btnCancelPlace').onclick = () => this.cancelActiveMode();

    // Superweapon Launch Banner Button
    $('btnFireSuperweapon').onclick = () => {
      const p = this.game.players[1];
      if (!p || !p.superweaponReady) return;
      const sw = FACTIONS[p.faction].superweapon;
      this.cancelActiveMode();
      this.uiState.targetingPower = { kind: 'superweapon', name: sw.name, radius: sw.radius };
      this.renderContextBar();
      this.pushAlert(`☢ แตะจุดเป้าหมายบนแผนที่เพื่อยิง ${sw.name}!`, 'gold');
    };

    // Pause Modal buttons
    $('btnResumeGame').onclick = () => { this.closeAllModals(); this.game.paused = false; };
    $('btnSaveGameModal').onclick = () => { this.closeAllModals(); this.openSavesModal(true); };
    $('btnGuideInGame').onclick = () => { this.closeAllModals(); this.openModal('guideModal'); };
    $('btnQuitToTitle').onclick = () => {
      this.closeAllModals();
      this.game.running = false;
      this.sound.stopWarDrums();
      this.showScreen('titleScreen');
      this._renderMenus();
    };

    // Close modals
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.onclick = () => {
        this.closeAllModals();
        if (this.game.running && !this.game.winner) this.game.paused = false;
      };
    });

    // Game Over Modal buttons
    $('btnVictoryRematch').onclick = () => {
      this.closeAllModals();
      this.startBattle({ ...this.game.options });
    };
    $('btnVictoryNext').onclick = () => {
      this.closeAllModals();
      const nextId = (this.game.options.missionId || 0) + 1;
      const m = CAMPAIGN_MISSIONS.find(x => x.id === nextId);
      if (m) this.startMission(m);
      else this.showScreen('titleScreen');
    };
    $('btnVictoryTitle').onclick = () => {
      this.closeAllModals();
      this.game.running = false;
      this.sound.stopWarDrums();
      this.showScreen('titleScreen');
      this._renderMenus();
    };
  }

  showScreen(screenId) {
    ['titleScreen', 'campaignScreen', 'skirmishScreen', 'fortressScreen', 'hudOverlay'].forEach(id => {
      $(id).classList.toggle('hidden', id !== screenId);
    });
  }

  openModal(modalId) {
    $(modalId).classList.remove('hidden');
  }

  closeAllModals() {
    ['techModal', 'pauseModal', 'savesModal', 'guideModal', 'gameOverModal'].forEach(id => $(id).classList.add('hidden'));
  }

  _renderMenus() {
    // Title Career Banner
    const st = this.profile.stats || {};
    $('careerSummary').innerHTML = `
      <span>🏆 ชัยชนะ <b>${st.wins || 0}</b></span>
      <span>⚔ ทำลายทัพ <b>${st.unitsDestroyed || 0}</b></span>
      <span>🏰 ป้องกันสูงสุด <b>ระลอก ${this.profile.bestDefenseWave || 0}</b></span>
      <span>📜 ด่านเนื้อเรื่อง <b>${(this.profile.completedMissions || []).length}/${CAMPAIGN_MISSIONS.length}</b></span>
    `;

    // Campaign Missions List
    const cList = $('campaignList');
    cList.innerHTML = '';
    for (const m of CAMPAIGN_MISSIONS) {
      const done = (this.profile.completedMissions || []).includes(m.id);
      const pf = FACTIONS[m.playerFaction];
      const ef = FACTIONS[m.enemyFaction];
      const card = document.createElement('div');
      card.className = `mission-card ${done ? 'completed' : ''}`;
      card.innerHTML = `
        <div class="mission-head">
          <span class="mission-code">${m.code}</span>
          <span class="mission-badge">${done ? '★ พิชิตแล้ว' : (m.mode === 'defense' ? 'โหมดป้องกัน' : 'ยุทธการหลัก')}</span>
        </div>
        <h3>${m.title}</h3>
        <p class="mission-sub">${m.subtitle}</p>
        <div class="mission-meta">
          <span style="color:${pf.accent}">${pf.emblem} ${pf.name}</span>
          <span>VS</span>
          <span style="color:${ef.accent}">${ef.emblem} ${ef.name}</span>
          <span>• ${MAPS[m.mapId].name}</span>
        </div>
        <p class="mission-brief">${m.briefing}</p>
        <button class="btn-brass btn-sm">▶ เริ่มยุทธการ ${m.code}</button>
      `;
      card.querySelector('button').onclick = () => {
        this.sound.unlock();
        this.sound.play('skill');
        this.startMission(m);
      };
      cList.appendChild(card);
    }

    // Skirmish & Fortress Faction/Map pickers
    this._renderFactionPicker('skirmishPlayerFactions', this.skirmishCfg.playerFaction, (fid) => { this.skirmishCfg.playerFaction = fid; this._renderMenus(); });
    this._renderFactionPicker('skirmishEnemyFactions', this.skirmishCfg.enemyFaction, (fid) => { this.skirmishCfg.enemyFaction = fid; this._renderMenus(); });
    this._renderMapPicker('skirmishMapPicker', this.skirmishCfg.mapId, (mid) => { this.skirmishCfg.mapId = mid; this._renderMenus(); });

    this._renderFactionPicker('fortressPlayerFactions', this.fortressCfg.playerFaction, (fid) => { this.fortressCfg.playerFaction = fid; this._renderMenus(); });
    this._renderMapPicker('fortressMapPicker', this.fortressCfg.mapId, (mid) => { this.fortressCfg.mapId = mid; this._renderMenus(); });

    // Skirmish Option Buttons
    document.querySelectorAll('[data-diff]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.diff === this.skirmishCfg.difficulty);
      btn.onclick = () => { this.skirmishCfg.difficulty = btn.dataset.diff; this._renderMenus(); this.sound.play('ui_click'); };
    });
    document.querySelectorAll('[data-credits]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.credits) === this.skirmishCfg.startCredits);
      btn.onclick = () => { this.skirmishCfg.startCredits = Number(btn.dataset.credits); this._renderMenus(); this.sound.play('ui_click'); };
    });
    document.querySelectorAll('[data-waves]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.waves) === this.fortressCfg.totalWaves);
      btn.onclick = () => { this.fortressCfg.totalWaves = Number(btn.dataset.waves); this._renderMenus(); this.sound.play('ui_click'); };
    });

    $('chkFog').checked = this.skirmishCfg.fogOfWar;
    $('chkFog').onchange = (e) => { this.skirmishCfg.fogOfWar = e.target.checked; };
    $('chkSuper').checked = this.skirmishCfg.superweapons;
    $('chkSuper').onchange = (e) => { this.skirmishCfg.superweapons = e.target.checked; };
  }

  _renderFactionPicker(elId, activeId, onPick) {
    const wrap = $(elId);
    wrap.innerHTML = '';
    for (const f of Object.values(FACTIONS)) {
      const btn = document.createElement('button');
      btn.className = `faction-pick ${f.id === activeId ? 'active' : ''}`;
      btn.style.setProperty('--fc', f.color);
      btn.innerHTML = `
        <div class="fp-header">
          <img class="fp-portrait" src="${PORTRAITS[f.id] || PORTRAITS.jade}" alt="${f.hero.name}">
          <div>
            <div class="fp-top"><span class="fp-emblem">${f.emblem}</span><b>${f.name}</b></div>
            <div class="fp-hero-name">👑 ${f.hero.name} • ${f.civLabel || f.hero.title}</div>
          </div>
        </div>
        <div class="fp-motto">${f.motto}</div>
        <ul class="fp-traits">${f.traits.map(t => `<li>${t}</li>`).join('')}</ul>
      `;
      btn.onclick = () => { this.sound.play('ui_click'); onPick(f.id); };
      wrap.appendChild(btn);
    }
  }

  _renderMapPicker(elId, activeId, onPick) {
    const wrap = $(elId);
    wrap.innerHTML = '';
    for (const m of Object.values(MAPS)) {
      const btn = document.createElement('button');
      btn.className = `map-pick ${m.id === activeId ? 'active' : ''}`;
      btn.innerHTML = `<b>${m.name}</b><small>${m.desc}</small>`;
      btn.onclick = () => { this.sound.play('ui_click'); onPick(m.id); };
      wrap.appendChild(btn);
    }
  }

  startMission(m) {
    this.startBattle({
      mode: m.mode || 'campaign',
      missionId: m.id,
      mapId: m.mapId,
      playerFaction: m.playerFaction,
      enemyFaction: m.enemyFaction,
      difficulty: m.difficulty,
      startCredits: m.startCredits,
      enemyStartCredits: m.enemyStartCredits || 1800,
      fogOfWar: m.fogOfWar,
      superweapons: m.superweapons,
      totalWaves: m.totalWaves || 8,
      prepSeconds: m.prepSeconds || 45
    });
    this.pushAlert(`📜 ${m.code}: ${m.title} — ${m.tips[0]}`, 'gold');
  }

  startBattle(opts) {
    this.closeAllModals();
    this.cancelActiveMode();
    this.showScreen('hudOverlay');
    this.renderer.resetCameraAngle();
    this.game.startMatch(opts);
    // Sync Commander Warlord portraits on top-left badge & right roster!
    const portraitSrc = PORTRAITS[opts.playerFaction] || PORTRAITS.jade;
    if ($('hudCommanderImg')) $('hudCommanderImg').src = portraitSrc;
    if ($('rosterHeroImg')) $('rosterHeroImg').src = portraitSrc;
    // Start at heroic medium-close distance so sculpted soldiers, horses & palace details shine immediately!
    this.game.camera.zoom = window.innerWidth < 768 ? 0.86 : 1.18;
    const hq = this.game.buildings.find(b => b.owner === 1 && b.type === 'hq');
    const hero = this.game.units.find(u => u.owner === 1 && u.isHero);
    const fx = hero && hq ? (hq.x * 0.55 + hero.x * 0.45) : (hq?.x || 300);
    const fy = hero && hq ? (hq.y * 0.55 + hero.y * 0.45) : (hq?.y || 300);
    this.game.centerCameraOn(fx, fy, this.renderer.width, this.renderer.height);
    this.renderDrawerItems();
    this.renderContextBar();
    this.syncHud();
  }

  cancelActiveMode() {
    this.uiState.placingBuilding = null;
    this.uiState.ghostTile = null;
    this.uiState.wallLineTiles = null;
    this.uiState.targetingPower = null;
    this.uiState.boxSelectMode = false;
    this.uiState.attackMoveMode = false;
    this.uiState.rallyMode = false;
    this.uiState.toolMode = null;
    $('placeConfirmBar').classList.add('hidden');
    this.renderContextBar();
  }

  selectBuildingToPlace(bType) {
    const def = BUILDINGS[bType];
    if (!def) return;
    if (!this.game.hasPrerequisites(1, def.req)) {
      const reqNames = def.req.map(r => BUILDINGS[r]?.name || r).join(' + ');
      this.pushAlert(`🔒 ต้องสร้าง ${reqNames} ก่อน!`, 'warn');
      return;
    }
    this.cancelActiveMode();
    this.uiState.placingBuilding = bType;
    // Place default ghost near center of current viewport for instant mobile confirmation!
    const center = this.renderer.screenToWorld(this.renderer.width * 0.5, this.renderer.height * 0.45, this.game.camera);
    this.uiState.ghostTile = {
      tx: Math.floor(center.x / TILE_SIZE - def.w * 0.5),
      ty: Math.floor(center.y / TILE_SIZE - def.h * 0.5)
    };
    $('placeLabel').textContent = def.draggableLine
      ? `🧱 ลากนิ้วบนแผนที่เพื่อสร้าง ${def.name} ($${def.cost}/ช่อง)`
      : `🏗 วางตำแหน่ง ${def.name} ($${def.cost}) แล้วแตะยืนยัน`;
    $('btnConfirmPlace').classList.toggle('hidden', !!def.draggableLine);
    $('placeConfirmBar').classList.remove('hidden');
    this.sound.play('ui_click');
  }

  renderDrawerItems() {
    const grid = $('drawerGrid');
    const p = this.game.players[1];
    if (!p) return;
    grid.innerHTML = '';

    const tab = this.uiState.activeTab;

    if (tab === 'base' || tab === 'defense') {
      const list = Object.values(BUILDINGS).filter(b =>
        b.category === tab && (!b.factionOnly || b.factionOnly === p.faction)
      );
      for (const b of list) {
        const unlocked = this.game.hasPrerequisites(1, b.req);
        const canAfford = p.credits >= b.cost;
        const card = document.createElement('button');
        const iconUrl = getBuildingIconUrl(b.id, p.faction);
        card.className = `cmd-card ${!unlocked ? 'locked' : ''} ${this.uiState.placingBuilding === b.id ? 'active' : ''}`;
        card.innerHTML = `
          <div class="cc-art"><img class="cc-thumb" src="${iconUrl}" alt="${b.short}" loading="lazy"></div>
          <div class="cc-name">${b.short}</div>
          <div class="cc-cost ${canAfford ? '' : 'poor'}">$${b.cost}</div>
          ${b.power ? `<div class="cc-pwr ${b.power > 0 ? 'pos' : 'neg'}">${b.power > 0 ? '+' : ''}${b.power}⚡</div>` : ''}
        `;
        card.title = `${b.name}: ${b.desc}`;
        card.onclick = () => this.selectBuildingToPlace(b.id);
        grid.appendChild(card);
      }
    } else if (tab === 'units') {
      const list = Object.values(UNITS).filter(u => !u.factionOnly || u.factionOnly === p.faction);
      for (const u of list) {
        const unlocked = this.game.hasPrerequisites(1, u.req);
        const cost = Math.round(u.cost * FACTIONS[p.faction].bonuses.costMult);
        const canAfford = p.credits >= cost;
        // Count queued
        const queued = this.game.buildings
          .filter(b => b.owner === 1)
          .reduce((s, b) => s + b.queue.filter(q => q === u.id).length, 0);
        const card = document.createElement('button');
        const iconUrl = getUnitIconUrl(u.id, p.faction, !!u.isHero);
        card.className = `cmd-card ${!unlocked ? 'locked' : ''}`;
        card.innerHTML = `
          <div class="cc-art"><img class="cc-thumb" src="${iconUrl}" alt="${u.short}" loading="lazy"></div>
          <div class="cc-name">${u.short}</div>
          <div class="cc-cost ${canAfford ? '' : 'poor'}">$${cost}</div>
          ${queued > 0 ? `<div class="cc-queue">${queued}</div>` : ''}
        `;
        card.title = `${u.name}: ${u.desc}`;
        card.onclick = () => {
          this.game.queueUnitAuto(1, u.id);
          this.renderDrawerItems();
        };
        grid.appendChild(card);
      }
    } else if (tab === 'powers') {
      for (const pw of TACTICAL_POWERS) {
        const unlocked = this.game.hasPrerequisites(1, [pw.reqBuilding]);
        const cd = Math.ceil(p.powerCooldowns[pw.id] || 0);
        const card = document.createElement('button');
        card.className = `cmd-card ${(!unlocked || cd > 0) ? 'locked' : ''}`;
        card.innerHTML = `
          <div class="cc-icon">${pw.icon}</div>
          <div class="cc-name">${pw.name}</div>
          <div class="cc-cost">${cd > 0 ? `${cd}วิ` : (pw.cost > 0 ? `$${pw.cost}` : 'ฟรี')}</div>
        `;
        card.title = pw.desc;
        card.onclick = () => {
          if (!unlocked) { this.pushAlert(`ต้องสร้าง ${BUILDINGS[pw.reqBuilding]?.name} ก่อน!`, 'warn'); return; }
          if (cd > 0) return;
          this.cancelActiveMode();
          this.uiState.targetingPower = { kind: 'tactical', id: pw.id, name: pw.name, radius: pw.radius };
          this.pushAlert(`${pw.icon} แตะบนแผนที่เพื่อใช้ "${pw.name}"`, 'gold');
          this.renderContextBar();
        };
        grid.appendChild(card);
      }
    }
  }

  renderContextBar() {
    const bar = $('contextBar');
    $('btnToggleBox').classList.toggle('active', this.uiState.boxSelectMode);
    $('btnToolRepair').classList.toggle('active', this.uiState.toolMode === 'repair');
    $('btnToolSell').classList.toggle('active', this.uiState.toolMode === 'sell');

    const selUnits = this.game.getSelectedUnits();
    const selBldg = this.game.getSelectedBuilding();

    if (this.uiState.targetingPower) {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <div class="ctx-title">🎯 เลือกจุดเป้าหมาย: <b>${this.uiState.targetingPower.name}</b></div>
        <button class="btn-danger btn-xs" id="ctxCancelTarget">✕ ยกเลิก</button>
      `;
      $('ctxCancelTarget').onclick = () => this.cancelActiveMode();
      return;
    }

    if (selUnits.length > 0) {
      bar.classList.remove('hidden');
      const hero = selUnits.find(u => u.isHero);
      const p = this.game.players[1];
      const heroSkills = hero ? FACTIONS[p.faction].hero.skills : [];

      bar.innerHTML = `
        <div class="ctx-group">
          <span class="ctx-badge">⚔ ${selUnits.length} หน่วย</span>
          <button class="ctx-btn ${this.uiState.attackMoveMode ? 'active' : ''}" id="ctxAMove">⚔ บุกตี</button>
          <button class="ctx-btn" id="ctxStop">⏹ หยุด</button>
        </div>
        <div class="ctx-group">
          ${FORMATIONS.map(f => `
            <button class="ctx-btn ${this.game.activeFormation === f.id ? 'active' : ''}" data-form="${f.id}" title="${f.desc}">${f.icon} ${f.short}</button>
          `).join('')}
        </div>
        ${hero ? `
          <div class="ctx-group">
            ${heroSkills.map((sk, idx) => {
              const cd = Math.ceil(hero.skillCooldowns[idx] || 0);
              return `<button class="ctx-btn hero-sk ${cd > 0 ? 'disabled' : ''}" data-hsk="${idx}" title="${sk.desc}">${sk.icon} ${sk.name}${cd > 0 ? ` (${cd}วิ)` : ''}</button>`;
            }).join('')}
          </div>
        ` : ''}
      `;
      $('ctxAMove').onclick = () => { this.uiState.attackMoveMode = !this.uiState.attackMoveMode; this.renderContextBar(); };
      $('ctxStop').onclick = () => { for (const u of selUnits) { u.path = []; u.targetId = null; u.attackMoveTarget = null; } };
      bar.querySelectorAll('[data-form]').forEach(btn => {
        btn.onclick = () => { this.game.setFormation(btn.dataset.form); this.renderContextBar(); };
      });
      bar.querySelectorAll('[data-hsk]').forEach(btn => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.hsk);
          if ((hero.skillCooldowns[idx] || 0) > 0) return;
          const sk = heroSkills[idx];
          if (sk.id === 'aegis_shield' || sk.id === 'iron_curtain' || sk.id === 'eight_trigrams' || sk.id === 'golden_blessing' || sk.id === 'bushido_aura' || sk.id === 'desert_ambush') {
            this.game.triggerHeroSkill(hero, idx, hero.x, hero.y);
            this.renderContextBar();
          } else {
            this.uiState.targetingPower = { kind: 'hero', skillIdx: idx, name: sk.name, radius: 155 };
            this.pushAlert(`${sk.icon} แตะพื้นที่เป้าหมายเพื่อใช้ "${sk.name}"!`, 'gold');
            this.renderContextBar();
          }
        };
      });
      return;
    }

    if (selBldg && selBldg.owner === 1) {
      bar.classList.remove('hidden');
      const def = BUILDINGS[selBldg.type];
      const p = this.game.players[1];
      const bThumb = getBuildingIconUrl(selBldg.type, p?.faction || 'siam');
      const canUpg = (def.isTurret || def.canUpgradeTier) && selBldg.level < 3 && selBldg.buildProgress >= 1;
      const upgCost = Math.round((def.cost * 0.65) * selBldg.level);
      bar.innerHTML = `
        <div class="ctx-group">
          <img class="ctx-thumb" src="${bThumb}" alt="${selBldg.name}">
          <span class="ctx-badge">${selBldg.name} ${selBldg.level > 1 ? '★'.repeat(selBldg.level) : ''}</span>
          <span class="ctx-hp">HP ${Math.ceil(selBldg.hp)}/${selBldg.maxHp}</span>
        </div>
        <div class="ctx-group">
          ${canUpg ? `<button class="ctx-btn gold" id="ctxUpg">⬆ อัปเกรด Lv.${selBldg.level + 1} ($${upgCost})</button>` : ''}
          ${def.produces ? `<button class="ctx-btn ${this.uiState.rallyMode ? 'active' : ''}" id="ctxRally">🚩 จุดรวมพล</button>` : ''}
          ${selBldg.hp < selBldg.maxHp ? `<button class="ctx-btn ${selBldg.repairing ? 'active' : ''}" id="ctxRepair">🔧 ${selBldg.repairing ? 'กำลังซ่อม' : 'ซ่อมแซม'}</button>` : ''}
          ${selBldg.type !== 'hq' ? `<button class="ctx-btn danger" id="ctxSell">💰 รื้อถอน</button>` : ''}
        </div>
      `;
      if ($('ctxUpg')) $('ctxUpg').onclick = () => { this.game.upgradeBuilding(selBldg); this.renderContextBar(); };
      if ($('ctxRally')) $('ctxRally').onclick = () => { this.uiState.rallyMode = true; this.pushAlert('🚩 แตะจุดบนแผนที่เพื่อตั้งจุดรวมพล', 'info'); this.renderContextBar(); };
      if ($('ctxRepair')) $('ctxRepair').onclick = () => { selBldg.repairing = !selBldg.repairing; this.renderContextBar(); };
      if ($('ctxSell')) $('ctxSell').onclick = () => { this.game.sellBuilding(selBldg); this.renderContextBar(); };
      return;
    }

    bar.classList.add('hidden');
  }

  syncHud() {
    if (!this.game.running) return;
    const p = this.game.players[1];
    if (!p) return;

    $('hudCredits').textContent = `$${Math.floor(p.credits).toLocaleString()}`;
    const pwrEl = $('hudPower');
    pwrEl.textContent = `⚡ ${p.powerProduced - p.powerConsumed >= 0 ? '+' : ''}${p.powerProduced - p.powerConsumed} (${p.powerProduced}/${p.powerConsumed})`;
    pwrEl.classList.toggle('low', p.lowPower);

    const myUnits = this.game.units.filter(u => u.owner === 1 && u.hp > 0).length;
    $('hudArmy').textContent = `⚔ ${myUnits}`;
    $('hudTier').textContent = `T${this.game.getTechTier(1)}`;

    // Wind arrow (Three Kingdoms Fire Tactics!)
    const deg = Math.round((this.game.terrain.windAngle * 180) / Math.PI);
    $('windArrow').style.transform = `rotate(${deg}deg)`;

    // Clock
    const mins = Math.floor(this.game.time / 60);
    const secs = Math.floor(this.game.time % 60);
    $('hudClock').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    // Defense Wave Banner
    const waveBar = $('defenseWaveBar');
    if (this.game.options.mode === 'defense') {
      waveBar.classList.remove('hidden');
      const ds = this.game.defenseState;
      const enemiesLeft = this.game.units.filter(u => u.owner === 2 && u.hp > 0).length;
      if (ds.inWave) {
        $('waveText').textContent = `🚨 ระลอกที่ ${ds.wave}/${ds.totalWaves} • ศัตรูเหลือ ${enemiesLeft} หน่วย`;
        $('btnSkipPrep').classList.add('hidden');
      } else {
        $('waveText').textContent = `🏰 เตรียมฐานรับระลอก ${ds.wave + 1}/${ds.totalWaves} ใน ${Math.ceil(ds.prepTimer)} วินาที`;
        $('btnSkipPrep').classList.remove('hidden');
      }
    } else {
      waveBar.classList.add('hidden');
    }

    // Superweapon Ready Banner
    const swBtn = $('btnFireSuperweapon');
    const hasSW = this.game.buildings.some(b => b.owner === 1 && b.isSuperweapon && b.hp > 0 && b.buildProgress >= 1);
    if (hasSW && this.game.options.superweapons) {
      swBtn.classList.remove('hidden');
      const sw = FACTIONS[p.faction].superweapon;
      if (p.superweaponReady) {
        swBtn.classList.add('ready');
        swBtn.textContent = `☢ ยิง ${sw.name}!`;
      } else {
        swBtn.classList.remove('ready');
        swBtn.textContent = `☢ ${Math.ceil(p.superweaponTimer)}วิ`;
      }
    } else {
      swBtn.classList.add('hidden');
    }

    // Refresh drawer affordability & queues smoothly
    this.renderDrawerItems();
    if (this.game.selectedUnitIds.size > 0 || this.game.selectedBuildingId) {
      this.renderContextBar();
    }
  }

  openTechModal() {
    this.game.paused = true;
    const list = $('techUpgradeList');
    const p = this.game.players[1];
    const curTier = this.game.getTechTier(1);
    list.innerHTML = '';

    for (const upg of TECH_UPGRADES) {
      const lvl = p.techLevels[upg.id] || 0;
      const maxed = lvl >= upg.maxLevel;
      const cost = Math.round(upg.cost * (1 + lvl * 0.45));
      const tierOk = curTier >= upg.reqTier;

      const row = document.createElement('div');
      row.className = 'tech-row';
      row.innerHTML = `
        <div class="tr-icon">${upg.icon}</div>
        <div class="tr-info">
          <b>${upg.name} <span class="tr-lvl">Lv.${lvl}/${upg.maxLevel}</span></b>
          <p>${upg.desc}</p>
        </div>
        <button class="btn-brass btn-xs" ${(maxed || !tierOk || p.credits < cost) ? 'disabled' : ''}>
          ${maxed ? 'เต็มแล้ว' : (!tierOk ? `ต้องการ T${upg.reqTier}` : `วิจัย $${cost}`)}
        </button>
      `;
      row.querySelector('button').onclick = () => {
        if (this.game.buyTechUpgrade(1, upg.id)) {
          this.openTechModal();
          this.syncHud();
        }
      };
      list.appendChild(row);
    }
    this.openModal('techModal');
  }

  async openSavesModal(allowSave) {
    this.openModal('savesModal');
    const list = $('savesList');
    list.innerHTML = '<div class="muted">กำลังเชื่อมต่อคลังบันทึกบนเซิร์ฟเวอร์...</div>';
    let saves = {};
    try {
      const res = await fetch('api/saves');
      const data = await res.json();
      if (data.ok) saves = data.saves || {};
    } catch { /* ignore */ }

    list.innerHTML = '';
    for (const slot of ['1', '2', '3']) {
      const info = saves[slot];
      const row = document.createElement('div');
      row.className = 'save-row';
      const sum = info?.summary;
      row.innerHTML = `
        <div class="sr-info">
          <b>ช่องบันทึก #${slot}</b>
          <small>${sum ? `${sum.faction} • ${sum.map} • เงิน $${sum.credits} • ${new Date(info.savedAt).toLocaleString('th-TH')}` : 'ว่างเปล่า'}</small>
        </div>
        <div class="sr-actions">
          ${allowSave ? `<button class="btn-brass btn-xs" data-save="${slot}">💾 บันทึก</button>` : ''}
          ${info ? `<button class="btn-steel btn-xs" data-load="${slot}">▶ โหลด</button>` : ''}
        </div>
      `;
      if (row.querySelector('[data-save]')) {
        row.querySelector('[data-save]').onclick = async () => {
          const p = this.game.players[1];
          const payload = {
            summary: {
              faction: FACTIONS[p.faction].name,
              map: MAPS[this.game.options.mapId].name,
              credits: Math.floor(p.credits),
              time: Math.floor(this.game.time)
            },
            state: this.game.exportState()
          };
          await fetch(`api/saves/${slot}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          this.sound.play('coin');
          this.pushAlert(`💾 บันทึกสมรภูมิลงช่อง #${slot} เรียบร้อย!`, 'gold');
          this.openSavesModal(allowSave);
        };
      }
      if (row.querySelector('[data-load]')) {
        row.querySelector('[data-load]').onclick = async () => {
          const res = await fetch(`api/saves/${slot}`);
          const data = await res.json();
          if (data.ok && data.state) {
            this.closeAllModals();
            this.showScreen('hudOverlay');
            this.game.importState(data.state);
            this.renderDrawerItems();
            this.renderContextBar();
            this.syncHud();
          }
        };
      }
      list.appendChild(row);
    }
  }

  pushAlert(text, tone = 'info', wx = null, wy = null) {
    const feed = $('alertFeed');
    const item = document.createElement('div');
    item.className = `alert-item ${tone}`;
    item.textContent = text;
    if (wx !== null && wy !== null) {
      item.style.cursor = 'pointer';
      item.onclick = () => this.game.centerCameraOn(wx, wy, this.renderer.width, this.renderer.height);
    }
    feed.prepend(item);
    while (feed.children.length > 3) feed.lastChild.remove();
    setTimeout(() => { item.classList.add('fade'); setTimeout(() => item.remove(), 400); }, 4500);
  }

  handleGameOver(winner, stats) {
    this.sound.stopWarDrums();
    const isWin = winner === 1;
    $('goTitle').textContent = isWin ? '🏆 ชัยชนะแห่งจอมทัพ!' : '💀 ฐานบัญชาการถูกทำลาย';
    $('goTitle').className = isWin ? 'go-win' : 'go-loss';
    $('goSubtitle').textContent = isWin
      ? 'ศัตรูถูกพิชิตโดยสมบูรณ์ แผ่นดินตกอยู่ภายใต้บัญชาการของนายท่าน!'
      : 'กองทัพข้าศึกเจาะแนวป้องกันสำเร็จ ปรับแผนผังฐานที่มั่นแล้วกลับมาล้างแค้น!';

    const mins = Math.floor(this.game.time / 60);
    const secs = Math.floor(this.game.time % 60);
    $('goStats').innerHTML = `
      <div><span>ระยะเวลาศึก</span><b>${mins} นาที ${secs} วินาที</b></div>
      <div><span>ทำลายทัพศัตรู</span><b>${stats.enemiesDestroyed} หน่วย</b></div>
      <div><span>ทำลายสิ่งก่อสร้าง</span><b>${stats.buildingsDestroyed} แห่ง</b></div>
      <div><span>ก่อสร้างฐานทัพ</span><b>${stats.buildingsBuilt} แห่ง</b></div>
      <div><span>รายได้สงครามรวม</span><b>$${Math.floor(stats.creditsEarned).toLocaleString()}</b></div>
      <div><span>อาวุธมหาประลัย</span><b>${stats.superweaponsFired} ครั้ง</b></div>
    `;

    const hasNext = isWin && this.game.options.missionId && this.game.options.missionId < CAMPAIGN_MISSIONS.length;
    $('btnVictoryNext').classList.toggle('hidden', !hasNext);
    this.openModal('gameOverModal');

    // Update Cloud Career Profile
    const nextCompleted = [...(this.profile.completedMissions || [])];
    if (isWin && this.game.options.missionId && !nextCompleted.includes(this.game.options.missionId)) {
      nextCompleted.push(this.game.options.missionId);
    }
    this._saveProfile({
      unlockedMissions: Math.max(this.profile.unlockedMissions || 1, isWin && this.game.options.missionId ? this.game.options.missionId + 1 : 1),
      completedMissions: nextCompleted,
      bestDefenseWave: Math.max(this.profile.bestDefenseWave || 0, this.game.options.mode === 'defense' ? this.game.defenseState.wave : 0),
      stats: {
        wins: (this.profile.stats?.wins || 0) + (isWin ? 1 : 0),
        losses: (this.profile.stats?.losses || 0) + (isWin ? 0 : 1),
        unitsDestroyed: (this.profile.stats?.unitsDestroyed || 0) + stats.enemiesDestroyed,
        buildingsDestroyed: (this.profile.stats?.buildingsDestroyed || 0) + stats.buildingsDestroyed,
        superweaponsFired: (this.profile.stats?.superweaponsFired || 0) + stats.superweaponsFired
      }
    });
  }

  _loop() {
    const now = performance.now();
    const dt = (now - this._lastFrame) / 1000;
    this._lastFrame = now;

    if (this.game.running) {
      this.input.updateKeyboardPan(dt);
      this.game.update(dt);
      this.renderer.render(this.game, this.uiState);
    } else if (this.renderer.renderShowcase) {
      this.renderer.renderShowcase(dt);
    }
    requestAnimationFrame(() => this._loop());
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__IRON_DOMINION__ = new GameApp();
});
