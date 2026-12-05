'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
    createDashboardHubManager,
    isFamilyAllowedRequest,
} = require('../dashboard-hub-manager');

async function makeTempMgr(extra = {}) {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-app-reg-'));
    const launcherFile = path.join(tmpDir, 'launcher-config.json');
    const appsDir = path.join(tmpDir, 'apps.d');
    const mgr = createDashboardHubManager({
        launcherFile,
        appsDir,
        links: [
            { id: 'terminal', label: 'Web Terminal', url: '/terminal', icon: 'terminal' },
            { id: 'video-studio', label: 'Video Studio', url: '/video-studio', icon: 'auto' },
        ],
        dockerReq: async () => ({ status: 200, data: [] }),
        fetch: async () => ({ ok: false, status: 503 }),
        ...extra,
    });
    return { tmpDir, launcherFile, appsDir, mgr };
}

test('registerApp, loadManifestApps, getLauncher, getApplicationsCatalog, and unregisterApp', async () => {
    const { tmpDir, appsDir, mgr } = await makeTempMgr();
    try {
        // Drop a corrupt JSON and a README.md to ensure they are ignored safely
        await fs.mkdir(appsDir, { recursive: true });
        await fs.writeFile(path.join(appsDir, 'README.md'), '# docs\n', 'utf8');
        await fs.writeFile(path.join(appsDir, 'broken.json'), '{not json', 'utf8');

        // Register a new app
        const regRes = await mgr.registerApp({
            id: 'media-sorter',
            label: 'Media Sorter',
            emoji: '🗂️',
            group: 'AI & Media',
            url: '/media-sorter',
            description: 'จัดเรียงไฟล์มีเดียอัตโนมัติ',
            entryPoints: [
                { label: 'Web UI', url: '/media-sorter', type: 'ui' },
                { label: 'Scan API', url: '/api/media-sorter/scan', type: 'api' },
            ],
            functions: [
                { name: 'Scan Library', description: 'สแกนโฟลเดอร์', endpoint: '/api/media-sorter/scan', method: 'POST' },
            ],
            family: false,
        });
        assert.equal(regRes.ok, true);
        assert.equal(regRes.created, true);
        assert.equal(regRes.app.id, 'media-sorter');

        // Appears in unified launcher
        const launcher = await mgr.getLauncher({ includeBadges: false });
        assert.ok(launcher.apps.some((a) => a.id === 'media-sorter' && a.source === 'manifest'));

        // Can pin the manifest app
        const pinRes = await mgr.setPinned(['terminal', 'media-sorter']);
        assert.deepEqual(pinRes.pinned, ['terminal', 'media-sorter']);

        // Appears in applications catalog with accurate summary
        const catalog = await mgr.getApplicationsCatalog();
        assert.equal(catalog.ok, true);
        assert.equal(catalog.summary.totalApps, 3);
        assert.equal(catalog.summary.pinnedCount, 2);
        assert.ok(catalog.summary.totalEntryPoints >= 4);
        assert.ok(catalog.summary.totalFunctions >= 4);
        const mediaApp = catalog.apps.find((a) => a.id === 'media-sorter');
        assert.equal(mediaApp.pinned, true);
        assert.equal(mediaApp.removable, true);

        // Family role filters out non-family manifest app
        const famCatalog = await mgr.getApplicationsCatalog({ role: 'family' });
        assert.equal(famCatalog.apps.some((a) => a.id === 'media-sorter'), false);
        assert.equal(famCatalog.apps.some((a) => a.id === 'video-studio'), true);

        // Reject overwriting builtin app
        await assert.rejects(
            () => mgr.registerApp({ id: 'terminal', label: 'Fake', url: '/fake' }),
            (err) => err && err.statusCode === 409
        );

        // Unregister manifest app
        const delRes = await mgr.unregisterApp('media-sorter');
        assert.equal(delRes.ok, true);
        const afterCatalog = await mgr.getApplicationsCatalog();
        assert.equal(afterCatalog.summary.totalApps, 2);

        // Unregister missing returns 404
        await assert.rejects(
            () => mgr.unregisterApp('media-sorter'),
            (err) => err && err.statusCode === 404
        );
    } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
    }
});

test('isFamilyAllowedRequest permits GET /applications and /api/apps but blocks mutations', () => {
    assert.equal(isFamilyAllowedRequest('GET', '/applications'), true);
    assert.equal(isFamilyAllowedRequest('GET', '/applications.html'), true);
    assert.equal(isFamilyAllowedRequest('GET', '/api/apps'), true);
    assert.equal(isFamilyAllowedRequest('POST', '/api/apps/register'), false);
    assert.equal(isFamilyAllowedRequest('DELETE', '/api/apps/my-app'), false);
});
