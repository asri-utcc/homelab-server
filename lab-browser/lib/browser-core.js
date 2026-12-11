'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const config = require('./config');
const authStore = require('./auth-store');

// Ensure Playwright always discovers the shared server browser cache regardless of $HOME
process.env.PLAYWRIGHT_BROWSERS_PATH = config.BROWSERS_PATH;

let chromium;
try {
  ({ chromium } = require('playwright-core'));
} catch (err) {
  if (err && err.code === 'MODULE_NOT_FOUND') {
    ({ chromium } = require(path.join(config.BASE_DIR, 'node_modules', 'playwright-core')));
  } else {
    throw err;
  }
}

const SAFE_OUTPUT_ROOTS = [
  '/home/dev/.gemini',
  '/home/dev/projects',
  '/tmp',
];

function validateSafeOutputPath(outPath) {
  if (typeof outPath !== 'string' || !outPath.trim()) {
    throw new Error('Output path must be a non-empty string');
  }
  if (outPath.includes('\0')) {
    throw new Error('Output path contains null byte');
  }
  const resolved = path.resolve(outPath.trim());
  const allowed = SAFE_OUTPUT_ROOTS.some((root) => {
    const rel = path.relative(root, resolved);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
  if (!allowed) {
    throw new Error(
      `Unsafe output path "${outPath}" (resolved: "${resolved}"). Allowed roots: ${SAFE_OUTPUT_ROOTS.join(', ')}`
    );
  }
  return resolved;
}

function detectImageMagic(buf) {
  if (!buf) return null;
  const b = Buffer.isBuffer(buf) ? buf : (buf instanceof Uint8Array ? Buffer.from(buf) : null);
  if (!b || b.length < 3) return null;

  // PNG: 89 50 4E 47
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // WEBP: RIFF....WEBP
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  // GIF: GIF8
  if (b.length >= 4 && b.toString('ascii', 0, 4) === 'GIF8') {
    return { mime: 'image/gif', ext: 'gif' };
  }
  return null;
}

const LAUNCH_ARGS = [
  '--disable-dev-shm-usage',
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-infobars',
  '--lang=th-TH',
  '--js-flags=--max-old-space-size=512',
  '--renderer-process-limit=2',
  '--disable-gpu',
];

let cachedChromiumVersion = undefined;

function parseMajorVersion(version) {
  if (version === undefined || version === null) return null;
  const str = String(version).trim();
  if (!str) return null;
  const fullMatch = str.match(/(\d+)\.\d+\.\d+\.\d+/);
  if (fullMatch) return fullMatch[1];
  const simpleMatch = str.match(/(\d+)/);
  return simpleMatch ? simpleMatch[1] : null;
}

function detectChromiumVersion() {
  if (cachedChromiumVersion !== undefined) return cachedChromiumVersion;
  try {
    const execPath = chromium.executablePath();
    const out = execFileSync(execPath, ['--version'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const m = out.match(/(\d+\.\d+\.\d+\.\d+)/);
    cachedChromiumVersion = m ? m[1] : (out || null);
  } catch (err) {
    process.stderr.write(
      `[lab-browser] Warning: failed to detect Chromium version from executable (${err && err.message ? err.message : err})\n`
    );
    cachedChromiumVersion = null;
  }
  return cachedChromiumVersion;
}

function buildUa(version, isMobile = false) {
  const major = parseMajorVersion(version) || parseMajorVersion(detectChromiumVersion());
  if (!major) return undefined;
  if (isMobile) {
    return `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`;
  }
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

const CRASH_ERR_RE = /SEGV|SIGILL|SIGBUS|SIGABRT|Target page, context or browser has been closed/i;

function evictPlaywrightPageCache() {
  try {
    const py = [
      'import glob, os',
      'patterns = [',
      '  os.path.join(os.environ.get("PLAYWRIGHT_BROWSERS_PATH", "/home/dev/.cache/ms-playwright"), "chromium-*", "chrome-linux64", "*"),',
      '  os.path.join(os.environ.get("PLAYWRIGHT_BROWSERS_PATH", "/home/dev/.cache/ms-playwright"), "chromium_headless_shell-*", "chrome-headless-shell-linux64", "*"),',
      ']',
      'for pat in patterns:',
      '  for p in glob.glob(pat):',
      '    if os.path.isfile(p) and not os.path.islink(p):',
      '      try:',
      '        fd = os.open(p, os.O_RDONLY)',
      '        os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)',
      '        os.close(fd)',
      '      except OSError:',
      '        pass',
    ].join('\n');
    execFileSync('python3', ['-c', py], {
      timeout: 8000,
      stdio: ['ignore', 'ignore', 'ignore'],
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: config.BROWSERS_PATH },
    });
  } catch (_) {
    // ignore best-effort page cache eviction errors
  }
}

async function launchWithFallback(fn, baseOpts = {}) {
  if (baseOpts.headless === false) {
    try {
      return await fn(baseOpts);
    } catch (err) {
      if (CRASH_ERR_RE.test(err && err.message ? err.message : String(err))) {
        process.stderr.write('[lab-browser] Warning: Chromium crash detected; evicting page cache and retrying once\n');
        evictPlaywrightPageCache();
        return await fn(baseOpts);
      }
      throw err;
    }
  }
  const primaryOpts = { channel: 'chromium', ...baseOpts };
  try {
    return await fn(primaryOpts);
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (CRASH_ERR_RE.test(msg)) {
      process.stderr.write(
        `[lab-browser] Warning: Chromium crash detected (${msg.split('\n')[0]}); evicting page cache and retrying channel "chromium"\n`
      );
      evictPlaywrightPageCache();
      try {
        return await fn(primaryOpts);
      } catch (retryErr) {
        err = retryErr;
      }
    }
    process.stderr.write(
      `[lab-browser] Warning: Chromium channel "chromium" launch failed (${err && err.message ? err.message : err}); falling back to default headless shell\n`
    );
    const fallbackOpts = { ...baseOpts };
    delete fallbackOpts.channel;
    return await fn(fallbackOpts);
  }
}

function checkRamGuard() {
  const freeMb = config.getFreeMemMb();
  if (freeMb !== null && freeMb < 250) {
    throw new Error(`Insufficient free RAM (${freeMb} MB available) to launch Chromium safely`);
  }
  return freeMb;
}

function buildContextOptions(opts = {}, browserVersion = null) {
  const vp = config.parseViewport(opts);
  const headers = {
    'Accept-Language': 'th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7',
    ...(opts.headers || {}),
  };

  const userAgent = opts.userAgent || buildUa(browserVersion, vp.isMobile);

  const ctxOpts = {
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.deviceScaleFactor,
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    ...(userAgent ? { userAgent } : {}),
    locale: opts.locale || 'th-TH',
    timezoneId: opts.timezone || 'Asia/Bangkok',
    ignoreHTTPSErrors: Boolean(opts.ignoreHttpsErrors),
    acceptDownloads: true,
    extraHTTPHeaders: headers,
  };

  if (opts.dark) ctxOpts.colorScheme = 'dark';
  else if (opts.light) ctxOpts.colorScheme = 'light';

  return { ctxOpts, viewportMeta: vp };
}

async function applyStealthInit(context, viewportMeta = null) {
  const isMobile = Boolean(viewportMeta && viewportMeta.isMobile);
  await context.addInitScript(({ isMobile: mobile, langs }) => {
    const defineProtoGetter = (proto, prop, getter) => {
      try {
        Object.defineProperty(proto, prop, {
          get: getter,
          enumerable: true,
          configurable: true,
        });
      } catch (_) {
        // ignore read-only environments
      }
    };

    try {
      if (Object.prototype.hasOwnProperty.call(navigator, 'webdriver')) {
        delete navigator.webdriver;
      }
      // Preserve Chromium's native webdriver=false getter when AutomationControlled is disabled;
      // replacing it with a JS getter triggers Google Sign-In BotGuard (/v3/signin/rejected).
      if (navigator.webdriver) {
        defineProtoGetter(Navigator.prototype, 'webdriver', () => false);
      }
    } catch (_) {}
    defineProtoGetter(Navigator.prototype, 'languages', () => langs.slice());
    defineProtoGetter(Navigator.prototype, 'language', () => langs[0]);

    try {
      if (!navigator.hardwareConcurrency || navigator.hardwareConcurrency < 4) {
        defineProtoGetter(Navigator.prototype, 'hardwareConcurrency', () => 4);
      }
      if (navigator.deviceMemory === undefined) {
        defineProtoGetter(Navigator.prototype, 'deviceMemory', () => 8);
      }
    } catch (_) {}

    // Fallback PDF plugins/mimeTypes when running under headless shell
    try {
      if (!navigator.plugins || navigator.plugins.length === 0) {
        const makeMime = (type, suffixes, description) => ({
          type,
          suffixes,
          description,
        });
        const pdfMime = makeMime('application/pdf', 'pdf', 'Portable Document Format');
        const textPdfMime = makeMime('text/pdf', 'pdf', 'Portable Document Format');
        const makePlugin = (name, filename, description) => {
          const plugin = {
            name,
            filename,
            description,
            length: 2,
            0: pdfMime,
            1: textPdfMime,
            item(idx) { return this[idx] || null; },
            namedItem(type) {
              if (type === pdfMime.type) return pdfMime;
              if (type === textPdfMime.type) return textPdfMime;
              return null;
            },
            [Symbol.iterator]: function* () {
              yield pdfMime;
              yield textPdfMime;
            },
          };
          return plugin;
        };
        const pluginList = [
          makePlugin('PDF Viewer', 'internal-pdf-viewer', 'Portable Document Format'),
          makePlugin('Chrome PDF Viewer', 'internal-pdf-viewer', 'Portable Document Format'),
          makePlugin('Chromium PDF Viewer', 'internal-pdf-viewer', 'Portable Document Format'),
          makePlugin('Microsoft Edge PDF Viewer', 'internal-pdf-viewer', 'Portable Document Format'),
          makePlugin('WebKit built-in PDF', 'internal-pdf-viewer', 'Portable Document Format'),
        ];
        const pluginArray = {
          length: pluginList.length,
          item(idx) { return this[idx] || null; },
          namedItem(name) { return pluginList.find((p) => p.name === name) || null; },
          refresh() {},
          [Symbol.iterator]: function* () {
            for (const p of pluginList) yield p;
          },
        };
        pluginList.forEach((p, idx) => {
          pluginArray[idx] = p;
          pluginArray[p.name] = p;
        });
        const mimeList = [pdfMime, textPdfMime];
        const mimeArray = {
          length: mimeList.length,
          item(idx) { return this[idx] || null; },
          namedItem(type) { return mimeList.find((m) => m.type === type) || null; },
          [Symbol.iterator]: function* () {
            for (const m of mimeList) yield m;
          },
        };
        mimeList.forEach((m, idx) => {
          mimeArray[idx] = m;
          mimeArray[m.type] = m;
        });
        defineProtoGetter(Navigator.prototype, 'plugins', () => pluginArray);
        defineProtoGetter(Navigator.prototype, 'mimeTypes', () => mimeArray);
      }
    } catch (_) {}

    // Ensure window.chrome + window.chrome.runtime exist like standard Chrome
    try {
      const chromeObj = window.chrome && typeof window.chrome === 'object' ? window.chrome : {};
      if (!window.chrome) {
        Object.defineProperty(window, 'chrome', {
          value: chromeObj,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      if (!chromeObj.app) {
        chromeObj.app = {
          isInstalled: false,
          InstallState: {
            DISABLED: 'disabled',
            INSTALLED: 'installed',
            NOT_INSTALLED: 'not_installed',
          },
          RunningState: {
            CANNOT_RUN: 'cannot_run',
            READY_TO_RUN: 'ready_to_run',
            RUNNING: 'running',
          },
        };
      }
      if (typeof chromeObj.csi !== 'function') {
        chromeObj.csi = function csi() { return {}; };
      }
      if (typeof chromeObj.loadTimes !== 'function') {
        chromeObj.loadTimes = function loadTimes() { return {}; };
      }
      if (!chromeObj.runtime) {
        chromeObj.runtime = {
          id: undefined,
          OnInstalledReason: {
            CHROME_UPDATE: 'chrome_update',
            INSTALL: 'install',
            SHARED_MODULE_UPDATE: 'shared_module_update',
            UPDATE: 'update',
          },
          OnRestartRequiredReason: {
            APP_UPDATE: 'app_update',
            OS_UPDATE: 'os_update',
            PERIODIC: 'periodic',
          },
          PlatformArch: {
            ARM: 'arm',
            ARM64: 'arm64',
            MIPS: 'mips',
            MIPS64: 'mips64',
            X86_32: 'x86-32',
            X86_64: 'x86-64',
          },
          PlatformNaclArch: {
            ARM: 'arm',
            MIPS: 'mips',
            MIPS64: 'mips64',
            X86_32: 'x86-32',
            X86_64: 'x86-64',
          },
          PlatformOs: {
            ANDROID: 'android',
            CROS: 'cros',
            LINUX: 'linux',
            MAC: 'mac',
            OPENBSD: 'openbsd',
            WIN: 'win',
          },
          RequestUpdateCheckStatus: {
            NO_UPDATE: 'no_update',
            THROTTLED: 'throttled',
            UPDATE_AVAILABLE: 'update_available',
          },
          connect: function connect() {},
          sendMessage: function sendMessage() {},
        };
      }
    } catch (_) {}

    // Align Permissions.query('notifications') with Notification.permission
    try {
      if (typeof Permissions !== 'undefined' && Permissions.prototype && typeof Permissions.prototype.query === 'function') {
        const origQuery = Permissions.prototype.query;
        const wrappedQuery = function query(parameters) {
          if (parameters && parameters.name === 'notifications' && typeof Notification !== 'undefined') {
            const expected = Notification.permission === 'default' ? 'prompt' : Notification.permission;
            return origQuery.call(this, parameters).then(
              (status) => {
                if (status && status.state === expected) return status;
                return { state: expected, name: 'notifications', onchange: null };
              },
              () => ({ state: expected, name: 'notifications', onchange: null })
            );
          }
          return origQuery.apply(this, arguments);
        };
        try {
          Object.defineProperty(wrappedQuery, 'toString', {
            value: () => 'function query() { [native code] }',
            configurable: true,
          });
        } catch (_) {}
        Permissions.prototype.query = wrappedQuery;
      }
    } catch (_) {}

    // Passkeys: a WebAuthn request opens Chrome's passkey dialog, which is invisible in
    // headless mode but still blocks every mouse/key event to the tab until it times out
    // (TikTok's "verify it's you" dialog does this). Report no platform authenticator and
    // reject modal requests the way a user cancelling the dialog would.
    try {
      const nativeLike = (fn, name) => {
        try {
          Object.defineProperty(fn, 'toString', {
            value: () => `function ${name}() { [native code] }`,
            configurable: true,
          });
        } catch (_) {}
        return fn;
      };
      const notAllowed = () => Promise.reject(new DOMException(
        'The operation either timed out or was not allowed.', 'NotAllowedError'));
      if (typeof PublicKeyCredential !== 'undefined') {
        for (const name of ['isUserVerifyingPlatformAuthenticatorAvailable', 'isConditionalMediationAvailable']) {
          if (typeof PublicKeyCredential[name] === 'function') {
            PublicKeyCredential[name] = nativeLike(function () { return Promise.resolve(false); }, name);
          }
        }
      }
      if (typeof CredentialsContainer !== 'undefined' && CredentialsContainer.prototype) {
        for (const name of ['get', 'create']) {
          const orig = CredentialsContainer.prototype[name];
          if (typeof orig !== 'function') continue;
          const wrapped = {
            [name](options) {
              if (options && options.publicKey) return notAllowed();
              return orig.apply(this, arguments);
            },
          }[name];
          CredentialsContainer.prototype[name] = nativeLike(wrapped, name);
        }
      }
    } catch (_) {}

    // Same failure mode for app-launch schemes (bytedance://, intent://, mailto:...): Chrome
    // shows an invisible "Open external app?" dialog that drops all input to the tab and
    // survives reloads. TikTok's captcha SDK fires bytedance://dispatch_message/ through a
    // hidden iframe on the verify step. Drop those navigations before they leave the page.
    try {
      const WEB_SCHEMES = /^(https?|about|data|blob|javascript|file|ws|wss):$/i;
      const isExternal = (url) => {
        try { return !WEB_SCHEMES.test(new URL(String(url), location.href).protocol); }
        catch (_) { return false; }
      };
      const nativeLike = (fn, name) => {
        try {
          Object.defineProperty(fn, 'toString', {
            value: () => `function ${name}() { [native code] }`,
            configurable: true,
          });
        } catch (_) {}
        return fn;
      };
      const srcDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
      if (srcDesc && srcDesc.set) {
        const origSet = srcDesc.set;
        Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
          ...srcDesc,
          set: nativeLike({ set src(v) { if (!isExternal(v)) origSet.call(this, v); } }
            .__lookupSetter__('src'), 'set src'),
        });
      }
      const origSetAttr = Element.prototype.setAttribute;
      Element.prototype.setAttribute = nativeLike({
        setAttribute(name, value) {
          if (this instanceof HTMLIFrameElement && String(name).toLowerCase() === 'src' && isExternal(value)) return;
          return origSetAttr.apply(this, arguments);
        },
      }.setAttribute, 'setAttribute');
      const origOpen = window.open;
      if (typeof origOpen === 'function') {
        window.open = nativeLike({
          open(url) {
            if (url && isExternal(url)) return null;
            return origOpen.apply(this, arguments);
          },
        }.open, 'open');
      }
      // location.href = 'scheme://', link clicks, form posts in this frame
      if (window.navigation && typeof window.navigation.addEventListener === 'function') {
        window.navigation.addEventListener('navigate', (e) => {
          if (e.cancelable && isExternal(e.destination.url)) e.preventDefault();
        });
      }
    } catch (_) {}

    // Ensure realistic desktop outerWidth / outerHeight in headless Chromium
    try {
      if (!mobile && (window.outerWidth === 0 || window.outerHeight === 0 || window.outerHeight === window.innerHeight)) {
        Object.defineProperty(window, 'outerWidth', {
          get: () => window.innerWidth || 1440,
          configurable: true,
        });
        Object.defineProperty(window, 'outerHeight', {
          get: () => (window.innerHeight || 900) + 85,
          configurable: true,
        });
      }
    } catch (_) {}

    // Input delivery probe: records trusted pointer/mouse events per frame so the
    // daemon can log whether a user tap actually reached the page. Listeners are
    // attached before page scripts run, so sites that wrap addEventListener never see them.
    try {
      const probeKey = Symbol.for('lab-browser.input-probe');
      if (!window[probeKey]) {
        const events = [];
        const describe = (el) => {
          if (!el || el.nodeType !== 1) return String(el && el.nodeName || '?');
          let s = el.tagName.toLowerCase();
          if (el.id) s += '#' + el.id;
          const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
          if (cls) s += '.' + cls;
          return s.slice(0, 80);
        };
        const record = (e) => {
          if (!e.isTrusted) return;
          events.push({ t: e.type, el: describe(e.target), dp: e.defaultPrevented, ts: Date.now() });
          if (events.length > 30) events.shift();
        };
        // dragstart/dragend show when a tap turned into a native drag (a drag that never
        // ends makes Chromium drop every later mouse event on the tab).
        for (const type of ['dragstart', 'dragend']) window.addEventListener(type, record, true);
        for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
          window.addEventListener(type, record, true);
          // Bubble-phase twin tells us whether the page stopped propagation
          window.addEventListener(type, (e) => {
            if (e.isTrusted) events.push({ t: type + '@bubble', dp: e.defaultPrevented, ts: Date.now() });
            if (events.length > 30) events.shift();
          }, false);
        }
        Object.defineProperty(window, probeKey, {
          value: () => events.splice(0, events.length),
          enumerable: false,
          configurable: false,
        });
      }
    } catch (_) {}
  }, { isMobile, langs: ['th-TH', 'th', 'en-US', 'en'] });
}

async function openBrowserSession(opts = {}) {
  const hasPersist = Boolean(opts.persistProfile || opts.persist);
  const authProfile = opts.authProfile ? config.sanitizeAuthProfile(opts.authProfile) : null;
  if (hasPersist && authProfile) {
    throw new Error('--persist cannot be combined with --shared-auth');
  }

  config.ensureDirs({ includeAuth: Boolean(authProfile) });
  checkRamGuard();
  config.parseViewport(opts);

  const headless = !opts.headful;

  if (opts.persistProfile) {
    const profileDir = path.join(config.PROFILES_DIR, config.sanitizeSessionName(opts.persistProfile));
    fs.mkdirSync(profileDir, { recursive: true });
    const detectedVersion = detectChromiumVersion();
    const { ctxOpts, viewportMeta } = buildContextOptions(opts, detectedVersion);
    return await launchWithFallback(
      async (launchOpts) => {
        const context = await chromium.launchPersistentContext(profileDir, launchOpts);
        try {
          await applyStealthInit(context, viewportMeta);
          const page = context.pages()[0] || await context.newPage();
          return {
            browser: null,
            context,
            page,
            viewportMeta,
            authProfile: null,
            close: async () => {
              await context.close().catch(() => {});
            },
          };
        } catch (err) {
          await context.close().catch(() => {});
          throw err;
        }
      },
      {
        headless,
        args: LAUNCH_ARGS,
        ...ctxOpts,
      }
    );
  }

  return await launchWithFallback(
    async (launchOpts) => {
      const browser = await chromium.launch(launchOpts);
      try {
        const browserVersion = typeof browser.version === 'function' ? browser.version() : null;
        const { ctxOpts, viewportMeta } = buildContextOptions(opts, browserVersion);
        let context;
        let initialAuthState = null;

        if (authProfile) {
          initialAuthState = authStore.load(authProfile);
          const storageState = {
            cookies: Array.isArray(initialAuthState.cookies) ? initialAuthState.cookies : [],
            origins: Array.isArray(initialAuthState.origins) ? initialAuthState.origins : [],
          };
          try {
            context = await browser.newContext({ ...ctxOpts, storageState });
          } catch (err) {
            process.stderr.write(
              `[lab-browser] Warning: failed to apply full storageState for auth profile "${authProfile}" (${err && err.message ? err.message : err}); retrying without origins\n`
            );
            try {
              context = await browser.newContext({
                ...ctxOpts,
                storageState: { cookies: storageState.cookies, origins: [] },
              });
            } catch (err2) {
              process.stderr.write(
                `[lab-browser] Warning: failed to apply cookie storageState for auth profile "${authProfile}" (${err2 && err2.message ? err2.message : err2}); falling back to empty context\n`
              );
              context = await browser.newContext(ctxOpts);
            }
          }
        } else {
          context = await browser.newContext(ctxOpts);
        }

        await applyStealthInit(context, viewportMeta);
        const page = await context.newPage();
        return {
          browser,
          context,
          page,
          viewportMeta,
          authProfile,
          ...(initialAuthState ? { initialAuthState } : {}),
          close: async () => {
            await context.close().catch(() => {});
            await browser.close().catch(() => {});
          },
        };
      } catch (err) {
        await browser.close().catch(() => {});
        throw err;
      }
    },
    {
      headless,
      args: LAUNCH_ARGS,
    }
  );
}

function attachTelemetry(page) {
  const MAX_ITEMS = 100;
  const telemetry = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
  };

  const pushBounded = (arr, item) => {
    if (arr.length < MAX_ITEMS) arr.push(item);
  };

  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error') {
      pushBounded(telemetry.consoleErrors, msg.text());
    } else if (type === 'warning') {
      pushBounded(telemetry.consoleWarnings, msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pushBounded(telemetry.pageErrors, err ? (err.message || String(err)) : 'Unknown page error');
  });

  page.on('requestfailed', (req) => {
    const failure = req.failure();
    pushBounded(telemetry.failedRequests, {
      url: req.url(),
      method: req.method(),
      reason: failure ? failure.errorText : 'failed',
    });
  });

  page.on('response', (res) => {
    if (res.status() >= 400) {
      pushBounded(telemetry.failedRequests, {
        url: res.url(),
        method: res.request().method(),
        status: res.status(),
      });
    }
  });

  telemetry.clear = () => {
    telemetry.consoleErrors.length = 0;
    telemetry.consoleWarnings.length = 0;
    telemetry.pageErrors.length = 0;
    telemetry.failedRequests.length = 0;
  };

  telemetry.summary = () => ({
    consoleErrorCount: telemetry.consoleErrors.length,
    pageErrorCount: telemetry.pageErrors.length,
    failedRequestCount: telemetry.failedRequests.length,
    consoleErrors: telemetry.consoleErrors.slice(0, 20),
    pageErrors: telemetry.pageErrors.slice(0, 20),
    failedRequests: telemetry.failedRequests.slice(0, 20),
  });

  return telemetry;
}

async function waitForPageReady(page, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) || config.DEFAULT_TIMEOUT_MS;
  const idleWaitMs = opts.idleWaitMs !== undefined ? Number(opts.idleWaitMs) : 4500;

  if (idleWaitMs > 0) {
    await page.waitForLoadState('networkidle', { timeout: Math.min(idleWaitMs, timeoutMs) }).catch(() => {});
  }
  if (opts.waitFor) {
    await page.waitForSelector(String(opts.waitFor), { state: 'visible', timeout: Math.min(15000, timeoutMs) });
  }
  if (opts.waitMs && Number(opts.waitMs) > 0) {
    await page.waitForTimeout(Math.min(Number(opts.waitMs), 30000));
  }
  await page.evaluate(() => Promise.race([
    document.fonts ? document.fonts.ready : Promise.resolve(),
    new Promise((r) => setTimeout(r, 2000)),
  ])).catch(() => {});
}

async function navigateAndSettle(page, rawUrl, opts = {}) {
  const url = config.normalizeUrl(rawUrl);
  const timeoutMs = Number(opts.timeoutMs) || config.DEFAULT_TIMEOUT_MS;
  const waitUntil = opts.waitUntil || 'domcontentloaded';
  const started = Date.now();

  const response = await page.goto(url, { waitUntil, timeout: timeoutMs });
  await waitForPageReady(page, opts);

  return {
    requestedUrl: url,
    finalUrl: page.url(),
    status: response ? response.status() : null,
    elapsedMs: Date.now() - started,
  };
}

function resolveTargetLocator(page, target) {
  const raw = String(target || '').trim();
  if (!raw) throw new Error('Missing target selector or @ref');
  const refMatch = raw.match(/^@?(e\d+)$/i);
  if (refMatch) {
    return page.locator(`[data-lab-ref="${refMatch[1].toLowerCase()}"]`).first();
  }
  return page.locator(raw).first();
}

async function extractSnapshot(page, opts = {}) {
  const maxChars = Number(opts.maxChars) || config.DEFAULT_MAX_CHARS;
  const withElements = Boolean(opts.withElements);
  const withLinks = Boolean(opts.withLinks);
  const maxLinks = Number(opts.maxLinks) || 60;

  return page.evaluate(({ maxChars: mc, withElements: we, withLinks: wl, maxLinks: ml }) => {
    const title = document.title || '';
    const url = location.href;
    const lang = document.documentElement.lang || '';
    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
      }))
      .filter((h) => h.text)
      .slice(0, 40);

    const rawText = (document.body && document.body.innerText) ? document.body.innerText : '';
    const cleanText = rawText
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const textTruncated = cleanText.length > mc;
    const text = textTruncated ? cleanText.slice(0, mc) + '\n...[truncated]' : cleanText;

    let elements;
    if (we) {
      // Clear stale markers before re-indexing
      document.querySelectorAll('[data-lab-ref]').forEach((el) => el.removeAttribute('data-lab-ref'));
      const candidates = Array.from(document.querySelectorAll(
        'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="textbox"], [tabindex]:not([tabindex="-1"])'
      ));
      elements = [];
      let idx = 1;
      for (const el of candidates) {
        if (elements.length >= 150) break;
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        if (rect.width < 2 || rect.height < 2 || style.visibility === 'hidden' || style.display === 'none') {
          continue;
        }
        const refId = `e${idx++}`;
        el.setAttribute('data-lab-ref', refId);
        const tag = el.tagName.toLowerCase();
        const label = (
          el.getAttribute('aria-label') ||
          el.innerText ||
          el.getAttribute('placeholder') ||
          el.getAttribute('title') ||
          el.getAttribute('name') ||
          ''
        ).replace(/\s+/g, ' ').trim().slice(0, 80);
        const item = {
          ref: `@${refId}`,
          tag,
        };
        if (tag === 'input') item.type = el.getAttribute('type') || 'text';
        const role = el.getAttribute('role');
        if (role) item.role = role;
        if (label) item.label = label;
        const nameAttr = el.getAttribute('name');
        if (nameAttr) item.name = nameAttr;
        const href = el.getAttribute('href');
        if (href) item.href = href.slice(0, 140);
        if ((tag === 'input' || tag === 'textarea' || tag === 'select') && el.type !== 'password') {
          const val = String(el.value || '').trim();
          if (val) item.value = val.slice(0, 60);
        }
        if (el.disabled) item.disabled = true;
        elements.push(item);
      }
    }

    let links;
    if (wl) {
      const seen = new Set();
      links = [];
      for (const a of document.querySelectorAll('a[href]')) {
        if (links.length >= ml) break;
        const href = a.href;
        if (!href || seen.has(href)) continue;
        seen.add(href);
        const linkText = (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 100);
        links.push({ text: linkText, href });
      }
    }

    return {
      title,
      url,
      lang,
      metaDescription: metaDesc.slice(0, 300),
      headings,
      text,
      textLength: cleanText.length,
      textTruncated,
      ...(elements !== undefined ? { elements } : {}),
      ...(links !== undefined ? { links } : {}),
    };
  }, { maxChars, withElements, withLinks, maxLinks });
}

function parseClip(clipStr) {
  const parts = String(clipStr).split(',').map((v) => Number(v.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    throw new Error(`Invalid --clip "${clipStr}" (expected x,y,width,height)`);
  }
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

async function captureScreenshot(page, urlForSlug, opts = {}) {
  const format = String(opts.format || 'png').toLowerCase() === 'jpg'
    ? 'jpeg'
    : (String(opts.format || 'png').toLowerCase() === 'jpeg' ? 'jpeg' : 'png');
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const outPath = config.resolveOutputPath(opts.out, urlForSlug || page.url(), ext);

  const shotOpts = {
    path: outPath,
    type: format,
    animations: opts.animations ? 'allow' : 'disabled',
  };
  if (format === 'jpeg') {
    const q = opts.quality !== undefined ? Number(opts.quality) : 88;
    shotOpts.quality = Math.max(10, Math.min(100, q));
  }

  if (opts.selector) {
    const loc = resolveTargetLocator(page, opts.selector);
    await loc.waitFor({ state: 'visible', timeout: Number(opts.timeoutMs) || 15000 });
    await loc.screenshot(shotOpts);
  } else {
    shotOpts.fullPage = Boolean(opts.fullPage);
    if (opts.clip && !shotOpts.fullPage) {
      shotOpts.clip = parseClip(opts.clip);
    }
    await page.screenshot(shotOpts);
  }

  const stat = fs.statSync(outPath);
  const dims = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    scrollHeight: document.documentElement ? document.documentElement.scrollHeight : window.innerHeight,
  })).catch(() => ({}));

  return {
    path: outPath,
    bytes: stat.size,
    format,
    fullPage: Boolean(opts.fullPage && !opts.selector),
    selector: opts.selector || null,
    ...dims,
  };
}

async function capturePdf(page, urlForSlug, opts = {}) {
  const outPath = config.resolveOutputPath(opts.out, urlForSlug || page.url(), 'pdf');
  await page.emulateMedia({ media: opts.media === 'print' ? 'print' : 'screen' });
  await page.pdf({
    path: outPath,
    format: opts.paper || 'A4',
    printBackground: true,
    margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
  });
  const stat = fs.statSync(outPath);
  return { path: outPath, bytes: stat.size, paper: opts.paper || 'A4' };
}

module.exports = {
  chromium,
  buildUa,
  applyStealthInit,
  launchWithFallback,
  buildContextOptions,
  openBrowserSession,
  attachTelemetry,
  waitForPageReady,
  navigateAndSettle,
  resolveTargetLocator,
  extractSnapshot,
  captureScreenshot,
  capturePdf,
  validateSafeOutputPath,
  detectImageMagic,
};
