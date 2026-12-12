#!/usr/bin/env node
'use strict';

const sel = require('./lib/flow-selectors');
const driver = require('./lib/flow-driver');
const video = require('./lib/flow-video');

process.stdout.on('error', (err) => {
  if (err && err.code === 'EPIPE') process.exit(0);
});

const VALUE_FLAGS = new Set([
  'session',
  'account',
  'aspect',
  'count',
  'model',
  'out', 'o',
  'project-url',
  'timeout',
  'ref',
  'first-frame',
  'last-frame',
  'duration',
  'resolution',
  'max-credits',
  'index',
]);

const BOOLEAN_FLAGS = new Set([
  'all',
  'debug-shot',
  'dry-run',
  'compact',
  'help', 'h',
]);

function parseCliArgs(argv) {
  const positionals = [];
  const opts = {};
  let stopFlags = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (stopFlags) {
      positionals.push(token);
      continue;
    }
    if (token === '--') {
      stopFlags = true;
      continue;
    }
    if (!token.startsWith('-') || token === '-') {
      positionals.push(token);
      continue;
    }

    let key;
    let inlineVal;
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        key = token.slice(2, eq);
        inlineVal = token.slice(eq + 1);
      } else {
        key = token.slice(2);
      }
    } else {
      key = token.slice(1);
    }

    if (BOOLEAN_FLAGS.has(key) && inlineVal === undefined) {
      applyFlag(opts, key, true);
      continue;
    }
    if (VALUE_FLAGS.has(key)) {
      const val = inlineVal !== undefined ? inlineVal : argv[++i];
      if (val === undefined) {
        throw new Error(`Option "--${key}" requires a value`);
      }
      applyFlag(opts, key, val);
      continue;
    }

    throw new Error(`Unknown option "${token}" (run: google-flow --help)`);
  }

  return { positionals, opts };
}

function applyFlag(opts, key, val) {
  switch (key) {
    case 'session':
      opts.session = String(val).trim();
      break;
    case 'account': {
      const profile = String(val).trim();
      if (!/^[a-z0-9_-]{1,40}$/i.test(profile)) throw new Error(`Invalid --account "${profile}" (lab-browser auth profile, e.g. shared, pro2)`);
      opts.account = profile;
      break;
    }
    case 'aspect': {
      const aspect = String(val).trim();
      if (!/^\d+:\d+$/.test(aspect)) {
        throw new Error(`Invalid --aspect "${aspect}" (expected ratio like 1:1, 16:9, 9:16, 4:3, 3:4)`);
      }
      opts.aspect = aspect;
      break;
    }
    case 'count': {
      const n = Number(val);
      if (!Number.isInteger(n) || n < 1 || n > 10) {
        throw new Error(`Invalid --count "${val}" (expected integer 1..10)`);
      }
      opts.count = n;
      break;
    }
    case 'model':
      opts.model = String(val).trim();
      break;
    case 'o':
    case 'out':
      opts.out = String(val).trim();
      break;
    case 'project-url':
      opts.projectUrl = String(val).trim();
      break;
    case 'timeout': {
      const ms = Number(val);
      if (!Number.isFinite(ms) || ms < 1000 || ms > 3600000) {
        throw new Error(`Invalid --timeout "${val}" (expected 1000..3600000 ms)`);
      }
      opts.timeoutMs = Math.floor(ms);
      break;
    }
    case 'ref':
      (opts.refs = opts.refs || []).push(String(val).trim());
      break;
    case 'first-frame':
      opts.firstFrame = String(val).trim();
      break;
    case 'last-frame':
      opts.lastFrame = String(val).trim();
      break;
    case 'duration': {
      const n = Number(val);
      if (!Number.isInteger(n) || n < 3 || n > 15) {
        throw new Error(`Invalid --duration "${val}" (expected integer 3..15 seconds)`);
      }
      opts.duration = n;
      break;
    }
    case 'resolution':
      opts.resolution = String(val).trim().toLowerCase();
      break;
    case 'max-credits': {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid --max-credits "${val}"`);
      opts.maxCredits = n;
      break;
    }
    case 'index':
      opts.index = Math.max(0, Math.floor(Number(val)) || 0);
      break;
    case 'dry-run':
      opts.dryRun = true;
      break;
    case 'all':
      opts.all = true;
      break;
    case 'debug-shot':
      opts.debugShot = true;
      break;
    case 'compact':
      opts.compact = true;
      break;
    case 'h':
    case 'help':
      opts.help = true;
      break;
    default:
      break;
  }
}

function formatHelp() {
  return `google-flow — Homelab CLI for Google Flow AI Image Generation & Download

Usage:
  google-flow status [--session <bv_sess>] [--project-url <url>] [--compact]
      Check shared Google auth cookie count (safe, no values printed) and live Google Flow access.

  google-flow login [--session <bv_sess>] [--compact]
      Open https://labs.google/fx/tools/flow in Browser Vision (--new-tab --shared-auth)
      for one-time manual Google sign-in.

  google-flow generate "<prompt>" [options]    (aliases: gen, image)
      Generate image(s) on Google Flow and save full-resolution file(s) to
      ${sel.DEFAULT_OUTPUT_DIR}/

  google-flow video "<prompt>" [video options]    (alias: vid)
      Generate a video (Omni 1.2 Flash by default, Agent OFF) and save .mp4 to
      ${video.DEFAULT_VIDEO_DIR}/
      Real generation REQUIRES --max-credits; always run --dry-run first.

  google-flow extend "<prompt>" --project-url <url> --duration <3..10> [--max-credits <n> | --dry-run]
      Extend an existing video clip in a project by 3-10s (Omni Extend, 3 cr/s at 720p).
      Chain multiple extends (e.g. 10s + 10s + 10s = 30s) for continuous long-form ads.

  google-flow video-download --project-url <url> [--index n] [--count n | --all] [-o <path>]
      Download existing videos from a project (never generates, 0 credits).

  google-flow credits [--project-url <url>]
      Show plan, remaining Google Flow credits and reset date.

  google-flow inspect [--session <bv_sess>] [--project-url <url>] [-o <shot.png>] [--compact]
      Dump visible buttons, prompt inputs, image tiles, and capture a screenshot
      for recalibrating selectors if Google updates the Flow UI.

Options:
  --account <profile>    lab-browser auth profile = Google account for standalone runs (default: shared;
                         pro2 = second AI Pro account). Credits are per account.
  --session <bv_sess>    Run inside an active Browser Vision session (live view; stops immediately on paused/handoff)
                         Omit to run in standalone headless mode with shared-auth (frees RAM on exit)
  --aspect <ratio>       Aspect ratio (16:9, 4:3, 1:1, 3:4, 9:16)
  --count <n>            Number of newly generated images to save (default: 1)
  --all                  Save all newly generated images from the generation batch
  --model <name>         Model name hint (e.g. "Nano Banana")
  -o, --out <path>       Custom output file or directory (allowed roots: /home/dev/.gemini, /home/dev/projects, /tmp)
  --project-url <url>    Reuse a specific Google Flow project URL (https://flow.google.com/project/<uuid>)
  --timeout <ms>         Generation timeout in milliseconds (default: ${driver.DEFAULT_TIMEOUT_MS})
  --ref <img>            Reference image (repeatable). image: Nano Banana reference; video: Ingredients
  --debug-shot           Capture a debug screenshot after generation

Video options:
  --duration <3..15>     Clip length in seconds (default 8; 11-15s needs AI Plus/Pro/Ultra)
  --resolution <360p|720p>  Default 720p (360p costs 1/3)
  --aspect <16:9|9:16>   Default 9:16 (vertical TikTok/Shopee)
  --count <1..4>         Outputs per generation (each output is charged; default 1)
  --model <name>         Default "Omni 1.2 Flash" (or "Veo 3.1 - Lite": 4/6/8s only)
  --first-frame <img>    Frames mode: start frame (instead of --ref)
  --last-frame <img>     Frames mode: end frame
  --max-credits <n>      Hard budget: abort (exit 4) if the live cost readout is higher
  --dry-run              Configure everything, read live cost, screenshot — do NOT generate
  --timeout <ms>         Wait for video (default 900000)
  --compact              Print single-line compact JSON
  -h, --help             Show this help message

Exit codes:
  0  Success
  2  Login required, session paused, or manual handoff (OTP/CAPTCHA/TOS/Region)
  4  Credit/verification guard tripped — nothing was generated
  1  Other error
`;
}

function printJson(payload, compact = false, stream = process.stdout) {
  const clean = { ...payload };
  delete clean.exitCode;
  stream.write(JSON.stringify(clean, null, compact ? 0 : 2) + '\n');
}

async function runCli(argv, deps = {}) {
  const drv = deps.driver || driver;
  const stdout = deps.stdout || process.stdout;
  const { positionals, opts } = parseCliArgs(argv);

  if (opts.help || positionals.length === 0) {
    stdout.write(formatHelp());
    return { exitCode: 0, help: true };
  }

  const cmd = String(positionals[0]).toLowerCase();
  const rest = positionals.slice(1);

  if (opts.account) {
    // Browser Vision sessions are always --shared-auth, so another account only works standalone.
    if (opts.session && opts.account !== 'shared') {
      throw new Error('--account other than "shared" cannot be combined with --session (Browser Vision uses shared-auth)');
    }
    process.env.GOOGLE_FLOW_AUTH_PROFILE = opts.account;
  }

  if (cmd === 'help') {
    stdout.write(formatHelp());
    return { exitCode: 0, help: true };
  }

  let result;
  if (cmd === 'status') {
    result = await drv.checkStatus(opts, deps);
  } else if (cmd === 'login') {
    result = await drv.openLogin(opts, deps);
  } else if (cmd === 'inspect') {
    result = await drv.inspectFlow(opts, deps);
  } else if (cmd === 'video' || cmd === 'vid') {
    const prompt = rest.join(' ').trim();
    if (!prompt) throw new Error('Usage: google-flow video "<prompt>" --duration 15 --max-credits 60 [options]');
    const vdeps = { mods: deps.mods || drv.loadLabBrowserModules() };
    result = await (deps.video || video).generateVideo(prompt, opts, vdeps);
  } else if (cmd === 'extend' || cmd === 'video-extend') {
    const prompt = rest.join(' ').trim();
    if (!prompt) throw new Error('Usage: google-flow extend "<prompt>" --project-url <url> --duration 10 --max-credits 30 [options]');
    const vdeps = { mods: deps.mods || drv.loadLabBrowserModules() };
    result = await (deps.video || video).extendVideo(prompt, opts, vdeps);
  } else if (cmd === 'video-download' || cmd === 'vdl') {
    const vdeps = { mods: deps.mods || drv.loadLabBrowserModules() };
    result = await (deps.video || video).downloadVideos(opts, vdeps);
  } else if (cmd === 'credits') {
    const vdeps = { mods: deps.mods || drv.loadLabBrowserModules() };
    result = await (deps.video || video).checkCredits(opts, vdeps);
  } else if (cmd === 'generate' || cmd === 'gen' || cmd === 'image') {
    const prompt = rest.join(' ').trim();
    if (!prompt) {
      throw new Error('Usage: google-flow generate "<prompt>" [options]');
    }
    result = await drv.generateImages(prompt, opts, deps);
  } else {
    throw new Error(`Unknown command "${positionals[0]}" (run: google-flow --help)`);
  }

  const exitCode = typeof result.exitCode === 'number'
    ? result.exitCode
    : (result.ok ? 0 : (result.paused || result.needsLogin || result.blocked ? 2 : 1));

  printJson(result, Boolean(opts.compact), stdout);
  return { exitCode, result };
}

if (require.main === module) {
  runCli(process.argv.slice(2))
    .then(({ exitCode }) => {
      if (exitCode) process.exitCode = exitCode;
    })
    .catch((err) => {
      const payload = {
        ok: false,
        error: err && err.message ? err.message : String(err),
      };
      process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
      process.exit(1);
    });
}

module.exports = {
  parseCliArgs,
  formatHelp,
  runCli,
};
