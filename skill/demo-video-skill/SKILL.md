---
name: demo-video
description: Create or revise a concise, product-first, narrated web-app demo video for a hackathon, competition or product submission. Introduce the problem and goal in at most 15 seconds of finished footage, then immediately show the actual product solving it. Record real interactions, generate natural speech and subtitles, and verify the final MP4 against the product, evidence and submission rules.
---

# Product-first demo video

## 0. Non-negotiable objective

Make a judge understand the problem, see the product solve it, and remember why the solution matters. The video is a demonstration of a working product, not a lecture, research presentation, advertisement, feature inventory or development diary.

The user's standard is direct, natural, technically accurate and visually convincing. Every sentence and every shot must earn its time. Apply these rules to narration, captions, cards, titles, subtitles and closing text. They override the storytelling and wording in the legacy example scripts supplied with this skill.

Read the current project's rules, README, actual application and evaluation results first. Read project-specific skills if present. Use the actual competition's length and format requirements; default to a narrated 1920×1080, 30 fps MP4 with AAC audio, burned-in subtitles and a matching SRT, under three minutes. Shorter is better when the story is complete. Do not pad to a target length.

## 1. Mandatory opening: at most 15 seconds

The opening must communicate three things in plain language:

1. What is the problem, and who faces it?
2. Why does that problem matter? State a concrete consequence.
3. What is the project's goal? State what we want to change or enable.

Use one real example, at most one relevant statistic if sourced, and normally two or three short sentences. Start with the problem already visible on screen. Avoid greetings, logos, title sequences, background lectures, a team introduction, market analysis, lists of industry trends or a history of existing solutions. Include a required identification only when the submission rules demand it, preferably as a small overlay.

**At or before 00:15, cut to the real product and begin the demo.** The limit covers the entire opening on the final video timeline, including title frames, pauses, transitions, speech and action overhead. It is not a 15-second limit on the product introduction or the rest of the video.

The next scene begins on the actual application: introduce the product by name, say how it helps, and perform the core action while saying it. Do not insert a second introductory segment, architecture slide or logo card between the opening and demo. A static screenshot, product name on a slide or idle landing page does not qualify as starting the demo. Show a meaningful interaction immediately.

Recommended timing:

| Time | What the viewer sees and hears |
|---|---|
| 00:00–00:05 | Concrete problem in context |
| 00:05–00:10 | Consequence and why solving it matters |
| 00:10–00:15 at the latest | Clear goal, then cut to the actual app |
| From the product cut onward | Product name + how it helps, while starting the core interaction |

Aim for about 25–32 English words in the pre-product opening, but measure the actual synthesized audio and final footage. Word count is only a planning aid. A 12-second opening is better than a rushed 15-second opening. Never speed up speech unnaturally just to fit.

### Example: PasteProof (illustrative script)

Opening, on a clinic booking page:

> A missing form label can stop a blind patient from booking a doctor. We want to help developers fix these barriers directly in their websites.

Cut to the real app and begin pasting while speaking (this part is outside the opening budget):

> This is PasteProof. Paste in a page, and it finds accessibility problems and helps fix the source code. Let's try it on this booking form.

Then show the actual pasted page, results and one specific repair. Replace these examples with the current project's actual behavior. Do not reuse claims or metrics from PasteProof in another project.

## 2. Script rules: write for a person speaking, not an AI reading

- Answer the viewer's immediate question. If showing a feature, say what it does and why the result matters. Do not add unrelated details just because the repository contains them.
- Use ordinary words, active verbs, concrete objects and short sentences. Prefer roughly 6–18 words per English sentence; longer sentences are acceptable only when they remain effortless to say and understand. Split long sentences with multiple clauses into separate thoughts. Flag sentences over 25 words for review, not automatic rewriting.
- One idea per sentence; one main purpose per scene. Vary sentence length naturally. Do not force every sentence into the same rhythm or every scene into the same formula.
- Prefer spoken language: “Click Analyze. The app marks the problem here.” Avoid bureaucratic language, academic prose, nested clauses, abstract noun chains and inflated vocabulary.
- Keep necessary technical terms when they explain a real advantage, satisfy a judging criterion or help viewers understand what they see. Explain an unfamiliar term in a few common words on first use. Do not recite the stack, model names, internal modules or experiment IDs.
- Delete filler, repetitive introductions, artificial transitions, generic praise, rhetorical questions that add nothing, repeated product names, and summaries of what was just shown.
- Do not narrate every click or repeat text already obvious on screen. Explain the purpose, mechanism or result while the action is visible.
- Do not invent a user story, outcome, metric or unsupported claim. State verified results confidently and use the correct scope. Include a consequential limitation only when necessary to interpret the demonstration honestly or meet the rules, preferably in a concise caption.
- Avoid long disclaimers, defensive wording, exaggerated claims, fake confidence and marketing slogans. A strong verified result does not need hype.

### Explicitly prohibited filler and negative marketing

Do not add hardware, deployment, cost, privacy or dependency talking points simply because they sound impressive. In particular, do not insert “No GPU,” “No API key,” “No upload,” “No cloud,” “No server,” “No installation,” “No XXX. No YYY.”, “on-device,” “runs locally,” “CPU-only,” or similar boilerplate into the viewer-facing script or cards.

This is not a restriction on what hardware or architecture the product may use. Choose whatever the project requires. If a competition explicitly requires disclosure, or the project's central benefit genuinely depends on a verified deployment property, explain that specific property once in plain, positive, contextual language. Otherwise omit it. Never treat the absence of a dependency as a default selling point.

Also avoid repeated “not A, but B” constructions, artificial three-part slogans, em-dash-heavy sentences, and words such as “revolutionary,” “seamless,” “cutting-edge,” “robust,” “leverage,” “empower,” “paradigm,” “notably” or “crucially” when a direct description conveys more. Do not mechanically replace all technical vocabulary with synonyms. Preserve precision.

### Rewrite patterns

| Reject | Prefer |
|---|---|
| “Our innovative solution leverages advanced technology to seamlessly facilitate accessibility remediation.” | “PasteProof finds accessibility problems and repairs the page.” |
| “No GPU. No cloud. No API key.” | Delete the sentence unless the actual requirement makes one fact essential. |
| “By utilizing a sophisticated computer vision pipeline, the system is capable of identifying and analyzing respiratory activity in real time.” | “The app tracks breathing from the video.” (Only say this if the product actually does it.) |
| “As you can see, we are now going to proceed to demonstrate the functionality of our application.” | Start the action; say what it achieves. |
| “Not just a checker, but a revolutionary accessibility solution.” | “It shows each problem and suggests a repair.” |
| “This is an important feature that provides users with valuable insights.” | Name the actual insight and show it. |

Read each line aloud mentally or through TTS. If it sounds like a paper abstract, split or rewrite it. If deleting a sentence changes nothing the viewer understands, delete it. Do not add misspellings, arbitrary punctuation or awkward phrasing to manufacture a human style.

## 3. Product demo: show the work, not a feature catalogue

Plan from the perspective of a judge who has never seen the app and has no access to internal development notes. Prioritize the product's main contribution, the competition's highest-value criteria, and a small number of scenarios that demonstrate them. Show the strongest workflow first.

Use this order when relevant, adapting to the product rather than forcing a fixed number of scenes:

1. Actual product introduction and first meaningful action, directly after the opening.
2. Concrete input or case; perform the main workflow and show the output.
3. Demonstrate what is different or useful through one or more visible results, including a comparison or challenging case when it supports the central claim.
4. Show the evidence: a small number of verified metrics or a before/after comparison. Include denominator, baseline and evaluation scope wherever needed to interpret the number.
5. End with the product name and working demo/repository links if useful or required. Hold long enough to read (usually 3–4 seconds). Avoid a second pitch or feature recap.

In most videos, the demo should occupy the majority of the running time. A two-minute video might spend 10–15 seconds on the opening, 75–90 seconds on real interactions, 10–20 seconds on evidence and a few seconds on the ending. These are planning examples, not quotas.

Every scene must have a visible purpose and a single clear focal point. A useful sequence is input → action → output → interpretation. Narration should explain a result as it appears, not several seconds before or after it. Do not jump through unrelated pages simply to show everything the product can do.

Show technical depth through actual behavior, a meaningful output, or evidence. If architecture matters to judging, explain the relevant mechanism briefly while showing the relevant product screen. Do not replace working software with diagrams or lengthy slides. Use a CLI scene only when it demonstrates a meaningful real feature, not as decoration.

## 4. Visual direction and pace

- Record the real UI. Make the key result readable at normal video size; use framing and zoom where appropriate. Do not crop out necessary context or misrepresent the product.
- Keep the cursor visible, move smoothly toward meaningful controls, and use subtle click indicators and keyboard badges for important actions. Avoid cursor wandering and long scroll tours.
- Subtitle text should be short and readable: usually one or two lines per cue, with natural phrase boundaries. Keep subtitles away from the result being discussed; split dense lines rather than shrinking text excessively.
- Show a result long enough to understand it. Avoid unnecessary pauses, waiting, repeated loading screens, decorative animations and excessive transitions. Do not cut an action before its outcome is visible.
- Use minimal result cards derived from real evaluation files. Make the most important metric dominant; show context, units and denominator. A card is not proof of a live interaction.
- Use consistent typography, restrained animation and clear visual hierarchy. Do not add flashy effects that obscure the product.
- If a process is sped up, shortened or replayed, disclose that when it could change the viewer's interpretation. Do not present a preloaded dependency or edited waiting time as measured first-use speed.

## 5. Implementation workflow

This skill targets browser-based products. For native apps, choose a suitable real capture method instead of pretending Chrome can capture an OS-level interface. The supplied automation examples use Node, Puppeteer, Kokoro and ffmpeg; use the existing project pipeline when it is suitable. The choice of TTS or capture tooling is an implementation detail, not narration content.

```
1. Inspect product and submission rules; choose the strongest workflow.
2. Pre-run the actual workflow; collect results and verify evaluation data.
3. Draft a timed storyboard and short narration; mark the opening boundary.
4. Generate speech, measure each line, check the opening budget before recording.
5. Record the actual interactions with synchronized narration and subtitles.
6. Assemble uniform clips, audio and SRT using the measured timeline.
7. Verify the final video, including the actual product-cut timestamp.
8. Fix failures and rerender affected material before delivery.
```

Use one command for repeatable generation where practical. Keep configuration portable (browser path, voice files, app URL and output path through environment variables or arguments). Keep temporary output in a dedicated work directory; do not delete unrelated user files. Do not publish or upload without authorization.

### Storyboard and timing gate

For each scene record `id`, `phase` (`intro`, `demo`, `evidence`, or `end`), purpose, `sub`, `tts`, expected UI action, evidence source and measured duration. Keep subtitle and speech text separate. Plan the first demo scene as an interaction, not an idle product shot. Measure TTS durations with ffprobe and include scene padding and estimated actions in the opening budget. Shorten the opening if it might overrun.

After recording, sum actual encoded durations before the first real demo interaction. Include any idle frames within the first demo scene before the meaningful product shot/action begins. Verify both the product cut and the start of real interaction against the finished MP4. Require the cut by 15.000 s and the action to begin immediately on that cut (allow only necessary cursor movement, not another introduction). Aim for sufficient headroom to survive frame rounding. If the opening or product cut fails, shorten and re-record; do not just change a timestamp in the script.

The original example's “headline action in the first third” is obsolete. Its introduction and negative-marketing lines must not be copied unchanged.

## 6. Voice and subtitles

Default implementation: Kokoro `af_heart` at speed `1.05`. Alternatives include `am_michael` and `bf_emma`. Adjust only for natural pace and the user's language. The included `tts.py` is English-oriented; adapt the language, voice and transcription model for other languages. The original implementation tried Piper and found its acronym pronunciation and prosody unsuitable.

Use natural punctuation and breath points. Avoid parentheses, em dashes, complicated numeric sequences and unnecessary acronyms in narration. Keep the actual subtitle spelling and a separate phonetic version for TTS.

| Subtitle | Example TTS spelling |
|---|---|
| Ctrl+V | Control V |
| IMG_2041.jpg | I M G, two zero four one, dot j p g |
| HTML / CSS / CI | H T M L / C S S / C I |
| W3C | W three C |
| 211 | two one one |
| stylesheet | style sheet |
| 1,604 | one thousand six hundred four |
| Florence-2 | Florence two |
| PasteProof | Paste Proof |

Generate each narration line, measure its length and transcribe it with speech recognition. Fix critical mispronunciations, missing words, wrong numbers and product names. Use a human listening pass when available; transcription checks intelligibility but cannot establish naturalness on their own.

```bash
python tts.py synth jobs.json
python tts.py check jobs.json
```

Jobs contain `[{"wav":"out/01.wav","text":"..."}]`. The helper resamples to 16 kHz float32 for faster-whisper to avoid the PyAV path-decoding issue observed in the original workflow. Regenerate edited lines and recheck them. Use short subtitle cues timed to actual audio, not an assumed speech rate. Preserve meaningful terminology and numbers across both versions.

## 7. Browser recording and evidence integrity

### Dependencies for the supplied implementation

- Node 18+, a compatible recent `puppeteer-core` with `page.screencast` (original tested version 25.16), and Chrome/Edge/Chromium. Discover the executable through configuration or standard install paths.
- ffmpeg and ffprobe on PATH.
- Python 3.10+; `kokoro-onnx`, `soundfile`, `faster-whisper` and NumPy.
- Kokoro model files, acquired if needed: [model](https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx) and [voices](https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin).

The following recording practices address actual failures in the supplied project:

1. Set viewport to 1440×810, `deviceScaleFactor: 1`; `page.screencast({path, ffmpegPath: 'ffmpeg', fps: 30, scale: 4/3})` targets 1920×1080. Verify the resulting frames rather than assuming the scale worked.
2. Call `page.bringToFront()` before capture and before input. Hidden headless tabs can hang or produce empty footage.
3. Measure clip wall time before `recorder.stop()`; stopping adds latency that otherwise produces a frozen tail.
4. Count time on recorded footage, excluding startup and switching latency. Sum finished part durations and elapsed recording time of the active part. Do not cut the narration based on a timer that includes unrecorded intervals.
5. Preserve application state in a persistent page across scenes. Use separate pages for distinct documents or evidence cards.
6. Inject a cursor, click ripple, subtitle overlay and key badge via `evaluateOnNewDocument`; attach them to `document.documentElement`. Helper pages can use `goto(file://...)`. `setContent` may destroy overlays; inject into popups manually and set their viewport.
7. Drive real mouse and keyboard input. Move the cursor with small eased steps (about 20 ms each), click via down/up and type at natural speed. Use smooth scrolling only where useful.
8. For a paste feature, grant clipboard permissions, set the clipboard, then trigger the real shortcut (`keyboard.down('Control')`, `keyboard.press('KeyV', {commands: ['Paste']})`, release Control). Verify it actually reaches the application. A failed interaction is a product or capture issue to diagnose, not an invitation to fake the result.
9. Pre-run the actual flow and collect numbers from the UI, real outputs or evaluation artifacts. Use the matching run and recheck that live values remain consistent when recording. Never hard-code changing counts or copy numbers from an outdated README.
10. Preload slow dependencies off-camera when appropriate. Await readiness and verify successful initialization. If a model fails, stop or fix the scene; do not show output as though the model ran successfully.
11. Keep test fixtures, live sites, benchmark results and reconstructed visuals distinct. Cite the scope accurately. Use synthetic or authorized sample data and avoid revealing credentials, personal information or private browser profiles.

### Scene runner (reusable core)

```js
async function scene(line, page, body) {
  const parts = [];
  let cur = await startRec(page); // foreground page, then start capture
  const ctx = {
    page,
    el: () => parts.reduce((s, p) => s + p.wall, 0)
      + (Date.now() - cur.t) / 1000,
    async until(sec) {
      const wait = (sec - ctx.el()) * 1000;
      if (wait > 0) await sleep(wait);
    },
    async switchTo(next) {
      await setSub(ctx.page, '');
      parts.push(await stopRec(cur));
      ctx.page = next;
      cur = await startRec(next);
      await setSub(next, line.sub);
    },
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
// stopRec: read wall duration BEFORE awaiting recorder.stop().
```

The scene duration is at least the narration plus lead-in and tail, or the actual required actions, whichever is longer. Keep unnecessary action overhead small; if a scene runs long, remove idle pauses or split it into focused scenes. Do not add narration just to fill dead time.

### Reconstructed visuals

Headless Chrome does not record browser chrome or an operating-system terminal. If a terminal animation or bookmark bar stand-in is necessary, drive it with real command output, exit status or real app behavior. Clearly distinguish reconstruction from live capture wherever material to interpretation, and identify it in the delivery note. Never show a fabricated successful run. If an overlay must be removed temporarily to let an action read the real DOM, restore it in the same operation.

## 8. Assembly and quality verification

Normalize clips to a consistent format and time base. The original implementation uses the following ffmpeg approach; adapt it to the project and check actual encoded durations after normalization.

```bash
ffmpeg -y -i clip.webm -vf "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p,tpad=stop_mode=clone:stop_duration=3" \
  -t <wall_seconds> -c:v libx264 -preset medium -crf 17 -an clip.mp4
ffmpeg -y -i narr.wav -af "adelay=60|60,apad" -t <scene_total_seconds> -ar 44100 -ac 1 scene-aud.wav
ffmpeg -y -f concat -safe 0 -i video.txt -c copy video.mp4
ffmpeg -y -f concat -safe 0 -i audio.txt -af loudnorm=I=-16:TP=-1.5:LRA=11 -ar 44100 audio.wav
ffmpeg -y -i video.mp4 -i audio.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart -shortest demo.mp4
```

Use last-frame padding only to correct capture timing, not to hide missing footage. Ensure audio duration fits each encoded scene and cumulative offsets remain aligned. Generate SRT from actual scene offsets and speech timing; if an audio line spans several subtitle cues, use measured phrase timing. Check no final word is lost to muxing or trimming.

### Final acceptance gate (mandatory)

**Story and language**

- [ ] Opening clearly states the problem, its consequence and the goal, with no unnecessary background.
- [ ] Final video cuts to the actual product by 00:15; real interaction starts immediately after the cut.
- [ ] The product introduction and its demonstration are treated as post-opening content.
- [ ] Main workflow is easy to follow without reading the README or knowing the codebase.
- [ ] Narration is concise, speakable, plain and synchronized; no repeated information, inflated vocabulary, long AI-style sentences, boilerplate negations or hardware/deployment slogans.
- [ ] Every metric is verified, with correct scope and comparison; claims reflect what actually happened.

**Technical checks**

- [ ] Final encoded video is within the submission length limit and has expected dimensions, frame rate and audio track.
- [ ] Check opening timestamp in the exported video, not just narration totals. Record the actual timestamp in the delivery note.
- [ ] Review contact sheets and scene-boundary frames; open first/last frames and inspect every scene. Check for clipping, overflow, obscured controls, stale cursor, incorrect numbers and dead time.
- [ ] Verify TTS transcripts and critical pronunciations; audio and subtitle timing match the rendered video. Listen when available; do not claim a listening check if only ASR was performed.
- [ ] Check per-scene audio slack and end-of-line speech. No negative slack, accidental freeze tails, abrupt cuts or long unexplained silences.
- [ ] Check loudness and peaks, and inspect intended versus unintended still frames. Static evidence cards and deliberate result holds are acceptable; unexpected frozen interaction footage is not.
- [ ] Check demo links, repo links and submission materials against the current version. Identify any reconstruction, preloading or edits that affect interpretation.

Useful checks:

```bash
ffmpeg -y -i demo.mp4 -vf "fps=1/6,scale=640:360,tile=3x4" sheet-%02d.png
ffmpeg -hide_banner -i demo.mp4 -vf "freezedetect=n=-60dB:d=1.2" -an -f null -
ffmpeg -hide_banner -i demo.mp4 -af volumedetect -vn -f null -
ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height,r_frame_rate -of json demo.mp4
```

Do not rely on a successful encode as the definition of completion. Fix any failed check, or explicitly report what could not be verified. Do not declare success from an untested script.

## 9. Reference files and delivery

The optional `example/` contains the original PasteProof reference assets: `make-demo.mjs` (app-specific capture, narration, assembly), `cards.html` (data-driven result cards), `terminal.html` (real-output reconstruction), and `tts.py` (speech synthesis and recognition). These are legacy implementation references, not compliant ready-made narration. Adapt their paths, selectors, claims, captions and timing to this skill and the actual project before execution. The example also depends on the original app, sample pages and evaluation files; it is not a standalone app or runnable demo without those dependencies.

Deliver the MP4 and SRT paths, total duration, exact opening/product-cut time, voice and speed, and a short verification result. Mention material reconstructions, data discrepancies, unresolved checks or unpublished links if present. Do not repeat the entire narration or give a long process diary unless requested.

**Final standard: the viewer should know what problem we solve within 15 seconds, see the actual solution immediately, understand the benefit through real actions and evidence, and finish without having listened to a single unnecessary sentence.**
