// Valoria Online v4.0 — Royal Baroque Filigree & Illuminated Parchment UI Modals
// HD Pixel-Art Icons, 72-Skill Tree, Class Traits, Monster Card Socketing, Equipment Sets,
// Baked World Map Previews, 108 Monster Bestiary, Auto-Bot, Blacksmith +15 & Cloud Saves.

import { CLASSES, ELEMENTS, MERCENARIES } from './data/classes.js';
import {
  ITEMS, RARITIES, EQUIP_SLOTS, EQUIP_SETS, SHOP_STOCK, CRAFT_RECIPES,
  getEquipEffectiveStats, getEnhanceCost, getEnhanceRate
} from './data/items.js';
import { ZONES, ZONE_MAP, MAPS } from './data/maps.js';
import { MONSTERS, MONSTER_LIST, TOTAL_MONSTERS, getMonstersByZone } from './data/monsters.js';
import { STORY_QUESTS, CONTRACT_TEMPLATES, CODEX_MILESTONES } from './data/quests.js';
import { getLang, setLang, pickName } from './data/i18n.js';
import {
  computeDerivedStats, expForLevel, expForJobLevel, getCodexCount,
  equipItem, unequipSlot, autoEquipBest, enhanceEquipment, craftRecipe,
  socketCard, unsocketCard,
  switchClass, respecHero, acceptContract, claimContract, claimStoryQuest,
  refreshContractBoard, getContractProgress, addItemToBag, removeStackItem,
  toggleMercenary, autoAllocateRecommendedStats, autoAllocateRecommendedSkills,
  saveToSlot, listAllSaves, loadFromSlot, deleteSlot, migrateState
} from './engine/state.js';
import { renderMonsterDataUrl, renderHeroPortraitUrl, getBakedMap } from './engine/sprites.js';
import { itemIconUrl, skillIconUrl, actionIconUrl } from './engine/art-icons.js';
import { sfx } from './engine/audio.js';

const monsterThumbCache = new Map();
function getMonsterThumb(m) {
  if (!monsterThumbCache.has(m.id)) monsterThumbCache.set(m.id, renderMonsterDataUrl(m, 68));
  return monsterThumbCache.get(m.id);
}

const mapPreviewCache = new Map();
function getMapPreviewUrl(zoneId) {
  if (!mapPreviewCache.has(zoneId)) {
    const mp = MAPS[zoneId];
    if (!mp) return '';
    const baked = getBakedMap(mp);
    mapPreviewCache.set(zoneId, baked.minimap.toDataURL());
  }
  return mapPreviewCache.get(zoneId);
}

function statPillsHtml(stats, affixes = [], cardId = null) {
  const labels = {
    hp: 'HP', mp: 'SP', atk: 'ATK', matk: 'MATK', def: 'DEF', mdef: 'MDEF',
    spd: 'ASPD', crit: 'CRIT%', evade: 'FLEE%', lifesteal: 'LS%', goldPct: 'Silver%', expPct: 'EXP%'
  };
  let html = '';
  for (const [k, v] of Object.entries(stats || {})) {
    if (!v) continue;
    html += `<span class="item-stat-pill">${labels[k] || k} +${v}</span>`;
  }
  for (const af of affixes || []) {
    html += `<span class="affix-pill">✦ ${af.label} +${af.value}${af.suffix || ''}</span>`;
  }
  if (cardId && ITEMS[cardId]) {
    html += `<span class="card-pill">🃏 ${pickName(ITEMS[cardId])}</span>`;
  }
  return html;
}

function pxItemImg(item, size = 34) {
  return `<img class="px-item-ico" src="${itemIconUrl(item)}" alt="${item?.name || ''}" style="width:${size}px;height:${size}px" />`;
}

function rarityBorderStyle(rarity) {
  const r = RARITIES[rarity] || RARITIES.common;
  return `border-left:4px solid ${r.color}`;
}

export class GameUI {
  constructor(app) {
    this.app = app;
    this.activeModal = null;
    this.extra = null;
    this.bagTab = 'equip';
    this.forgeTab = 'enhance';
    this.forgeSelectedUid = null;
    this.shopFilter = 'all';
    this.codexFilterZone = 'all';
    this.codexSearch = '';
    this.codexSelectedId = null;

    document.getElementById('btnCloseModal').addEventListener('click', () => this.close());
    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') this.close();
    });
  }

  open(modalKey, extra = null) {
    this.activeModal = modalKey;
    this.extra = extra;
    document.getElementById('modalBackdrop').classList.remove('hidden');
    sfx.click();
    this.renderCurrentModal();
  }

  close() {
    this.activeModal = null;
    document.getElementById('modalBackdrop').classList.add('hidden');
  }

  renderCurrentModal() {
    if (!this.activeModal) return;
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    const st = this.app.state;

    if (!st && this.activeModal !== 'saves') { this.close(); return; }

    switch (this.activeModal) {
      case 'stats':     this.renderStatsModal(titleEl, bodyEl); break;
      case 'skills':    this.renderSkillsModal(titleEl, bodyEl, 'skills'); break;
      case 'class':     this.renderSkillsModal(titleEl, bodyEl, 'class'); break;
      case 'party':     this.renderPartyModal(titleEl, bodyEl); break;
      case 'bag':       this.renderBagModal(titleEl, bodyEl); break;
      case 'bot':       this.renderBotModal(titleEl, bodyEl); break;
      case 'contracts': this.renderContractsModal(titleEl, bodyEl); break;
      case 'codex':     this.renderCodexModal(titleEl, bodyEl); break;
      case 'map':       this.renderMapModal(titleEl, bodyEl); break;
      case 'forge':     this.renderForgeModal(titleEl, bodyEl); break;
      case 'shop':      this.renderShopModal(titleEl, bodyEl); break;
      case 'inn':       this.renderInnModal(titleEl, bodyEl); break;
      case 'npc':       this.renderNpcTalkModal(titleEl, bodyEl, this.extra); break;
      case 'saves':     this.renderSavesModal(titleEl, bodyEl); break;
    }
  }

  // ==================== 1. CHARACTER STATS (C), CLASS TRAIT, SETS & MERCENARIES ====================
  renderStatsModal(titleEl, bodyEl) {
    const st = this.app.state;
    const h = st.hero;
    const cls = CLASSES[h.classId] || CLASSES.swordsman;
    const d = computeDerivedStats(st);
    const needBase = expForLevel(h.lv);
    const needJob = expForJobLevel(h.jobLv || 1);

    titleEl.textContent = `Character Status — ${h.name}`;
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div style="display:flex;align-items:center;gap:12px">
          <img src="${renderHeroPortraitUrl(h.classId, null, 72, d.tierLevel, st.equipment)}" class="modal-hero-portrait" />
          <div>
            <div style="font-size:17px;font-weight:900">${h.name} · <strong style="color:var(--gold-hi)">${d.jobTitle}</strong></div>
            <div style="font-size:12px;color:#cfe0ff">Base Lv.${h.lv} (${Math.floor((h.exp / needBase) * 100)}%) · Job Lv.${h.jobLv || 1} (${Math.floor(((h.jobExp || 0) / needJob) * 100)}%) · Guild Rank ${d.guildRank.rank} (${d.guildRank.title})</div>
            ${cls.trait ? `<div style="font-size:11.5px;color:#ffe699;margin-top:3px"><strong>${cls.trait.icon} ${cls.trait.name}:</strong> ${cls.trait.desc}</div>` : ''}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${h.statPoints > 0 ? `<button class="btn btn-emerald btn-sm" id="btnAutoStats">⚡ Auto-Allocate (+${h.statPoints})</button>` : ''}
          <button class="btn btn-gold btn-sm" id="btnAutoEquipFromStats">⚡ Auto-Equip Best</button>
          <button class="btn btn-cream btn-sm" id="btnOpenBagFromStats">Bag &amp; Cards</button>
        </div>
      </div>

      ${d.activeSets.length ? `
        <div class="p-card p-card-highlight">
          <div style="font-weight:800;font-size:13px;color:var(--navy-top);margin-bottom:6px">⚜️ Active Equipment Set Bonuses</div>
          <div class="two-col">
            ${d.activeSets.map((s) => `
              <div class="item-card" style="padding:8px 10px">
                <div class="item-head">
                  <span class="item-title">${s.name}</span>
                  <span class="item-stat-pill">${s.count} Pieces Active</span>
                </div>
                <div class="item-stats">
                  <span class="affix-pill">2-pc: ${Object.entries(s.bonus2).map(([k, v]) => `${k.toUpperCase()} +${v}`).join(', ')}</span>
                  ${s.count >= 3 ? `<span class="card-pill">3-pc: ${Object.entries(s.bonus3).map(([k, v]) => `${k.toUpperCase()} +${v}`).join(', ')}</span>` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="two-col">
        <div class="p-card">
          <h3 class="card-h3">Primary Attributes <span class="pts-tag">Points: ${h.statPoints}</span></h3>
          ${[
            ['str', 'STR', 'Melee ATK, Max HP & Carry Power', d.str],
            ['agi', 'AGI', 'Attack Speed (ASPD), Move SPD & FLEE', d.agi],
            ['vit', 'VIT', 'Max HP, Physical DEF & HP Regen', d.vit],
            ['int', 'INT', 'Magic ATK, Max SP, MDEF & SP Regen', d.int],
            ['dex', 'DEX', 'HIT Accuracy, Ranged/Cast Speed & CDR', d.dex],
            ['luk', 'LUK', 'CRIT Rate & Lucky FLEE', d.luk]
          ].map(([k, lbl, desc, val]) => `
            <div class="stat-row-line">
              <div><strong>${lbl}</strong> <span class="stat-sub">— ${desc}</span></div>
              <div style="display:flex;align-items:center;gap:6px">
                <span class="mono">${val}</span>
                <button class="btn btn-gold btn-sm" data-addstat="${k}" ${h.statPoints <= 0 ? 'disabled' : ''}>+1</button>
                <button class="btn btn-cream btn-sm" data-addstat5="${k}" ${h.statPoints < 5 ? 'disabled' : ''}>+5</button>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="p-card">
          <h3 class="card-h3">Combat Power &amp; Sub-Stats</h3>
          <div class="stat-row-line"><span>Max HP / Max SP</span><span class="mono">${d.maxHp.toLocaleString()} / ${d.maxMp.toLocaleString()}</span></div>
          <div class="stat-row-line"><span>ATK / MATK</span><span class="mono">${d.atk} / ${d.matk}</span></div>
          <div class="stat-row-line"><span>DEF / MDEF</span><span class="mono">${d.def} / ${d.mdef}</span></div>
          <div class="stat-row-line"><span>ASPD / Move Speed</span><span class="mono">${d.aspd} / ${d.moveSpeed}</span></div>
          <div class="stat-row-line"><span>CRIT / FLEE / HIT</span><span class="mono">${d.crit}% / ${d.evade}% / ${d.hit}</span></div>
          <div class="stat-row-line"><span>Lifesteal / Skill CDR</span><span class="mono">${Math.round(d.lifesteal * 100)}% / ${Math.round(d.cdReduction * 100)}%</span></div>
          <div class="stat-row-line"><span>Silver Bonus / EXP Bonus</span><span class="mono">+${Math.round(d.goldPct * 100)}% / +${Math.round(d.expPct * 100)}%</span></div>
          <div class="stat-row-line"><span>Monsters Slain / MVPs</span><span class="mono">${st.statsLog.totalKills.toLocaleString()} / ${st.statsLog.bossKills}</span></div>
        </div>
      </div>

      <div class="p-card">
        <h3 class="card-h3">Mercenary Party Companions (F6 – F9 Hotkeys)</h3>
        <div class="two-col">
          ${MERCENARIES.map((mc) => {
            const hired = st.mercenaries.hired.includes(mc.id);
            const active = st.mercenaries.active.includes(mc.id);
            return `
              <div class="item-card">
                <div class="item-head">
                  <div style="display:flex;align-items:center;gap:10px">
                    <img src="${renderHeroPortraitUrl(mc.classId, mc.palette, 52)}" class="merc-card-portrait" />
                    <div>
                      <div class="item-title">${mc.name} <span class="hotkey-inline">[${mc.hotkey}]</span></div>
                      <div class="item-meta">${mc.role} · Req Lv.${mc.unlockLv}</div>
                    </div>
                  </div>
                </div>
                <div class="item-meta">${mc.desc}</div>
                <div class="item-actions">
                  <button class="btn btn-sm ${active ? 'btn-emerald' : hired ? 'btn-navy' : 'btn-gold'}" data-merc="${mc.id}">
                    ${active ? '✓ Deployed (Rest)' : hired ? '⚔ Deploy' : `Recruit (${mc.hireCost} Silver)`}
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-addstat]').forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.addstat;
        if (st.hero.statPoints <= 0) return;
        st.hero.alloc[k] = (st.hero.alloc[k] || 0) + 1;
        st.hero.statPoints -= 1;
        sfx.click();
        this.app.syncHud();
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelectorAll('[data-addstat5]').forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.addstat5;
        if (st.hero.statPoints < 5) return;
        st.hero.alloc[k] = (st.hero.alloc[k] || 0) + 5;
        st.hero.statPoints -= 5;
        sfx.click();
        this.app.syncHud();
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelectorAll('[data-merc]').forEach((btn) => {
      btn.onclick = () => {
        const res = toggleMercenary(st, btn.dataset.merc);
        this.app.toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) {
          sfx.heal();
          this.app.world.syncMercenaries(false);
          this.app.syncHud();
          this.renderCurrentModal();
        }
      };
    });
    bodyEl.querySelector('#btnAutoStats')?.addEventListener('click', () => {
      const spent = autoAllocateRecommendedStats(st);
      if (spent > 0) {
        sfx.levelUp();
        this.app.toast(`Auto-allocated ${spent} Stat Points for ${d.jobTitle}!`, 'ok');
        this.app.syncHud();
        this.renderCurrentModal();
      }
    });
    bodyEl.querySelector('#btnAutoEquipFromStats').onclick = () => {
      const ch = autoEquipBest(st);
      this.app.toast(ch > 0 ? `Auto-equipped ${ch} stronger items!` : 'Best available gear already equipped.', 'ok');
      this.app.syncHud();
      this.renderCurrentModal();
    };
    bodyEl.querySelector('#btnOpenBagFromStats').onclick = () => this.open('bag');
  }

  // ==================== 1B. MERCENARY PARTY COMPANIONS MODAL ====================
  renderPartyModal(titleEl, bodyEl) {
    const st = this.app.state;
    const stance = st.mercenaries?.stance || 'assist';
    const activeCount = st.mercenaries?.active?.length || 0;

    titleEl.textContent = `Mercenary Party Companions (${activeCount}/4 Active)`;
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>
          <div style="font-size:15px;font-weight:900">Your Optional AI Battle Companions</div>
          <div style="font-size:12px;color:#cfe0ff">Mercenaries (like <strong>Sir Roland</strong>) are AI party partners you can deploy or dismiss anytime. Want to adventure solo? Simply click <strong>Dismiss</strong>!</div>
        </div>
        ${activeCount > 0 ? `<button class="btn btn-crimson btn-sm" id="btnDismissAllMercs">Dismiss All</button>` : ''}
      </div>

      <div class="p-card">
        <h3 class="card-h3">Companion Combat Stance</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${[
            ['assist',     '🛡️ Assist Hero',    'Attacks your target & defends you when hit (Recommended)'],
            ['aggressive', '⚔️ Aggressive',     'Proactively engages nearby monsters automatically'],
            ['follow',     '🤝 Follow Only',    'Stays peacefully in formation (Healers still heal you)']
          ].map(([id, lbl, desc]) => `
            <button class="btn btn-sm ${stance === id ? 'btn-gold' : 'btn-cream'}" data-stance="${id}" title="${desc}">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div class="two-col">
        ${MERCENARIES.map((mc) => {
          const hired = st.mercenaries.hired.includes(mc.id);
          const active = st.mercenaries.active.includes(mc.id);
          return `
            <div class="item-card" style="${active ? 'border-color:#2e9e4b;background:linear-gradient(180deg,#f3fff6,#e3f7e8)' : ''}">
              <div class="item-head">
                <div style="display:flex;align-items:center;gap:10px">
                  <img src="${renderHeroPortraitUrl(mc.classId, mc.palette, 52)}" class="merc-card-portrait" />
                  <div>
                    <div class="item-title">${mc.name} <span class="hotkey-inline">[${mc.hotkey}]</span></div>
                    <div class="item-meta">${mc.role} · Req Lv.${mc.unlockLv} · ${active ? '<strong style="color:#15804b">ACTIVE</strong>' : hired ? 'In Reserve' : `${mc.hireCost} Silver`}</div>
                  </div>
                </div>
              </div>
              <div class="item-meta">${mc.desc}</div>
              <div class="item-actions">
                <button class="btn btn-sm ${active ? 'btn-crimson' : hired ? 'btn-emerald' : 'btn-gold'}" data-partymerc="${mc.id}">
                  ${active ? '✕ Dismiss (Rest)' : hired ? '⚔ Deploy Partner' : `Recruit (${mc.hireCost} Silver)`}
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    bodyEl.querySelector('#btnDismissAllMercs')?.addEventListener('click', () => {
      st.mercenaries.active = [];
      this.app.world.syncMercenaries(false);
      this.app.toast('All mercenaries dismissed — Solo Adventure mode!', 'info');
      this.app.syncHud();
      this.renderCurrentModal();
    });
    bodyEl.querySelectorAll('[data-stance]').forEach((btn) => {
      btn.onclick = () => {
        st.mercenaries.stance = btn.dataset.stance;
        sfx.click();
        this.app.toast(`Party stance set to ${btn.dataset.stance.toUpperCase()}`, 'ok');
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelectorAll('[data-partymerc]').forEach((btn) => {
      btn.onclick = () => {
        const res = toggleMercenary(st, btn.dataset.partymerc);
        this.app.toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) {
          sfx.heal();
          this.app.world.syncMercenaries(false);
          this.app.syncHud();
          this.renderCurrentModal();
        }
      };
    });
  }

  // ==================== 2. AUTO-BOT SETTINGS MODAL (O) ====================
  renderBotModal(titleEl, bodyEl) {
    const st = this.app.state;
    const bot = st.bot;
    if (!Array.isArray(bot.useSkills) || bot.useSkills.length < 7) {
      bot.useSkills = [0, 1, 2, 3, 4, 5, 6].map((i) => bot.useSkills?.[i] !== false);
    }
    const unlocked = this.app.world.getUnlockedActiveSkills(st);

    titleEl.textContent = 'Smart Auto-Bot Tactical AI Console';
    const liveStatus = this.app.world.botStatusText || (bot.enabled ? 'Hunting' : 'Standby');
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>
          <div style="font-size:15.5px;font-weight:900">Smart Auto-Bot: <strong style="color:${bot.enabled ? '#85ff9f' : '#ff998a'}">${bot.enabled ? `ACTIVE (${liveStatus})` : 'STANDBY (OFF)'}</strong></div>
          <div style="font-size:12px;color:#cfe0ff">Obstacle-aware BFS pathfinding, automatic boss-ring dodging, ranged kiting, and smart AoE/buff rotation!</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ${bot.enabled ? 'btn-crimson' : 'btn-emerald'}" id="btnBotToggleBig">${bot.enabled ? '⏹ Stop Auto-Bot (F)' : '▶ Start Auto-Bot (F)'}</button>
          ${st.world.zoneId === 'town' ? `<button class="btn btn-gold" id="btnBotWarpMeadow">Warp to Emerald Meadow</button>` : ''}
        </div>
      </div>

      <div class="p-card p-card-highlight">
        <h3 class="card-h3">1-Tap Smart AI Presets</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${[
            ['quest',    '🎯 Quest Hunter',  'Focuses Story & Contract mobs, smart dodge & kiting'],
            ['balanced', '⚔️ Balanced Farm', 'Fast grinding, avoids lethal MVPs, smart AoE skills'],
            ['safe',     '🛡️ Safe Grind',    'High potion/sit thresholds, anchor leash, cautious'],
            ['boss',     '👑 Boss Hunter',   'Seeks Elites, Mini-Bosses & MVPs with full burst + dodge']
          ].map(([pid, plbl, pdesc]) => `
            <button class="btn btn-sm ${(bot.preset || 'balanced') === pid ? 'btn-gold' : 'btn-navy'}" data-botpreset="${pid}" title="${pdesc}">${plbl}</button>
          `).join('')}
        </div>
      </div>

      <div class="two-col">
        <div class="p-card">
          <h3 class="card-h3">Tactical Combat &amp; Targeting AI</h3>
          <div style="display:flex;flex-direction:column;gap:4px">
            <div class="bot-toggle-row">
              <span>Target Priority Mode</span>
              <select id="selBotMode" class="ro-select">
                <option value="nearest" ${bot.mode === 'nearest' ? 'selected' : ''}>Nearest Reachable Monster</option>
                <option value="quest" ${bot.mode === 'quest' ? 'selected' : ''}>Quest &amp; Contract Targets First</option>
                <option value="leash" ${bot.mode === 'leash' ? 'selected' : ''}>Stay Near Farm Anchor</option>
                <option value="boss" ${bot.mode === 'boss' ? 'selected' : ''}>Hunt Elites, Mini-Bosses &amp; MVPs</option>
              </select>
            </div>
            <label class="bot-toggle-row">
              <span>Smart Telegraph Dodge (Auto-Dash Danger)</span>
              <input type="checkbox" id="chkAutoDodge" ${bot.autoDodge !== false ? 'checked' : ''} />
            </label>
            <label class="bot-toggle-row">
              <span>Smart Ranged Kiting (Archer / Mage)</span>
              <input type="checkbox" id="chkAutoKite" ${bot.autoKite !== false ? 'checked' : ''} />
            </label>
            <label class="bot-toggle-row">
              <span>Smart Skill &amp; AoE Priority Rotation</span>
              <input type="checkbox" id="chkSmartSkills" ${bot.smartSkills !== false ? 'checked' : ''} />
            </label>
            <label class="bot-toggle-row">
              <span>Avoid MVP &amp; Mini-Bosses</span>
              <input type="checkbox" id="chkAvoidBoss" ${bot.avoidBosses ? 'checked' : ''} />
            </label>
            <label class="bot-toggle-row">
              <span>Auto-Cast Ultimate (Smart Timing)</span>
              <input type="checkbox" id="chkUseUlt" ${bot.useUltimate ? 'checked' : ''} />
            </label>
            <label class="bot-toggle-row">
              <span>Poring Pet Auto-Loot Drops</span>
              <input type="checkbox" id="chkAutoPet" ${bot.autoLootPet ? 'checked' : ''} />
            </label>
          </div>

          <h3 class="card-h3" style="margin-top:14px">Auto-Skill Rotation (P1 &amp; P2)</h3>
          <div style="display:flex;flex-direction:column;gap:4px">
            ${[0, 1, 2, 3, 4, 5, 6].map((i) => {
              const sk = unlocked[i];
              const pLbl = i < 4 ? `P1-${i + 1}` : `P2-${i - 3}`;
              return `
                <label class="bot-toggle-row">
                  <span style="display:flex;align-items:center;gap:8px">
                    ${sk ? `<img class="px-item-ico" src="${skillIconUrl(sk)}" style="width:24px;height:24px" />` : `<span class="slot-pill">${pLbl}</span>`}
                    <span><strong style="font-size:12.5px">${sk ? `${pickName(sk)} (SP ${sk.mp})` : `${pLbl} Locked — Unlock in Skills (K)`}</strong></span>
                  </span>
                  <input type="checkbox" data-botsk="${i}" ${bot.useSkills[i] ? 'checked' : ''} ${!sk ? 'disabled' : ''} />
                </label>
              `;
            }).join('')}
          </div>
        </div>

        <div class="p-card">
          <h3 class="card-h3">Auto-Recovery &amp; Survival</h3>
          <div style="display:flex;flex-direction:column;gap:6px">
            <div class="bot-toggle-row">
              <span>Auto HP Potion below <strong id="lblHpPct">${bot.autoHpPct}%</strong></span>
              <input type="range" id="rngHpPct" min="15" max="90" step="5" value="${bot.autoHpPct}" />
            </div>
            <div class="bot-toggle-row">
              <span>Auto SP Potion below <strong id="lblMpPct">${bot.autoMpPct}%</strong></span>
              <input type="range" id="rngMpPct" min="10" max="85" step="5" value="${bot.autoMpPct}" />
            </div>
            <div class="bot-toggle-row">
              <span>Auto Sit &amp; Rest (R) below <strong id="lblSitPct">${bot.autoSitPct}%</strong></span>
              <input type="range" id="rngSitPct" min="0" max="80" step="5" value="${bot.autoSitPct}" />
            </div>
            <div class="bot-toggle-row">
              <span>Emergency Fly Wing below <strong id="lblFlyPct">${bot.autoFlyWingPct}%</strong></span>
              <input type="range" id="rngFlyPct" min="0" max="45" step="2" value="${bot.autoFlyWingPct}" />
            </div>
          </div>

          <div class="p-card p-card-highlight" style="margin-top:14px">
            <div style="font-size:12.5px;font-weight:800;color:var(--navy-top);margin-bottom:8px">Current Field Supplies</div>
            <div class="supply-strip">
              <span><img class="px-item-ico" src="${actionIconUrl('hp')}" style="width:22px;height:22px" /> HP Pots: <strong>${(st.bag.stack.hp_pot_s || 0) + (st.bag.stack.hp_pot_m || 0) + (st.bag.stack.hp_pot_l || 0) + (st.bag.stack.hp_pot_max || 0)}</strong></span>
              <span><img class="px-item-ico" src="${actionIconUrl('mp')}" style="width:22px;height:22px" /> SP Pots: <strong>${(st.bag.stack.mp_pot_s || 0) + (st.bag.stack.mp_pot_m || 0) + (st.bag.stack.mp_pot_l || 0)}</strong></span>
              <span><img class="px-item-ico" src="${actionIconUrl('fly')}" style="width:22px;height:22px" /> Fly Wings: <strong>${st.bag.stack.fly_wing || 0}</strong></span>
            </div>
          </div>
        </div>
      </div>
    `;

    bodyEl.querySelector('#btnBotToggleBig').onclick = () => {
      this.app.world.toggleAutoBot();
      this.renderCurrentModal();
    };
    bodyEl.querySelector('#btnBotWarpMeadow')?.addEventListener('click', () => {
      this.close();
      this.app.world.enterZone('meadow');
      this.app.world.toggleAutoBot(true);
    });
    bodyEl.querySelectorAll('[data-botpreset]').forEach((b) => {
      b.onclick = () => {
        this.app.world.applyBotPreset(b.dataset.botpreset);
        sfx.click();
        this.app.toast(`Applied AI Preset: ${b.dataset.botpreset.toUpperCase()}`, 'ok');
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelector('#selBotMode').onchange = (e) => { bot.mode = e.target.value; };
    bodyEl.querySelector('#chkAutoDodge').onchange = (e) => { bot.autoDodge = e.target.checked; };
    bodyEl.querySelector('#chkAutoKite').onchange = (e) => { bot.autoKite = e.target.checked; };
    bodyEl.querySelector('#chkSmartSkills').onchange = (e) => { bot.smartSkills = e.target.checked; };
    bodyEl.querySelector('#chkAvoidBoss').onchange = (e) => { bot.avoidBosses = e.target.checked; };
    bodyEl.querySelector('#chkUseUlt').onchange = (e) => { bot.useUltimate = e.target.checked; };
    bodyEl.querySelector('#chkAutoPet').onchange = (e) => { bot.autoLootPet = e.target.checked; st.pet.enabled = e.target.checked; this.app.syncHud(); };
    bodyEl.querySelectorAll('[data-botsk]').forEach((el) => {
      el.onchange = () => { bot.useSkills[Number(el.dataset.botsk)] = el.checked; };
    });
    const bindRange = (id, lbl, key) => {
      const el = bodyEl.querySelector(id);
      el.oninput = () => { bot[key] = Number(el.value); bodyEl.querySelector(lbl).textContent = `${el.value}%`; };
    };
    bindRange('#rngHpPct', '#lblHpPct', 'autoHpPct');
    bindRange('#rngMpPct', '#lblMpPct', 'autoMpPct');
    bindRange('#rngSitPct', '#lblSitPct', 'autoSitPct');
    bindRange('#rngFlyPct', '#lblFlyPct', 'autoFlyWingPct');
  }

  // ==================== 3. EQUIPMENT, MONSTER CARDS, SETS & BAG (I) ====================
  renderBagModal(titleEl, bodyEl) {
    const st = this.app.state;
    const d = computeDerivedStats(st);
    const cardEntries = Object.entries(st.bag.stack).filter(([id, qty]) => qty > 0 && ITEMS[id]?.type === 'card');
    const cardTotal = cardEntries.reduce((s, [, q]) => s + q, 0);

    titleEl.textContent = `Equipment, Cards & Bag — ${st.hero.gold.toLocaleString()} Silver`;
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>
          <strong>Equipped Gear (6 Slots)</strong> · ATK ${d.atk} · MATK ${d.matk} · DEF ${d.def} · HP ${d.maxHp}
          ${d.activeSets.length ? `<div style="font-size:11.5px;color:#ffe699;margin-top:2px">⚜️ Active Sets: ${d.activeSets.map((s) => `${s.name} (${s.count}pc)`).join(' · ')}</div>` : ''}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-gold btn-sm" id="btnAutoEquip">⚡ Auto-Equip Best</button>
          <button class="btn btn-navy btn-sm" id="btnGoForgeCards">🃏 Socket Cards</button>
        </div>
      </div>

      <div class="three-col">
        ${EQUIP_SLOTS.map((slot) => {
          const inst = st.equipment[slot.id];
          const base = inst ? ITEMS[inst.itemId] : null;
          const r = inst ? RARITIES[inst.rarity] : null;
          return `
            <div class="item-card" style="${inst ? rarityBorderStyle(inst.rarity) : ''}">
              <div class="item-head">
                <span class="item-meta"><strong>${slot.name}</strong></span>
                ${inst ? `<button class="btn btn-cream btn-sm" data-unequip="${slot.id}">Remove</button>` : ''}
              </div>
              ${inst && base ? `
                <div class="item-row-art">
                  ${pxItemImg(base, 36)}
                  <div style="min-width:0;flex:1">
                    <div class="item-title" style="color:${r?.darkColor || '#222'}">${pickName(base)} ${inst.enhance ? `<span class="ref-tag">+${inst.enhance}</span>` : ''}</div>
                    <div class="item-meta">Lv.${base.lv} · ${r?.name || 'Common'}</div>
                  </div>
                </div>
                <div class="item-stats">${statPillsHtml(getEquipEffectiveStats(inst), inst.affixes, inst.cardId)}</div>
                ${inst.cardId ? `<div class="item-actions"><button class="btn btn-cream btn-sm" data-unsocket="${inst.uid}">Remove Card</button></div>` : ''}
              ` : `<div class="item-meta" style="padding:10px 0">Empty ${slot.name} Slot</div>`}
            </div>
          `;
        }).join('')}
      </div>

      <div class="ro-tabs">
        <button class="ro-tab ${this.bagTab === 'equip' ? 'active' : ''}" data-btab="equip">Equipment (${st.bag.equips.length})</button>
        <button class="ro-tab ${this.bagTab === 'card' ? 'active' : ''}" data-btab="card">🃏 Monster Cards (${cardTotal})</button>
        <button class="ro-tab ${this.bagTab === 'consumable' ? 'active' : ''}" data-btab="consumable">Potions &amp; Wings</button>
        <button class="ro-tab ${this.bagTab === 'material' ? 'active' : ''}" data-btab="material">Materials &amp; Ores</button>
      </div>
      <div id="bagGrid" class="three-col"></div>
    `;

    bodyEl.querySelector('#btnAutoEquip').onclick = () => {
      const ch = autoEquipBest(st);
      sfx.heal();
      this.app.toast(ch > 0 ? `Equipped ${ch} upgrades!` : 'Already wearing optimal gear.', 'ok');
      this.app.syncHud();
      this.renderCurrentModal();
    };
    bodyEl.querySelector('#btnGoForgeCards').onclick = () => {
      this.forgeTab = 'cards';
      this.open('forge');
    };
    bodyEl.querySelectorAll('[data-unequip]').forEach((b) => {
      b.onclick = () => { unequipSlot(st, b.dataset.unequip); sfx.click(); this.app.syncHud(); this.renderCurrentModal(); };
    });
    bodyEl.querySelectorAll('[data-unsocket]').forEach((b) => {
      b.onclick = () => {
        const res = unsocketCard(st, b.dataset.unsocket);
        this.app.toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { sfx.click(); this.app.syncHud(); this.renderCurrentModal(); }
      };
    });
    bodyEl.querySelectorAll('[data-btab]').forEach((b) => {
      b.onclick = () => { this.bagTab = b.dataset.btab; this.renderCurrentModal(); };
    });

    const grid = bodyEl.querySelector('#bagGrid');
    if (this.bagTab === 'equip') {
      if (!st.bag.equips.length) {
        grid.innerHTML = `<div class="p-card">No unequipped gear in bag. Hunt monsters or visit the Forge &amp; Kafra Shop!</div>`;
      } else {
        grid.innerHTML = st.bag.equips.map((inst) => {
          const base = ITEMS[inst.itemId];
          if (!base) return '';
          const r = RARITIES[inst.rarity] || RARITIES.common;
          const sellPrice = Math.round(base.price * 0.45 * (1 + (inst.enhance || 0) * 0.15));
          return `
            <div class="item-card" style="${rarityBorderStyle(inst.rarity)}">
              <div class="item-row-art">
                ${pxItemImg(base, 36)}
                <div style="min-width:0;flex:1">
                  <div class="item-title" style="color:${r.darkColor}">${pickName(base)} ${inst.enhance ? `<span class="ref-tag">+${inst.enhance}</span>` : ''}</div>
                  <div class="item-meta">Lv.${base.lv} · ${r.name} · ${base.slot}</div>
                </div>
              </div>
              <div class="item-stats">${statPillsHtml(getEquipEffectiveStats(inst), inst.affixes, inst.cardId)}</div>
              <div class="item-actions">
                <button class="btn btn-gold btn-sm" data-equip="${inst.uid}">Equip</button>
                <button class="btn btn-cream btn-sm" data-selleq="${inst.uid}">Sell (${sellPrice})</button>
              </div>
            </div>
          `;
        }).join('');
        grid.querySelectorAll('[data-equip]').forEach((b) => {
          b.onclick = () => {
            const res = equipItem(st, b.dataset.equip);
            this.app.toast(res.msg, res.ok ? 'ok' : 'err');
            if (res.ok) { sfx.click(); this.app.syncHud(); this.renderCurrentModal(); }
          };
        });
        grid.querySelectorAll('[data-selleq]').forEach((b) => {
          b.onclick = () => {
            const idx = st.bag.equips.findIndex((e) => e.uid === b.dataset.selleq);
            if (idx < 0) return;
            const inst = st.bag.equips.splice(idx, 1)[0];
            const base = ITEMS[inst.itemId];
            const gain = Math.round((base?.price || 20) * 0.45 * (1 + (inst.enhance || 0) * 0.15));
            st.hero.gold += gain;
            sfx.coin();
            this.app.toast(`Sold ${base?.name} for +${gain} Silver`, 'ok');
            this.app.syncHud();
            this.renderCurrentModal();
          };
        });
      }
    } else if (this.bagTab === 'card') {
      if (!cardEntries.length) {
        grid.innerHTML = `<div class="p-card">No Monster Cards in bag yet! Hunt field monsters, Mini-Bosses &amp; MVPs to collect rare Ragnarok Monster Cards.</div>`;
      } else {
        grid.innerHTML = cardEntries.map(([id, qty]) => {
          const it = ITEMS[id];
          const r = RARITIES[it.rarity] || RARITIES.uncommon;
          return `
            <div class="item-card card-showcase" style="${rarityBorderStyle(it.rarity)}">
              <div class="item-row-art">
                ${pxItemImg(it, 40)}
                <div style="min-width:0;flex:1">
                  <div class="item-title" style="color:${r.darkColor}">${pickName(it)}</div>
                  <div class="item-meta">${r.name} Card · Owned ×${qty}</div>
                </div>
              </div>
              <div class="item-stats">${statPillsHtml(it.stats)}</div>
              <div class="item-meta">${it.desc}</div>
              <div class="item-actions">
                <button class="btn btn-gold btn-sm" data-socketcard="${id}">Socket into Gear</button>
              </div>
            </div>
          `;
        }).join('');
        grid.querySelectorAll('[data-socketcard]').forEach((b) => {
          b.onclick = () => {
            this.forgeTab = 'cards';
            this.open('forge');
          };
        });
      }
    } else {
      const entries = Object.entries(st.bag.stack).filter(([id, qty]) => qty > 0 && ITEMS[id]?.type === this.bagTab);
      if (!entries.length) {
        grid.innerHTML = `<div class="p-card">No items in this category yet.</div>`;
      } else {
        grid.innerHTML = entries.map(([id, qty]) => {
          const it = ITEMS[id];
          const r = RARITIES[it.rarity] || RARITIES.common;
          return `
            <div class="item-card" style="${rarityBorderStyle(it.rarity)}">
              <div class="item-row-art">
                ${pxItemImg(it, 34)}
                <div style="min-width:0;flex:1">
                  <div class="item-title" style="color:${r.darkColor}">${pickName(it)}</div>
                  <span class="item-stat-pill">×${qty}</span>
                </div>
              </div>
              <div class="item-meta" style="margin-top:4px">${it.desc}</div>
              <div class="item-actions">
                ${it.type === 'consumable' ? `<button class="btn btn-emerald btn-sm" data-useitem="${id}">Use</button>` : ''}
                <button class="btn btn-cream btn-sm" data-sellstack="${id}">Sell 1 (+${Math.round(it.price * 0.45)})</button>
              </div>
            </div>
          `;
        }).join('');
        grid.querySelectorAll('[data-useitem]').forEach((b) => {
          b.onclick = () => { this.app.useFieldConsumable(b.dataset.useitem); this.renderCurrentModal(); };
        });
        grid.querySelectorAll('[data-sellstack]').forEach((b) => {
          b.onclick = () => {
            const id = b.dataset.sellstack;
            if (removeStackItem(st, id, 1)) {
              const gain = Math.round((ITEMS[id]?.price || 10) * 0.45);
              st.hero.gold += gain;
              sfx.coin();
              this.app.syncHud();
              this.renderCurrentModal();
            }
          };
        });
      }
    }
  }

  // ==================== 4. 72-SKILL TREE, CLASS TRAITS & 3-TIER JOB ADVANCEMENT ====================
  renderSkillsModal(titleEl, bodyEl, mode = 'skills') {
    const st = this.app.state;
    const h = st.hero;
    const cls = CLASSES[h.classId] || CLASSES.swordsman;
    const d = computeDerivedStats(st);
    const activeSkills = cls.skills.filter((s) => s.type === 'active');
    const passiveSkills = cls.skills.filter((s) => s.type === 'passive');
    const unlockedActives = this.app.world.getUnlockedActiveSkills(st);

    titleEl.textContent = mode === 'class' ? `Job Master — ${d.jobTitle}` : `Skill Tree — ${d.jobTitle}`;
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div style="display:flex;align-items:center;gap:12px">
          <img src="${renderHeroPortraitUrl(h.classId, null, 64, d.tierLevel, st.equipment)}" class="modal-hero-portrait" style="width:50px;height:50px" />
          <div>
            <div style="font-size:16px;font-weight:900">${d.jobTitle} · <strong style="color:var(--gold-hi)">Base Lv.${h.lv} / Job Lv.${h.jobLv || 1}</strong></div>
            <div style="font-size:12px;color:#cfe0ff">${cls.desc}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="pts-banner">Skill Points: ${h.skillPoints}</span>
          ${h.skillPoints > 0 ? `<button class="btn btn-emerald btn-sm" id="btnAutoSkills">⚡ Auto-Learn (+${h.skillPoints})</button>` : ''}
          <button class="btn btn-cream btn-sm" id="btnRespecFree">Reset Build</button>
        </div>
      </div>

      <div class="ro-tabs">
        <button class="ro-tab ${mode === 'skills' ? 'active' : ''}" id="tabModeSkills">Skill Tree (7 Active + 4 Passive + Ult)</button>
        <button class="ro-tab ${mode === 'class' ? 'active' : ''}" id="tabModeClass">Job Promotion (Tier 2 / 3) &amp; Class Switch</button>
      </div>

      ${mode === 'class' ? `
        <div class="p-card p-card-highlight">
          <h3 class="card-h3">Job Promotion (Tier 2 at Lv.15 · Tier 3 Transcendent at Lv.35)</h3>
          <div class="two-col">
            ${cls.advancements.tier2.map((t2) => {
              const chosen = h.tier2Id === t2.id;
              const canPick = h.lv >= 15 && !h.tier2Id;
              return `
                <div class="item-card">
                  <div class="item-title">⭐ Tier 2: ${pickName(t2)} ${chosen ? '✓' : ''}</div>
                  <div class="item-meta">${t2.desc}</div>
                  <div class="item-actions">
                    <button class="btn btn-sm ${chosen ? 'btn-emerald' : 'btn-gold'}" data-t2="${t2.id}" ${!canPick ? 'disabled' : ''}>
                      ${chosen ? 'Promoted ✓' : h.lv < 15 ? 'Requires Lv.15' : 'Promote Now'}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
          <div class="item-card" style="margin-top:10px">
            <div class="item-head">
              <div>
                <div class="item-title">👑 Tier 3 Transcendent: ${pickName(cls.advancements.tier3)} ${h.tier3Unlocked ? '✓' : ''}</div>
                <div class="item-meta">${cls.advancements.tier3.desc} · Unlocks Crowned Aura &amp; Sovereign Cape!</div>
              </div>
              <button class="btn btn-gold btn-sm" id="btnUnlockT3" ${h.lv < 35 || !h.tier2Id || h.tier3Unlocked ? 'disabled' : ''}>
                ${h.tier3Unlocked ? 'Transcended ✓' : h.lv < 35 ? 'Requires Lv.35' : !h.tier2Id ? 'Promote Tier 2 First' : 'Transcend!'}
              </button>
            </div>
          </div>
        </div>

        <div class="p-card">
          <h3 class="card-h3">Switch Base Job Anytime (All Skill Points Refunded Free)</h3>
          <div class="three-col">
            ${Object.values(CLASSES).map((c) => `
              <div class="item-card">
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
                  <img src="${renderHeroPortraitUrl(c.id, null, 52)}" class="merc-card-portrait" />
                  <div style="min-width:0">
                    <div class="item-title">${pickName(c)}</div>
                    <div class="item-meta">${c.role}</div>
                  </div>
                </div>
                ${c.trait ? `<div class="item-meta" style="color:#7c520d"><strong>${c.trait.icon} ${c.trait.name}</strong></div>` : ''}
                <div class="item-meta">Tier 3: ${c.advancements.tier3.name}</div>
                <div class="item-actions">
                  <button class="btn btn-sm ${c.id === h.classId ? 'btn-emerald' : 'btn-navy'}" data-swcls="${c.id}" ${c.id === h.classId ? 'disabled' : ''}>
                    ${c.id === h.classId ? 'Active Job ✓' : `Switch to ${c.name}`}
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : `
        <div class="two-col">
          ${cls.trait ? `
            <div class="p-card p-card-highlight">
              <div class="item-title">${cls.trait.icon} Signature Class Trait: ${cls.trait.name}</div>
              <div class="item-meta" style="color:var(--ink-dark);margin-top:4px">${cls.trait.desc}</div>
            </div>
          ` : ''}
          <div class="p-card p-card-highlight">
            <div class="item-row-art">
              <img class="px-item-ico" src="${actionIconUrl('ult')}" style="width:38px;height:38px" />
              <div>
                <div class="item-title">Ultimate (F1 · 100%): ${pickName(cls.ultimate)}</div>
                <div class="item-meta" style="color:var(--ink-dark)">${cls.ultimate.desc}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="p-card">
          <h3 class="card-h3">Active Combat Skills (Hotbar P1 [1–4] &amp; P2 [F4])</h3>
          <div class="three-col">
            ${activeSkills.map((sk) => {
              const curLv = h.skillLevels[sk.id] || 0;
              const locked = h.lv < sk.unlockLv;
              const canUp = !locked && curLv < 5 && h.skillPoints > 0;
              const elem = ELEMENTS[sk.element];
              const uIdx = unlockedActives.findIndex((u) => u.id === sk.id);
              const slotTag = uIdx >= 0 ? (uIdx < 4 ? `P1 · Key ${uIdx + 1}` : `P2 · Key ${uIdx - 3}`) : `Unlock Lv.${sk.unlockLv}`;
              return `
                <div class="item-card">
                  <div class="item-row-art">
                    <img class="px-item-ico" src="${skillIconUrl(sk)}" style="width:36px;height:36px" />
                    <div style="min-width:0;flex:1">
                      <div class="item-head" style="margin-bottom:2px">
                        <span class="item-title">${pickName(sk)}</span>
                        <span class="item-stat-pill">Lv.${curLv}/5</span>
                      </div>
                      <div class="item-meta">${elem?.name || 'Neutral'} · SP ${sk.mp} · CD ${sk.cd}s · <strong>${slotTag}</strong></div>
                    </div>
                  </div>
                  <div class="item-meta" style="color:var(--ink-dark);margin-top:6px">${sk.desc}</div>
                  <div class="item-actions">
                    <button class="btn btn-sm ${canUp ? 'btn-gold' : 'btn-cream'}" data-upsk="${sk.id}" ${!canUp ? 'disabled' : ''}>
                      ${locked ? `Requires Lv.${sk.unlockLv}` : curLv >= 5 ? 'MAX' : curLv === 0 ? 'Learn Skill' : '+ Upgrade'}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="p-card">
          <h3 class="card-h3">Passive Masteries (Always Active)</h3>
          <div class="two-col">
            ${passiveSkills.map((sk) => {
              const curLv = h.skillLevels[sk.id] || 0;
              const locked = h.lv < sk.unlockLv;
              const canUp = !locked && curLv < 5 && h.skillPoints > 0;
              return `
                <div class="item-card">
                  <div class="item-head">
                    <span class="item-title">✦ ${pickName(sk)}</span>
                    <span class="item-stat-pill">Lv.${curLv}/5</span>
                  </div>
                  <div class="item-meta" style="color:var(--ink-dark)">${sk.desc}</div>
                  <div class="item-actions">
                    <button class="btn btn-sm ${canUp ? 'btn-gold' : 'btn-cream'}" data-upsk="${sk.id}" ${!canUp ? 'disabled' : ''}>
                      ${locked ? `Requires Lv.${sk.unlockLv}` : curLv >= 5 ? 'MAX' : '+ Upgrade Mastery'}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `}
    `;

    bodyEl.querySelector('#tabModeSkills').onclick = () => { this.activeModal = 'skills'; this.renderCurrentModal(); };
    bodyEl.querySelector('#tabModeClass').onclick = () => { this.activeModal = 'class'; this.renderCurrentModal(); };
    bodyEl.querySelector('#btnAutoSkills')?.addEventListener('click', () => {
      const spent = autoAllocateRecommendedSkills(st);
      if (spent > 0) {
        sfx.levelUp();
        this.app.toast(`Learned & upgraded ${spent} Skill Points!`, 'ok');
        this.app.syncHud();
        this.renderCurrentModal();
      } else {
        this.app.toast('No eligible skills to upgrade at your current level.', 'info');
      }
    });
    bodyEl.querySelector('#btnRespecFree').onclick = () => {
      respecHero(st);
      sfx.levelUp();
      this.app.toast('Stat & Skill Points refunded!', 'ok');
      this.app.syncHud();
      this.renderCurrentModal();
    };
    bodyEl.querySelectorAll('[data-upsk]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.upsk;
        if (st.hero.skillPoints <= 0) return;
        st.hero.skillLevels[id] = (st.hero.skillLevels[id] || 0) + 1;
        st.hero.skillPoints -= 1;
        sfx.heal();
        this.app.syncHud();
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelectorAll('[data-t2]').forEach((b) => {
      b.onclick = () => {
        st.hero.tier2Id = b.dataset.t2;
        sfx.levelUp();
        this.app.toast('Job Promoted to Tier 2!', 'ok');
        this.app.syncHud();
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelector('#btnUnlockT3')?.addEventListener('click', () => {
      st.hero.tier3Unlocked = true;
      sfx.levelUp();
      this.app.toast('Transcended to Tier 3 Sovereign Job!', 'ok');
      this.app.syncHud();
      this.renderCurrentModal();
    });
    bodyEl.querySelectorAll('[data-swcls]').forEach((b) => {
      b.onclick = () => {
        const res = switchClass(st, b.dataset.swcls);
        if (res.ok) { sfx.portal(); this.app.toast(res.msg, 'ok'); this.app.syncHud(); this.renderCurrentModal(); }
      };
    });
  }

  // ==================== 5. QUESTS & MERCENARY CONTRACTS (Q) ====================
  renderContractsModal(titleEl, bodyEl) {
    const st = this.app.state;
    const d = computeDerivedStats(st);
    const storyQ = STORY_QUESTS[st.story.chapterIndex];

    titleEl.textContent = 'Valoria Guild — Story Quests & Mercenary Contracts';
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>
          <div><strong>Guild Rank ${d.guildRank.rank} — ${d.guildRank.title}</strong></div>
          <div style="font-size:12px;color:#cfe0ff">Reputation: ${st.hero.guildRep} · Shop Discount ${Math.round(d.guildRank.shopDiscount * 100)}% · Bonus Silver +${Math.round(d.guildRank.bonusGold * 100)}% · EXP +${Math.round(d.guildRank.bonusExp * 100)}%</div>
        </div>
        <button class="btn btn-gold btn-sm" id="btnRefreshBoard">Refresh Bounty Board</button>
      </div>

      <div class="p-card p-card-highlight">
        <h3 class="card-h3">👑 Main Story Quest</h3>
        ${storyQ ? `
          <div class="item-title" style="font-size:15px;color:var(--navy-top)">${storyQ.title}</div>
          <div class="item-meta" style="margin:4px 0 8px;color:var(--ink-dark)">${storyQ.desc}</div>
          ${storyQ.objectives.map((o, idx) => {
            const cur = st.story.progress[idx] || 0;
            return `<div class="stat-row-line"><span>${cur >= o.target ? '✅' : '⚔️'} ${o.label}</span><span class="mono">${cur} / ${o.target}</span></div>`;
          }).join('')}
          <div class="item-actions" style="margin-top:10px">
            <button class="btn btn-gold btn-sm" id="btnClaimStory" ${storyQ.objectives.every((o, i) => (st.story.progress[i] || 0) >= o.target) ? '' : 'disabled'}>Claim Reward (+${storyQ.rewards.gold} Silver, +${storyQ.rewards.exp} EXP)</button>
            <button class="btn btn-navy btn-sm" id="btnWarpStory">Warp to ${ZONE_MAP[storyQ.zone]?.name}</button>
          </div>
        ` : `<div style="font-weight:800;color:#1d703b">🏆 All 8 Story Chapters Completed! You are the Sovereign of Valoria!</div>`}
      </div>

      <div class="two-col">
        <div class="p-card">
          <h3 class="card-h3">Active Contracts (${st.contracts.active.length}/5)</h3>
          ${!st.contracts.active.length ? `<div class="item-meta">No active contracts yet. Accept bounties on the right!</div>` :
            st.contracts.active.map((ct) => {
              const tpl = CONTRACT_TEMPLATES.find((t) => t.id === ct.templateId);
              const prog = getContractProgress(st, ct);
              return `
                <div class="item-card" style="margin-bottom:8px">
                  <div class="item-head">
                    <span class="item-title">[Rank ${tpl.rank}] ${tpl.title}</span>
                    <span class="item-stat-pill">${prog.cur}/${prog.target}</span>
                  </div>
                  <div class="item-meta">${tpl.desc}</div>
                  <div class="item-actions">
                    <button class="btn btn-sm ${prog.done ? 'btn-emerald' : 'btn-cream'}" data-claimct="${ct.id}" ${prog.done ? '' : 'disabled'}>
                      ${prog.done ? `Claim (+${tpl.rewards.gold} Silver)` : 'In Progress'}
                    </button>
                    <button class="btn btn-crimson btn-sm" data-dropct="${ct.id}">Abandon</button>
                  </div>
                </div>
              `;
            }).join('')
          }
        </div>

        <div class="p-card">
          <h3 class="card-h3">Guild Bounty Board</h3>
          ${st.contracts.boardIds.map((tid) => {
            const tpl = CONTRACT_TEMPLATES.find((t) => t.id === tid);
            if (!tpl) return '';
            const taken = st.contracts.active.some((c) => c.templateId === tid);
            return `
              <div class="item-card" style="margin-bottom:8px">
                <div class="item-head">
                  <span class="item-title">[Rank ${tpl.rank}] ${tpl.title}</span>
                  <span class="item-meta">${tpl.zone === 'all' ? 'All Zones' : ZONE_MAP[tpl.zone]?.name}</span>
                </div>
                <div class="item-meta">${tpl.desc}</div>
                <div class="item-meta" style="color:#8c6520;font-weight:700;margin-top:4px">Reward: ${tpl.rewards.gold} Silver · ${tpl.rewards.exp} EXP · +${tpl.rewards.rep} Rep</div>
                <div class="item-actions">
                  <button class="btn btn-sm ${taken ? 'btn-cream' : 'btn-gold'}" data-accct="${tid}" ${taken ? 'disabled' : ''}>${taken ? 'Accepted ✓' : 'Accept Contract'}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    bodyEl.querySelector('#btnRefreshBoard').onclick = () => { refreshContractBoard(st); sfx.click(); this.renderCurrentModal(); };
    bodyEl.querySelector('#btnClaimStory')?.addEventListener('click', () => {
      const res = claimStoryQuest(st);
      if (res.ok) { sfx.levelUp(); this.app.toast(res.msg, 'ok'); this.app.syncHud(); this.renderCurrentModal(); }
    });
    bodyEl.querySelector('#btnWarpStory')?.addEventListener('click', () => {
      this.close();
      this.app.world.enterZone(storyQ.zone);
    });
    bodyEl.querySelectorAll('[data-accct]').forEach((b) => {
      b.onclick = () => {
        const res = acceptContract(st, b.dataset.accct);
        this.app.toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { sfx.click(); this.app.syncHud(); this.renderCurrentModal(); }
      };
    });
    bodyEl.querySelectorAll('[data-claimct]').forEach((b) => {
      b.onclick = () => {
        const res = claimContract(st, b.dataset.claimct);
        this.app.toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { sfx.chest(); this.app.syncHud(); this.renderCurrentModal(); }
      };
    });
    bodyEl.querySelectorAll('[data-dropct]').forEach((b) => {
      b.onclick = () => {
        st.contracts.active = st.contracts.active.filter((c) => c.id !== b.dataset.dropct);
        this.app.syncHud();
        this.renderCurrentModal();
      };
    });
  }

  // ==================== 6. 108 MONSTER BESTIARY (B) ====================
  renderCodexModal(titleEl, bodyEl) {
    const st = this.app.state;
    const killedUnique = getCodexCount(st);

    titleEl.textContent = `Monster Bestiary — ${killedUnique} / ${TOTAL_MONSTERS} Conquered`;
    const filtered = MONSTER_LIST.filter((m) => {
      if (this.codexFilterZone !== 'all' && m.zone !== this.codexFilterZone) return false;
      if (this.codexSearch) {
        const q = this.codexSearch.toLowerCase();
        return m.name.toLowerCase().includes(q) || (m.th || '').toLowerCase().includes(q) || m.id.includes(q);
      }
      return true;
    });

    const selected = this.codexSelectedId ? MONSTERS[this.codexSelectedId] : null;
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>
          <strong>Bestiary Permanent Stat Milestones:</strong>
          <div style="font-size:11.5px;color:#cfe0ff;margin-top:3px">
            ${CODEX_MILESTONES.map((ms) => `<span style="margin-right:10px;color:${killedUnique >= ms.count ? '#80ff9e' : '#9eb3d6'}">${killedUnique >= ms.count ? '✅' : '🔒'} ${ms.count}: ${ms.bonus}</span>`).join('')}
          </div>
        </div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <div class="ro-tabs" style="border:none;padding:0;flex:1">
          <button class="ro-tab ${this.codexFilterZone === 'all' ? 'active' : ''}" data-cz="all">All (108)</button>
          ${ZONES.filter((z) => z.id !== 'town').map((z) => `
            <button class="ro-tab ${this.codexFilterZone === z.id ? 'active' : ''}" data-cz="${z.id}">${z.name.split(' ')[0]}</button>
          `).join('')}
        </div>
        <input id="codexSearchInp" type="text" value="${this.codexSearch}" placeholder="Search monster..." class="ro-search-input" />
      </div>

      ${selected ? (() => {
        const rec = st.codex[selected.id] || { seen: 0, killed: 0 };
        const cardDrop = (selected.drops || []).find((dr) => ITEMS[dr.itemId]?.type === 'card');
        return `
          <div class="p-card p-card-highlight" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
            <img src="${getMonsterThumb(selected)}" class="codex-detail-img" />
            <div style="flex:1;min-width:220px">
              <div style="font-size:16px;font-weight:900;color:var(--navy-top)">#${String(selected.num).padStart(3, '0')} ${pickName(selected)} (Lv.${selected.lv} · ${selected.tier.toUpperCase()})</div>
              <div style="font-size:12px;color:var(--ink-muted);margin:3px 0">${selected.lore}</div>
              <div style="font-size:12px;font-family:var(--font-mono)">HP ${selected.stats.hp.toLocaleString()} · ATK ${selected.stats.atk} · DEF ${selected.stats.def} · EXP ${selected.exp} · Silver ${selected.gold} · Slain: ${rec.killed}</div>
              <div class="item-stats" style="margin-top:6px">
                <span class="item-stat-pill">Element: ${ELEMENTS[selected.element]?.name || selected.element}</span>
                ${selected.archetype ? `<span class="affix-pill">AI: ${selected.archetype}</span>` : ''}
                ${cardDrop ? `<span class="card-pill">🃏 Drops: ${ITEMS[cardDrop.itemId].name} (${Math.round(cardDrop.chance * 100)}%)</span>` : ''}
              </div>
              <div style="font-size:11.5px;margin-top:4px">
                Weak: ${selected.weak.map((e) => `${ELEMENTS[e]?.name || e}`).join(', ') || 'None'} ·
                Loot: ${selected.drops.map((dr) => ITEMS[dr.itemId]?.name || dr.itemId).join(', ')}
              </div>
            </div>
            <button class="btn btn-navy btn-sm" id="btnWarpCodexZone">Hunt in ${ZONE_MAP[selected.zone]?.name}</button>
          </div>
        `;
      })() : ''}

      <div class="codex-grid">
        ${filtered.map((m) => {
          const rec = st.codex[m.id];
          const killed = rec?.killed || 0;
          const hasCard = (m.drops || []).some((dr) => ITEMS[dr.itemId]?.type === 'card');
          return `
            <div class="codex-card ${killed === 0 ? 'unseen' : ''} ${this.codexSelectedId === m.id ? 'selected' : ''}" data-cm="${m.id}">
              <div class="codex-num">#${String(m.num).padStart(3, '0')} · Lv.${m.lv} ${m.tier === 'boss' ? '👑' : m.tier === 'miniboss' ? '⭐' : ''}</div>
              <img src="${getMonsterThumb(m)}" alt="${m.name}" class="codex-thumb" />
              <div class="codex-name">${pickName(m)}</div>
              <div class="codex-num">${ELEMENTS[m.element]?.name || ''} ${hasCard ? '🃏' : ''} · ${killed > 0 ? `Slain ${killed}` : 'Unseen'}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    bodyEl.querySelectorAll('[data-cz]').forEach((b) => {
      b.onclick = () => { this.codexFilterZone = b.dataset.cz; this.renderCurrentModal(); };
    });
    const inp = bodyEl.querySelector('#codexSearchInp');
    inp.oninput = () => { this.codexSearch = inp.value; this.renderCurrentModal(); };
    bodyEl.querySelectorAll('[data-cm]').forEach((c) => {
      c.onclick = () => { this.codexSelectedId = c.dataset.cm; sfx.click(); this.renderCurrentModal(); };
    });
    bodyEl.querySelector('#btnWarpCodexZone')?.addEventListener('click', () => {
      this.close();
      this.app.world.enterZone(selected.zone);
    });
  }

  // ==================== 7. WORLD MAP & INSTANT KAFRA WARP (M) ====================
  renderMapModal(titleEl, bodyEl) {
    const st = this.app.state;
    titleEl.textContent = 'Valoria World Map — 8 Vast Realms (64×48 Each)';
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div><strong>8 Interconnected Organic Fantasy Realms</strong> · Each map is 3072×2304 px with landmarks, Mini-Bosses &amp; MVPs!</div>
      </div>
      <div class="two-col">
        ${ZONES.map((z) => {
          const cur = st.world.zoneId === z.id;
          const zoneMobs = z.id === 'town' ? [] : getMonstersByZone(z.id);
          const slain = zoneMobs.filter((m) => (st.codex[m.id]?.killed || 0) > 0).length;
          return `
            <div class="zone-card ${cur ? 'current' : ''}">
              <div class="zone-card-top">
                <img class="zone-preview-img" src="${getMapPreviewUrl(z.id)}" alt="${z.name}" />
                <div style="flex:1;min-width:0">
                  <div class="item-head" style="margin-bottom:4px">
                    <strong style="color:var(--navy-top);font-size:14.5px">${pickName(z)}</strong>
                    <span class="item-stat-pill">${z.lvRange}</span>
                  </div>
                  <div class="item-meta" style="margin-bottom:6px">${z.desc}</div>
                  ${zoneMobs.length ? `<div class="item-meta" style="font-family:var(--font-mono);color:#7c520d">Bestiary: ${slain}/${zoneMobs.length} species</div>` : `<div class="item-meta" style="color:#1b7340;font-weight:700">Capital Sanctuary · Guild, Forge, Kafra &amp; Inn</div>`}
                </div>
              </div>
              <div class="item-actions">
                <button class="btn btn-sm ${cur ? 'btn-emerald' : 'btn-gold'}" data-warp="${z.id}" ${cur ? 'disabled' : ''}>
                  ${cur ? '📍 Current Realm' : `✨ Kafra Warp to ${z.name}`}
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    bodyEl.querySelectorAll('[data-warp]').forEach((b) => {
      b.onclick = () => {
        this.close();
        this.app.world.enterZone(b.dataset.warp);
      };
    });
  }

  // ==================== 8. BLACKSMITH FORGE (+15 REFINE, MONSTER CARDS & CRAFTING) ====================
  renderForgeModal(titleEl, bodyEl) {
    const st = this.app.state;
    titleEl.textContent = 'Blacksmith Borin — Refine (+15), Monster Cards & Crafting';

    const allGear = [];
    for (const sl of EQUIP_SLOTS) {
      if (st.equipment[sl.id]) allGear.push({ inst: st.equipment[sl.id], equipped: true });
    }
    for (const inst of st.bag.equips) allGear.push({ inst, equipped: false });
    if (!this.forgeSelectedUid && allGear.length) this.forgeSelectedUid = allGear[0].inst.uid;

    const cardEntries = Object.entries(st.bag.stack).filter(([id, qty]) => qty > 0 && ITEMS[id]?.type === 'card');

    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>Silver: <strong>${st.hero.gold.toLocaleString()}</strong> · Oridecon: <strong>${st.bag.stack.stone_enh || 0}</strong> · Elunium: <strong>${st.bag.stack.stone_bless || 0}</strong> · Cards: <strong>${cardEntries.reduce((s, [, q]) => s + q, 0)}</strong></div>
        <div class="ro-tabs" style="border:none;padding:0">
          <button class="ro-tab ${this.forgeTab === 'enhance' ? 'active' : ''}" data-ftab="enhance">Refine (+15)</button>
          <button class="ro-tab ${this.forgeTab === 'cards' ? 'active' : ''}" data-ftab="cards">🃏 Socket Cards</button>
          <button class="ro-tab ${this.forgeTab === 'craft' ? 'active' : ''}" data-ftab="craft">Craft Gear (18)</button>
        </div>
      </div>
      <div id="forgeContent"></div>
    `;

    bodyEl.querySelectorAll('[data-ftab]').forEach((b) => {
      b.onclick = () => { this.forgeTab = b.dataset.ftab; this.renderCurrentModal(); };
    });

    const content = bodyEl.querySelector('#forgeContent');
    if (this.forgeTab === 'enhance') {
      const selEntry = allGear.find((g) => g.inst.uid === this.forgeSelectedUid) || allGear[0];
      const sel = selEntry?.inst;
      const base = sel ? ITEMS[sel.itemId] : null;
      const cost = sel ? getEnhanceCost(sel) : null;

      content.innerHTML = `
        <div class="two-col">
          <div class="p-card">
            <h3 class="card-h3">Select Gear to Refine</h3>
            <div class="gear-select-list">
              ${allGear.map(({ inst, equipped }) => {
                const b = ITEMS[inst.itemId];
                const r = RARITIES[inst.rarity] || RARITIES.common;
                return `
                  <button class="item-card gear-sel-btn ${inst.uid === sel?.uid ? 'active' : ''}" style="${rarityBorderStyle(inst.rarity)}" data-fsel="${inst.uid}">
                    <div class="item-row-art">
                      ${pxItemImg(b, 30)}
                      <div style="flex:1;text-align:left">
                        <div class="item-title" style="color:${r.darkColor}">${pickName(b)} ${inst.enhance ? `+${inst.enhance}` : ''}</div>
                        <div class="item-meta">${equipped ? 'Equipped' : 'In Bag'}${inst.cardId ? ` · 🃏 ${ITEMS[inst.cardId]?.name}` : ''}</div>
                      </div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="p-card p-card-highlight">
            ${sel && base ? `
              <div class="item-row-art" style="margin-bottom:10px">
                ${pxItemImg(base, 44)}
                <div>
                  <h3 class="card-h3" style="margin:0">${pickName(base)} <span style="color:#a36b08">+${sel.enhance || 0} → +${Math.min(15, (sel.enhance || 0) + 1)}</span></h3>
                  <div class="item-meta">Refining amplifies base equipment stats by +12% per level!</div>
                </div>
              </div>
              <div class="item-stats" style="margin-bottom:10px">${statPillsHtml(getEquipEffectiveStats(sel), sel.affixes, sel.cardId)}</div>
              <div class="stat-row-line"><span>Refine Fee</span><span class="mono">${cost.gold.toLocaleString()} Silver</span></div>
              <div class="stat-row-line"><span>Ore Required</span><span class="mono">×${cost.stones} Oridecon / Elunium</span></div>
              <div class="stat-row-line"><span>Success Rate (Normal / Enriched)</span><span class="mono">${getEnhanceRate(sel.enhance || 0, false)}% / ${getEnhanceRate(sel.enhance || 0, true)}%</span></div>
              <div class="item-meta" style="margin:8px 0">Safe up to +6. At +7 or above, normal failures downgrade by -1; Enriched Elunium protects level!</div>
              <div class="item-actions">
                <button class="btn btn-gold" id="btnRefNorm" ${(sel.enhance || 0) >= 15 ? 'disabled' : ''}>Refine (Oridecon)</button>
                <button class="btn btn-navy" id="btnRefBless" ${(sel.enhance || 0) >= 15 ? 'disabled' : ''}>Safe Refine (Elunium)</button>
              </div>
            ` : `<div>No equipment available to refine.</div>`}
          </div>
        </div>
      `;
      content.querySelectorAll('[data-fsel]').forEach((b) => {
        b.onclick = () => { this.forgeSelectedUid = b.dataset.fsel; this.renderCurrentModal(); };
      });
      content.querySelector('#btnRefNorm')?.addEventListener('click', () => {
        const res = enhanceEquipment(st, sel.uid, false);
        this.app.toast(res.msg, res.success ? 'ok' : 'err');
        res.success ? sfx.levelUp() : sfx.fail();
        this.app.syncHud(); this.renderCurrentModal();
      });
      content.querySelector('#btnRefBless')?.addEventListener('click', () => {
        const res = enhanceEquipment(st, sel.uid, true);
        this.app.toast(res.msg, res.success ? 'ok' : 'err');
        res.success ? sfx.levelUp() : sfx.fail();
        this.app.syncHud(); this.renderCurrentModal();
      });
    } else if (this.forgeTab === 'cards') {
      const selEntry = allGear.find((g) => g.inst.uid === this.forgeSelectedUid) || allGear[0];
      const sel = selEntry?.inst;
      const base = sel ? ITEMS[sel.itemId] : null;
      const curCard = sel?.cardId ? ITEMS[sel.cardId] : null;

      content.innerHTML = `
        <div class="two-col">
          <div class="p-card">
            <h3 class="card-h3">1. Choose Equipment Slot</h3>
            <div class="gear-select-list">
              ${allGear.map(({ inst, equipped }) => {
                const b = ITEMS[inst.itemId];
                const r = RARITIES[inst.rarity] || RARITIES.common;
                return `
                  <button class="item-card gear-sel-btn ${inst.uid === sel?.uid ? 'active' : ''}" style="${rarityBorderStyle(inst.rarity)}" data-csel="${inst.uid}">
                    <div class="item-row-art">
                      ${pxItemImg(b, 30)}
                      <div style="flex:1;text-align:left">
                        <div class="item-title" style="color:${r.darkColor}">${pickName(b)} ${inst.enhance ? `+${inst.enhance}` : ''}</div>
                        <div class="item-meta">${equipped ? 'Equipped' : 'Bag'} · ${inst.cardId ? `🃏 ${ITEMS[inst.cardId]?.name}` : 'Empty Card Slot'}</div>
                      </div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="p-card p-card-highlight">
            <h3 class="card-h3">2. Socket Ragnarok Monster Card</h3>
            ${sel && base ? `
              <div class="item-card" style="margin-bottom:10px">
                <div class="item-head">
                  <span class="item-title">${pickName(base)} ${sel.enhance ? `+${sel.enhance}` : ''}</span>
                  ${curCard ? `<button class="btn btn-cream btn-sm" id="btnForgeUnsocket">Remove Card</button>` : '<span class="item-meta">Empty Slot</span>'}
                </div>
                ${curCard ? `<div class="item-stats"><span class="card-pill">🃏 ${pickName(curCard)} — ${curCard.desc}</span></div>` : `<div class="item-meta">Select a Monster Card below to infuse permanent stats!</div>`}
              </div>

              ${!cardEntries.length ? `
                <div class="item-meta">You have no Monster Cards in your Bag right now. Defeat monsters, Mini-Bosses &amp; MVPs to loot Cards!</div>
              ` : `
                <div class="gear-select-list">
                  ${cardEntries.map(([cid, qty]) => {
                    const card = ITEMS[cid];
                    const r = RARITIES[card.rarity] || RARITIES.uncommon;
                    return `
                      <div class="item-card" style="${rarityBorderStyle(card.rarity)}">
                        <div class="item-row-art">
                          ${pxItemImg(card, 34)}
                          <div style="flex:1;min-width:0">
                            <div class="item-title" style="color:${r.darkColor}">${pickName(card)} <span class="item-stat-pill">×${qty}</span></div>
                            <div class="item-meta">${card.desc}</div>
                          </div>
                          <button class="btn btn-gold btn-sm" data-dosocket="${cid}">Socket</button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            ` : `<div>No equipment available.</div>`}
          </div>
        </div>
      `;

      content.querySelectorAll('[data-csel]').forEach((b) => {
        b.onclick = () => { this.forgeSelectedUid = b.dataset.csel; this.renderCurrentModal(); };
      });
      content.querySelector('#btnForgeUnsocket')?.addEventListener('click', () => {
        const res = unsocketCard(st, sel.uid);
        this.app.toast(res.msg, res.ok ? 'ok' : 'err');
        if (res.ok) { sfx.click(); this.app.syncHud(); this.renderCurrentModal(); }
      });
      content.querySelectorAll('[data-dosocket]').forEach((b) => {
        b.onclick = () => {
          const res = socketCard(st, sel.uid, b.dataset.dosocket);
          this.app.toast(res.msg, res.ok ? 'ok' : 'err');
          if (res.ok) { sfx.levelUp(); this.app.syncHud(); this.renderCurrentModal(); }
        };
      });
    } else {
      content.innerHTML = `<div class="three-col">
        ${CRAFT_RECIPES.map((rec) => {
          const out = ITEMS[rec.resultId];
          const r = RARITIES[out?.rarity] || RARITIES.common;
          const matsOk = Object.entries(rec.mats).every(([m, need]) => (st.bag.stack[m] || 0) >= need) && st.hero.gold >= rec.gold;
          return `
            <div class="item-card" style="${rarityBorderStyle(out?.rarity)}">
              <div class="item-row-art">
                ${pxItemImg(out, 36)}
                <div style="min-width:0;flex:1">
                  <div class="item-title" style="color:${r.darkColor}">${pickName(out)} ×${rec.qty}</div>
                  <div class="item-meta">${rec.desc}</div>
                </div>
              </div>
              <div class="item-meta" style="font-family:var(--font-mono);margin-top:6px">${rec.gold.toLocaleString()} Silver · ${Object.entries(rec.mats).map(([m, n]) => `${ITEMS[m]?.name || m} ${st.bag.stack[m] || 0}/${n}`).join(', ')}</div>
              <div class="item-actions">
                <button class="btn btn-sm ${matsOk ? 'btn-gold' : 'btn-cream'}" data-craft="${rec.id}" ${!matsOk ? 'disabled' : ''}>Forge Item</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>`;
      content.querySelectorAll('[data-craft]').forEach((b) => {
        b.onclick = () => {
          const res = craftRecipe(st, b.dataset.craft);
          this.app.toast(res.msg, res.ok ? 'ok' : 'err');
          if (res.ok) { sfx.chest(); this.app.syncHud(); this.renderCurrentModal(); }
        };
      });
    }
  }

  // ==================== 9. KAFRA SHOP (Filtered with Crisp Pixel Icons) ====================
  renderShopModal(titleEl, bodyEl) {
    const st = this.app.state;
    const d = computeDerivedStats(st);
    const disc = d.guildRank.shopDiscount;
    const stock = SHOP_STOCK.filter((id) => {
      const it = ITEMS[id];
      if (!it) return false;
      if (this.shopFilter === 'all') return true;
      return it.type === this.shopFilter;
    });

    titleEl.textContent = 'Kafra Merchant Aria — General Store';
    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div>Silver: <strong>${st.hero.gold.toLocaleString()}</strong> · Guild Rank ${d.guildRank.rank} Discount: <strong>-${Math.round(disc * 100)}%</strong></div>
        <div class="ro-tabs" style="border:none;padding:0">
          <button class="ro-tab ${this.shopFilter === 'all' ? 'active' : ''}" data-sf="all">All</button>
          <button class="ro-tab ${this.shopFilter === 'consumable' ? 'active' : ''}" data-sf="consumable">Potions &amp; Wings</button>
          <button class="ro-tab ${this.shopFilter === 'material' ? 'active' : ''}" data-sf="material">Ores</button>
          <button class="ro-tab ${this.shopFilter === 'equip' ? 'active' : ''}" data-sf="equip">Equipment</button>
        </div>
      </div>
      <div class="three-col">
        ${stock.map((id) => {
          const it = ITEMS[id];
          const price = Math.max(1, Math.round(it.price * (1 - disc)));
          const r = RARITIES[it.rarity] || RARITIES.common;
          return `
            <div class="item-card" style="${rarityBorderStyle(it.rarity)}">
              <div class="item-row-art">
                ${pxItemImg(it, 34)}
                <div style="min-width:0;flex:1">
                  <div class="item-title" style="color:${r.darkColor}">${pickName(it)}</div>
                  <span class="item-stat-pill">${price.toLocaleString()} Silver</span>
                </div>
              </div>
              <div class="item-meta" style="margin-top:4px">${it.desc}</div>
              ${it.stats ? `<div class="item-stats">${statPillsHtml(it.stats)}</div>` : ''}
              <div class="item-actions">
                <button class="btn btn-gold btn-sm" data-buy="${id}" data-qty="1" ${st.hero.gold < price ? 'disabled' : ''}>Buy 1</button>
                ${it.type !== 'equip' ? `<button class="btn btn-cream btn-sm" data-buy="${id}" data-qty="5" ${st.hero.gold < price * 5 ? 'disabled' : ''}>Buy 5</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    bodyEl.querySelectorAll('[data-sf]').forEach((b) => {
      b.onclick = () => { this.shopFilter = b.dataset.sf; this.renderCurrentModal(); };
    });
    bodyEl.querySelectorAll('[data-buy]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.buy;
        const qty = Number(b.dataset.qty || 1);
        const it = ITEMS[id];
        const cost = Math.max(1, Math.round(it.price * (1 - disc))) * qty;
        if (st.hero.gold < cost) return;
        st.hero.gold -= cost;
        addItemToBag(st, id, qty, { bonusAffixRoll: true });
        sfx.coin();
        this.app.toast(`Purchased ${it.name} x${qty}!`, 'ok');
        this.app.syncHud();
        this.renderCurrentModal();
      };
    });
  }

  // ==================== 10. ROYAL INN & NPC DIALOG ====================
  renderInnModal(titleEl, bodyEl) {
    const st = this.app.state;
    titleEl.textContent = 'Golden Griffin Inn — Innkeeper Barnaby';
    bodyEl.innerHTML = `
      <div class="p-card p-card-highlight">
        <h3 class="card-h3">Rest &amp; Adventurer's Royal Feast (Free!)</h3>
        <p style="font-size:13.5px;margin:0 0 12px;line-height:1.55">Restore <strong>100% HP &amp; SP</strong> immediately and gain the <strong>Royal Feast Buff (+12% Max HP, ATK &amp; MATK for 10 minutes)</strong>!</p>
        <button class="btn btn-emerald btn-lg" id="btnInnRest">Rest &amp; Claim Royal Feast</button>
      </div>
    `;
    bodyEl.querySelector('#btnInnRest').onclick = () => {
      st.hero.innBuffSec = 600;
      const d = computeDerivedStats(st);
      st.hero.hp = d.maxHp;
      st.hero.mp = d.maxMp;
      sfx.heal();
      this.app.toast('Rested at Royal Inn! HP/SP 100% + 10m Royal Feast (+12% Stats)!', 'ok');
      this.app.syncHud();
      this.close();
    };
  }

  renderNpcTalkModal(titleEl, bodyEl, npc) {
    titleEl.textContent = npc?.name || 'Adventurer';
    bodyEl.innerHTML = `
      <div class="p-card p-card-highlight">
        <p style="font-size:14px;line-height:1.6;margin:0 0 12px">${npc?.greeting || 'Safe travels across Valoria!'}</p>
        <div class="item-actions">
          <button class="btn btn-gold" id="btnNpcClose">Got it!</button>
        </div>
      </div>
    `;
    bodyEl.querySelector('#btnNpcClose').onclick = () => this.close();
  }

  // ==================== 11. SAVES, CLOUD SYNC, WORLD MAP & CONTROLS ====================
  async renderSavesModal(titleEl, bodyEl) {
    const st = this.app.state;
    titleEl.textContent = 'Saves, Cloud Sync & System Menu';
    bodyEl.innerHTML = `<div class="p-card">Loading save slots...</div>`;
    const saves = await listAllSaves();

    bodyEl.innerHTML = `
      <div class="ro-banner">
        <div><strong>Dual Save System</strong> · Synced automatically to LocalStorage &amp; Homelab Cloud!</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${st ? `<button class="btn btn-gold btn-sm" id="btnOpenMapFromMore">World Map (M)</button>` : ''}
          <button class="btn btn-cream btn-sm" id="btnSwitchLangModal">Language: ${getLang().toUpperCase()}</button>
          ${st ? `<button class="btn btn-navy btn-sm" id="btnExportSave">Export .JSON</button>` : ''}
          <label class="btn btn-navy btn-sm" style="cursor:pointer">Import .JSON<input type="file" id="inpImportSave" accept=".json" style="display:none" /></label>
          ${st ? `<button class="btn btn-crimson btn-sm" id="btnBackTitle">Title Screen</button>` : ''}
        </div>
      </div>

      <div class="two-col">
        ${['0', '1', '2', '3'].map((slot) => {
          const rec = saves[slot];
          const sm = rec?.summary;
          return `
            <div class="item-card">
              <div class="item-head">
                <span class="item-title">${slot === '0' ? '⚡ Slot 0 (Auto-Save)' : `Save Slot ${slot}`}</span>
                <span class="item-stat-pill">${rec ? (rec.source === 'cloud' ? '☁ Cloud' : 'Local') : 'Empty'}</span>
              </div>
              ${sm ? `
                <div class="item-meta" style="color:var(--navy-top);font-weight:700">${sm.name} · ${sm.className} Base Lv.${sm.lv} / Job Lv.${sm.jobLv || 1}</div>
                <div class="item-meta">${sm.zoneName} · ${Number(sm.gold || 0).toLocaleString()} Silver · Bestiary ${sm.codexCount || 0}/${TOTAL_MONSTERS}</div>
              ` : `<div class="item-meta">Empty Save Slot</div>`}
              <div class="item-actions">
                ${st ? `<button class="btn btn-gold btn-sm" data-save="${slot}">Save</button>` : ''}
                ${rec ? `<button class="btn btn-emerald btn-sm" data-load="${slot}">Load</button>` : ''}
                ${rec ? `<button class="btn btn-crimson btn-sm" data-del="${slot}">Delete</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="p-card">
        <h3 class="card-h3">Quick Controls Guide (Mobile Touch &amp; PC Keyboard)</h3>
        <div class="item-meta" style="line-height:1.65;color:var(--ink-dark)">
          <strong>Move:</strong> Virtual Compass Joystick / Tap Ground / WASD &nbsp;·&nbsp;
          <strong>Attack:</strong> Tap or Hold ATK (Space) &nbsp;·&nbsp;
          <strong>Skills:</strong> 1–4 + Switch Page P1/P2 (F4) + Ultimate (F1) &nbsp;·&nbsp;
          <strong>Auto-Bot:</strong> F &nbsp;·&nbsp;
          <strong>Dash:</strong> Shift &nbsp;·&nbsp;
          <strong>Sit Regen:</strong> R &nbsp;·&nbsp;
          <strong>Potions/Wings:</strong> 5–8 &nbsp;·&nbsp;
          <strong>Mercenaries:</strong> F6–F9 &nbsp;·&nbsp;
          <strong>World Map:</strong> M
        </div>
      </div>
    `;

    bodyEl.querySelector('#btnOpenMapFromMore')?.addEventListener('click', () => this.open('map'));
    bodyEl.querySelector('#btnSwitchLangModal').onclick = () => {
      setLang(getLang() === 'en' ? 'th' : 'en');
      this.app.syncHud();
      this.renderCurrentModal();
    };
    bodyEl.querySelector('#btnBackTitle')?.addEventListener('click', () => {
      this.close();
      this.app.showTitleScreen();
    });
    bodyEl.querySelector('#btnExportSave')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(st, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `valoria_${st.hero.name}_lv${st.hero.lv}.json`;
      a.click();
    });
    bodyEl.querySelector('#inpImportSave')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = migrateState(JSON.parse(reader.result));
          if (!parsed) throw new Error('Invalid save');
          this.close();
          this.app.startWithState(parsed);
          this.app.toast('Imported save file successfully!', 'ok');
        } catch {
          this.app.toast('Invalid save JSON file.', 'err');
        }
      };
      reader.readAsText(f);
    });
    bodyEl.querySelectorAll('[data-save]').forEach((b) => {
      b.onclick = async () => {
        const res = await saveToSlot(b.dataset.save, st);
        sfx.chest();
        this.app.toast(`Saved to Slot ${b.dataset.save}${res.cloudOk ? ' (Cloud Synced ☁)' : ' (Local)'}!`, 'ok');
        this.renderCurrentModal();
      };
    });
    bodyEl.querySelectorAll('[data-load]').forEach((b) => {
      b.onclick = async () => {
        const loaded = await loadFromSlot(b.dataset.load);
        if (loaded) { sfx.portal(); this.close(); this.app.startWithState(loaded); this.app.toast(`Loaded Slot ${b.dataset.load}!`, 'ok'); }
      };
    });
    bodyEl.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => { await deleteSlot(b.dataset.del); this.renderCurrentModal(); };
    });
  }
}

export function renderClassPickerCards(container, selectedClassId, onSelect) {
  container.innerHTML = Object.values(CLASSES).map((c) => {
    const sel = c.id === selectedClassId;
    const bs = c.baseStats;
    return `
      <div class="class-card ${sel ? 'selected' : ''}" data-cid="${c.id}">
        <div class="class-card-portrait">
          <img src="${renderHeroPortraitUrl(c.id, null, 72)}" alt="${c.name}" />
        </div>
        <div class="class-card-body">
          <h3>${pickName(c)}</h3>
          <div class="role">${c.role}</div>
          ${c.trait ? `<div class="trait-badge">${c.trait.icon} ${c.trait.name}</div>` : ''}
          <div class="desc">${c.desc}</div>
          <div class="class-stat-chips">
            <span class="stat-chip">STR ${bs.str}</span>
            <span class="stat-chip">AGI ${bs.agi}</span>
            <span class="stat-chip">VIT ${bs.vit}</span>
            <span class="stat-chip">INT ${bs.int}</span>
            <span class="stat-chip">DEX ${bs.dex}</span>
            <span class="stat-chip">LUK ${bs.luk}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
  container.querySelectorAll('[data-cid]').forEach((card) => {
    card.onclick = () => { sfx.click(); onSelect(card.dataset.cid); };
  });
}
