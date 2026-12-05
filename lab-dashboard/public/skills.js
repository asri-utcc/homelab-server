'use strict';

(function () {
    const state = {
        skills: [],
        stats: null,
        search: '',
        source: 'all',
        category: 'all',
        quickFilter: 'all',
        activeSkill: null,
    };

    const el = {
        grid: document.getElementById('skillsGrid'),
        search: document.getElementById('skillSearchInput'),
        source: document.getElementById('sourceSelect'),
        catTabs: document.getElementById('categoryTabs'),
        statsTiles: document.querySelectorAll('.stat-tile'),
        statTotal: document.getElementById('statTotal'),
        statEnabled: document.getElementById('statEnabled'),
        statEditable: document.getElementById('statEditable'),
        statDisabled: document.getElementById('statDisabled'),
        statBuiltin: document.getElementById('statBuiltin'),
        refreshBtn: document.getElementById('refreshSkillsBtn'),
        openCreateBtn: document.getElementById('openCreateBtn'),

        detailModal: document.getElementById('detailModal'),
        closeDetailBtn: document.getElementById('closeDetailBtn'),
        detailIcon: document.getElementById('detailIcon'),
        detailTitle: document.getElementById('detailTitle'),
        detailMeta: document.getElementById('detailMeta'),
        detailSummaryTh: document.getElementById('detailSummaryTh'),
        detailTriggerWrap: document.getElementById('detailTriggerWrap'),
        detailTrigger: document.getElementById('detailTrigger'),
        detailExamplesWrap: document.getElementById('detailExamplesWrap'),
        detailExamples: document.getElementById('detailExamples'),
        detailPath: document.getElementById('detailPath'),
        detailExtraFiles: document.getElementById('detailExtraFiles'),
        detailRawViewer: document.getElementById('detailRawViewer'),
        editRawTextarea: document.getElementById('editRawTextarea'),
        editTabBtn: document.getElementById('editTabBtn'),
        tabViewPanel: document.getElementById('tabViewPanel'),
        tabEditPanel: document.getElementById('tabEditPanel'),
        editStatusMsg: document.getElementById('editStatusMsg'),
        saveEditBtn: document.getElementById('saveEditBtn'),
        detailFooter: document.getElementById('detailFooter'),
        toggleSkillBtn: document.getElementById('toggleSkillBtn'),
        deleteSkillBtn: document.getElementById('deleteSkillBtn'),

        createModal: document.getElementById('createModal'),
        closeCreateBtn: document.getElementById('closeCreateBtn'),
        cancelCreateBtn: document.getElementById('cancelCreateBtn'),
        createForm: document.getElementById('createSkillForm'),
        newSkillId: document.getElementById('newSkillId'),
        newSkillSource: document.getElementById('newSkillSource'),
        newSkillName: document.getElementById('newSkillName'),
        newSkillDesc: document.getElementById('newSkillDesc'),
        newSkillBody: document.getElementById('newSkillBody'),
        createStatusMsg: document.getElementById('createStatusMsg'),
        toast: document.getElementById('toastEl'),
    };

    const CATEGORY_LABELS = {
        design: 'ดีไซน์ & UI',
        media: 'AI & สื่อ',
        system: 'ระบบ & DevOps',
        data: 'ข้อมูล & เอกสาร',
        smarthome: 'Smart Home',
    };

    function showToast(msg) {
        el.toast.textContent = msg;
        el.toast.classList.add('is-visible');
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => el.toast.classList.remove('is-visible'), 2600);
    }

    function createPill(text, cls) {
        const span = document.createElement('span');
        span.className = `pill ${cls || ''}`.trim();
        span.textContent = text;
        return span;
    }

    async function apiJson(url, options) {
        const res = await fetch(url, options);
        const data = await res.json();
        if (!res.ok || data.ok === false) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }
        return data;
    }

    async function loadSkills() {
        try {
            const data = await apiJson('/api/skills');
            state.skills = data.skills || [];
            state.stats = data.stats || null;
            renderStats();
            renderGrid();
        } catch (err) {
            el.grid.textContent = '';
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = `โหลดรายการสกิลไม่สำเร็จ: ${err.message}`;
            el.grid.appendChild(empty);
        }
    }

    function renderStats() {
        if (!state.stats) return;
        el.statTotal.textContent = String(state.stats.total);
        el.statEnabled.textContent = String(state.stats.enabled);
        el.statEditable.textContent = String(state.stats.editable);
        el.statDisabled.textContent = String(state.stats.disabled);
        el.statBuiltin.textContent = String(state.stats.builtin);
    }

    function getFilteredSkills() {
        const q = state.search.trim().toLowerCase();
        return state.skills.filter((s) => {
            if (state.source !== 'all' && s.source !== state.source) return false;
            if (state.category !== 'all' && s.category !== state.category) return false;
            if (state.quickFilter === 'enabled' && !s.enabled) return false;
            if (state.quickFilter === 'disabled' && s.enabled) return false;
            if (state.quickFilter === 'editable' && !s.editable) return false;
            if (state.quickFilter === 'builtin' && s.source !== 'builtin') return false;
            if (q) {
                const hay = `${s.id} ${s.name} ${s.titleTh} ${s.summaryTh} ${s.description} ${s.triggersTh}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function renderGrid() {
        const list = getFilteredSkills();
        el.grid.textContent = '';

        if (list.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'ไม่พบสกิลที่ตรงกับตัวกรอง ลองล้างคำค้นหาหรือเลือกหมวด "ทั้งหมด"';
            el.grid.appendChild(empty);
            return;
        }

        const frag = document.createDocumentFragment();
        for (const skill of list) {
            const card = document.createElement('article');
            card.className = `skill-card${skill.enabled ? '' : ' skill-card--disabled'}`;

            const head = document.createElement('div');
            head.className = 'skill-card__head';

            const idRow = document.createElement('div');
            idRow.className = 'skill-card__id-row';

            const iconBox = document.createElement('div');
            iconBox.className = 'skill-card__icon';
            iconBox.textContent = skill.icon || '🔧';

            const titleWrap = document.createElement('div');
            const title = document.createElement('h3');
            title.className = 'skill-card__title';
            title.textContent = skill.titleTh || skill.name;

            const slug = document.createElement('span');
            slug.className = 'skill-card__slug';
            slug.textContent = skill.id;

            titleWrap.appendChild(title);
            titleWrap.appendChild(slug);
            idRow.appendChild(iconBox);
            idRow.appendChild(titleWrap);

            const badges = document.createElement('div');
            badges.className = 'skill-card__badges';
            badges.appendChild(createPill(skill.enabled ? 'เปิดใช้งาน' : 'ปิดชั่วคราว', skill.enabled ? 'pill--on' : 'pill--off'));
            if (!skill.editable) {
                badges.appendChild(createPill('Builtin', 'pill--builtin'));
            }

            head.appendChild(idRow);
            head.appendChild(badges);

            const desc = document.createElement('p');
            desc.className = 'skill-card__desc';
            desc.textContent = skill.summaryTh || skill.description || 'ไม่มีคำอธิบาย';

            const foot = document.createElement('div');
            foot.className = 'skill-card__foot';

            const sourceText = document.createElement('span');
            sourceText.className = 'skill-card__source';
            const catLabel = CATEGORY_LABELS[skill.category] || skill.category;
            sourceText.textContent = `${catLabel} · ${skill.source}`;

            const actions = document.createElement('div');
            actions.className = 'skill-card__actions';

            if (skill.editable) {
                const toggleBtn = document.createElement('button');
                toggleBtn.type = 'button';
                toggleBtn.className = 'btn btn--sm';
                toggleBtn.textContent = skill.enabled ? 'ปิด' : 'เปิด';
                toggleBtn.addEventListener('click', () => handleToggle(skill));
                actions.appendChild(toggleBtn);
            }

            const inspectBtn = document.createElement('button');
            inspectBtn.type = 'button';
            inspectBtn.className = 'btn btn--sm btn--primary';
            inspectBtn.textContent = skill.editable ? 'อ่าน / แก้ไข' : 'ดูรายละเอียด';
            inspectBtn.addEventListener('click', () => openDetail(skill));
            actions.appendChild(inspectBtn);

            foot.appendChild(sourceText);
            foot.appendChild(actions);

            card.appendChild(head);
            card.appendChild(desc);
            card.appendChild(foot);
            frag.appendChild(card);
        }
        el.grid.appendChild(frag);
    }

    async function handleToggle(skill) {
        try {
            const nextState = !skill.enabled;
            await apiJson('/api/skills/toggle', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: skill.id, source: skill.source, enabled: nextState }),
            });
            showToast(`${nextState ? 'เปิดใช้งาน' : 'ปิดชั่วคราว'}สกิล ${skill.id} แล้ว`);
            await loadSkills();
            if (state.activeSkill && state.activeSkill.id === skill.id && state.activeSkill.source === skill.source) {
                await openDetail({ id: skill.id, source: skill.source });
            }
        } catch (err) {
            showToast(`สลับสถานะไม่สำเร็จ: ${err.message}`);
        }
    }

    function switchDetailTab(tabName) {
        document.querySelectorAll('.modal-tab').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.tab === tabName);
        });
        el.tabViewPanel.hidden = tabName !== 'view';
        el.tabEditPanel.hidden = tabName !== 'edit';
    }

    async function openDetail(skillRef) {
        try {
            const data = await apiJson(`/api/skills/detail?source=${encodeURIComponent(skillRef.source)}&id=${encodeURIComponent(skillRef.id)}`);
            const s = data.skill;
            state.activeSkill = s;

            el.detailIcon.textContent = s.icon || '🔧';
            el.detailTitle.textContent = s.titleTh || s.name;
            el.detailMeta.textContent = '';
            el.detailMeta.appendChild(createPill(s.id, 'mono'));
            el.detailMeta.appendChild(createPill(s.sourceLabel));
            el.detailMeta.appendChild(createPill(s.enabled ? 'เปิดใช้งาน' : 'ปิดชั่วคราว', s.enabled ? 'pill--on' : 'pill--off'));

            el.detailSummaryTh.textContent = s.summaryTh || s.description || '';
            if (s.triggersTh) {
                el.detailTriggerWrap.hidden = false;
                el.detailTrigger.textContent = s.triggersTh;
            } else {
                el.detailTriggerWrap.hidden = true;
            }

            if (Array.isArray(s.examples) && s.examples.length > 0) {
                el.detailExamplesWrap.hidden = false;
                el.detailExamples.textContent = '';
                for (const ex of s.examples) {
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'example-chip';
                    chip.textContent = ex;
                    chip.addEventListener('click', () => {
                        navigator.clipboard?.writeText(ex);
                        showToast('คัดลอกตัวอย่างคำสั่งแล้ว');
                    });
                    el.detailExamples.appendChild(chip);
                }
            } else {
                el.detailExamplesWrap.hidden = true;
            }

            el.detailPath.textContent = s.filePath;
            el.detailExtraFiles.textContent = s.extraFiles && s.extraFiles.length > 0
                ? `ไฟล์เพิ่มเติมในโฟลเดอร์: ${s.extraFiles.map((f) => f.isDir ? `${f.name}/` : f.name).join(', ')}`
                : '';

            el.detailRawViewer.textContent = s.rawContent || '';
            el.editRawTextarea.value = s.rawContent || '';
            el.editStatusMsg.textContent = '';

            el.editTabBtn.hidden = !s.editable;
            el.detailFooter.hidden = !s.editable;
            el.toggleSkillBtn.textContent = s.enabled ? 'ปิดชั่วคราว' : 'เปิดใช้งานอีกครั้ง';
            switchDetailTab('view');
            el.detailModal.classList.add('is-open');
        } catch (err) {
            showToast(`เปิดรายละเอียดไม่สำเร็จ: ${err.message}`);
        }
    }

    function closeDetail() {
        el.detailModal.classList.remove('is-open');
        state.activeSkill = null;
    }

    function openCreateModal() {
        el.createForm.reset();
        el.createStatusMsg.textContent = '';
        el.newSkillBody.value = '# ขั้นตอนการทำงาน\n\n1. อ่านบริบทที่ผู้ใช้ต้องการ\n2. ดำเนินการตามมาตรฐานของเซิร์ฟเวอร์\n3. สรุปผลลัพธ์ให้ชัดเจน';
        el.createModal.classList.add('is-open');
        el.newSkillId.focus();
    }

    function closeCreateModal() {
        el.createModal.classList.remove('is-open');
    }

    // Event bindings
    el.search.addEventListener('input', (e) => {
        state.search = e.target.value;
        renderGrid();
    });

    el.source.addEventListener('change', (e) => {
        state.source = e.target.value;
        renderGrid();
    });

    el.catTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.cat-tab');
        if (!btn) return;
        state.category = btn.dataset.cat;
        el.catTabs.querySelectorAll('.cat-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderGrid();
    });

    el.statsTiles.forEach((tile) => {
        tile.addEventListener('click', () => {
            state.quickFilter = tile.dataset.quick;
            el.statsTiles.forEach((t) => t.classList.toggle('is-active', t === tile));
            renderGrid();
        });
    });

    el.refreshBtn.addEventListener('click', async () => {
        await loadSkills();
        showToast('สแกนรายการสกิลใหม่แล้ว');
    });

    el.openCreateBtn.addEventListener('click', openCreateModal);
    el.closeCreateBtn.addEventListener('click', closeCreateModal);
    el.cancelCreateBtn.addEventListener('click', closeCreateModal);
    el.closeDetailBtn.addEventListener('click', closeDetail);

    document.querySelectorAll('.modal-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchDetailTab(btn.dataset.tab));
    });

    el.saveEditBtn.addEventListener('click', async () => {
        if (!state.activeSkill) return;
        el.editStatusMsg.textContent = 'กำลังบันทึก...';
        try {
            const data = await apiJson('/api/skills/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: state.activeSkill.id,
                    source: state.activeSkill.source,
                    rawContent: el.editRawTextarea.value,
                }),
            });
            el.editStatusMsg.textContent = 'บันทึกเรียบร้อย';
            el.detailRawViewer.textContent = data.skill.rawContent || '';
            showToast(`บันทึกสกิล ${state.activeSkill.id} แล้ว`);
            await loadSkills();
        } catch (err) {
            el.editStatusMsg.textContent = `ผิดพลาด: ${err.message}`;
        }
    });

    el.toggleSkillBtn.addEventListener('click', () => {
        if (state.activeSkill) handleToggle(state.activeSkill);
    });

    el.deleteSkillBtn.addEventListener('click', async () => {
        const s = state.activeSkill;
        if (!s || !s.editable) return;
        if (!window.confirm(`ต้องการลบสกิล "${s.id}" ออกจาก ${s.sourceLabel} ถาวรหรือไม่?`)) return;
        try {
            await apiJson('/api/skills/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: s.id, source: s.source }),
            });
            closeDetail();
            showToast(`ลบสกิล ${s.id} แล้ว`);
            await loadSkills();
        } catch (err) {
            showToast(`ลบไม่สำเร็จ: ${err.message}`);
        }
    });

    el.createForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        el.createStatusMsg.textContent = 'กำลังสร้างสกิล...';
        try {
            const id = el.newSkillId.value.trim().toLowerCase();
            await apiJson('/api/skills/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id,
                    source: el.newSkillSource.value,
                    name: el.newSkillName.value.trim() || id,
                    description: el.newSkillDesc.value.trim(),
                    body: el.newSkillBody.value.trim(),
                }),
            });
            closeCreateModal();
            showToast(`สร้างสกิล ${id} เรียบร้อยแล้ว`);
            await loadSkills();
        } catch (err) {
            el.createStatusMsg.textContent = err.message;
        }
    });

    // Keyboard shortcuts: "/" focuses search, Escape closes modals
    document.addEventListener('keydown', (e) => {
        if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
            e.preventDefault();
            el.search.focus();
        } else if (e.key === 'Escape') {
            closeDetail();
            closeCreateModal();
        }
    });

    el.detailModal.addEventListener('click', (e) => { if (e.target === el.detailModal) closeDetail(); });
    el.createModal.addEventListener('click', (e) => { if (e.target === el.createModal) closeCreateModal(); });

    loadSkills();
})();
