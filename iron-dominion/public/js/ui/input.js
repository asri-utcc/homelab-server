// Unified Mobile Touch (Pan, Pinch-Zoom, Box-Select, Wall-Drag, Ghost Confirm) + Desktop Mouse/Keyboard Input
import { BUILDINGS, TILE_SIZE } from '../config/catalog.js';
import { getWallLineTiles } from '../engine/pathfinding.js';

export class InputController {
  constructor(canvas, minimapCanvas, game, renderer, uiState, callbacks = {}) {
    this.canvas = canvas;
    this.miniCanvas = minimapCanvas;
    this.game = game;
    this.renderer = renderer;
    this.uiState = uiState;
    this.callbacks = callbacks;

    this.pointers = new Map(); // pointerId -> { x, y }
    this.dragStart = null;
    this.isDragging = false;
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1;
    this.wallStartTile = null;
    this.lastTapTime = 0;
    this.lastTapPos = { x: 0, y: 0 };
    this.keys = new Set();

    this._bindCanvas();
    this._bindMinimap();
    this._bindKeyboard();
  }

  _bindCanvas() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      this.game.sound.unlock();
      if (!this.game.running) return;
      c.setPointerCapture(e.pointerId);
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.pointers.set(e.pointerId, { x: sx, y: sy });

      // Pinch zoom start (2 fingers)
      if (this.pointers.size === 2) {
        const pts = Array.from(this.pointers.values());
        this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.pinchStartZoom = this.game.camera.zoom;
        this.uiState.boxSelect = null;
        this.wallStartTile = null;
        return;
      }

      const world = this.renderer.screenToWorld(sx, sy, this.game.camera);
      this.uiState.pointerWorld = world;
      this.dragStart = { sx, sy, wx: world.x, wy: world.y, camX: this.game.camera.x, camY: this.game.camera.y, button: e.button, pointerType: e.pointerType };
      this.isDragging = false;

      // Desktop Right-Click immediate tactical command
      if (e.button === 2) {
        if (this.uiState.placingBuilding || this.uiState.targetingPower) {
          this.callbacks.cancelMode?.();
        } else {
          this._issueContextCommand(world.x, world.y, false);
        }
        return;
      }

      // Wall-drag start
      if (this.uiState.placingBuilding && BUILDINGS[this.uiState.placingBuilding]?.draggableLine) {
        const tx = Math.floor(world.x / TILE_SIZE);
        const ty = Math.floor(world.y / TILE_SIZE);
        this.wallStartTile = { tx, ty };
        this.uiState.wallLineTiles = [{ tx, ty }];
        return;
      }

      // Single building placement preview move
      if (this.uiState.placingBuilding) {
        const def = BUILDINGS[this.uiState.placingBuilding];
        this.uiState.ghostTile = {
          tx: Math.floor(world.x / TILE_SIZE - def.w * 0.5 + 0.5),
          ty: Math.floor(world.y / TILE_SIZE - def.h * 0.5 + 0.5)
        };
        return;
      }

      // Targeting Superweapon / Hero Skill / Tactical Power
      if (this.uiState.targetingPower) {
        this._executeTargeting(world.x, world.y);
        return;
      }
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.game.running) return;
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const world = this.renderer.screenToWorld(sx, sy, this.game.camera);
      this.uiState.pointerWorld = world;

      // Hover ghost update on desktop
      if (this.uiState.placingBuilding && this.pointers.size === 0) {
        const def = BUILDINGS[this.uiState.placingBuilding];
        this.uiState.ghostTile = {
          tx: Math.floor(world.x / TILE_SIZE - def.w * 0.5 + 0.5),
          ty: Math.floor(world.y / TILE_SIZE - def.h * 0.5 + 0.5)
        };
        return;
      }

      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: sx, y: sy });

      // 2-Finger Pinch Zoom + Pan
      if (this.pointers.size === 2) {
        const pts = Array.from(this.pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.pinchStartDist > 10) {
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const midY = (pts[0].y + pts[1].y) * 0.5;
          const before = this.renderer.screenToWorld(midX, midY, this.game.camera);
          const nextZoom = Math.max(0.45, Math.min(3.2, this.pinchStartZoom * (dist / this.pinchStartDist)));
          this.game.camera.zoom = nextZoom;
          this.game.camera.x = before.x - midX / nextZoom;
          this.game.camera.y = before.y - midY / nextZoom;
          this.game.clampCamera(this.renderer.width, this.renderer.height);
        }
        return;
      }

      if (!this.dragStart) return;
      const moveDist = Math.hypot(sx - this.dragStart.sx, sy - this.dragStart.sy);
      if (moveDist > 9) this.isDragging = true;

      // Wall-drag drawing
      if (this.wallStartTile && this.uiState.placingBuilding) {
        const tx = Math.floor(world.x / TILE_SIZE);
        const ty = Math.floor(world.y / TILE_SIZE);
        this.uiState.wallLineTiles = getWallLineTiles(this.wallStartTile.tx, this.wallStartTile.ty, tx, ty);
        return;
      }

      // Single building drag to position cleanly on touch!
      if (this.uiState.placingBuilding && this.dragStart.button === 0) {
        const def = BUILDINGS[this.uiState.placingBuilding];
        this.uiState.ghostTile = {
          tx: Math.floor(world.x / TILE_SIZE - def.w * 0.5 + 0.5),
          ty: Math.floor(world.y / TILE_SIZE - def.h * 0.5 + 0.5)
        };
        return;
      }

      if (!this.isDragging) return;

      // Box-select (when boxSelectMode active on mobile OR left-mouse drag on desktop)
      const shouldBoxSelect = this.uiState.boxSelectMode || (this.dragStart.pointerType === 'mouse' && this.dragStart.button === 0);
      if (shouldBoxSelect && this.dragStart.button === 0) {
        this.uiState.boxSelect = { x1: this.dragStart.sx, y1: this.dragStart.sy, x2: sx, y2: sy };
      } else {
        // Camera Pan aligned with 3D yaw angle (1-finger touch drag or middle/right mouse drag)
        const sdx = (sx - this.dragStart.sx) / this.game.camera.zoom;
        const sdy = (sy - this.dragStart.sy) / this.game.camera.zoom;
        const yaw = this.renderer.yawAngle || 0;
        const cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
        const wdx = sdx * cYaw + sdy * sYaw;
        const wdy = -sdx * sYaw + sdy * cYaw;
        this.game.camera.x = this.dragStart.camX - wdx;
        this.game.camera.y = this.dragStart.camY - wdy;
        this.game.clampCamera(this.renderer.width, this.renderer.height);
      }
    });

    const endPointer = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const pos = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);

      if (!this.game.running) return;
      const world = this.renderer.screenToWorld(pos.x, pos.y, this.game.camera);

      // Finish Wall-drag
      if (this.wallStartTile && this.uiState.wallLineTiles) {
        this.game.placeWallLine(1, this.uiState.wallLineTiles, this.uiState.placingBuilding);
        this.wallStartTile = null;
        this.uiState.wallLineTiles = null;
        this.callbacks.onSelectionChange?.();
        this.dragStart = null;
        return;
      }

      // Finish Desktop single building placement on click (Mobile uses Confirm bar for precision, or second tap on ghost)
      if (this.uiState.placingBuilding && this.dragStart && this.dragStart.button === 0) {
        if (this.dragStart.pointerType === 'mouse' && !this.isDragging && this.uiState.ghostTile) {
          const ok = this.game.placeBuilding(1, this.uiState.placingBuilding, this.uiState.ghostTile.tx, this.uiState.ghostTile.ty);
          if (ok && !e.shiftKey) this.callbacks.cancelMode?.();
          this.callbacks.onSelectionChange?.();
        }
        this.dragStart = null;
        return;
      }

      // Finish Box-select
      if (this.uiState.boxSelect) {
        const b = this.uiState.boxSelect;
        const p1 = this.renderer.screenToWorld(Math.min(b.x1, b.x2), Math.min(b.y1, b.y2), this.game.camera);
        const p2 = this.renderer.screenToWorld(Math.max(b.x1, b.x2), Math.max(b.y1, b.y2), this.game.camera);
        this._selectUnitsInRect(p1.x, p1.y, p2.x, p2.y);
        this.uiState.boxSelect = null;
        this.uiState.boxSelectMode = false;
        this.callbacks.onSelectionChange?.();
        this.dragStart = null;
        return;
      }

      // Single Tap / Click
      if (this.dragStart && !this.isDragging && this.dragStart.button === 0 && !this.uiState.targetingPower) {
        this._handleTap(world.x, world.y, pos.x, pos.y);
      }
      this.dragStart = null;
    };

    c.addEventListener('pointerup', endPointer);
    c.addEventListener('pointercancel', endPointer);

    // Mouse Wheel Zoom
    c.addEventListener('wheel', (e) => {
      if (!this.game.running) return;
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const before = this.renderer.screenToWorld(sx, sy, this.game.camera);
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.max(0.45, Math.min(3.2, this.game.camera.zoom * factor));
      this.game.camera.zoom = nextZoom;
      this.game.camera.x = before.x - sx / nextZoom;
      this.game.camera.y = before.y - sy / nextZoom;
      this.game.clampCamera(this.renderer.width, this.renderer.height);
    }, { passive: false });
  }

  _handleTap(wx, wy, sx, sy) {
    const g = this.game;

    // Repair / Sell quick tools
    if (this.uiState.toolMode === 'repair' || this.uiState.toolMode === 'sell') {
      const b = this._pickBuildingAt(wx, wy, 1);
      if (b) {
        if (this.uiState.toolMode === 'repair') {
          b.repairing = !b.repairing;
          g.notify(b.repairing ? `🔧 กำลังซ่อม ${b.name}` : `หยุดซ่อม ${b.name}`, 'info');
          g.sound.play('ui_click');
        } else {
          g.sellBuilding(b);
        }
        this.callbacks.onSelectionChange?.();
        return;
      }
    }

    // Attack-Move mode active
    if (this.uiState.attackMoveMode && g.selectedUnitIds.size > 0) {
      g.commandSelectedMove(wx, wy, true);
      this.uiState.attackMoveMode = false;
      this.callbacks.onSelectionChange?.();
      return;
    }

    // Rally point placement mode
    if (this.uiState.rallyMode) {
      const sb = g.getSelectedBuilding();
      if (sb) {
        sb.rallyX = wx;
        sb.rallyY = wy;
        g.pings.push({ x: wx, y: wy, color: '#ffd166', life: 0.7, maxLife: 0.7 });
        g.notify('🚩 ตั้งจุดรวมพลเรียบร้อย!', 'info');
        g.sound.play('order');
      }
      this.uiState.rallyMode = false;
      this.callbacks.onSelectionChange?.();
      return;
    }

    // Check friendly unit hit first
    const hitFriendlyUnit = this._pickUnitAt(wx, wy, 1);
    if (hitFriendlyUnit) {
      const now = performance.now();
      const isDoubleTap = (now - this.lastTapTime < 360) && Math.hypot(sx - this.lastTapPos.x, sy - this.lastTapPos.y) < 35;
      this.lastTapTime = now;
      this.lastTapPos = { x: sx, y: sy };

      g.selectedBuildingId = null;
      g.selectedUnitIds.clear();
      if (isDoubleTap) {
        // Select ALL friendly units of this type!
        for (const u of g.units) {
          if (u.owner === 1 && u.hp > 0 && u.type === hitFriendlyUnit.type) {
            g.selectedUnitIds.add(u.id);
          }
        }
        g.notify(`เลือกหน่วย ${hitFriendlyUnit.name} ทั้งหมด (${g.selectedUnitIds.size})`, 'info');
      } else {
        g.selectedUnitIds.add(hitFriendlyUnit.id);
      }
      g.sound.play('ui_click');
      this.callbacks.onSelectionChange?.();
      return;
    }

    // Check enemy unit / enemy or neutral building when units are selected -> Attack or Engineer Capture!
    if (g.selectedUnitIds.size > 0) {
      const hitEnemyUnit = this._pickUnitAt(wx, wy, 2);
      if (hitEnemyUnit) {
        g.commandSelectedTarget(hitEnemyUnit);
        return;
      }
      const hitAnyBldg = this._pickBuildingAt(wx, wy, null);
      if (hitAnyBldg && hitAnyBldg.owner !== 1) {
        g.commandSelectedTarget(hitAnyBldg);
        return;
      }
      // If selected unit is an Engineer and tapped damaged friendly building -> repair!
      if (hitAnyBldg && hitAnyBldg.owner === 1 && g.getSelectedUnits().some(u => u.isEngineer) && hitAnyBldg.hp < hitAnyBldg.maxHp) {
        g.commandSelectedTarget(hitAnyBldg);
        return;
      }
    }

    // Check friendly building hit -> Select building
    const hitFriendlyBldg = this._pickBuildingAt(wx, wy, 1);
    if (hitFriendlyBldg) {
      g.selectedUnitIds.clear();
      g.selectedBuildingId = hitFriendlyBldg.id;
      g.sound.play('ui_click');
      this.callbacks.onSelectionChange?.();
      return;
    }

    // Empty ground tap: if units selected -> Move there (Mobile-friendly 1-tap move!)
    if (g.selectedUnitIds.size > 0) {
      g.commandSelectedMove(wx, wy, false);
      return;
    }

    // Otherwise clear building selection
    g.selectedBuildingId = null;
    this.callbacks.onSelectionChange?.();
  }

  _issueContextCommand(wx, wy, forceAttackMove) {
    const g = this.game;
    const sb = g.getSelectedBuilding();
    if (sb && sb.owner === 1 && BUILDINGS[sb.type]?.produces && g.selectedUnitIds.size === 0) {
      sb.rallyX = wx; sb.rallyY = wy;
      g.pings.push({ x: wx, y: wy, color: '#ffd166', life: 0.7, maxLife: 0.7 });
      g.sound.play('order');
      return;
    }
    if (g.selectedUnitIds.size === 0) return;

    const hitEnemyU = this._pickUnitAt(wx, wy, 2);
    if (hitEnemyU) { g.commandSelectedTarget(hitEnemyU); return; }
    const hitB = this._pickBuildingAt(wx, wy, null);
    if (hitB && (hitB.owner !== 1 || g.getSelectedUnits().some(u => u.isEngineer))) {
      g.commandSelectedTarget(hitB);
      return;
    }
    g.commandSelectedMove(wx, wy, forceAttackMove);
  }

  _executeTargeting(wx, wy) {
    const tp = this.uiState.targetingPower;
    const g = this.game;
    if (tp.kind === 'superweapon') {
      g.triggerSuperweapon(1, wx, wy);
    } else if (tp.kind === 'tactical') {
      g.triggerTacticalPower(1, tp.id, wx, wy);
    } else if (tp.kind === 'hero') {
      const hero = g.units.find(u => u.owner === 1 && u.isHero && u.hp > 0);
      if (hero) g.triggerHeroSkill(hero, tp.skillIdx, wx, wy);
    }
    this.callbacks.cancelMode?.();
  }

  _pickUnitAt(wx, wy, ownerFilter) {
    let best = null, bestD = 26;
    for (const u of this.game.units) {
      if (u.hp <= 0) continue;
      if (ownerFilter !== null && u.owner !== ownerFilter) continue;
      if (u.owner === 2 && (!this.game.fog.isVisibleWorld(u.x, u.y) || u.stealthed)) continue;
      const d = Math.hypot(u.x - wx, u.y - wy);
      if (d < Math.max(u.radius + 10, bestD)) { bestD = d; best = u; }
    }
    return best;
  }

  _pickBuildingAt(wx, wy, ownerFilter) {
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    const b = this.game.pathfinder.occ[ty * this.game.mapData.cols + tx];
    if (!b || b.hp <= 0) return null;
    if (ownerFilter !== null && b.owner !== ownerFilter) return null;
    if (b.owner === 2 && !this.game.fog.isVisibleWorld(b.x, b.y)) return null;
    return b;
  }

  _selectUnitsInRect(x1, y1, x2, y2) {
    const g = this.game;
    g.selectedBuildingId = null;
    g.selectedUnitIds.clear();
    const combatFirst = [];
    const allFound = [];
    for (const u of g.units) {
      if (u.owner !== 1 || u.hp <= 0) continue;
      if (u.x >= x1 && u.x <= x2 && u.y >= y1 && u.y <= y2) {
        allFound.push(u);
        if (!u.isHarvester) combatFirst.push(u);
      }
    }
    const list = combatFirst.length > 0 ? combatFirst : allFound;
    for (const u of list) g.selectedUnitIds.add(u.id);
    if (list.length > 0) g.sound.play('ui_click');
  }

  _bindMinimap() {
    if (!this.miniCanvas) return;
    let dragging = false;
    const jump = (e) => {
      if (!this.game.running || !this.game.terrain) return;
      const rect = this.miniCanvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      this.game.centerCameraOn(nx * this.game.terrain.width, ny * this.game.terrain.height, this.renderer.width, this.renderer.height);
    };
    this.miniCanvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dragging = true;
      this.miniCanvas.setPointerCapture(e.pointerId);
      jump(e);
    });
    this.miniCanvas.addEventListener('pointermove', (e) => {
      if (dragging) jump(e);
    });
    this.miniCanvas.addEventListener('pointerup', () => {
      dragging = false;
      this.callbacks.onMinimapTap?.();
    });
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      this.keys.add(e.code);
      if (!this.game.running) return;
      if (e.code === 'Escape') {
        if (this.uiState.placingBuilding || this.uiState.targetingPower || this.uiState.toolMode) {
          this.callbacks.cancelMode?.();
        } else {
          this.game.selectedUnitIds.clear();
          this.game.selectedBuildingId = null;
          this.callbacks.onSelectionChange?.();
        }
      } else if (e.code === 'KeyA' && this.game.selectedUnitIds.size > 0) {
        this.uiState.attackMoveMode = true;
        this.callbacks.onSelectionChange?.();
      } else if (e.code === 'KeyX') {
        for (const u of this.game.getSelectedUnits()) { u.path = []; u.targetId = null; u.attackMoveTarget = null; }
      } else if (e.code === 'Space') {
        e.preventDefault();
        this.callbacks.onTogglePause?.();
      } else if (e.code === 'KeyH') {
        const hq = this.game.buildings.find(b => b.owner === 1 && b.type === 'hq');
        if (hq) this.game.centerCameraOn(hq.x, hq.y, this.renderer.width, this.renderer.height);
      } else if (e.code === 'KeyQ' && this.renderer.rotateCamera) this.renderer.rotateCamera(-Math.PI / 4);
      else if (e.code === 'KeyE' && this.renderer.rotateCamera) this.renderer.rotateCamera(Math.PI / 4);
      else if (e.code === 'Digit1') this.game.setFormation('standard');
      else if (e.code === 'Digit2') this.game.setFormation('wedge');
      else if (e.code === 'Digit3') this.game.setFormation('phalanx');
      else if (e.code === 'Digit4') this.game.setFormation('dispersed');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  updateKeyboardPan(dt) {
    if (!this.game.running || this.keys.size === 0) return;
    const spd = (560 / this.game.camera.zoom) * dt;
    let sx = 0, sy = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) sy -= spd;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) sy += spd;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) sx -= spd;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) sx += spd;
    if (sx !== 0 || sy !== 0) {
      const yaw = this.renderer.yawAngle || 0;
      const cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
      this.game.camera.x += sx * cYaw + sy * sYaw;
      this.game.camera.y += -sx * sYaw + sy * cYaw;
      this.game.clampCamera(this.renderer.width, this.renderer.height);
    }
  }
}
