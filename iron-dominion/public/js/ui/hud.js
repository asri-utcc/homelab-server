// Adaptive Tactical HUD, Step-by-Step Setup Wizard, PC HD vs Mobile Lite Graphics Manager & Cloud Saves
import { BUILDINGS, UNITS, TILE_SIZE } from '../config/catalog.js';
import { FACTIONS, TECH_UPGRADES, TACTICAL_POWERS, FORMATIONS } from '../config/factions.js';
import { MAPS, CAMPAIGN_MISSIONS } from '../config/maps.js';
import { SoundEngine } from '../engine/audio.js';
import { RTSGame } from '../engine/game.js';
import { BattlefieldRenderer, detectDeviceGraphicsTier, GRAPHICS_TIERS } from '../engine/isoRenderer.js';
import { getBuildingIconUrl, getUnitIconUrl } from '../engine/spriteKeys.js';
import { InputController } from './input.js';

const PORTRAITS = {
  jade: 'assets/portrait-jade.jpg',
  siam: 'assets/portrait-siam.jpg',
  solar: 'assets/portrait-solar.jpg',
  crimson: 'assets/portrait-crimson.jpg',
  shogun: 'assets/portrait-shogun.jpg',
  sultan: 'assets/portrait-sultan.jpg'
};

const GFX_STORAGE_KEY = 'iron_dominion_gfx_mode_v1';

const PACE_LABELS = {
  chill: '🌿 ผ่อนคลาย (0.75×)',
  normal: '⚖️ ปกติ (1×)',
  fast: '🔥 เข้มข้น (1.25×)'
};

const DIFF_LABELS = {
  relaxed: '🌿 ผ่อนคลาย',
  easy: '😊 ง่าย',
  normal: '⚔️ ปกติ',
  hard: '🛡️ ยาก',
  commander: '👑 จอมทัพ'
};

const MODE_LABELS = {
  skirmish: '⚔️ รบอิสระ',
  campaign: '📜 เนื้อเรื่อง',
  defense: '🏰 ป้องกันป้อม'
};

const $ = (id) => document.getElementById(id);

class GameApp {
  constructor() {
    this.sound = new SoundEngine();

    let savedGfx = 'auto';
    try {
      const v = localStorage.getItem(GFX_STORAGE_KEY);
      if (['auto', 'pc', 'mobile'].includes(v)) savedGfx = v;
    } catch { /* ignore */ }

    this.graphicsMode = savedGfx;
    this.isMobileViewport = () => window.innerWidth <= 768;

    this.uiState = {
      placingBuilding: null,
      ghostTile: null,
      wallLineTiles: null,
      targetingPower: null,
      boxSelect: null,
      boxSelectMode: false,
      attackMoveMode: false,
      rallyMode: false,
      toolMode: null,
      pointerWorld: null,
      activeTab: 'base',
      drawerOpen: !this.isMobileViewport(),
      minimapOpen: !this.isMobileViewport()
    };

    this.profile = {
      commanderName: 'จอมทัพผู้พิชิต',
      unlockedMissions: 1,
      completedMissions: [],
      bestDefenseWave: 0,
      stats: { wins: 0, losses: 0, unitsDestroyed: 0, buildingsDestroyed: 0, superweaponsFired: 0 }
    };

    // Unified Setup Wizard State (defaults to fun, relaxed, non-rushed!)
    this.wiz = {
      step: 1,
      mode: 'skirmish',        // 'skirmish' | 'campaign' | 'defense'
      missionId: 1,
      playerFaction: 'siam',
      enemyFaction: 'shogun',
      mapId: 'twin_bridges',
      pace: 'chill',           // 'chill' | 'normal' | 'fast'
      peaceSeconds: 180,       // 3 min peaceful city building default!
      difficulty: 'relaxed',   // 'relaxed' | 'easy' | 'normal' | 'hard' | 'commander'
      startCredits: 3200,
      totalWaves: 8,
      prepSeconds: 75,
      fogOfWar: true,
      superweapons: true
    };

    this.game = new RTSGame(this.sound, {
      onNotify: (text, tone, wx, wy) => this.pushAlert(text, tone, wx, wy),
      onHudSync: () => this.syncHud(),
      onGameOver: (winner, stats) => this.handleGameOver(winner, stats)
    });

    this.renderer = new BattlefieldRenderer($('gameCanvas'), $('minimapCanvas'), null, this.graphicsMode);
    this.input = new InputController($('gameCanvas'), $('minimapCanvas'), this.game, this.renderer, this.uiState, {
      cancelMode: () => this.cancelActiveMode(),
      onSelectionChange: () => this.renderContextBar(),
      onTogglePause: () => this.toggleTacticalPause(),
      onMinimapTap: () => {
        if (this.isMobileViewport()) this._setMinimapOpen(false);
      }
    });

    this._lastFrame = performance.now();
    this._rafId = null;
    this._sleeping = false;
    this._sleepPausedGame = false;
    this._lastUserActivity = performance.now();
    this._heartbeatTimer = 0;
    this.IDLE_SLEEP_MS = 3 * 60 * 1000;
    this._bindStaticUI();
    this._initAutoSleep();
    this._syncGraphicsUi();
    this._loadProfile();
    this._renderMenus();
    this._loop();

    window.addEventListener('resize', () => {
      this.renderer.resize();
      this._syncGraphicsUi();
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

  setGraphicsMode(mode) {
    this.graphicsMode = ['auto', 'pc', 'mobile'].includes(mode) ? mode : 'auto';
    try { localStorage.setItem(GFX_STORAGE_KEY, this.graphicsMode); } catch { /* ignore */ }
    const tier = this.renderer.setGraphicsMode(this.graphicsMode);
    this._syncGraphicsUi();
    if (this.game.running) {
      this.pushAlert(`🎨 โหมดภาพ: ${tier.label}`, 'info');
    }
  }

  _syncGraphicsUi() {
    const activeTier = this.renderer.tier || GRAPHICS_TIERS.pc;
    const badge = $('btnTitleGfxBadge');
    if (badge) {
      badge.textContent = this.graphicsMode === 'auto'
        ? `${activeTier.shortLabel} (อัตโนมัติ)`
        : activeTier.shortLabel;
    }
    document.querySelectorAll('[data-set-gfx]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.setGfx === this.graphicsMode);
    });
    const hint = $('pauseGfxInfo');
    if (hint) {
      const autoNote = this.graphicsMode === 'auto' ? ` (ตรวจพบอุปกรณ์: ${detectDeviceGraphicsTier() === 'mobile' ? 'มือถือ' : 'PC'})` : '';
      hint.textContent = `กำลังใช้: ${activeTier.label}${autoNote} • DPR สูงสุด ${activeTier.maxDpr}× • เงา 3D: ${activeTier.shadows ? 'เปิด (2K)' : 'โหมดประหยัด (Contact Shadow)'}`;
    }
  }

  _syncSpeedUi() {
    const spd = this.game.speedMult;
    if ($('btnSpeed')) $('btnSpeed').textContent = `${spd}×`;
    document.querySelectorAll('[data-set-speed]').forEach(btn => {
      btn.classList.toggle('active', Math.abs(Number(btn.dataset.setSpeed) - spd) < 0.05);
    });
  }

  _setDrawerOpen(open) {
    this.uiState.drawerOpen = !!open;
    const el = $('buildDrawer');
    if (el) el.classList.toggle('collapsed', !this.uiState.drawerOpen);
    const btn = $('btnToggleDrawer');
    if (btn) btn.textContent = this.uiState.drawerOpen ? '▼' : '▲';
  }

  _setMinimapOpen(open) {
    this.uiState.minimapOpen = !!open;
    const wrap = $('minimapWrap');
    if (wrap) wrap.classList.toggle('mini-closed', !this.uiState.minimapOpen);
    const btn = $('btnToggleMinimap');
    if (btn) btn.classList.toggle('active', this.uiState.minimapOpen);
  }

  toggleTacticalPause(forceState = null) {
    if (!this.game.running || this.game.winner) return;
    this.game.paused = forceState === null ? !this.game.paused : !!forceState;
    const btn = $('btnPauseToggle');
    if (btn) {
      btn.textContent = this.game.paused ? '▶' : '⏸';
      btn.classList.toggle('active', this.game.paused);
    }
    const banner = $('pauseBanner');
    if (banner) banner.classList.toggle('hidden', !this.game.paused);
    this.sound.play('ui_click');
  }

  _bindStaticUI() {
    // Title Screen Graphics Quick Cycle
    if ($('btnTitleGfxBadge')) {
      $('btnTitleGfxBadge').onclick = () => {
        const order = ['auto', 'pc', 'mobile'];
        const next = order[(order.indexOf(this.graphicsMode) + 1) % order.length];
        this.setGraphicsMode(next);
        this.sound.play('ui_click');
      };
    }

    // Open Step-by-Step Setup Wizard
    if ($('btnOpenWizard')) {
      $('btnOpenWizard').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.openWizard(1); };
    }
    if ($('btnOpenSkirmish')) {
      $('btnOpenSkirmish').onclick = () => {
        this.sound.unlock(); this.sound.play('ui_click');
        this.wiz.mode = 'skirmish';
        this.openWizard(2);
      };
    }
    if ($('btnOpenCampaign')) {
      $('btnOpenCampaign').onclick = () => {
        this.sound.unlock(); this.sound.play('ui_click');
        this.wiz.mode = 'campaign';
        this.openWizard(2);
      };
    }
    if ($('btnOpenFortress')) {
      $('btnOpenFortress').onclick = () => {
        this.sound.unlock(); this.sound.play('ui_click');
        this.wiz.mode = 'defense';
        this.openWizard(2);
      };
    }

    // Clicking a Warlord Medallion opens Wizard pre-filled with that Civ!
    document.querySelectorAll('.warlord-chip').forEach(chip => {
      chip.onclick = () => {
        this.sound.unlock();
        this.sound.play('ui_click');
        this.wiz.mode = 'skirmish';
        this.wiz.playerFaction = chip.dataset.quickFaction || 'siam';
        if (this.wiz.enemyFaction === this.wiz.playerFaction) {
          this.wiz.enemyFaction = this.wiz.playerFaction === 'shogun' ? 'crimson' : 'shogun';
        }
        this.openWizard(3);
      };
    });

    // Instant Chill Quick Play
    if ($('btnQuickPlay')) {
      $('btnQuickPlay').onclick = () => {
        this.sound.unlock();
        this.sound.play('skill');
        this.startBattle({
          mode: 'skirmish',
          playerFaction: 'siam',
          enemyFaction: 'shogun',
          mapId: 'twin_bridges',
          difficulty: 'relaxed',
          pace: 'chill',
          peaceSeconds: 180,
          startCredits: 3200,
          fogOfWar: true,
          superweapons: true
        });
      };
    }

    $('btnOpenSaves').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.openSavesModal(false); };
    $('btnOpenGuideTitle').onclick = () => { this.sound.unlock(); this.sound.play('ui_click'); this.openModal('guideModal'); };

    // Wizard Controls
    $('btnCloseWizard').onclick = () => { this.sound.play('ui_click'); $('setupWizardModal').classList.add('hidden'); };
    $('btnWizPrev').onclick = () => {
      this.sound.play('ui_click');
      if (this.wiz.step > 1) {
        this.wiz.step--;
        this._renderWizard();
      }
    };
    $('btnWizNext').onclick = () => {
      if (this.wiz.step < 5) {
        this.sound.play('ui_click');
        this.wiz.step++;
        this._renderWizard();
      } else {
        this.sound.unlock();
        this.sound.play('skill');
        this._launchFromWizard();
      }
    };

    // Top HUD Controls
    if ($('btnPauseToggle')) $('btnPauseToggle').onclick = () => this.toggleTacticalPause();
    if ($('btnResumeInline')) $('btnResumeInline').onclick = () => this.toggleTacticalPause(false);

    if ($('btnToggleMinimap')) {
      $('btnToggleMinimap').onclick = () => {
        this.sound.play('ui_click');
        this._setMinimapOpen(!this.uiState.minimapOpen);
      };
    }
    if ($('btnCloseMinimap')) {
      $('btnCloseMinimap').onclick = () => {
        this.sound.play('ui_click');
        this._setMinimapOpen(false);
      };
    }

    if ($('btnCamCloseup')) $('btnCamCloseup').onclick = () => this._actionCamCloseup();
    if ($('btnCamPitch')) $('btnCamPitch').onclick = () => this._actionCamPitch();
    if ($('btnCamRotate')) $('btnCamRotate').onclick = () => this._actionCamRotate();
    if ($('btnCommanderAvatar')) $('btnCommanderAvatar').onclick = () => this._actionJumpHero();

    if ($('btnMute')) {
      $('btnMute').onclick = () => this._actionToggleMute();
    }
    if ($('btnSpeed')) {
      $('btnSpeed').onclick = () => {
        const speeds = [0.75, 1, 1.25, 1.5];
        const idx = speeds.findIndex(s => Math.abs(s - this.game.speedMult) < 0.05);
        this.game.speedMult = speeds[(idx + 1) % speeds.length];
        this._syncSpeedUi();
        this.sound.play('ui_click');
      };
    }
    if ($('btnTechTree')) $('btnTechTree').onclick = () => { this.sound.play('ui_click'); this.openTechModal(); };
    $('btnPauseMenu').onclick = () => {
      this.sound.play('ui_click');
      this.game.paused = true;
      this._syncGraphicsUi();
      this._syncSpeedUi();
      if ($('btnMuteFromPause')) $('btnMuteFromPause').textContent = this.sound.muted ? '🔇 เสียง: ปิด' : '🔊 เสียง: เปิด';
      this.openModal('pauseModal');
    };

    // Pause Modal Settings Controls
    document.querySelectorAll('[data-set-speed]').forEach(btn => {
      btn.onclick = () => {
        this.game.speedMult = Number(btn.dataset.setSpeed) || 1;
        this._syncSpeedUi();
        this.sound.play('ui_click');
      };
    });
    document.querySelectorAll('[data-set-gfx]').forEach(btn => {
      btn.onclick = () => {
        this.setGraphicsMode(btn.dataset.setGfx);
        this.sound.play('ui_click');
      };
    });
    if ($('btnTechFromPause')) $('btnTechFromPause').onclick = () => { this.closeAllModals(); this.openTechModal(); };
    if ($('btnMuteFromPause')) $('btnMuteFromPause').onclick = () => this._actionToggleMute();

    // Defense Skip Prep
    $('btnSkipPrep').onclick = () => { this.game.skipPrepPhase(); this.syncHud(); };

    // Desktop Left Rail Shortcuts
    if ($('btnToggleBox')) $('btnToggleBox').onclick = () => this._actionToggleBox();
    if ($('btnSelectArmy')) $('btnSelectArmy').onclick = () => this._actionSelectArmy();
    if ($('btnJumpHQ')) $('btnJumpHQ').onclick = () => this._actionJumpHQ();
    if ($('btnJumpHero')) $('btnJumpHero').onclick = () => this._actionJumpHero();
    if ($('btnQuickFortify')) $('btnQuickFortify').onclick = () => this._actionQuickFortify();
    if ($('btnToolRepair')) $('btnToolRepair').onclick = () => this._actionToolMode('repair');
    if ($('btnToolSell')) $('btnToolSell').onclick = () => this._actionToolMode('sell');

    // Bottom Drawer Toggle & Tabs
    $('btnToggleDrawer').onclick = () => {
      this._setDrawerOpen(!this.uiState.drawerOpen);
      this.sound.play('ui_click');
    };
    document.querySelectorAll('.drawer-tab').forEach(tab => {
      tab.onclick = () => {
        const sameTab = this.uiState.activeTab === tab.dataset.tab;
        if (sameTab && this.uiState.drawerOpen && this.isMobileViewport()) {
          // Tapping active tab on mobile cleanly collapses drawer for unobstructed view!
          this._setDrawerOpen(false);
          this.sound.play('ui_click');
          return;
        }
        this.uiState.activeTab = tab.dataset.tab;
        this._setDrawerOpen(true);
        document.querySelectorAll('.drawer-tab').forEach(t => t.classList.toggle('active', t === tab));
        this.renderDrawerItems();
        this.sound.play('ui_click');
      };
    });

    // Placement Confirm / Cancel
    $('btnConfirmPlace').onclick = () => {
      if (this.uiState.placingBuilding && this.uiState.ghostTile) {
        const ok = this.game.placeBuilding(1, this.uiState.placingBuilding, this.uiState.ghostTile.tx, this.uiState.ghostTile.ty);
        if (ok) {
          this.syncHud();
          const def = BUILDINGS[this.uiState.placingBuilding];
          if (def.category === 'base') this.cancelActiveMode();
        }
      }
    };
    $('btnCancelPlace').onclick = () => this.cancelActiveMode();

    // Superweapon Launch
    $('btnFireSuperweapon').onclick = () => {
      const p = this.game.players[1];
      if (!p || !p.superweaponReady) return;
      const sw = FACTIONS[p.faction].superweapon;
      this.cancelActiveMode();
      this.uiState.targetingPower = { kind: 'superweapon', name: sw.name, radius: sw.radius };
      this.renderContextBar();
      this.pushAlert(`☢ แตะจุดเป้าหมายเพื่อยิง ${sw.name}!`, 'gold');
    };

    // Pause Modal Main Buttons
    $('btnResumeGame').onclick = () => { this.closeAllModals(); this.toggleTacticalPause(false); };
    $('btnSaveGameModal').onclick = () => { this.closeAllModals(); this.openSavesModal(true); };
    $('btnGuideInGame').onclick = () => { this.closeAllModals(); this.openModal('guideModal'); };
    $('btnQuitToTitle').onclick = () => {
      this.closeAllModals();
      this.game.running = false;
      this.sound.stopWarDrums();
      this.showScreen('titleScreen');
      this._renderMenus();
    };

    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.onclick = () => {
        this.closeAllModals();
        if (this.game.running && !this.game.winner) this.toggleTacticalPause(false);
      };
    });

    // Game Over Modal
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

  // ═══════════════════════════════════════════════════════════════════════════
  // REUSABLE TACTICAL & CAMERA ACTIONS (USED BY BOTH PC RAIL & MOBILE DRAWER)
  // ═══════════════════════════════════════════════════════════════════════════
  _actionToggleMute() {
    this.sound.unlock();
    this.sound.muted = !this.sound.muted;
    if ($('btnMute')) $('btnMute').textContent = this.sound.muted ? '🔇' : '🔊';
    if ($('btnMuteFromPause')) $('btnMuteFromPause').textContent = this.sound.muted ? '🔇 เสียง: ปิด' : '🔊 เสียง: เปิด';
  }

  _actionCamCloseup() {
    const isClose = this.game.camera.zoom > 1.4;
    if (isClose) {
      this.game.camera.zoom = this.isMobileViewport() ? 0.8 : 1.2;
      this.renderer.pitchMode = 0;
      this.renderer.targetPitch = this.renderer.pitchAngles[0];
      this.pushAlert('🗺 มุมมองยุทธศาสตร์กว้าง', 'info');
    } else {
      this.game.camera.zoom = this.isMobileViewport() ? 1.7 : 2.1;
      this.renderer.pitchMode = 1;
      this.renderer.targetPitch = this.renderer.pitchAngles[1];
      const focus = this.game.getSelectedUnits()[0] || this.game.units.find(u => u.owner === 1 && u.isHero && u.hp > 0);
      if (focus) this.game.centerCameraOn(focus.x, focus.y, this.renderer.width, this.renderer.height);
      this.pushAlert('🔍 ซูมใกล้ชิดชมกองทัพ 3D', 'gold');
    }
    this.sound.play('ui_click');
  }

  // The isometric view is locked to the angle the art was painted at, so these
  // buttons jump the camera to the capital / the commander instead of tilting it.
  _actionCamPitch() {
    const hq = this.game.buildings.find(b => b.owner === 1 && b.type === 'hq' && b.hp > 0);
    if (hq) this.game.centerCameraOn(hq.x, hq.y, this.renderer.width, this.renderer.height);
    this.sound.play('ui_click');
    this.pushAlert('🏯 กลับสู่เมืองหลวง', 'info');
  }

  _actionCamRotate() {
    const hero = this.game.units.find(u => u.owner === 1 && u.isHero && u.hp > 0);
    if (hero) {
      this.game.centerCameraOn(hero.x, hero.y, this.renderer.width, this.renderer.height);
      this.pushAlert('👑 ติดตามแม่ทัพ', 'gold');
    }
    this.sound.play('ui_click');
  }

  _actionToggleBox() {
    this.cancelActiveMode();
    this.uiState.boxSelectMode = !this.uiState.boxSelectMode;
    this.renderContextBar();
    this.sound.play('ui_click');
    if (this.uiState.boxSelectMode) {
      if (this.isMobileViewport()) this._setDrawerOpen(false);
      this.pushAlert('▢ ลากนิ้วบนแผนที่เพื่อครอบเลือกกองทัพ', 'info');
    }
  }

  _actionSelectArmy() {
    this.cancelActiveMode();
    this.game.selectedBuildingId = null;
    this.game.selectedUnitIds.clear();
    for (const u of this.game.units) {
      if (u.owner === 1 && u.hp > 0 && !u.isHarvester) this.game.selectedUnitIds.add(u.id);
    }
    this.sound.play('ui_click');
    if (this.isMobileViewport()) this._setDrawerOpen(false);
    this.renderContextBar();
    this.pushAlert(`⚔ เลือกกองทัพทั้งหมด (${this.game.selectedUnitIds.size} กอง)`, 'info');
  }

  _actionJumpHQ() {
    const hq = this.game.buildings.find(b => b.owner === 1 && b.type === 'hq');
    if (hq) {
      this.game.centerCameraOn(hq.x, hq.y, this.renderer.width, this.renderer.height);
      this.game.selectedUnitIds.clear();
      this.game.selectedBuildingId = hq.id;
      this.renderContextBar();
    }
    this.sound.play('ui_click');
  }

  _actionJumpHero() {
    const hero = this.game.units.find(u => u.owner === 1 && u.isHero && u.hp > 0);
    if (hero) {
      this.game.centerCameraOn(hero.x, hero.y, this.renderer.width, this.renderer.height);
      this.game.selectedBuildingId = null;
      this.game.selectedUnitIds.clear();
      this.game.selectedUnitIds.add(hero.id);
      if (this.isMobileViewport()) this._setDrawerOpen(false);
      this.renderContextBar();
    } else {
      this.pushAlert('ยังไม่ได้สร้างแม่ทัพ (เกณฑ์ได้ที่โรงรถถังหลังมีเรดาร์)', 'warn');
    }
    this.sound.play('ui_click');
  }

  _actionQuickFortify() {
    this.game.deployQuickFortress(1);
    if (this.isMobileViewport()) this._setDrawerOpen(false);
    this.syncHud();
  }

  _actionToolMode(mode) {
    const next = this.uiState.toolMode === mode ? null : mode;
    this.cancelActiveMode();
    this.uiState.toolMode = next;
    if (next && this.isMobileViewport()) this._setDrawerOpen(false);
    this.renderContextBar();
    if (next === 'repair') this.pushAlert('🔧 แตะสิ่งก่อสร้างที่เสียหายเพื่อสั่งซ่อม', 'info');
    if (next === 'sell') this.pushAlert('💰 แตะสิ่งก่อสร้างเพื่อรื้อถอนคืนเงิน 60%', 'warn');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STEP-BY-STEP MODAL SETUP WIZARD (With Persistent Selection Summary Strip!)
  // ═══════════════════════════════════════════════════════════════════════════
  openWizard(startStep = 1) {
    this.wiz.step = Math.max(1, Math.min(5, startStep));
    this._renderWizard();
    $('setupWizardModal').classList.remove('hidden');
  }

  _getWizardStepsMeta() {
    const w = this.wiz;
    const pf = FACTIONS[w.playerFaction];
    const ef = FACTIONS[w.enemyFaction];
    const m = MAPS[w.mapId];
    const mission = CAMPAIGN_MISSIONS.find(x => x.id === w.missionId) || CAMPAIGN_MISSIONS[0];

    if (w.mode === 'campaign') {
      return [
        { step: 1, key: 'โหมด', val: MODE_LABELS.campaign, title: 'เลือกโหมดการเล่น' },
        { step: 2, key: 'ด่าน', val: mission.code, title: 'เลือกยุทธการเนื้อเรื่อง (5 ด่าน)' },
        { step: 3, key: 'แผนรบ', val: `${FACTIONS[mission.playerFaction].emblem} vs ${FACTIONS[mission.enemyFaction].emblem}`, title: 'รายละเอียดภารกิจ & คำแนะนำ' },
        { step: 4, key: 'จังหวะ & ภาพ', val: `${PACE_LABELS[w.pace].split(' ')[0]} · ${this.renderer.tier.shortLabel}`, title: 'ปรับจังหวะเกม & โหมดกราฟิก' },
        { step: 5, key: 'ออกศึก', val: 'พร้อมรบ', title: 'สรุปทัพก่อนเข้าสมรภูมิ' }
      ];
    }
    if (w.mode === 'defense') {
      return [
        { step: 1, key: 'โหมด', val: MODE_LABELS.defense, title: 'เลือกโหมดการเล่น' },
        { step: 2, key: 'ฝ่ายเรา', val: `${pf.emblem} ${pf.name}`, title: 'เลือกอารยธรรมฝ่ายคุณ' },
        { step: 3, key: 'ระลอก', val: `${w.totalWaves} ระลอก`, title: 'ตั้งค่าระลอกศึกและเวลาเตรียมป้อม' },
        { step: 4, key: 'สมรภูมิ', val: `${m.name}`, title: 'เลือกสมรภูมิ จังหวะเกม & กราฟิก' },
        { step: 5, key: 'ออกศึก', val: 'พร้อมรบ', title: 'สรุปป้อมปราการก่อนเริ่ม' }
      ];
    }
    return [
      { step: 1, key: 'โหมด', val: MODE_LABELS.skirmish, title: 'เลือกโหมดการเล่น' },
      { step: 2, key: 'ฝ่ายเรา', val: `${pf.emblem} ${pf.name}`, title: 'เลือกอารยธรรมฝ่ายคุณ' },
      { step: 3, key: 'ข้าศึก', val: `${ef.emblem} ${ef.name}`, title: 'เลือกอารยธรรมฝ่ายข้าศึก (AI)' },
      { step: 4, key: 'ตั้งค่า', val: `${m.name} · ${PACE_LABELS[w.pace].split(' ')[0]}`, title: 'สมรภูมิ จังหวะผ่อนคลาย & กราฟิก' },
      { step: 5, key: 'ออกศึก', val: 'พร้อมรบ', title: 'ตรวจทัพและเริ่มศึก 3D' }
    ];
  }

  _renderWizard() {
    const w = this.wiz;
    const steps = this._getWizardStepsMeta();
    const cur = steps[w.step - 1];

    $('wizStepKicker').textContent = `ขั้นตอนที่ ${w.step} จาก 5`;
    $('wizTitle').textContent = cur.title;
    $('wizProgressFill').style.width = `${(w.step / 5) * 100}%`;

    // Persistent clickable selection summary strip!
    const strip = $('wizSummaryStrip');
    strip.innerHTML = '';
    for (const st of steps) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const stateCls = st.step === w.step ? 'active' : (st.step < w.step ? 'done' : '');
      btn.className = `wiz-crumb ${stateCls}`;
      btn.innerHTML = `<span class="wc-k">${st.step}.${st.key}:</span> <span class="wc-v">${st.val}</span>`;
      btn.onclick = () => {
        this.wiz.step = st.step;
        this.sound.play('ui_click');
        this._renderWizard();
      };
      strip.appendChild(btn);
      if (st.step === w.step) {
        requestAnimationFrame(() => btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }));
      }
    }

    // Step Dots
    $('wizStepDots').innerHTML = steps.map(st =>
      `<span class="wiz-dot ${st.step === w.step ? 'active' : (st.step < w.step ? 'done' : '')}"></span>`
    ).join('');

    // Footer buttons
    $('btnWizPrev').disabled = w.step === 1;
    const nextBtn = $('btnWizNext');
    if (w.step === 5) {
      nextBtn.textContent = '⚔️ ยกทัพออกศึกทันที!';
      nextBtn.className = 'btn-imperial-sm';
    } else {
      nextBtn.textContent = 'ถัดไป →';
      nextBtn.className = 'btn-imperial-sm';
    }

    // Render focused single-step body
    const body = $('wizBody');
    body.scrollTop = 0;

    if (w.step === 1) this._renderWizStep1(body);
    else if (w.step === 2) this._renderWizStep2(body);
    else if (w.step === 3) this._renderWizStep3(body);
    else if (w.step === 4) this._renderWizStep4(body);
    else this._renderWizStep5(body);
  }

  _renderWizStep1(body) {
    const modes = [
      {
        id: 'skirmish', ico: '⚔️', title: 'ศึกปะทะอิสระ (Skirmish)',
        desc: 'เลือกอารยธรรมของเราและข้าศึกเองได้ครบ 6 ชาติ มีช่วงสงบศึกให้สร้างเมืองสบายๆ ก่อนปะทะ',
        tag: '🌿 แนะนำ · เล่นผ่อนคลาย'
      },
      {
        id: 'defense', ico: '🏰', title: 'ออกแบบป้อมปราการ',
        desc: 'งบหลวงเยอะ เน้นออกแบบกำแพง ประตูกล และหอป้อมรับศึกเป็นระลอกๆ สนุกเพลินมาก',
        tag: '🧱 สายสร้างฐาน'
      },
      {
        id: 'campaign', ico: '📜', title: 'ยุทธการเนื้อเรื่อง (5 ด่าน)',
        desc: 'ตะลุย 5 สมรภูมิประวัติศาสตร์ทีละด่าน พร้อมคำแนะนำยุทธวิธีและปรับความเร็วได้',
        tag: '🏆 สะสมความสำเร็จ'
      }
    ];
    body.innerHTML = `
      <p class="wiz-step-hint">เลือกสไตล์การเล่นที่นายท่านอยากสนุกในรอบนี้ได้เลยครับ แถบด้านบนจะสรุปทุกอย่างที่เลือกไว้ให้เห็นตลอดเวลา</p>
      <div class="wiz-mode-grid">
        ${modes.map(m => `
          <button type="button" class="wiz-mode-card ${this.wiz.mode === m.id ? 'active' : ''}" data-wmode="${m.id}">
            <div class="wmc-ico">${m.ico}</div>
            <div>
              <div class="wmc-title">${m.title}</div>
              <div class="wmc-desc">${m.desc}</div>
            </div>
            <span class="wmc-tag">${m.tag}</span>
          </button>
        `).join('')}
      </div>
    `;
    body.querySelectorAll('[data-wmode]').forEach(btn => {
      btn.onclick = () => {
        this.wiz.mode = btn.dataset.wmode;
        this.sound.play('ui_click');
        this._renderWizard();
      };
    });
  }

  _renderCivSelector(body, selectedId, hintText, allowRandom, onSelect) {
    const f = FACTIONS[selectedId] || FACTIONS.siam;
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
        <p class="wiz-step-hint" style="margin:0;">${hintText}</p>
        ${allowRandom ? `<button type="button" class="btn-obsidian-gold btn-xs" id="btnWizRandCiv">🎲 สุ่มอารยธรรม</button>` : ''}
      </div>
      <div class="wiz-civ-grid">
        ${Object.values(FACTIONS).map(fac => `
          <button type="button" class="wiz-civ-card ${fac.id === selectedId ? 'active' : ''}" style="--fc:${fac.color}" data-wciv="${fac.id}">
            <img class="wcc-avatar" src="${PORTRAITS[fac.id] || PORTRAITS.siam}" alt="${fac.name}">
            <div class="wcc-meta">
              <span class="wcc-name">${fac.emblem} ${fac.name}</span>
              <span class="wcc-sub">${fac.civLabel || fac.hero.title}</span>
            </div>
          </button>
        `).join('')}
      </div>
      <div class="wiz-spotlight">
        <div class="wiz-spot-head">
          <img src="${PORTRAITS[f.id] || PORTRAITS.siam}" alt="${f.hero.name}">
          <div>
            <b>${f.emblem} ${f.name} — 👑 ${f.hero.name}</b>
            <small>${f.motto}</small>
          </div>
        </div>
        <ul class="wiz-spot-traits">${f.traits.map(t => `<li>${t}</li>`).join('')}</ul>
      </div>
    `;
    body.querySelectorAll('[data-wciv]').forEach(btn => {
      btn.onclick = () => {
        this.sound.play('ui_click');
        onSelect(btn.dataset.wciv);
        this._renderWizard();
      };
    });
    if ($('btnWizRandCiv')) {
      $('btnWizRandCiv').onclick = () => {
        const pool = Object.keys(FACTIONS).filter(id => id !== this.wiz.playerFaction);
        const pick = pool[Math.floor(Math.random() * pool.length)] || 'shogun';
        this.sound.play('ui_click');
        onSelect(pick);
        this._renderWizard();
      };
    }
  }

  _renderWizStep2(body) {
    if (this.wiz.mode === 'campaign') {
      const doneList = this.profile.completedMissions || [];
      body.innerHTML = `
        <p class="wiz-step-hint">เลือกยุทธการเนื้อเรื่องที่ต้องการออกรบ (สามารถเล่นซ้ำหรือข้ามไปด่านใดก็ได้ครับ)</p>
        <div class="wiz-mission-list">
          ${CAMPAIGN_MISSIONS.map(m => {
            const done = doneList.includes(m.id);
            const pf = FACTIONS[m.playerFaction];
            const ef = FACTIONS[m.enemyFaction];
            return `
              <button type="button" class="wiz-mission-item ${this.wiz.missionId === m.id ? 'active' : ''}" data-wmis="${m.id}">
                <div class="wmi-top">
                  <span class="wmi-code">${m.code} • ${MAPS[m.mapId].name}</span>
                  <span class="wmi-done">${done ? '★ พิชิตแล้ว' : (m.mode === 'defense' ? '🏰 ป้องกันฐาน' : '⚔️ ยุทธการหลัก')}</span>
                </div>
                <h4>${m.title}</h4>
                <p>${pf.emblem} ${pf.name} ปะทะ ${ef.emblem} ${ef.name} — ${m.subtitle}</p>
              </button>
            `;
          }).join('')}
        </div>
      `;
      body.querySelectorAll('[data-wmis]').forEach(btn => {
        btn.onclick = () => {
          this.wiz.missionId = Number(btn.dataset.wmis);
          this.sound.play('ui_click');
          this._renderWizard();
        };
      });
      return;
    }

    this._renderCivSelector(
      body,
      this.wiz.playerFaction,
      'เลือกมหาอารยธรรมที่นายท่านต้องการบัญชาการ — แต่ละชาติมีพระราชวัง ยูนิต และป้อมเฉพาะไม่ซ้ำกัน',
      false,
      (fid) => {
        this.wiz.playerFaction = fid;
        if (this.wiz.enemyFaction === fid) {
          this.wiz.enemyFaction = fid === 'shogun' ? 'crimson' : 'shogun';
        }
      }
    );
  }

  _renderWizStep3(body) {
    if (this.wiz.mode === 'campaign') {
      const m = CAMPAIGN_MISSIONS.find(x => x.id === this.wiz.missionId) || CAMPAIGN_MISSIONS[0];
      const pf = FACTIONS[m.playerFaction];
      const ef = FACTIONS[m.enemyFaction];
      body.innerHTML = `
        <div class="wiz-vs-card">
          <div class="wiz-vs-side">
            <img src="${PORTRAITS[pf.id]}" alt="${pf.name}">
            <b>${pf.emblem} ${pf.name}</b>
            <span>ฝ่ายนายท่าน</span>
          </div>
          <div class="wiz-vs-badge">VS</div>
          <div class="wiz-vs-side">
            <img src="${PORTRAITS[ef.id]}" alt="${ef.name}">
            <b>${ef.emblem} ${ef.name}</b>
            <span>ฝ่ายข้าศึก</span>
          </div>
        </div>
        <div class="wiz-group">
          <div class="wiz-group-title">📜 พระราชโองการภารกิจ: ${m.title}</div>
          <p class="wiz-step-hint" style="margin-bottom:8px;">${m.briefing}</p>
          <ul class="wiz-spot-traits">${(m.tips || []).map(t => `<li>${t}</li>`).join('')}</ul>
        </div>
      `;
      return;
    }

    if (this.wiz.mode === 'defense') {
      body.innerHTML = `
        <p class="wiz-step-hint">ปรับจำนวนระลอกและเวลาเตรียมสร้างป้อมปราการให้พอดีกับสไตล์ที่อยากเล่นครับ</p>
        <div class="wiz-group">
          <div class="wiz-group-title">🌊 จำนวนระลอกศึก</div>
          <div class="pill-row">
            ${[
              { v: 6, l: '🌿 6 ระลอก (ผ่อนคลาย)' },
              { v: 8, l: '🏰 8 ระลอก (มาตรฐาน)' },
              { v: 12, l: '⚔️ 12 ระลอก (ยืดเยื้อ)' },
              { v: 15, l: '👑 15 ระลอก (ไร้พ่าย)' }
            ].map(o => `<button type="button" class="pill-btn ${this.wiz.totalWaves === o.v ? 'active' : ''}" data-wwaves="${o.v}">${o.l}</button>`).join('')}
          </div>
        </div>
        <div class="wiz-group">
          <div class="wiz-group-title">🕊️ เวลาเตรียมออกแบบฐานก่อนระลอกแรก</div>
          <div class="pill-row">
            ${[
              { v: 45, l: '45 วินาที' },
              { v: 75, l: '75 วินาที (สบายๆ)' },
              { v: 120, l: '2 นาที (สร้างเต็มที่)' }
            ].map(o => `<button type="button" class="pill-btn ${this.wiz.prepSeconds === o.v ? 'active' : ''}" data-wprep="${o.v}">${o.l}</button>`).join('')}
          </div>
        </div>
      `;
      body.querySelectorAll('[data-wwaves]').forEach(btn => {
        btn.onclick = () => { this.wiz.totalWaves = Number(btn.dataset.wwaves); this.sound.play('ui_click'); this._renderWizard(); };
      });
      body.querySelectorAll('[data-wprep]').forEach(btn => {
        btn.onclick = () => { this.wiz.prepSeconds = Number(btn.dataset.wprep); this.sound.play('ui_click'); this._renderWizard(); };
      });
      return;
    }

    this._renderCivSelector(
      body,
      this.wiz.enemyFaction,
      'เลือกอารยธรรมคู่แข่ง (AI) ที่จะมาประลองยุทธ์กับอาณาจักรของนายท่าน',
      true,
      (fid) => { this.wiz.enemyFaction = fid; }
    );
  }

  _renderWizStep4(body) {
    const w = this.wiz;
    const isCampaign = w.mode === 'campaign';
    const isDefense = w.mode === 'defense';
    const detected = detectDeviceGraphicsTier() === 'mobile' ? 'มือถือ' : 'PC';

    body.innerHTML = `
      ${!isCampaign ? `
        <div class="wiz-group">
          <div class="wiz-group-title">🗺️ สมรภูมิสามมิติ</div>
          <div class="map-grid">
            ${Object.values(MAPS).map(m => `
              <button type="button" class="map-pick ${w.mapId === m.id ? 'active' : ''}" data-wmap="${m.id}">
                <b>${m.name}</b>
                <small>${m.desc}</small>
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="wiz-group">
        <div class="wiz-group-title">🌿 จังหวะความเร็วเกม (ปรับได้ตลอดเวลาระหว่างเล่น)</div>
        <div class="pill-row">
          ${[
            { id: 'chill', l: '🌿 ผ่อนคลาย 0.75× (แนะนำ)' },
            { id: 'normal', l: '⚖️ ปกติ 1.0×' },
            { id: 'fast', l: '🔥 เข้มข้น 1.25×' }
          ].map(o => `<button type="button" class="pill-btn ${w.pace === o.id ? 'active' : ''}" data-wpace="${o.id}">${o.l}</button>`).join('')}
        </div>
      </div>

      ${!isDefense ? `
        <div class="wiz-group">
          <div class="wiz-group-title">🕊️ ช่วงสงบศึกสร้างเมือง (ศัตรูยังไม่บุกในช่วงนี้)</div>
          <div class="pill-row">
            ${[
              { v: 300, l: '🕊️ 5 นาที (สร้างเมืองเพลินๆ)' },
              { v: 180, l: '🕊️ 3 นาที (แนะนำ)' },
              { v: 90, l: '⏱️ 1.5 นาที' },
              { v: 0, l: '⚔️ ลุยทันที' }
            ].map(o => `<button type="button" class="pill-btn ${w.peaceSeconds === o.v ? 'active' : ''}" data-wpeace="${o.v}">${o.l}</button>`).join('')}
          </div>
        </div>
      ` : ''}

      ${!isCampaign && !isDefense ? `
        <div class="wiz-group">
          <div class="wiz-group-title">🧠 ระดับ AI ข้าศึก &amp; คลังหลวงเริ่มต้น</div>
          <div class="pill-row" style="margin-bottom:8px;">
            ${Object.entries(DIFF_LABELS).map(([id, label]) => `
              <button type="button" class="pill-btn ${w.difficulty === id ? 'active' : ''}" data-wdiff="${id}">${label}</button>
            `).join('')}
          </div>
          <div class="pill-row">
            ${[
              { v: 2400, l: '$2,400' },
              { v: 3200, l: '$3,200 (สบาย)' },
              { v: 5000, l: '$5,000 (มั่งคั่ง)' },
              { v: 8500, l: '$8,500 (มหาเศรษฐี)' }
            ].map(o => `<button type="button" class="pill-btn ${w.startCredits === o.v ? 'active' : ''}" data-wcred="${o.v}">${o.l}</button>`).join('')}
          </div>
        </div>
      ` : ''}

      <div class="wiz-group">
        <div class="wiz-group-title">🎨 โหมดกราฟิกและความละเอียด (PC คมชัดสูง vs มือถือลื่นไหล)</div>
        <div class="pill-row">
          <button type="button" class="pill-btn ${this.graphicsMode === 'auto' ? 'active' : ''}" data-wgfx="auto">✨ อัตโนมัติ (${detected})</button>
          <button type="button" class="pill-btn ${this.graphicsMode === 'pc' ? 'active' : ''}" data-wgfx="pc">🖥️ PC คมชัดสูง (2K Shadows)</button>
          <button type="button" class="pill-btn ${this.graphicsMode === 'mobile' ? 'active' : ''}" data-wgfx="mobile">📱 มือถือ ลื่นไหล (Lite)</button>
        </div>
      </div>

      ${!isCampaign ? `
        <div class="wiz-group">
          <div class="pill-row" style="gap:16px;">
            <label class="chk-label"><input type="checkbox" id="wizChkFog" ${w.fogOfWar ? 'checked' : ''}> หมอกสงคราม (Fog of War)</label>
            <label class="chk-label"><input type="checkbox" id="wizChkSuper" ${w.superweapons ? 'checked' : ''}> อาวุธมหาประลัย</label>
          </div>
        </div>
      ` : ''}
    `;

    body.querySelectorAll('[data-wmap]').forEach(b => { b.onclick = () => { w.mapId = b.dataset.wmap; this.sound.play('ui_click'); this._renderWizard(); }; });
    body.querySelectorAll('[data-wpace]').forEach(b => { b.onclick = () => { w.pace = b.dataset.wpace; this.sound.play('ui_click'); this._renderWizard(); }; });
    body.querySelectorAll('[data-wpeace]').forEach(b => { b.onclick = () => { w.peaceSeconds = Number(b.dataset.wpeace); this.sound.play('ui_click'); this._renderWizard(); }; });
    body.querySelectorAll('[data-wdiff]').forEach(b => { b.onclick = () => { w.difficulty = b.dataset.wdiff; this.sound.play('ui_click'); this._renderWizard(); }; });
    body.querySelectorAll('[data-wcred]').forEach(b => { b.onclick = () => { w.startCredits = Number(b.dataset.wcred); this.sound.play('ui_click'); this._renderWizard(); }; });
    body.querySelectorAll('[data-wgfx]').forEach(b => { b.onclick = () => { this.setGraphicsMode(b.dataset.wgfx); this.sound.play('ui_click'); this._renderWizard(); }; });
    if ($('wizChkFog')) $('wizChkFog').onchange = (e) => { w.fogOfWar = e.target.checked; };
    if ($('wizChkSuper')) $('wizChkSuper').onchange = (e) => { w.superweapons = e.target.checked; };
  }

  _renderWizStep5(body) {
    const w = this.wiz;
    const isCampaign = w.mode === 'campaign';
    const m = isCampaign ? (CAMPAIGN_MISSIONS.find(x => x.id === w.missionId) || CAMPAIGN_MISSIONS[0]) : null;
    const pf = FACTIONS[isCampaign ? m.playerFaction : w.playerFaction];
    const ef = FACTIONS[isCampaign ? m.enemyFaction : (w.mode === 'defense' ? 'crimson' : w.enemyFaction)];
    const mapObj = MAPS[isCampaign ? m.mapId : w.mapId];
    const peaceText = w.mode === 'defense'
      ? `เตรียมฐาน ${w.prepSeconds} วินาที`
      : (w.peaceSeconds > 0 ? `🕊️ ${Math.round(w.peaceSeconds / 60 * 10) / 10} นาที` : 'ลุยทันที');

    body.innerHTML = `
      <div class="wiz-vs-card">
        <div class="wiz-vs-side">
          <img src="${PORTRAITS[pf.id]}" alt="${pf.name}">
          <b>${pf.emblem} ${pf.name}</b>
          <span>👑 ${pf.hero.name}</span>
        </div>
        <div class="wiz-vs-badge">VS</div>
        <div class="wiz-vs-side">
          <img src="${PORTRAITS[ef.id]}" alt="${ef.name}">
          <b>${ef.emblem} ${ef.name}</b>
          <span>${w.mode === 'defense' ? `กองทัพบุก ${w.totalWaves} ระลอก` : `AI (${DIFF_LABELS[isCampaign ? m.difficulty : w.difficulty] || 'ปกติ'})`}</span>
        </div>
      </div>
      <div class="wiz-review-grid">
        <div class="wiz-rev-item"><span>โหมดการเล่น</span><b>${MODE_LABELS[w.mode]}${isCampaign ? ` (${m.code})` : ''}</b></div>
        <div class="wiz-rev-item"><span>สมรภูมิ 3D</span><b>${mapObj.name}</b></div>
        <div class="wiz-rev-item"><span>จังหวะเกม</span><b>${PACE_LABELS[w.pace]}</b></div>
        <div class="wiz-rev-item"><span>ช่วงสงบศึก / เตรียมฐาน</span><b>${peaceText}</b></div>
        <div class="wiz-rev-item"><span>คลังหลวงเริ่มต้น</span><b>$${(isCampaign ? m.startCredits : (w.mode === 'defense' ? 4200 : w.startCredits)).toLocaleString()}</b></div>
        <div class="wiz-rev-item"><span>โหมดภาพและประสิทธิภาพ</span><b>${this.renderer.tier.shortLabel}</b></div>
      </div>
    `;
  }

  _launchFromWizard() {
    const w = this.wiz;
    $('setupWizardModal').classList.add('hidden');
    if (w.mode === 'campaign') {
      const m = CAMPAIGN_MISSIONS.find(x => x.id === w.missionId) || CAMPAIGN_MISSIONS[0];
      this.startMission(m);
      return;
    }
    if (w.mode === 'defense') {
      this.startBattle({
        mode: 'defense',
        playerFaction: w.playerFaction,
        enemyFaction: 'crimson',
        mapId: w.mapId,
        pace: w.pace,
        difficulty: 'relaxed',
        totalWaves: w.totalWaves,
        prepSeconds: w.prepSeconds,
        startCredits: 4200,
        fogOfWar: false,
        superweapons: w.superweapons
      });
      return;
    }
    this.startBattle({
      mode: 'skirmish',
      playerFaction: w.playerFaction,
      enemyFaction: w.enemyFaction,
      mapId: w.mapId,
      difficulty: w.difficulty,
      pace: w.pace,
      peaceSeconds: w.peaceSeconds,
      startCredits: w.startCredits,
      fogOfWar: w.fogOfWar,
      superweapons: w.superweapons
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SCREENS & MATCH LIFECYCLE
  // ═══════════════════════════════════════════════════════════════════════════
  showScreen(screenId) {
    ['titleScreen', 'hudOverlay'].forEach(id => {
      if ($(id)) $(id).classList.toggle('hidden', id !== screenId);
    });
  }

  openModal(modalId) {
    $(modalId).classList.remove('hidden');
  }

  closeAllModals() {
    ['setupWizardModal', 'techModal', 'pauseModal', 'savesModal', 'guideModal', 'gameOverModal'].forEach(id => {
      if ($(id)) $(id).classList.add('hidden');
    });
  }

  _renderMenus() {
    const st = this.profile.stats || {};
    $('careerSummary').innerHTML = `
      <span>🏆 ชัยชนะ <b>${st.wins || 0}</b></span>
      <span>⚔ ทำลายทัพ <b>${st.unitsDestroyed || 0}</b></span>
      <span>🏰 สูงสุด <b>ระลอก ${this.profile.bestDefenseWave || 0}</b></span>
      <span>📜 เนื้อเรื่อง <b>${(this.profile.completedMissions || []).length}/${CAMPAIGN_MISSIONS.length}</b></span>
    `;
  }

  startMission(m) {
    this.startBattle({
      mode: m.mode || 'campaign',
      missionId: m.id,
      mapId: m.mapId,
      playerFaction: m.playerFaction,
      enemyFaction: m.enemyFaction,
      difficulty: m.difficulty,
      pace: this.wiz.pace || 'chill',
      peaceSeconds: this.wiz.peaceSeconds ?? 120,
      startCredits: m.startCredits,
      enemyStartCredits: m.enemyStartCredits || 1800,
      fogOfWar: m.fogOfWar,
      superweapons: m.superweapons,
      totalWaves: m.totalWaves || 8,
      prepSeconds: m.prepSeconds || 60
    });
    this.pushAlert(`📜 ${m.code}: ${m.title} — ${m.tips[0]}`, 'gold');
  }

  startBattle(opts) {
    this.closeAllModals();
    this.cancelActiveMode();
    this.showScreen('hudOverlay');
    this.renderer.resetCameraAngle();
    this.game.startMatch(opts);

    // Sync Portraits & Pause/Speed UI
    const portraitSrc = PORTRAITS[opts.playerFaction] || PORTRAITS.siam;
    if ($('hudCommanderImg')) $('hudCommanderImg').src = portraitSrc;
    if ($('rosterHeroImg')) $('rosterHeroImg').src = portraitSrc;
    this.toggleTacticalPause(false);
    this._syncSpeedUi();

    // Adaptive Layout Defaults: Mobile starts clean & unobstructed (drawer collapsed + minimap closed!)
    const isMobile = this.isMobileViewport();
    this._setDrawerOpen(!isMobile);
    this._setMinimapOpen(!isMobile);
    this.uiState.activeTab = 'base';
    document.querySelectorAll('.drawer-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'base'));

    // Balanced Camera Zoom so Palaces & proportioned Units look awesome!
    this.game.camera.zoom = isMobile ? 0.8 : 1.2;
    const hq = this.game.buildings.find(b => b.owner === 1 && b.type === 'hq');
    const hero = this.game.units.find(u => u.owner === 1 && u.isHero);
    const fx = hero && hq ? (hq.x * 0.65 + hero.x * 0.35) : (hq?.x || 300);
    const fy = hero && hq ? (hq.y * 0.65 + hero.y * 0.35) : (hq?.y || 300);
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
    // Auto-collapse drawer on mobile so user has full view of map while placing!
    if (this.isMobileViewport()) this._setDrawerOpen(false);

    const center = this.renderer.screenToWorld(this.renderer.width * 0.5, this.renderer.height * 0.45, this.game.camera);
    this.uiState.ghostTile = {
      tx: Math.floor(center.x / TILE_SIZE - def.w * 0.5),
      ty: Math.floor(center.y / TILE_SIZE - def.h * 0.5)
    };
    $('placeLabel').textContent = def.draggableLine
      ? `🧱 ลากนิ้ววาง ${def.short} ($${def.cost}/ช่อง)`
      : `🏗 ${def.short} ($${def.cost})`;
    $('btnConfirmPlace').classList.toggle('hidden', !!def.draggableLine);
    $('placeConfirmBar').classList.remove('hidden');
    this.sound.play('ui_click');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BOTTOM DRAWER & SINGLE-ROW CONTEXT RIBBON
  // ═══════════════════════════════════════════════════════════════════════════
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
          if (this.isMobileViewport()) this._setDrawerOpen(false);
          this.uiState.targetingPower = { kind: 'tactical', id: pw.id, name: pw.name, radius: pw.radius };
          this.pushAlert(`${pw.icon} แตะบนแผนที่เพื่อใช้ "${pw.name}"`, 'gold');
          this.renderContextBar();
        };
        grid.appendChild(card);
      }
    } else if (tab === 'quick') {
      // Mobile Quick Tactical Actions (replaces left blocking vertical rail!)
      const items = [
        { ico: '👑', name: 'แม่ทัพ', sub: 'เลือก/ซูม', act: () => this._actionJumpHero() },
        { ico: '⚔️', name: 'ทั้งทัพ', sub: 'เลือกหมด', act: () => this._actionSelectArmy() },
        { ico: '▢', name: 'ครอบทัพ', sub: 'ลากกรอบ', active: this.uiState.boxSelectMode, act: () => this._actionToggleBox() },
        { ico: '🏛️', name: 'เมืองหลวง', sub: 'กลับฐาน', act: () => this._actionJumpHQ() },
        { ico: '🏰', name: 'วางป้อมด่วน', sub: 'สร้างอัตโนมัติ', act: () => this._actionQuickFortify() },
        { ico: '🔧', name: 'ซ่อมแซม', sub: 'แตะตึก', active: this.uiState.toolMode === 'repair', act: () => this._actionToolMode('repair') },
        { ico: '💰', name: 'รื้อถอน', sub: 'คืน 60%', active: this.uiState.toolMode === 'sell', act: () => this._actionToolMode('sell') },
        { ico: '🔬', name: 'วิจัย', sub: 'อัปเกรด', act: () => this.openTechModal() }
      ];
      for (const it of items) {
        const card = document.createElement('button');
        card.className = `cmd-card ${it.active ? 'active' : ''}`;
        card.innerHTML = `<div class="cc-icon">${it.ico}</div><div class="cc-name">${it.name}</div><div class="cc-cost">${it.sub}</div>`;
        card.onclick = it.act;
        grid.appendChild(card);
      }
    } else if (tab === 'camera') {
      const items = [
        { ico: '🔍', name: 'ซูมใกล้/กว้าง', sub: 'สลับระยะ', act: () => this._actionCamCloseup() },
        { ico: '🏯', name: 'เมืองหลวง', sub: 'กลับฐานทัพ', act: () => this._actionCamPitch() },
        { ico: '👑', name: 'แม่ทัพ', sub: 'ติดตามแม่ทัพ', act: () => this._actionCamRotate() },
        { ico: '🗺️', name: 'แผนที่ย่อ', sub: this.uiState.minimapOpen ? 'เปิดอยู่' : 'ปิดอยู่', active: this.uiState.minimapOpen, act: () => { this._setMinimapOpen(!this.uiState.minimapOpen); this.renderDrawerItems(); } },
        { ico: '🎨', name: 'โหมดภาพ', sub: this.renderer.tier.shortLabel, act: () => { this.setGraphicsMode(this.renderer.activeTierId === 'pc' ? 'mobile' : 'pc'); this.renderDrawerItems(); } },
        { ico: this.sound.muted ? '🔇' : '🔊', name: 'เสียง', sub: this.sound.muted ? 'ปิด' : 'เปิด', act: () => { this._actionToggleMute(); this.renderDrawerItems(); } }
      ];
      for (const it of items) {
        const card = document.createElement('button');
        card.className = `cmd-card ${it.active ? 'active' : ''}`;
        card.innerHTML = `<div class="cc-icon">${it.ico}</div><div class="cc-name">${it.name}</div><div class="cc-cost">${it.sub}</div>`;
        card.onclick = it.act;
        grid.appendChild(card);
      }
    }
  }

  renderContextBar() {
    const bar = $('contextBar');
    if ($('btnToggleBox')) $('btnToggleBox').classList.toggle('active', this.uiState.boxSelectMode);
    if ($('btnToolRepair')) $('btnToolRepair').classList.toggle('active', this.uiState.toolMode === 'repair');
    if ($('btnToolSell')) $('btnToolSell').classList.toggle('active', this.uiState.toolMode === 'sell');

    const selUnits = this.game.getSelectedUnits();
    const selBldg = this.game.getSelectedBuilding();

    if (this.uiState.targetingPower) {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <span class="ctx-badge">🎯 ${this.uiState.targetingPower.name}</span>
        <button class="ctx-btn danger" id="ctxCancelTarget">✕ ยกเลิก</button>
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
          <span class="ctx-badge">⚔ ${selUnits.length}</span>
          <button class="ctx-btn ${this.uiState.attackMoveMode ? 'active' : ''}" id="ctxAMove">⚔ บุกตี</button>
          <button class="ctx-btn" id="ctxStop">⏹ หยุด</button>
          <button class="ctx-btn" id="ctxClearSel" title="ยกเลิกการเลือก">✕</button>
        </div>
        <span class="ctx-sep"></span>
        <div class="ctx-group">
          ${FORMATIONS.map(f => `
            <button class="ctx-btn ${this.game.activeFormation === f.id ? 'active' : ''}" data-form="${f.id}" title="${f.desc}">${f.icon} ${f.short}</button>
          `).join('')}
        </div>
        ${hero ? `
          <span class="ctx-sep"></span>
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
      $('ctxClearSel').onclick = () => { this.game.selectedUnitIds.clear(); this.renderContextBar(); };
      bar.querySelectorAll('[data-form]').forEach(btn => {
        btn.onclick = () => { this.game.setFormation(btn.dataset.form); this.renderContextBar(); };
      });
      bar.querySelectorAll('[data-hsk]').forEach(btn => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.hsk);
          if ((hero.skillCooldowns[idx] || 0) > 0) return;
          const sk = heroSkills[idx];
          if (['aegis_shield', 'iron_curtain', 'eight_trigrams', 'golden_blessing', 'bushido_aura', 'desert_ambush'].includes(sk.id)) {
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
          <span class="ctx-badge">${def.short || selBldg.name} ${selBldg.level > 1 ? '★'.repeat(selBldg.level) : ''}</span>
          <span class="ctx-hp">${Math.ceil(selBldg.hp)}/${selBldg.maxHp}</span>
        </div>
        <span class="ctx-sep"></span>
        <div class="ctx-group">
          ${canUpg ? `<button class="ctx-btn gold" id="ctxUpg">⬆ Lv.${selBldg.level + 1} ($${upgCost})</button>` : ''}
          ${def.produces ? `<button class="ctx-btn ${this.uiState.rallyMode ? 'active' : ''}" id="ctxRally">🚩 รวมพล</button>` : ''}
          ${selBldg.hp < selBldg.maxHp ? `<button class="ctx-btn ${selBldg.repairing ? 'active' : ''}" id="ctxRepair">🔧 ${selBldg.repairing ? 'กำลังซ่อม' : 'ซ่อม'}</button>` : ''}
          ${selBldg.type !== 'hq' ? `<button class="ctx-btn danger" id="ctxSell">💰 รื้อ</button>` : ''}
          <button class="ctx-btn" id="ctxCloseBldg">✕</button>
        </div>
      `;
      if ($('ctxUpg')) $('ctxUpg').onclick = () => { this.game.upgradeBuilding(selBldg); this.renderContextBar(); };
      if ($('ctxRally')) $('ctxRally').onclick = () => { this.uiState.rallyMode = true; this.pushAlert('🚩 แตะจุดบนแผนที่เพื่อตั้งจุดรวมพล', 'info'); this.renderContextBar(); };
      if ($('ctxRepair')) $('ctxRepair').onclick = () => { selBldg.repairing = !selBldg.repairing; this.renderContextBar(); };
      if ($('ctxSell')) $('ctxSell').onclick = () => { this.game.sellBuilding(selBldg); this.renderContextBar(); };
      if ($('ctxCloseBldg')) $('ctxCloseBldg').onclick = () => { this.game.selectedBuildingId = null; this.renderContextBar(); };
      return;
    }

    bar.classList.add('hidden');
  }

  syncHud() {
    if (!this.game.running) return;
    const p = this.game.players[1];
    if (!p) return;

    $('hudCredits').textContent = `$${Math.floor(p.credits).toLocaleString()}`;
    const pwrNet = p.powerProduced - p.powerConsumed;
    const pwrEl = $('hudPower');
    pwrEl.textContent = `⚡${pwrNet >= 0 ? '+' : ''}${pwrNet}`;
    pwrEl.title = `พลังงาน ${p.powerProduced}/${p.powerConsumed}`;
    pwrEl.classList.toggle('low', p.lowPower);

    const myUnits = this.game.units.filter(u => u.owner === 1 && u.hp > 0).length;
    $('hudArmy').textContent = `⚔ ${myUnits}`;
    $('hudTier').textContent = `T${this.game.getTechTier(1)}`;

    // Peace Countdown Pill
    const peaceEl = $('hudPeace');
    if (peaceEl) {
      if (this.game.peaceTimer > 0) {
        const pm = Math.floor(this.game.peaceTimer / 60);
        const ps = Math.floor(this.game.peaceTimer % 60);
        peaceEl.textContent = `🕊️ ${pm}:${String(ps).padStart(2, '0')}`;
        peaceEl.classList.remove('hidden');
      } else {
        peaceEl.classList.add('hidden');
      }
    }

    const deg = Math.round((this.game.terrain.windAngle * 180) / Math.PI);
    if ($('windArrow')) $('windArrow').style.transform = `rotate(${deg}deg)`;

    const mins = Math.floor(this.game.time / 60);
    const secs = Math.floor(this.game.time % 60);
    if ($('hudClock')) $('hudClock').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    // Defense Wave Banner
    const waveBar = $('defenseWaveBar');
    if (this.game.options.mode === 'defense') {
      waveBar.classList.remove('hidden');
      const ds = this.game.defenseState;
      const enemiesLeft = this.game.units.filter(u => u.owner === 2 && u.hp > 0).length;
      if (ds.inWave) {
        $('waveText').textContent = `🚨 ระลอก ${ds.wave}/${ds.totalWaves} • เหลือ ${enemiesLeft}`;
        $('btnSkipPrep').classList.add('hidden');
      } else {
        $('waveText').textContent = `🏰 เตรียมฐานรับระลอก ${ds.wave + 1}/${ds.totalWaves} (${Math.ceil(ds.prepTimer)}วิ)`;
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

    if (this.uiState.drawerOpen) this.renderDrawerItems();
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
            this._setDrawerOpen(!this.isMobileViewport());
            this._setMinimapOpen(!this.isMobileViewport());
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
    while (feed.children.length > (this.isMobileViewport() ? 2 : 3)) feed.lastChild.remove();
    setTimeout(() => { item.classList.add('fade'); setTimeout(() => item.remove(), 400); }, 4200);
  }

  handleGameOver(winner, stats) {
    this.sound.stopWarDrums();
    const isWin = winner === 1;
    $('goTitle').textContent = isWin ? '🏆 ชัยชนะแห่งจอมทัพ!' : '💀 ฐานบัญชาการถูกทำลาย';
    $('goTitle').className = isWin ? 'go-win' : 'go-loss';
    $('goSubtitle').textContent = isWin
      ? 'ศัตรูถูกพิชิตโดยสมบูรณ์ อาณาจักรของนายท่านมั่นคงเกรียงไกร!'
      : 'กองทัพข้าศึกเจาะแนวป้องกันสำเร็จ ปรับแผนผังฐานแล้วกลับมาแก้มือกันใหม่ครับ!';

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

  _sendServerHeartbeat(sleeping = false) {
    try {
      fetch('api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoBot: false, sleeping: Boolean(sleeping) }),
        keepalive: true,
      }).catch(() => {});
    } catch (_) {}
  }

  _initAutoSleep() {
    const onActivity = () => {
      this._lastUserActivity = performance.now();
      if (this._sleeping && !document.hidden) this._wakeFromSleep();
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
        this._lastUserActivity = n;
      }
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._enterSleep('hidden');
      } else if (this._sleeping) {
        this._wakeFromSleep();
      } else {
        this._lastUserActivity = performance.now();
        this._lastFrame = performance.now();
      }
    });

    window.addEventListener('pagehide', () => {
      this._sendServerHeartbeat(true);
    });
  }

  _ensureSleepOverlay() {
    let el = document.getElementById('ironSleepOverlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ironSleepOverlay';
    el.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:99999', 'display:none',
      'align-items:center', 'justify-content:center', 'flex-direction:column',
      'gap:14px', 'background:rgba(10,12,20,0.86)', 'backdrop-filter:blur(8px)',
      'color:#f1f5f9', 'font-family:system-ui,-apple-system,sans-serif',
      'text-align:center', 'padding:24px', 'cursor:pointer'
    ].join(';');
    el.innerHTML = `
      <div style="font-size:48px;line-height:1;">💤</div>
      <div style="font-size:20px;font-weight:700;color:#f59e0b;">โหมดพักประหยัดพลังงาน (Sleep Mode)</div>
      <div style="font-size:14px;color:#cbd5e1;max-width:360px;line-height:1.5;">
        หยุดการเรนเดอร์ 3D และพักสมรภูมิชั่วคราวเพื่อประหยัด RAM และแบตเตอรี่
      </div>
      <button type="button" style="margin-top:6px;padding:10px 22px;border-radius:999px;border:1px solid rgba(245,158,11,0.5);background:rgba(245,158,11,0.18);color:#fde68a;font-size:14px;font-weight:700;cursor:pointer;">
        ▶ แตะหรือกดปุ่มใดก็ได้เพื่อเล่นต่อ
      </button>
    `;
    el.addEventListener('click', () => this._wakeFromSleep());
    document.body.appendChild(el);
    return el;
  }

  _enterSleep(reason = 'idle') {
    if (this._sleeping) return;
    this._sleeping = true;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._sleepPausedGame = false;
    if (this.game && this.game.running && !this.game.paused && !this.game.winner) {
      this.toggleTacticalPause(true);
      this._sleepPausedGame = true;
    }
    try {
      if (this.sound && this.sound.ctx && this.sound.ctx.state === 'running') {
        this.sound.ctx.suspend().catch(() => {});
      }
    } catch (_) {}
    this._sendServerHeartbeat(true);
    const el = this._ensureSleepOverlay();
    el.style.display = 'flex';
  }

  _wakeFromSleep() {
    if (!this._sleeping) return;
    this._sleeping = false;
    this._lastUserActivity = performance.now();
    this._lastFrame = performance.now();
    const el = document.getElementById('ironSleepOverlay');
    if (el) el.style.display = 'none';
    if (this._sleepPausedGame) {
      this._sleepPausedGame = false;
      if (this.game && this.game.running && this.game.paused) {
        this.toggleTacticalPause(false);
      }
    }
    try {
      if (this.sound && this.sound.ctx && this.sound.ctx.state === 'suspended') {
        this.sound.ctx.resume().catch(() => {});
      }
    } catch (_) {}
    this._sendServerHeartbeat(false);
    if (!this._rafId) {
      this._rafId = requestAnimationFrame(() => this._loop());
    }
  }

  _loop() {
    if (this._sleeping) {
      this._rafId = null;
      return;
    }
    const now = performance.now();
    if (now - this._lastUserActivity >= this.IDLE_SLEEP_MS) {
      this._enterSleep('idle');
      return;
    }
    const dt = (now - this._lastFrame) / 1000;
    this._lastFrame = now;

    if (this.game.running) {
      this.input.updateKeyboardPan(dt);
      this.game.update(dt);
      this.renderer.render(this.game, this.uiState);
    } else if (this.renderer.renderShowcase) {
      this.renderer.renderShowcase(dt);
    }

    this._heartbeatTimer += Math.min(0.1, Math.max(0, dt));
    if (this._heartbeatTimer >= 60) {
      this._heartbeatTimer = 0;
      this._sendServerHeartbeat(false);
    }
    this._rafId = requestAnimationFrame(() => this._loop());
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__IRON_DOMINION__ = new GameApp();
});
