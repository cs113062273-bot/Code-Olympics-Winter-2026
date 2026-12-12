// Records the PasteProof demo video: drives the real app in headless Chrome, narrates with Piper TTS,
// draws subtitles / cursor / click ripples into the page, then assembles an MP4 with ffmpeg.
//   node submission/video/make-demo.mjs
import puppeteer from 'puppeteer-core';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../../server.js';
import { findBrowser } from '../../lib/browser.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const WORK = path.join(HERE, 'work');
const OUT_MP4 = path.join(ROOT, 'submission', 'PasteProof-demo.mp4');
const OUT_SRT = path.join(ROOT, 'submission', 'PasteProof-demo.srt');
const KOKORO_DIR = process.env.KOKORO_DIR || 'C:/Users/chinh/AppData/Local/Temp/claude/34c9cbd319e6cf59/cc3773bb-3c8a-4843-a60c-96faf32309c1/scratchpad/voice';
const VOICE = process.env.VOICE || 'af_heart';
const SPEED = process.env.SPEED || '1.05';
const AI_PROFILE = process.env.AI_PROFILE || 'C:/Users/chinh/AppData/Local/Temp/claude/34c9cbd319e6cf59/6ef11e74-561c-4d83-86f4-f67ba7c12014/scratchpad/chrome-profile';
const LINKS = (process.env.DEMO_LINKS || 'Live demo: cs113062273-bot.github.io/CTRL-V-Hackathon-2026|Code: github.com/cs113062273-bot/CTRL-V-Hackathon-2026').split('|');
const W = 1440, H = 810;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

// ---------------------------------------------------------------- overlay (cursor, ripples, subtitles, key badge)
const OVERLAY = () => {
  const install = () => {
    if (document.getElementById('__pp_ov')) return;
    const root = document.createElement('div');
    root.id = '__pp_ov';
    root.innerHTML = `<style>
      #__pp_cur{position:fixed;left:0;top:0;width:30px;height:30px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
      .__pp_rip{position:fixed;z-index:2147483646;pointer-events:none;border-radius:50%;border:4px solid rgba(26,115,232,.95);background:rgba(26,115,232,.28);width:22px;height:22px;margin:-11px 0 0 -11px;animation:__pp_r .75s ease-out forwards}
      @keyframes __pp_r{to{transform:scale(4.6);opacity:0}}
      #__pp_sub{position:fixed;left:50%;bottom:30px;transform:translateX(-50%);max-width:1220px;width:max-content;z-index:2147483645;pointer-events:none;background:rgba(0,0,0,.8);color:#fff;font:600 25px/1.35 system-ui,'Segoe UI',sans-serif;padding:11px 24px;border-radius:12px;text-align:center;display:none}
      #__pp_key{position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:2147483645;pointer-events:none;background:#111;color:#fff;font:700 34px system-ui,sans-serif;padding:12px 30px;border-radius:16px;border:2px solid #fff;box-shadow:0 8px 30px rgba(0,0,0,.45);display:none;letter-spacing:.04em}
    </style>
    <svg id="__pp_cur" viewBox="0 0 24 24"><path d="M3 2 L3 19 L7.6 14.8 L10.9 22 L14.2 20.6 L10.9 13.5 L17.5 13 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>
    <div id="__pp_sub"></div><div id="__pp_key"></div>`;
    document.documentElement.appendChild(root);
    const cur = root.querySelector('#__pp_cur');
    addEventListener('mousemove', e => { cur.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, true);
    addEventListener('mousedown', e => {
      const r = document.createElement('div');
      r.className = '__pp_rip';
      r.style.left = e.clientX + 'px';
      r.style.top = e.clientY + 'px';
      root.appendChild(r);
      setTimeout(() => r.remove(), 900);
    }, true);
    window.__sub = t => { const s = root.querySelector('#__pp_sub'); s.textContent = t || ''; s.style.display = t ? 'block' : 'none'; };
    window.__key = (t, ms = 1500) => { const k = root.querySelector('#__pp_key'); k.textContent = t; k.style.display = 'block'; setTimeout(() => { k.style.display = 'none'; }, ms); };
  };
  if (document.documentElement) install();
  document.addEventListener('DOMContentLoaded', install);
};

// ---------------------------------------------------------------- helpers
const cursor = new WeakMap();
async function newPage(browser, { overlay = true } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  if (overlay) await page.evaluateOnNewDocument(OVERLAY);
  return page;
}
async function glide(page, x, y, ms = 700) {
  const s = cursor.get(page) || { x: W / 2, y: H / 2 };
  const steps = Math.max(8, Math.round(ms / 20));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    await page.mouse.move(s.x + (x - s.x) * e, s.y + (y - s.y) * e);
    await sleep(ms / steps);
  }
  cursor.set(page, { x, y });
}
const fnOf = f => (typeof f === 'string' ? (f.startsWith('js:') ? `() => (${f.slice(3)})` : `() => document.querySelector(${JSON.stringify(f)})`) : f.toString());
const AI_CARD = "js:document.querySelector('.chip.ai').closest('.fix')";
const AI_INPUT = "js:document.querySelector('.chip.ai').closest('.fix').querySelector('input[type=text]')";
const CARD_NEW = title => `js:[...document.querySelectorAll('.fix')].find(f => f.querySelector('.fix-title')?.textContent.includes(${JSON.stringify(title)})).querySelector('.new')`;
const CARD = title => `js:[...document.querySelectorAll('.fix')].find(f => f.querySelector('.fix-title')?.textContent.includes(${JSON.stringify(title)}))`;
async function boxOf(page, finder) {
  return page.evaluate(f => { const e = eval('(' + f + ')')(); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, fnOf(finder));
}
async function scrollToEl(page, finder, offset = 110, wait = 1100) {
  await page.evaluate((f, o) => { const e = eval('(' + f + ')')(); scrollTo({ top: Math.max(0, e.getBoundingClientRect().top + scrollY - o), behavior: 'smooth' }); }, fnOf(finder), offset);
  await sleep(wait);
}
async function pointAt(page, finder, { dx = 0.5, dy = 0.5, ms = 750 } = {}) {
  const b = await boxOf(page, finder);
  if (!b) throw new Error('element not found: ' + fnOf(finder));
  await glide(page, b.x + b.w * dx, b.y + b.h * dy, ms);
  return b;
}
async function clickOn(page, finder, opts = {}) {
  await pointAt(page, finder, opts);
  await sleep(160);
  await page.mouse.down(); await sleep(70); await page.mouse.up();
  await sleep(opts.after ?? 350);
}
async function typeInto(page, finder, text, delay = 42) {
  await clickOn(page, finder, { after: 150 });
  await page.keyboard.type(text, { delay });
}
const waitDone = (page, extra = '') => page.waitForFunction(extra => !document.querySelector('#run-btn').disabled && /^Done/.test(document.querySelector('#status').textContent) && (!extra || document.querySelector('#source-label').textContent.includes(extra)), { timeout: 180000, polling: 200 }, extra);
const metric = (page, i, sel) => page.evaluate((i, sel) => document.querySelectorAll('#summary .metric')[i]?.querySelector(sel)?.textContent.trim().replace(/\s+/g, ' '), i, sel);
const num = s => parseInt(String(s).replace(/[^\d]/g, ''), 10);

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const words = n => (n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '') : n < 1000 ? ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + words(n % 100) : '') : words(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + words(n % 1000) : ''));

// ---------------------------------------------------------------- start app + browser
let server = createServer();
await new Promise((res, rej) => { server.once('error', rej); server.listen(5173, '127.0.0.1', res); }).catch(async () => { server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r)); });
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, protocolTimeout: 0, userDataDir: existsSync(AI_PROFILE) ? AI_PROFILE : undefined, args: ['--no-first-run', '--disable-extensions'] });
for (const perms of [['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'], ['clipboard-read', 'clipboard-sanitized-write'], ['clipboard-read']]) {
  try { await browser.defaultBrowserContext().overridePermissions(ORIGIN, perms); break; } catch { /* try a smaller set */ }
}

// The page the user "copied": the clinic page's HTML with absolute asset URLs (as copied from a live site).
const clinicHtml = readFileSync(path.join(ROOT, 'public/samples/clinic-booking.html'), 'utf8').replace(/(src=")img\//g, `$1${ORIGIN}/samples/img/`);

// ---------------------------------------------------------------- pre-run: measure the facts the narration quotes
log('pre-run: measuring numbers shown in the video…');
const facts = {};
{
  const p = await newPage(browser, { overlay: false });
  await p.goto(ORIGIN + '/');
  await p.click('#ai-toggle');
  await p.waitForFunction(() => window.__aiReady, { timeout: 600000 });
  await p.evaluate(() => window.__aiReady);
  await p.evaluate(h => { document.querySelector('#source').value = h; }, clinicHtml);
  await p.click('#run-btn'); await sleep(300); await waitDone(p);
  facts.before = num(await metric(p, 0, '.from'));
  facts.after = num((await metric(p, 0, '.value')).split('→').pop());
  facts.fixes = num(await metric(p, 1, '.value'));
  facts.verified = num((await metric(p, 1, '.sub')).split(' ')[0]);
  await p.click('#rt-sr');
  const chips = await p.$$eval('.sr-col h3 .chip', c => c.map(x => x.textContent));
  facts.unnamedBefore = num(chips[0]); facts.unnamedAfter = num(chips[1]);
  await p.click('#tab-url');
  await p.type('#url-input', 'https://news.ycombinator.com/');
  await p.click('#url-form button[type=submit]');
  await waitDone(p, 'news.ycombinator.com');
  facts.hnBefore = num(await metric(p, 0, '.from'));
  facts.hnAfter = num((await metric(p, 0, '.value')).split('→').pop());
  facts.hnContrast = await p.evaluate(() => { for (const s of document.querySelectorAll('details.bulk > summary')) if (/contrast/i.test(s.textContent)) return parseInt(s.querySelector('.chip').textContent, 10); return 0; });
  await p.click('#rt-diff');
  facts.hnRules = await p.evaluate(() => (document.querySelector('.note pre.patch')?.textContent.match(/\}/g) || []).length);
  await p.close();
}
log('facts', facts);
if (facts.after !== 0 || facts.unnamedAfter !== 0) log('NOTE: after/unnamedAfter is not zero; narration adapts');

// real CLI run (shown in the terminal scene)
const cli = spawnSync('node', ['cli.js', 'public/samples/school-portal.html', '--fail-on', 'serious'], { cwd: ROOT, encoding: 'utf8' });
rmSync(path.join(ROOT, 'school-portal.accessible.html'), { force: true });
const cliLines = cli.stdout.split(/\r?\n/).filter(Boolean);
log('cli exit', cli.status, '\n' + cliLines.join('\n'));

const ev = JSON.parse(readFileSync(path.join(ROOT, 'eval/results.json'), 'utf8')).totals;
const cardData = {
  before: ev.before, after: ev.afterExclSuggested, optional: ev.suggested, fixes: ev.fixes, verified: ev.verified,
  newProblems: ev.pagesWithNewRules, keep: Math.round(Math.min(ev.minTextPreserved, ev.minLayoutUnchangedAllImagesLoaded) * 100),
  w3c: { orig: ev.bad_beforeAxe, expert: ev.bad_expertAxe, pp: ev.bad_afterAxe },
  sites: ['Hacker News', 'IRS.gov', 'NYC.gov', 'HealthCare.gov', 'Chicago.gov', 'gov.tw', '211.org', 'CalFresh', 'SFUSD', 'Craigslist', 'FoodPantries.org', 'Feeding America', 'Berkeley Library', 'W3C demo site'],
  links: LINKS,
};

// ---------------------------------------------------------------- narration
const gone = facts.after === 0 ? 'gone' : `down to ${facts.after}`;
const LINES = [
  { id: 1, sub: '94.8% of the top million websites fail accessibility. This clinic page is one of them.', tts: 'Ninety four point eight percent of the top million websites fail accessibility. This clinic page is one of them.' },
  { id: 2, sub: 'To a blind patient, this photo is "IMG_2041.jpg" and every form field is just "edit text". They can\'t book a doctor.', tts: 'To a blind patient, this photo is, I M G, two zero four one, dot j p g, and every form field is just, edit text. They can\'t book a doctor.' },
  { id: 3, sub: 'Checkers list problems. Overlays hide them. Nobody fixes the code. So we built PasteProof.', tts: 'Checkers list problems. Overlays hide them. Nobody fixes the code. So we built Paste Proof.' },
  { id: 4, sub: `Ctrl+V. That's the whole workflow. ${facts.before} accessibility failures, ${gone} in seconds.`, tts: `Control V. That's the whole workflow. ${words(facts.before)} accessibility failures, ${gone} in seconds.` },
  { id: 5, sub: `${facts.fixes} fixes to the actual source code, and every single one re-audited and verified.`, tts: `${words(facts.fixes)} fixes to the actual source code, and every single one re-audited and verified.` },
  { id: 6, sub: 'The photo gets alt text from Florence-2, a vision model running inside your browser. No upload. No API key. Free.', tts: 'The photo gets alt text from Florence two, a vision model running inside your browser. No upload. No A P I key. Free.' },
  { id: 7, sub: 'It connects the labels already on screen, makes mouse-only buttons work with a keyboard, and marks required fields.', tts: 'It connects the labels already on screen, makes mouse-only buttons work with a keyboard, and marks required fields.' },
  { id: 8, sub: 'You stay in control: edit any guess, reject any fix, re-run, and it\'s verified again.', tts: 'You stay in control. Edit any guess, reject any fix, re-run, and it\'s verified again.' },
  { id: 9, sub: `This is what a screen reader says. Before: ${facts.unnamedBefore} controls and images with no name. After: ${facts.unnamedAfter === 0 ? 'zero' : facts.unnamedAfter}. Every field, every link, every image speaks.`, tts: `This is what a screen reader says. Before: ${words(facts.unnamedBefore)} controls and images with no name. After: ${facts.unnamedAfter === 0 ? 'zero' : words(facts.unnamedAfter)}. Every field, every link, every image speaks.` },
  { id: 10, sub: 'And the page looks exactly the same. We measure it: every element keeps its position and size.', tts: 'And the page looks exactly the same. We measure it. Every element keeps its position and size.' },
  { id: 11, sub: 'You get a clean diff of real HTML and CSS, not a runtime script.', tts: 'You get a clean diff of real H T M L and C S S, not a runtime script.' },
  { id: 12, sub: `Real websites too. Hacker News: ${facts.hnBefore} failures. PasteProof follows the colors into the external stylesheet and fixes ${facts.hnContrast} low-contrast texts with just ${words(facts.hnRules)} CSS rules, plus a patch for news.css.`, tts: `Real websites too. Hacker News: ${words(facts.hnBefore)} failures. Paste Proof follows the colors into the external style sheet and fixes ${words(facts.hnContrast)} low-contrast texts with just ${words(facts.hnRules)} C S S rules, plus a patch for news dot c s s.` },
  { id: 13, sub: 'Pages behind a login, like benefit portals and school accounts: one click on the bookmarklet sends the live page to PasteProof. Nothing leaves your machine.', tts: 'Pages behind a login, like benefit portals and school accounts: one click on the bookmarklet sends the live page to Paste Proof. Nothing leaves your machine.' },
  { id: 14, sub: 'For developers, the same engine runs in CI. It fails the build when serious barriers remain.', tts: 'For developers, the same engine runs in C I. It fails the build when serious barriers remain.' },
  { id: 15, sub: `We tested it on 21 pages, including IRS, NYC.gov, HealthCare.gov and 211. ${cardData.before.toLocaleString('en-US')} issues down to ${cardData.after}. ${cardData.verified} of ${cardData.fixes} fixes verified. Zero new problems. ${cardData.keep}% of text and layout preserved.`, tts: `We tested it on twenty one pages, including I R S, N Y C dot gov, healthcare dot gov, and two one one. ${words(cardData.before)} issues down to ${words(cardData.after)}. ${words(cardData.verified)} of ${words(cardData.fixes)} fixes verified. Zero new problems. ${words(cardData.keep)} percent of text and layout preserved.` },
  { id: 16, sub: `On W3C's own inaccessible demo pages, PasteProof leaves ${cardData.w3c.pp} automated issues. W3C's expert hand-fixed versions still have ${cardData.w3c.expert}.`, tts: `On W three C's own inaccessible demo pages, Paste Proof leaves ${words(cardData.w3c.pp)} automated issues. W three C's expert hand-fixed versions still have ${words(cardData.w3c.expert)}.` },
  { id: 17, sub: 'PasteProof. Ctrl+V, and the web opens up for everyone.', tts: 'Paste Proof. Control V, and the web opens up for everyone.' },
];
log('synthesising narration…');
for (const l of LINES) l.wav = path.join(WORK, `narr-${String(l.id).padStart(2, '0')}.wav`);
writeFileSync(path.join(WORK, 'tts-jobs.json'), JSON.stringify(LINES.map(l => ({ wav: l.wav, text: l.tts }))));
const tts = spawnSync('python', [path.join(HERE, 'tts.py'), 'synth', path.join(WORK, 'tts-jobs.json')], { env: { ...process.env, KOKORO_DIR, VOICE, SPEED }, encoding: 'utf8' });
if (tts.status !== 0) throw new Error('tts failed: ' + tts.stderr);
for (const l of LINES) l.dur = parseFloat(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', l.wav], { encoding: 'utf8' }).stdout);
log('narration seconds:', LINES.map(l => l.dur.toFixed(1)).join(' '), '= total', LINES.reduce((s, l) => s + l.dur, 0).toFixed(1));

// ---------------------------------------------------------------- recording machinery
const timeline = [];
let clipNo = 0;
const startRec = async page => {
  await page.bringToFront(); // hidden tabs get no input events and no frames in headless Chrome
  await sleep(60);
  const file = path.join(WORK, `clip-${String(++clipNo).padStart(3, '0')}.webm`);
  const rec = await page.screencast({ path: file, ffmpegPath: 'ffmpeg', fps: 30, scale: 4 / 3 });
  return { rec, file, t: Date.now() };
};
const stopRec = async h => { const wall = (Date.now() - h.t) / 1000; await h.rec.stop(); return { file: h.file, wall }; };
const setSub = (page, t) => page.evaluate(t => window.__sub && window.__sub(t), t).catch(() => {});

async function scene(line, page, body) {
  log(`scene ${line.id}  (${line.dur.toFixed(1)}s)`);
  const parts = [];
  let cur = await startRec(page);
  const ctx = {
    page,
    // Time is counted on the recording itself (start-up and switch latency are not footage), so narration is never cut short.
    el: () => parts.reduce((x, p) => x + p.wall, 0) + (Date.now() - cur.t) / 1000,
    async until(sec) { const w = (sec - ctx.el()) * 1000; if (w > 0) await sleep(w); },
    async switchTo(next) { await setSub(ctx.page, ''); parts.push(await stopRec(cur)); ctx.page = next; cur = await startRec(next); await setSub(next, line.sub); },
  };
  await sleep(60);
  await setSub(page, line.sub);
  await body(ctx);
  await ctx.until(line.dur + 0.12);
  await setSub(ctx.page, '');
  await sleep(100);
  parts.push(await stopRec(cur));
  timeline.push({ line, parts });
}

// ---------------------------------------------------------------- pages
const A = await newPage(browser);              // the original clinic page
await A.goto(ORIGIN + '/samples/clinic-booking.html');
const P = await newPage(browser);              // PasteProof
await P.goto(ORIGIN + '/');
await P.addStyleTag({ content: '#pending-bar{bottom:120px !important}' });
await P.click('#ai-toggle');                   // model preloads while we record the first scenes
const aiReady = P.evaluate(() => window.__aiReady);
await A.mouse.move(W / 2, H / 2); await P.mouse.move(W / 2, H / 2);

// 1 — the broken clinic page
await scene(LINES[0], A, async c => {
  await pointAt(A, 'img[src*="IMG_2041"]', { ms: 1800, dx: 0.5, dy: 0.45 });
  await sleep(1200);
  await glide(A, 760, 260, 1400);
});
// 2 — what a blind patient meets
await scene(LINES[1], A, async c => {
  await pointAt(A, 'img[src*="IMG_2041"]', { ms: 800, dx: 0.4, dy: 0.5 });
  await sleep(1200);
  await scrollToEl(A, 'input[name=fname]', 260, 1200);
  await pointAt(A, 'input[name=fname]', { ms: 800 });
  await pointAt(A, 'input[name=lname]', { ms: 800 });
  await pointAt(A, 'input[name=dob]', { ms: 800 });
  await pointAt(A, 'input[name=phone]', { ms: 800 });
});
if (!(await aiReady)) log('WARNING: the AI model did not load; AI scenes will not match the narration');
await A.close();

// 3 — PasteProof home
await scene(LINES[2], P, async c => {
  await pointAt(P, '#ai-toggle', { ms: 1200 });
  await sleep(900);
  await pointAt(P, '#source', { ms: 1500, dy: 0.3 });
});

// 4 — Ctrl+V
await scene(LINES[3], P, async c => {
  await glide(P, 720, 520, 700);
  await P.evaluate(h => navigator.clipboard.writeText(h), clinicHtml).catch(() => {});
  await sleep(500);
  await P.evaluate(() => window.__key('Ctrl + V', 1700));
  await P.keyboard.down('Control');
  await P.keyboard.press('KeyV', { commands: ['Paste'] });
  await P.keyboard.up('Control');
  const pasted = await P.waitForFunction(() => document.querySelector('#source').value.length > 500, { timeout: 2500 }).then(() => true, () => false);
  if (!pasted) throw new Error('the real Ctrl+V did not reach the page');
  log('  real Ctrl+V reached the page');
  await sleep(300);
  await waitDone(P);
  await sleep(700);
  await pointAt(P, '#summary .metric:nth-child(1)', { ms: 900, dy: 0.45 });
});

// 5 — numbers
await scene(LINES[4], P, async c => {
  await pointAt(P, '#summary .metric:nth-child(2)', { ms: 1000 });
  await sleep(1800);
  await pointAt(P, '#summary .metric:nth-child(3)', { ms: 1000 });
});

// 6 — AI alt text
await scene(LINES[5], P, async c => {
  await scrollToEl(P, AI_CARD, 150, 1200);
  await pointAt(P, '.chip.ai', { ms: 900 });
  await sleep(1500);
  await pointAt(P, AI_INPUT, { ms: 900, dx: 0.3 });
});

// 7 — labels, keyboard, required
await scene(LINES[6], P, async c => {
  await scrollToEl(P, CARD('Form elements must have labels'), 140, 1200);
  await pointAt(P, CARD_NEW('Form elements must have labels'), { ms: 900, dy: 0.5 });
  await sleep(1600);
  await scrollToEl(P, CARD('Clickable element'), 140, 1300);
  await pointAt(P, CARD_NEW('Clickable element'), { ms: 900, dy: 0.5 });
});

// 8 — edit a guess and re-run
await scene(LINES[7], P, async c => {
  await scrollToEl(P, AI_CARD, 150, 1200);
  await clickOn(P, AI_INPUT, { dx: 0.3, after: 100 });
  await P.keyboard.down('Control'); await P.keyboard.press('KeyA'); await P.keyboard.up('Control');
  await P.keyboard.type("Nurse checking a patient's blood pressure", { delay: 32 });
  await sleep(300);
  await clickOn(P, '#rerun-btn', { ms: 700 });
  await sleep(150);
  await waitDone(P);
});

// 9 — screen reader before / after
await scene(LINES[8], P, async c => {
  await scrollToEl(P, '.result-tabs', 20, 800);
  await clickOn(P, '#rt-sr', { ms: 800 });
  await scrollToEl(P, '.sr-cols', 90, 900);
  await pointAt(P, '.sr-col h3 .chip', { ms: 700 });
  await P.evaluate(() => new Promise(res => {
    const cols = [...document.querySelectorAll('.sr-col')], dur = 5200, t0 = performance.now();
    const tick = () => { const p = Math.min(1, (performance.now() - t0) / dur); cols.forEach(col => { col.scrollTop = (col.scrollHeight - col.clientHeight) * p; }); p < 1 ? requestAnimationFrame(tick) : res(); };
    tick();
  }));
});

// 10 — preview: looks the same
await scene(LINES[9], P, async c => {
  await scrollToEl(P, '.result-tabs', 20, 700);
  await clickOn(P, '#rt-preview', { ms: 700 });
  await sleep(500);
  await scrollToEl(P, '.preview-cols', 90, 800);
  await pointAt(P, '.preview-cols iframe:nth-of-type(1)', { ms: 600, dx: 0.5, dy: 0.35 });
  await sleep(300);
  await pointAt(P, 'js:document.querySelectorAll(".preview-cols iframe")[1]', { ms: 800, dx: 0.5, dy: 0.35 });
});

// 11 — diff
await scene(LINES[10], P, async c => {
  await scrollToEl(P, '.result-tabs', 20, 700);
  await clickOn(P, '#rt-diff', { ms: 700 });
  await scrollToEl(P, '.diff', 90, 800);
  await P.evaluate(() => new Promise(res => { const d = document.querySelector('.diff'), t0 = performance.now(), dur = 2400; const tick = () => { const p = Math.min(1, (performance.now() - t0) / dur); d.scrollTop = (d.scrollHeight - d.clientHeight) * p; p < 1 ? requestAnimationFrame(tick) : res(); }; tick(); }));
});

// 12 — real site: Hacker News
await scene(LINES[11], P, async c => {
  await P.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await sleep(700);
  await clickOn(P, '#tab-url', { ms: 600 });
  await typeInto(P, '#url-input', 'https://news.ycombinator.com/', 30);
  await sleep(150);
  await clickOn(P, '#url-form button[type=submit]', { ms: 600 });
  await waitDone(P, 'news.ycombinator.com');
  await sleep(300);
  await pointAt(P, '#summary .metric:nth-child(1)', { ms: 600 });
  await sleep(800);
  await scrollToEl(P, '.result-tabs', 20, 700);
  await clickOn(P, '#rt-diff', { ms: 600 });
  await scrollToEl(P, '#rp-diff .note', 90, 900);
  await pointAt(P, '#rp-diff .note pre', { ms: 900, dy: 0.3 });
});

// 13 — bookmarklet on a "logged-in" page
const bookmarkletHref = await P.$eval('#bookmarklet', el => el.getAttribute('href'));
const B = await newPage(browser);
await B.goto(ORIGIN + '/samples/benefits-application.html');
await B.evaluate(() => {
  document.documentElement.style.paddingTop = '46px';
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:0;top:0;right:0;height:46px;background:#f1f3f4;border-bottom:1px solid #dadce0;display:flex;align-items:center;gap:14px;padding:0 18px;font:600 17px system-ui,sans-serif;color:#3c4043;z-index:2147483640';
  bar.innerHTML = '<span style="color:#80868b">Bookmarks</span><span id="bm-send" style="background:#fff;border:1px solid #c4c7c5;border-radius:999px;padding:6px 16px">★ Send to PasteProof</span>';
  document.documentElement.appendChild(bar);
});
await B.mouse.move(W / 2, 420); cursor.set(B, { x: W / 2, y: 420 });
await scene(LINES[12], B, async c => {
  await glide(B, 300, 300, 900);
  await sleep(700);
  const popupTarget = browser.waitForTarget(t => t.url().endsWith('/#receive'), { timeout: 20000 });
  await clickOn(B, '#bm-send', { ms: 1000, after: 100 });
  // A real bookmarks bar is browser chrome, not page DOM: detach our stand-in and the recording overlay for the
  // instant the bookmarklet reads the page, then put them back in the same task (no frame is painted in between).
  await B.evaluate(code => {
    const bar = document.getElementById('bm-send').parentElement, ov = document.getElementById('__pp_ov');
    const pad = document.documentElement.style.paddingTop;
    bar.remove(); ov.remove(); document.documentElement.style.paddingTop = '';
    try { (0, eval)(code); } finally { document.documentElement.style.paddingTop = pad; document.documentElement.append(bar, ov); }
  }, decodeURIComponent(bookmarkletHref.slice('javascript:'.length)));
  const popup = await (await popupTarget).page();
  await popup.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await popup.evaluate(OVERLAY);
  await popup.mouse.move(W / 2, 300); cursor.set(popup, { x: W / 2, y: 300 });
  await popup.waitForFunction(() => !document.querySelector('#results').hidden && /^Done/.test(document.querySelector('#status').textContent), { timeout: 60000 });
  await c.switchTo(popup);
  await sleep(300);
  await pointAt(popup, '#source-label', { ms: 800 });
  await sleep(600);
  await pointAt(popup, '#summary .metric:nth-child(1)', { ms: 700 });
});
// close the extra pages after the scene
for (const pg of await browser.pages()) if (pg !== P && !pg.url().startsWith('file:')) await pg.close().catch(() => {});

// 14 — CLI (real output captured from `node cli.js … --fail-on serious`)
fs_write('terminal-data.json', JSON.stringify({ cmd: 'node cli.js public/samples/school-portal.html --fail-on serious', lines: cliLines, exit: cli.status }));
function fs_write(name, text) { writeFileSync(path.join(WORK, name), text); }
const T = await newPage(browser);
await T.evaluateOnNewDocument(d => { window.TERM = d; }, JSON.parse(readFileSync(path.join(WORK, 'terminal-data.json'), 'utf8')));
await T.goto(pathToFileURL(path.join(HERE, 'terminal.html')).href);
await scene(LINES[13], T, async c => { await T.evaluate(() => window.play()); await sleep(1100); });
await T.close();

// 15–17 — evidence and closing cards
const C = await newPage(browser);
await C.evaluateOnNewDocument(d => { window.DATA = d; }, cardData);
await C.goto(pathToFileURL(path.join(HERE, 'cards.html')).href);
await C.evaluate(() => window.stage('eval'));
const sentenceStart = (line, k) => { const parts = line.tts.split(/(?<=\.)\s+/); const total = line.tts.length; let before = 0; for (let i = 0; i < k; i++) before += parts[i].length + 1; return (before / total) * line.dur; };
await scene(LINES[14], C, async c => {
  await C.evaluate(() => window.reveal('chips'));
  await c.until(Math.max(1, sentenceStart(LINES[14], 1) - 0.3)); await C.evaluate(() => window.reveal('t1'));
  await c.until(sentenceStart(LINES[14], 2) - 0.3); await C.evaluate(() => window.reveal('t2'));
  await c.until(sentenceStart(LINES[14], 3) - 0.3); await C.evaluate(() => window.reveal('t3'));
  await c.until(sentenceStart(LINES[14], 4) - 0.3); await C.evaluate(() => { window.reveal('t4'); window.reveal('foot'); });
});
await C.evaluate(() => window.stage('w3c'));
await scene(LINES[15], C, async c => {
  await sleep(300); await C.evaluate(() => window.reveal('r1'));
  await c.until(Math.max(1.2, LINES[15].dur * 0.3)); await C.evaluate(() => window.reveal('r3'));
  await c.until(sentenceStart(LINES[15], 1) - 0.2); await C.evaluate(() => { window.reveal('r2'); window.reveal('wfoot'); });
});
await C.evaluate(() => window.stage('end'));
await scene(LINES[16], C, async c => { await sleep(3600); }); // hold the end card so the links are readable

await browser.close();
server.close();

// ---------------------------------------------------------------- assemble
log('assembling…');
const ff = (args, label) => { const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${label}: ${r.stderr}`); };
const concatList = [], audioList = [];
let offset = 0;
const srt = [];
const stamp = s => { const ms = Math.round(s * 1000), p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
for (const { line, parts } of timeline) {
  const total = parts.reduce((s, p) => s + p.wall, 0);
  parts.forEach((p, i) => {
    const norm = p.file.replace('.webm', '.mp4');
    ff(['-i', p.file, '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p,tpad=stop_mode=clone:stop_duration=3', '-t', p.wall.toFixed(3), '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-an', norm], 'normalise ' + p.file);
    concatList.push(`file '${norm.replace(/\\/g, '/')}'`);
  });
  const aud = path.join(WORK, `aud-${String(line.id).padStart(2, '0')}.wav`);
  ff(['-i', line.wav, '-af', `adelay=60|60,apad`, '-t', total.toFixed(3), '-ar', '44100', '-ac', '1', aud], 'audio ' + line.id);
  audioList.push(`file '${aud.replace(/\\/g, '/')}'`);
  srt.push(`${srt.length + 1}\n${stamp(offset + 0.06)} --> ${stamp(offset + 0.06 + line.dur)}\n${line.sub}\n`);
  offset += total;
}
writeFileSync(path.join(WORK, 'video.txt'), concatList.join('\n'));
writeFileSync(path.join(WORK, 'audio.txt'), audioList.join('\n'));
ff(['-f', 'concat', '-safe', '0', '-i', path.join(WORK, 'video.txt'), '-c', 'copy', path.join(WORK, 'video.mp4')], 'concat video');
ff(['-f', 'concat', '-safe', '0', '-i', path.join(WORK, 'audio.txt'), '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', path.join(WORK, 'audio.wav')], 'concat audio');
ff(['-i', path.join(WORK, 'video.mp4'), '-i', path.join(WORK, 'audio.wav'), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', OUT_MP4], 'mux');
writeFileSync(OUT_SRT, srt.join('\n'));
const dur = parseFloat(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT_MP4], { encoding: 'utf8' }).stdout);
log(`done: ${OUT_MP4}  ${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')}`);
process.exit(0);
