#!/usr/bin/env node
// node capy/cli.js "ข้อความ" out.wav [--voice male] [--speed 1.1] | echo ข้อความ | node capy/cli.js - out.wav
import { readFileSync, writeFileSync } from "node:fs"; import { CapyTTS, toWav, SAMPLE_RATE, VOICES } from "./index.js";
const args = process.argv.slice(2), opt = (name, d) => { const i = args.indexOf("--" + name); return i < 0 ? d : args.splice(i, 2)[1]; }, voice = opt("voice", "female"), speed = Number(opt("speed", 1)), [text, out = "out.wav"] = args;
if (!text || !VOICES.includes(voice) || !(speed > 0)) { console.error(`usage: capy-tts "text" out.wav [--voice ${VOICES.join("|")}] [--speed 1]`); process.exit(1); }
const tts = await CapyTTS.load(new URL("./", import.meta.url)), t = performance.now(), audio = tts.speak(text === "-" ? readFileSync(0, "utf8") : text, { voice, speed }), ms = performance.now() - t;
if (!audio.length) { console.error("nothing to read"); process.exit(1); }
writeFileSync(out, Buffer.from(toWav(audio))); console.error(`${out}: ${(audio.length / SAMPLE_RATE).toFixed(2)} s of speech in ${ms.toFixed(0)} ms`);
