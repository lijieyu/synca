# Scrolling capture: real WeChat article verification

## Scope

Requested article: https://mp.weixin.qq.com/s/qdyH_4R3IMklQ-U7zaWj8w

macOS Apple Development signed MAS sandbox app, bundle `org.haerth.synca`, running the native capture/input helpers. This is a local signed sandbox build, not an Apple-distributed TestFlight artifact. Chrome used an isolated testing profile. Tests used actual window selection, native scroll events, PNG export, and the real network-loaded article; no DOM-generated screenshots or static replacement page.

## Root causes and changes

- Toolbar retained its old bottom offset after height reduction. The panel now anchors 16 DIP above the display work area; 200 DIP live preview + 8 DIP gap + 76 DIP toolbar.
- macOS injection required the real pointer to be in the region, despite the start button being outside. Native scrolling now targets the selected region center without moving the pointer. Selected-window visibility and foreground checks remain.
- Exact frame hash equality blocked small animations. Stability permits at most 0.1% substantially changed sampled pixels, bounded average excess error, and small AA noise. This gate does not establish a valid stitch.
- The article reproduced a second failure at 25,932 px: a small animated patch near its end defeated the overlap check. Unique displacement and overlap tests remain, with tolerance for one compact patch: at most 0.1% of overlap pixels, bounding dimensions below 64 physical pixels. Broad motion, repetitive/ambiguous offsets and large obstructions remain rejected. No arbitrary skipped content is appended.
- A failed join keeps the last accepted anchor. UI instructs the user to scroll back slightly to regain overlap; successful reacquisition clears the failure without restarting automatic injection.
- Clicking Pause could activate Synca and make subsequent manual capture fail the foreground check. Pause now restores the selected app's focus without restarting auto-scroll.
- Live preview contains only accepted image segments, uses bounded downsampling, follows appended content, and can be scrolled to inspect earlier content. Full-resolution PNG assembly remains deferred to Finish.

## Observed results

1. Automatic run: after clicking the entry, the pointer stayed at that button; capture progressed without moving it into the region. The original run reproduced matching failure at 25,932 px.
2. Tolerant run: exported `1400 × 26071` PNG through Copy to clipboard, reaching the article's end/Read more area. Inspected top, middle and end; existing pixel-accurate synthetic tests still check exact joins and rejection cases. This does not claim exhaustive OCR verification of every line.
3. Recovery run on the same real article: a large position change caused `match` with accepted height 5,132. Returning to an overlapping location produced 5,612; another manual scroll produced 6,012. Mode remained manual throughout recovery.
4. Final Pause focus test: System Events reported Google Chrome foreground immediately after Pause. Without clicking the article, a manual scroll grew 11,532 → 11,932 px.
5. Preview: captured the actual toolbar renderer with the real accepted article thumbnail. Native window position was x=1384, y=705, size=520×284 on the test display; work-area bottom gap=16 DIP.
6. `node --test desktop/scroll-*.test.cjs`: 48 passing. Native macOS target selection regression passed. `git diff --check` passed.

## Evidence

Directory: `/Users/haer/Documents/ChatGPT/Synca/acceptance/2026-12-03-scroll-preview/`

- `synca-wechat-auto.png`: real automatic article result, 1400×26071.
- `synca-wechat-recovered.png`: real manual recovery result, 1400×6012.
- `synca-wechat-auto-check.png`: top/middle/end inspection sheet.
- `live-preview.png`: actual renderer capture of live preview and toolbar; surrounding blank area is transparent.
- `run-states.json`, `tolerant-states.json`, `final-states.json`: deduplicated status evidence, no image payloads.

Diagnostic logging and renderer screenshot instrumentation were applied only to the temporary test package, not committed product source. Final clean package must be re-signed and checked against repository files.

## Boundaries

- The real ChatGPT native app conversation has not been retested in this batch; do not claim that scenario passed based on this article.
- Shared UI/stability/stitch changes apply to Windows, but no Windows real-article end-to-end pass is claimed. An experiment replacing native SendInput with targeted WM_MOUSEWHEEL did not move the native test control and was reverted; Windows input behavior is unchanged.
- Losing all overlap still requires returning toward the captured tail. Continuing farther downward cannot safely recover missing content, and the app must not invent a join.

## Clean installed package follow-up

- Source commit: `5f17de6`; local build `1.2.1 (145.2)`.
- Rebuilt without diagnostic instrumentation; extracted scrolling files byte-match the repository. Deep strict signature verification passed.
- Installed `/Applications/Synca.app`; staged and installed `app.asar` SHA-256 both `530c2ee8ad539bab5afa23459cca914100e5bb5f1ab731299a3b5dba2ef7c3a1`.
- Repeated a short real-article automatic run plus Pause/manual continuation from the installed path. Pause left Google Chrome foreground without another page click. Finished and copied a `1400 × 9692` PNG.
- Evidence: `installed-result.png`, `installed-result-small.png`, `installed-clean-output.png` in the evidence directory above.
- Prior installed bundle retained as `~/Library/Application Support/Synca Local Backups/20261203-before-5f17de6.noindex/Synca.bundle`; user data was not changed by installation.
