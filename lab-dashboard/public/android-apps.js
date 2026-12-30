/* ============================================================================
   Homelab Android Release Vault — Client Logic
   Merges /android-releases.json (rich inspected metadata) with live
   /api/mobile/app-update (dynamic server folder scan) so new APKs show up
   instantly while all archived APKs display real SHA-256, ABI & DEX anatomy.
   XSS-safe: builds all dynamic nodes with document.createElement + textContent.
   ========================================================================== */
(function () {
  'use strict';

  const CURRENT_CERT_PREFIX = 'db9ace4bfa2a9aea';

  const state = {
    catalog: null,
    releases: [],
    latestHomelab: null,
    fallbackHomelab: null,
    installedVersion: null,
    inAndroidApp: false,
    activeApp: 'homelab',
    activeFilter: 'all',
    searchQuery: '',
    openKey: null,
    compareA: null,
    compareB: null,
  };

  // ── DOM helpers (strictly XSS-safe) ──────────────────────────────────────
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = String(v);
        else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === 'dataset' && typeof v === 'object') {
          for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    for (const ch of children.flat()) {
      if (ch == null || ch === false) continue;
      if (typeof ch === 'string' || typeof ch === 'number') {
        node.appendChild(document.createTextNode(String(ch)));
      } else {
        node.appendChild(ch);
      }
    }
    return node;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(msg, type) {
    if (window.LabUX && typeof window.LabUX.toast === 'function') {
      window.LabUX.toast(msg, { type: type || 'ok', timeout: 2800 });
    }
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(label ? `คัดลอก${label}แล้ว` : 'คัดลอกแล้ว', 'ok');
    } catch (_) {
      showToast('คัดลอกไม่สำเร็จ กรุณาเลือกข้อความด้วยตัวเอง', 'err');
    }
  }

  function formatMiB(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatThaiDate(iso) {
    if (!iso) return '–';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '–';
    try {
      return new Intl.DateTimeFormat('th-TH', {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d);
    } catch (_) {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function parseSemver(ver) {
    const m = String(ver || '').match(/^(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  }

  function compareSemver(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    for (let i = 0; i < 3; i++) {
      if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
  }

  function releaseKey(r) {
    return `${r.appId}:${r.version}`;
  }

  // ── Detect Homelab Android WebView / Installed Version ───────────────────
  function detectDevice() {
    let ver = null;
    try {
      if (window.HomelabAndroid && typeof window.HomelabAndroid.getAppVersion === 'function') {
        ver = String(window.HomelabAndroid.getAppVersion() || '').trim() || null;
      }
    } catch (_) {}
    if (!ver) {
      const m = (navigator.userAgent || '').match(/HomelabAndroid\/([0-9]+\.[0-9]+\.[0-9]+)/i);
      if (m) ver = m[1];
    }
    state.installedVersion = ver;
    state.inAndroidApp = Boolean(ver || /HomelabAndroid/i.test(navigator.userAgent || ''));

    const pill = $('devicePill');
    const txt = $('devicePillText');
    if (state.inAndroidApp) {
      pill.classList.add('is-android');
      txt.textContent = ver ? `เปิดจากแอป Homelab v${ver}` : 'เปิดจากแอป Homelab Android';
    } else if (/Android/i.test(navigator.userAgent || '')) {
      txt.textContent = 'เบราว์เซอร์มือถือ Android';
    } else {
      txt.textContent = 'เปิดจากเว็บเบราว์เซอร์';
    }
  }

  // ── Compatibility Assessment relative to installed version / unified key ─
  function getInstallGuidance(r) {
    if (r.appId !== 'homelab') {
      return {
        tone: 'safe',
        badge: 'แอปแยก (ติดตั้งคู่ได้)',
        text: `แพ็กเกจแยก (${r.packageName}) ติดตั้งคู่กับแอป Homelab ได้ทันทีไม่ทับกัน`,
        adb: `adb install -r ${r.fileName}`,
      };
    }
    if (!r.sameSigningKey) {
      return {
        tone: 'amber',
        badge: 'ลายเซ็นเก่า (ต้องลบก่อน)',
        text: 'รุ่นนี้ใช้คีย์เซ็นชุดเก่า (v1.0–v1.4) ต้องถอนการติดตั้งแอปปัจจุบันก่อนลงเสมอ',
        adb: `adb uninstall com.homelab.app && adb install ${r.fileName}`,
      };
    }
    if (state.installedVersion) {
      const cmp = compareSemver(r.version, state.installedVersion);
      if (cmp === 0) {
        return {
          tone: 'safe',
          badge: 'กำลังใช้งานบนเครื่องนี้',
          text: `รุ่นนี้ตรงกับที่ติดตั้งอยู่บนเครื่อง (v${state.installedVersion})`,
          adb: `adb install -r ${r.fileName}`,
        };
      }
      if (cmp > 0) {
        return {
          tone: 'safe',
          badge: 'ลงทับได้เลย',
          text: `ลายเซ็นตรงกับ v${state.installedVersion} สามารถอัปเดตลงทับโดยไม่ต้องลบแอป ข้อมูล Tailscale ในเครื่องอยู่ครบ`,
          adb: `adb install -r ${r.fileName}`,
        };
      }
      return {
        tone: 'amber',
        badge: 'ย้อนรุ่น (ลบก่อนลง)',
        text: `รุ่นนี้เก่ากว่า v${state.installedVersion} บนเครื่อง — Android ต้องถอนการติดตั้งก่อนลงรุ่นเก่ากว่า (หรือใช้ adb install -r -d บนคอม)`,
        adb: `adb install -r -d ${r.fileName}`,
      };
    }
    return {
      tone: 'safe',
      badge: 'ลายเซ็นชุดปัจจุบัน',
      text: 'ใช้ลายเซ็นกลางชุดปัจจุบัน (db9ace4b...) — อัปเดตจากรุ่น v1.5.0+ ลงทับได้เลย แต่ถ้าย้อนจากรุ่นใหม่กว่าต้องลบแอปก่อนลง',
      adb: `adb install -r -d ${r.fileName}`,
    };
  }

  // ── Data Fetch & Live Merge ──────────────────────────────────────────────
  async function loadCatalog(isManualRefresh) {
    const bust = Date.now();
    const [metaRes, liveRes] = await Promise.allSettled([
      fetch(`/android-releases.json?t=${bust}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/mobile/app-update?t=${bust}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ]);

    const catalog = metaRes.status === 'fulfilled' && metaRes.value ? metaRes.value : null;
    const live = liveRes.status === 'fulfilled' && liveRes.value && liveRes.value.ok ? liveRes.value : null;

    const byKey = new Map();
    if (catalog && Array.isArray(catalog.releases)) {
      for (const r of catalog.releases) {
        byKey.set(releaseKey(r), { ...r });
      }
    }

    // Merge live /api/mobile/app-update entries (picks up brand-new APKs automatically)
    if (live && Array.isArray(live.versions)) {
      const liveSet = new Set();
      for (const lv of live.versions) {
        const key = `homelab:${lv.version}`;
        liveSet.add(key);
        const existing = byKey.get(key);
        if (existing) {
          existing.sizeBytes = lv.sizeBytes || existing.sizeBytes;
          existing.updatedAt = lv.updatedAt || existing.updatedAt;
          existing.downloadPath = lv.downloadPath || existing.downloadPath;
          existing.availableOnDisk = true;
        } else {
          byKey.set(key, {
            appId: 'homelab',
            appName: 'Homelab Portal',
            packageName: 'com.homelab.app',
            version: lv.version,
            versionCode: 0,
            minSdk: 26,
            targetSdk: 35,
            fileName: lv.fileName,
            downloadPath: lv.downloadPath,
            sizeBytes: lv.sizeBytes || 0,
            updatedAt: lv.updatedAt || '',
            sha256: '',
            certSha256: '',
            sameSigningKey: true,
            signingKeyGroup: 'unified',
            isR8Slim: (lv.sizeBytes || 0) < 35 * 1024 * 1024,
            abis: [],
            anatomy: null,
            channel: 'latest',
            title: `Homelab v${lv.version} (ตรวจพบไฟล์ใหม่บนเซิร์ฟเวอร์)`,
            highlights: [],
            availableOnDisk: true,
          });
        }
      }
      // Remove any Homelab entry that no longer exists on disk
      for (const [k, item] of byKey.entries()) {
        if (item.appId === 'homelab' && liveSet.size > 0 && !liveSet.has(k)) {
          byKey.delete(k);
        }
      }
    }

    const releases = Array.from(byKey.values()).sort((a, b) => {
      if (a.appId !== b.appId) return a.appId === 'homelab' ? -1 : 1;
      const sc = compareSemver(b.version, a.version);
      if (sc !== 0) return sc;
      return (b.versionCode || 0) - (a.versionCode || 0);
    });

    const homelabReleases = releases.filter((r) => r.appId === 'homelab');
    state.catalog = catalog;
    state.releases = releases;
    state.latestHomelab = homelabReleases[0] || null;
    state.fallbackHomelab =
      homelabReleases.find((r) => !r.isR8Slim && r.sameSigningKey) ||
      homelabReleases[1] ||
      homelabReleases[0] ||
      null;

    // Default comparator pair: Safe Fallback (v1.10.1) vs Latest (v1.11.0)
    if (!state.compareA && state.fallbackHomelab) state.compareA = releaseKey(state.fallbackHomelab);
    if (!state.compareB && state.latestHomelab) state.compareB = releaseKey(state.latestHomelab);

    renderHeaderStats();
    renderSafetyDock();
    renderComparatorControls();
    renderComparator();
    renderAppTabs();
    renderLedger();

    if (isManualRefresh) {
      showToast(`สแกนล่าสุดแล้ว พบ ${releases.length} ไฟล์ APK พร้อมโหลด`, 'ok');
    }
  }

  function renderHeaderStats() {
    const homelabCount = state.releases.filter((r) => r.appId === 'homelab').length;
    const totalBytes = state.releases.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    const totalGiB = (totalBytes / (1024 * 1024 * 1024)).toFixed(2);
    const oldest = state.releases.filter((r) => r.appId === 'homelab').slice(-1)[0];
    const newest = state.latestHomelab;
    const rangeStr = oldest && newest ? `v${oldest.version} – v${newest.version}` : '';
    $('vaultSubtitle').textContent =
      `เก็บครบ ${homelabCount} รุ่นของ Homelab (${rangeStr}) รวม ${state.releases.length} ไฟล์ (${totalGiB} GB) พร้อมดาวน์โหลดย้อนกลับได้ตลอดเวลา`;
  }

  function bindDownloadClick(anchor, rel) {
    anchor.href = rel.downloadPath;
    anchor.addEventListener('click', () => {
      const msg = state.inAndroidApp
        ? `เริ่มดาวน์โหลด ${rel.fileName} ผ่านท่อ Tailscale ในแอปแล้ว`
        : `เริ่มดาวน์โหลด ${rel.fileName} (${formatMiB(rel.sizeBytes)})`;
      showToast(msg, 'ok');
    });
  }

  function renderSafetyDock() {
    const fb = state.fallbackHomelab;
    const lt = state.latestHomelab;

    if (fb) {
      $('fallbackVer').textContent = `Homelab v${fb.version}`;
      $('fallbackSize').textContent = formatMiB(fb.sizeBytes);
      $('fallbackMeta').textContent = `vc ${fb.versionCode || '–'}  ${formatThaiDate(fb.updatedAt)}`;
      const btn = $('fallbackDownloadBtn');
      btn.textContent = `ดาวน์โหลด v${fb.version} สำรองไว้`;
      btn.setAttribute('href', fb.downloadPath);
      btn.onclick = () => showToast(`เริ่มดาวน์โหลด ${fb.fileName} (${formatMiB(fb.sizeBytes)})`, 'ok');

      $('fallbackInspectBtn').onclick = () => {
        state.activeApp = 'homelab';
        state.activeFilter = 'all';
        state.searchQuery = '';
        $('releaseSearch').value = '';
        state.openKey = releaseKey(fb);
        syncTabAndFilterUI();
        renderLedger();
        const row = document.querySelector(`[data-rel-key="${CSS.escape(releaseKey(fb))}"]`);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };

      const adbEl = $('adbSampleCmd');
      if (adbEl) adbEl.textContent = `adb install -r -d ${fb.fileName}`;
    }

    if (lt) {
      $('latestVer').textContent = `Homelab v${lt.version}`;
      $('latestSize').textContent = formatMiB(lt.sizeBytes);
      $('latestMeta').textContent = `vc ${lt.versionCode || '–'}  ${formatThaiDate(lt.updatedAt)}`;
      const btn = $('latestDownloadBtn');
      btn.textContent = `ดาวน์โหลด v${lt.version}`;
      btn.setAttribute('href', lt.downloadPath);
      btn.onclick = () => showToast(`เริ่มดาวน์โหลด ${lt.fileName} (${formatMiB(lt.sizeBytes)})`, 'ok');

      $('jumpCompareBtn').onclick = () => {
        if (fb) state.compareA = releaseKey(fb);
        state.compareB = releaseKey(lt);
        renderComparatorControls();
        renderComparator();
        $('comparatorSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    }
  }

  // ── Interactive APK Anatomy Comparator ───────────────────────────────────
  function renderComparatorControls() {
    const homelabWithAnatomy = state.releases.filter((r) => r.appId === 'homelab' && r.anatomy);
    const selA = $('compareSelectA');
    const selB = $('compareSelectB');
    selA.textContent = '';
    selB.textContent = '';

    for (const r of homelabWithAnatomy) {
      const label = `v${r.version} (${formatMiB(r.sizeBytes)}${r.isR8Slim ? ' R8' : ''})`;
      selA.appendChild(el('option', { value: releaseKey(r), text: label }));
      selB.appendChild(el('option', { value: releaseKey(r), text: label }));
    }

    if (state.compareA) selA.value = state.compareA;
    if (state.compareB) selB.value = state.compareB;
  }

  function buildAnatomyRow(rel, maxBytes) {
    const a = rel.anatomy || { arm64Bytes: 0, otherAbiBytes: 0, dexBytes: 0, dexRawBytes: 0, dexCount: 0, resBytes: 0, otherBytes: 0 };
    const total = rel.sizeBytes || 1;
    const scalePct = Math.max(8, Math.min(100, (total / Math.max(maxBytes, 1)) * 100));

    const armPct = (a.arm64Bytes / total) * 100;
    const emuPct = (a.otherAbiBytes / total) * 100;
    const dexPct = (a.dexBytes / total) * 100;
    const resPct = Math.max(0, 100 - armPct - emuPct - dexPct);

    const fill = el(
      'div',
      { class: 'anatomy-fill', style: `width:${scalePct.toFixed(2)}%` },
      el('div', { class: 'seg seg--arm64', style: `width:${armPct.toFixed(2)}%`, title: `arm64-v8a: ${formatMiB(a.arm64Bytes)}` }),
      el('div', { class: 'seg seg--emu', style: `width:${emuPct.toFixed(2)}%`, title: `Emulator/Other ABIs: ${formatMiB(a.otherAbiBytes)}` }),
      el('div', { class: 'seg seg--dex', style: `width:${dexPct.toFixed(2)}%`, title: `DEX (${a.dexCount}): ${formatMiB(a.dexBytes)}` }),
      el('div', { class: 'seg seg--res', style: `width:${resPct.toFixed(2)}%`, title: `Resources/Meta: ${formatMiB(a.resBytes + a.otherBytes)}` })
    );

    const abiLabel = rel.abis && rel.abis.length ? rel.abis.join(', ') : 'pure DEX';

    return el(
      'div',
      { class: 'anatomy-row' },
      el(
        'div',
        { class: 'anatomy-row__top' },
        el(
          'div',
          { class: 'anatomy-row__label' },
          el('span', { text: `Homelab v${rel.version}` }),
          el('span', {
            class: rel.isR8Slim ? 'tag tag--sky' : 'tag tag--safe',
            text: rel.isR8Slim ? 'arm64 + R8' : `${(rel.abis || []).length}-ABI เต็ม`,
          })
        ),
        el('span', { class: 'anatomy-row__total', text: formatMiB(rel.sizeBytes) })
      ),
      el('div', { class: 'anatomy-track' }, fill),
      el(
        'div',
        { class: 'anatomy-row__metrics' },
        el('span', null, 'arm64: ', el('b', { text: formatMiB(a.arm64Bytes) })),
        el('span', null, 'x86_64/Emulator: ', el('b', { text: formatMiB(a.otherAbiBytes) })),
        el('span', null, `DEX (${a.dexCount} ไฟล์): `, el('b', { text: `${formatMiB(a.dexBytes)} (ดิบ ${formatMiB(a.dexRawBytes)})` })),
        el('span', null, 'ABIs: ', el('b', { text: abiLabel }))
      )
    );
  }

  function renderComparator() {
    const barsEl = $('anatomyBars');
    const verdictsEl = $('anatomyVerdicts');
    barsEl.textContent = '';
    verdictsEl.textContent = '';

    const relA = state.releases.find((r) => releaseKey(r) === state.compareA);
    const relB = state.releases.find((r) => releaseKey(r) === state.compareB);
    if (!relA || !relB || !relA.anatomy || !relB.anatomy) {
      barsEl.appendChild(el('div', { class: 'ledger-empty', text: 'ไม่มีข้อมูลโครงสร้าง APK สำหรับเปรียบเทียบ' }));
      return;
    }

    const maxBytes = Math.max(relA.sizeBytes, relB.sizeBytes);
    barsEl.appendChild(buildAnatomyRow(relA, maxBytes));
    barsEl.appendChild(buildAnatomyRow(relB, maxBytes));

    // Verdict 1: arm64 native engine integrity
    const armDiffKB = Math.round((relB.anatomy.arm64Bytes - relA.anatomy.arm64Bytes) / 1024);
    const armSame = Math.abs(armDiffKB) < 512;
    const armText = armSame
      ? `อยู่ครบ 100% (${formatMiB(relA.anatomy.arm64Bytes)} vs ${formatMiB(relB.anatomy.arm64Bytes)}) — ตัวท่อ Tailscale สำหรับมือถือไม่ได้หายไปไหน`
      : `ต่างกัน ${armDiffKB > 0 ? '+' : ''}${armDiffKB} KB (${formatMiB(relA.anatomy.arm64Bytes)} → ${formatMiB(relB.anatomy.arm64Bytes)})`;

    // Verdict 2: Where the size savings came from
    const sizeDelta = relB.sizeBytes - relA.sizeBytes;
    const emuDelta = relB.anatomy.otherAbiBytes - relA.anatomy.otherAbiBytes;
    const dexDelta = relB.anatomy.dexBytes - relA.anatomy.dexBytes;
    let deltaText;
    if (sizeDelta === 0) {
      deltaText = 'ขนาดเท่ากันทั้งสองรุ่น';
    } else if (sizeDelta < 0) {
      const pct = Math.abs((sizeDelta / relA.sizeBytes) * 100).toFixed(1);
      deltaText = `เบาลง ${formatMiB(Math.abs(sizeDelta))} (-${pct}%): ตัด Emulator ${formatMiB(Math.abs(emuDelta))} + ย่อ DEX ${formatMiB(Math.abs(dexDelta))}`;
    } else {
      const pct = ((sizeDelta / relA.sizeBytes) * 100).toFixed(1);
      deltaText = `ใหญ่ขึ้น ${formatMiB(sizeDelta)} (+${pct}%): ABI อื่น ${formatMiB(emuDelta)}, DEX ${formatMiB(dexDelta)}`;
    }

    // Verdict 3: Signing key compatibility
    const sameCert = Boolean(relA.certSha256 && relB.certSha256 && relA.certSha256 === relB.certSha256);
    const certText = sameCert
      ? `ลายเซ็นตรงกัน 100% (${relA.certSha256.slice(0, 12)}...) — อัปเดตจากรุ่นต่ำไประดับสูงกว่าลงทับได้ทันที`
      : `คนละลายเซ็น (${(relA.certSha256 || '?').slice(0, 10)} vs ${(relB.certSha256 || '?').slice(0, 10)}) — ต้องถอนการติดตั้งก่อนเปลี่ยนรุ่น`;

    verdictsEl.appendChild(
      el(
        'div',
        { class: `verdict-box ${armSame ? 'verdict-box--safe' : ''}` },
        el('div', { class: 'verdict-box__k', text: 'เครื่องยนต์มือถือ (arm64-v8a)' }),
        el('div', { class: 'verdict-box__v', text: armText })
      )
    );
    verdictsEl.appendChild(
      el(
        'div',
        { class: 'verdict-box' },
        el('div', { class: 'verdict-box__k', text: 'ส่วนต่างขนาดไฟล์มาจากไหน' }),
        el('div', { class: 'verdict-box__v', text: deltaText })
      )
    );
    verdictsEl.appendChild(
      el(
        'div',
        { class: `verdict-box ${sameCert ? 'verdict-box--safe' : 'verdict-box--amber'}` },
        el('div', { class: 'verdict-box__k', text: 'ความเข้ากันได้ของลายเซ็นดิจิทัล' }),
        el('div', { class: 'verdict-box__v', text: certText })
      )
    );
  }

  // ── Filter & Render Complete Release Ledger ──────────────────────────────
  function renderAppTabs() {
    const hlCount = state.releases.filter((r) => r.appId === 'homelab').length;
    const wmCount = state.releases.filter((r) => r.appId === 'wattmeter').length;
    const gzCount = state.releases.filter((r) => r.appId === 'gamezone').length;
    const tabs = document.querySelectorAll('#appTabs .tab-pill');
    tabs.forEach((btn) => {
      const app = btn.dataset.app;
      if (app === 'homelab') btn.textContent = `Homelab Portal (${hlCount})`;
      else if (app === 'wattmeter') btn.textContent = `WattMeter (${wmCount})`;
      else if (app === 'gamezone') btn.textContent = `Game Zone (${gzCount})`;
      else btn.textContent = `ทั้งหมด (${state.releases.length})`;
    });
  }

  function syncTabAndFilterUI() {
    document.querySelectorAll('#appTabs .tab-pill').forEach((btn) => {
      const active = btn.dataset.app === state.activeApp;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('#filterChips .chip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.filter === state.activeFilter);
    });
  }

  function getFilteredReleases() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.releases.filter((r) => {
      if (state.activeApp !== 'all' && r.appId !== state.activeApp) return false;
      if (state.activeFilter === 'unified' && !r.sameSigningKey) return false;
      if (state.activeFilter === 'legacy' && r.sameSigningKey) return false;
      if (state.activeFilter === 'r8slim' && !r.isR8Slim) return false;
      if (state.activeFilter === 'full4abi' && (r.isR8Slim || (r.abis || []).length < 4)) return false;
      if (q) {
        const hay = [
          r.appName,
          r.version,
          `v${r.version}`,
          r.fileName,
          r.title,
          ...(r.highlights || []),
          r.packageName,
          ...(r.abis || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function buildReleaseRow(r) {
    const key = releaseKey(r);
    const isOpen = state.openKey === key;
    const guidance = getInstallGuidance(r);
    const isLatest = state.latestHomelab && releaseKey(state.latestHomelab) === key;
    const isFallback = state.fallbackHomelab && releaseKey(state.fallbackHomelab) === key;
    const isInstalled = r.appId === 'homelab' && state.installedVersion === r.version;

    const tags = [];
    if (r.appId !== 'homelab') tags.push(el('span', { class: 'tag tag--sky', text: r.appName }));
    if (isInstalled) tags.push(el('span', { class: 'tag tag--installed', text: 'ติดตั้งอยู่บนเครื่องนี้' }));
    if (isLatest) tags.push(el('span', { class: 'tag tag--sky', text: 'รุ่นล่าสุด' }));
    if (isFallback) tags.push(el('span', { class: 'tag tag--safe', text: 'จุดย้อนกลับแนะนำ' }));
    if (r.appId === 'homelab') {
      tags.push(
        el('span', {
          class: r.sameSigningKey ? 'tag' : 'tag tag--amber',
          text: r.sameSigningKey ? 'ลายเซ็นชุดปัจจุบัน' : 'ลายเซ็นเก่า (ต้องลบก่อน)',
        })
      );
      tags.push(
        el('span', {
          class: 'tag',
          text: r.isR8Slim ? 'arm64 + R8' : `${(r.abis || []).length || 4}-ABI เต็ม`,
        })
      );
    }

    const row = el('article', {
      class: `rel-row${isOpen ? ' is-open' : ''}`,
      dataset: { relKey: key },
    });

    const toggleDrawer = () => {
      state.openKey = state.openKey === key ? null : key;
      renderLedger();
    };

    const detailsBtn = el('button', {
      type: 'button',
      class: 'btn btn--subtle btn--tiny',
      text: isOpen ? 'ซ่อน' : 'รายละเอียด',
      'aria-expanded': isOpen ? 'true' : 'false',
      onClick: toggleDrawer,
    });

    const dlBtn = el('a', {
      href: r.downloadPath,
      class: isFallback ? 'btn btn--safe btn--tiny' : isLatest ? 'btn btn--primary btn--tiny' : 'btn btn--tiny',
      text: 'ดาวน์โหลด',
      onClick: () => {
        showToast(`เริ่มดาวน์โหลด ${r.fileName} (${formatMiB(r.sizeBytes)})`, 'ok');
      },
    });

    const abiShort = r.isR8Slim ? 'arm64' : (r.abis && r.abis.length ? `${r.abis.length} ABIs` : 'universal');

    const mainRow = el(
      'div',
      { class: 'rel-row__main' },
      el(
        'div',
        { class: 'rel-row__id' },
        el(
          'div',
          { class: 'rel-ver-line' },
          el('span', { class: 'rel-ver', text: `v${r.version}` }),
          r.versionCode ? el('span', { class: 'rel-vc', text: `vc ${r.versionCode}` }) : null
        ),
        el('span', { class: 'rel-date', text: formatThaiDate(r.updatedAt) })
      ),
      el(
        'div',
        { class: 'rel-row__body' },
        el('div', { class: 'rel-tags' }, tags),
        el('p', { class: 'rel-title', text: r.title || r.fileName })
      ),
      el(
        'div',
        { class: 'rel-row__right' },
        el(
          'div',
          { class: 'rel-size-col' },
          el('span', { class: 'rel-size', text: formatMiB(r.sizeBytes) }),
          el('span', { class: 'rel-abi-note', text: abiShort })
        ),
        el('div', { class: 'rel-actions' }, detailsBtn, dlBtn)
      )
    );

    // Drawer content (only built when open to keep DOM light)
    const drawer = el('div', { class: 'rel-drawer' });
    if (isOpen) {
      const highlightsList = r.highlights && r.highlights.length
        ? el('ul', { class: 'changelog-list' }, r.highlights.map((h) => el('li', { text: h })))
        : el('p', { class: 'panel__sub', text: 'ไม่มีบันทึกการเปลี่ยนแปลงเพิ่มเติมสำหรับรุ่นนี้' });

      const a = r.anatomy;
      const specRows = [
        ['ไฟล์ติดตั้ง', r.fileName],
        ['Package ID', r.packageName || '–'],
        ['Android SDK', `min ${r.minSdk} / target ${r.targetSdk}`],
        ['สถาปัตยกรรม (ABIs)', (r.abis && r.abis.length ? r.abis.join(', ') : 'Pure DEX (ทุกเครื่อง)')],
        a ? ['โครงสร้างไส้ใน', `arm64 ${formatMiB(a.arm64Bytes)} · อื่นๆ ${formatMiB(a.otherAbiBytes)} · DEX(${a.dexCount}) ${formatMiB(a.dexBytes)}`] : null,
      ].filter(Boolean);

      const specsWrap = el(
        'div',
        { class: 'spec-grid' },
        specRows.map(([k, v]) =>
          el('div', { class: 'spec-row' }, el('span', { class: 'spec-k', text: k }), el('span', { class: 'spec-v', text: v }))
        )
      );

      const hashBox = el('div', { class: 'hash-box' });
      if (r.sha256) {
        hashBox.appendChild(
          el(
            'div',
            { class: 'code-inline' },
            el('code', { text: `SHA-256: ${r.sha256}` }),
            el('button', {
              type: 'button',
              class: 'btn btn--tiny',
              text: 'คัดลอก',
              onClick: () => copyText(r.sha256, ' SHA-256 '),
            })
          )
        );
      }
      if (r.certSha256) {
        hashBox.appendChild(
          el(
            'div',
            { class: 'code-inline' },
            el('code', { text: `Signing Key: ${r.certSha256}` }),
            el('button', {
              type: 'button',
              class: 'btn btn--tiny',
              text: 'คัดลอก',
              onClick: () => copyText(r.certSha256, ' Signing Key '),
            })
          )
        );
      }
      hashBox.appendChild(
        el(
          'div',
          { class: 'code-inline' },
          el('code', { text: guidance.adb }),
          el('button', {
            type: 'button',
            class: 'btn btn--tiny',
            text: 'คัดลอก ADB',
            onClick: () => copyText(guidance.adb, 'คำสั่ง ADB '),
          })
        )
      );

      const footerActions = el('div', { class: 'rel-actions' });
      footerActions.appendChild(
        el('button', {
          type: 'button',
          class: 'btn btn--subtle btn--tiny',
          text: 'คัดลอกลิงก์โหลด',
          onClick: () => copyText(`${window.location.origin}${r.downloadPath}`, 'ลิงก์ดาวน์โหลด'),
        })
      );
      if (r.appId === 'homelab' && r.anatomy && state.latestHomelab && releaseKey(state.latestHomelab) !== key) {
        footerActions.appendChild(
          el('button', {
            type: 'button',
            class: 'btn btn--subtle btn--tiny',
            text: `เทียบกับ v${state.latestHomelab.version}`,
            onClick: () => {
              state.compareA = key;
              state.compareB = releaseKey(state.latestHomelab);
              renderComparatorControls();
              renderComparator();
              $('comparatorSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
            },
          })
        );
      }

      drawer.appendChild(
        el(
          'div',
          { class: 'drawer-inner' },
          el('div', { class: 'drawer-section' }, el('h4', { text: 'สิ่งที่เปลี่ยนแปลงในรุ่นนี้' }), highlightsList),
          el('div', { class: 'drawer-section' }, el('h4', { text: 'ข้อมูลทางเทคนิค & ลายเซ็นตรวจสอบ' }), specsWrap, hashBox),
          el(
            'div',
            { class: 'drawer-footer' },
            el('span', { class: `compat-banner compat-banner--${guidance.tone}`, text: guidance.text }),
            footerActions
          )
        )
      );
    }

    row.appendChild(mainRow);
    row.appendChild(drawer);
    return row;
  }

  function renderLedger() {
    const listEl = $('ledgerList');
    const filtered = getFilteredReleases();
    listEl.textContent = '';

    $('ledgerCountText').textContent =
      filtered.length === state.releases.length
        ? `แสดงทั้งหมด ${filtered.length} รุ่น (เรียงจากใหม่ล่าสุดไปรุ่นแรก)`
        : `แสดง ${filtered.length} จากทั้งหมด ${state.releases.length} รุ่น`;

    if (!filtered.length) {
      listEl.appendChild(
        el('div', {
          class: 'ledger-empty',
          text: 'ไม่พบรุ่นที่ตรงกับคำค้นหาหรือตัวกรอง ลองล้างตัวกรองเพื่อดูไฟล์ APK ทั้งหมด',
        })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const r of filtered) {
      frag.appendChild(buildReleaseRow(r));
    }
    listEl.appendChild(frag);
  }

  // ── Event Binding ────────────────────────────────────────────────────────
  function bindEvents() {
    $('refreshBtn').addEventListener('click', () => {
      const p = loadCatalog(true);
      if (window.LabUX && typeof window.LabUX.busy === 'function') {
        window.LabUX.busy($('refreshBtn'), p);
      }
    });

    $('compareSelectA').addEventListener('change', (e) => {
      state.compareA = e.target.value;
      renderComparator();
    });

    $('compareSelectB').addEventListener('change', (e) => {
      state.compareB = e.target.value;
      renderComparator();
    });

    $('compareSwapBtn').addEventListener('click', () => {
      const tmp = state.compareA;
      state.compareA = state.compareB;
      state.compareB = tmp;
      renderComparatorControls();
      renderComparator();
    });

    $('copyAdbSampleBtn').addEventListener('click', () => {
      const txt = $('adbSampleCmd').textContent || '';
      copyText(txt, 'คำสั่ง ADB ');
    });

    document.querySelectorAll('#appTabs .tab-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeApp = btn.dataset.app || 'homelab';
        syncTabAndFilterUI();
        renderLedger();
      });
    });

    document.querySelectorAll('#filterChips .chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeFilter = btn.dataset.filter || 'all';
        syncTabAndFilterUI();
        renderLedger();
      });
    });

    const searchInput = $('releaseSearch');
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value || '';
      renderLedger();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== searchInput && !['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement || {}).tagName)) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === 'Escape') {
        if (document.activeElement === searchInput && searchInput.value) {
          searchInput.value = '';
          state.searchQuery = '';
          renderLedger();
        } else if (state.openKey) {
          state.openKey = null;
          renderLedger();
        }
      }
    });
  }

  // ── Boot ─────────────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', () => {
    detectDevice();
    bindEvents();
    loadCatalog(false).catch((err) => {
      console.error('[android-apps] load failed:', err);
      $('ledgerList').textContent = 'โหลดรายการไฟล์ APK ไม่สำเร็จ กรุณากดรีเฟรชรายการใหม่อีกครั้ง';
    });
  });
})();
