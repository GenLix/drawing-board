# Drawing Board · 描画

[简体中文](README.md) · [English](README.en.md)

Make a single whiteboard scene unfold as you speak. Brush a photograph onto the board, write a Chinese heading stroke by stroke, or reveal a sequence of illustrations. Stop for a question and press Space when you are ready to continue.

Drawing Board runs in the browser using HTML, CSS, JavaScript and Canvas. Images and handwriting data stay on your device. The editor has a Chinese interface. The instructions below include the corresponding button labels.

[![A sunflower seed sprouts and flowers in three hand-drawn steps](assets/demo.gif)](assets/demo.mp4?raw=true)

[Watch the 12-second video](assets/demo.mp4?raw=true) · 1280 × 720 · 30 fps · Silent. This sample was rendered with HyperFrames from the editor's HTML export.

## Get started

**Already have the standalone editor?** Open that HTML file in a modern browser. It includes a hand holding a pen, stroke data, an illustration library and four editable examples. Use Save (保存) for the complete JSON project and Export HTML (导出 HTML) for a standalone player.

**Run from source** with a local static server and open the [local editor](http://127.0.0.1:8765/).

```sh
git clone https://github.com/GenLix/drawing-board.git
cd drawing-board
python3 -m http.server 8765 --bind 127.0.0.1
```

**Build the offline editor** with Node.js from the project root. There are no packages to install. Copy the resulting `dist/drawing-board.html` to another computer and open it directly.

```sh
node build-editor.mjs
```

## Try a short lesson

Open Examples (示例), choose **咖啡摊为什么排队** ("Why is there a queue at the coffee stand?"), click Present (演示) and press Space. A hand pushes the stand into place. A pen draws the speech bubble and writes the words inside, then outlines and colors the customers. Captions change independently at the bottom of the board.

- At **5.3 seconds**, explain that the stand can make two cups a minute. Press Space to continue.
- At **9.5 seconds**, ask what happens when three customers arrive every minute. Press Space to reveal the answer.
- Press Esc to return to the editor. Rehearse (排练) lets you keep both pauses in a video. The drawing and fixed holds take 15 seconds, plus the time you spend speaking.

For a closer look at a table, open 小店利润表 ("Shop income statement"). The camera moves in at 10.8 seconds and waits on the profit comparison at 13.3 seconds. Press Space to zoom back out and reveal the 60-yuan drop. Every number, line and emphasis box can be edited separately.

## Make a scene

1. **Start a project.** Edit the sunflower example, click New (新建) for a blank canvas or select Examples (示例) for a different scene. Change the background color or toggle Paper texture (纸纹) below the canvas. Click the project title to rename it.
2. **Arrange the content.** Drop or paste images, or choose from 11 illustrations in the library (素材). Select them in drawing order. A single image on a blank board scales to fit. Multiple images are arranged automatically. Change their layout with 多图排版. Use Fill and crop (铺满) for full bleed or Replace (替换) to keep the position and timing.
3. **Set the order.** Drag the grips in the left panel or use its up and down buttons. Hidden elements remain in the editable project and are skipped during playback and export. Captions and narration have their own timing. Concurrent elements (与上一项同时) appear in separate timeline rows.
4. **Edit an element.** Double-click text to change it. Drag a corner to resize. Hold Shift to preserve proportions or Alt while moving to bypass snapping. Set precise coordinates, size, pen width and direction in the inspector.
5. **Group and annotate.** Select an item and use Group for movement (组合移动) to link text, illustrations, speech bubbles or arrows. Shift-click a layer to add or remove it. Drag, nudge or center the group while keeping each item's size, order and timing independent. Open Annotations (标注) for block arrows, emphasis boxes and highlighters.
6. **Preview.** Use Preview (试播) to play the selected interval, or the bottom play button for the scene. Click the timeline to seek and drag the right edge of a block to change its duration. Striped sections indicate timed holds. Click an orange marker to see the frame at a manual stop. Present (演示) opens the player.

### Present one screenshot in steps

Select an image and click **Split into regions (分区绘制)**. To hold back a profit figure, draw a single rectangle around the profit row, choose Draw outside first (最先绘制) and enable Wait between regions (各区之间等点击). The first layer shows the rest of the table. Press Space to reveal the profit.

- Drag rectangles in speaking order or choose two columns, three rows or a 2 × 2 grid. Drag a number to move its region, the lower right handle to resize it, or use the list arrows to reorder. The first region in drawing order owns any overlapping pixels.
- Draw the remaining pixels first or last, or discard them. By default the regions share the original duration, with a minimum of 0.1 seconds each. The first layer inherits the original delay and the last inherits its holds. Set exits again on individual layers. Captions and narration keep their original timing.
- The new layers move together. Edit their effects and timing separately. Each layer is a PNG at its current size on the board. Text in a screenshot remains part of the image. Keep the original file for close-ups. Undo once to reverse the split.

### Choose a drawing effect

| Effect | Behavior |
| --- | --- |
| Handwriting (按笔顺书写) | Follows pen paths for 9,574 Chinese characters, uppercase and lowercase English letters, digits and common math symbols. Other characters appear progressively in a system font. |
| Brush (涂刷显现) | Reveals images or text from the upper left to lower right, lower left to upper right, or in any of the four cardinal directions. |
| Push in (推入画面) | Slides an image in from outside the board. A hand guides the image into place and retracts. Turn off the hand to use the slide alone. |
| Outline and color (描边上色) | Traces dark contours, then brushes in the original colors. Works best with high-contrast line illustrations and at least two seconds. Contours are estimated from pixels, so the original artist's stroke order is unknown. |
| Strokes (逐笔描线) | Replays freehand lines, arrows, circles, rectangles and highlights along their paths. |
| Sand (沙粒显现) | Reveals content with a directional grain texture. This effect has no single pen path, so it hides the hand. |

Speech bubble (气泡) draws the frame before writing the text. Turn existing text into a bubble in the inspector and choose one of four tail directions. Each element has a hand toggle. The pen lifts between consecutive actions and disappears during a hold.

### Zoom into a detail

1. Open Annotations (标注) and choose Zoom into region (局部放大), or press Z. Drag to frame a region. A single click centers a 2× zoom around the point, clamped at the board edges.
2. A blue camera clip appears at the end. Drag it in the left panel to change its order. Select it to move the frame, resize the corners or set a 1–4× zoom in the inspector. The 16∶9 guide disappears during playback.
3. Set the time to move in, hold and return. Enable Wait for a click to stop at the close-up while speaking. Choose Keep close-up (保持特写) to draw in the magnified area or move into another shot. Overlapping camera moves start from the current view.
4. Captions stay at the bottom of the screen. Image sharpness depends on the original resolution. The zoom buttons below the canvas only change your editing view.

### Control the pace

Delay (画前延迟) sets when an element starts drawing. Duration (绘制时长) sets how long drawing takes. An element set to follow the previous one waits for its timed hold and exit animation. A concurrent element uses the previous element's start time as its reference.

- **Timed hold (画后停顿).** Add 0–600 seconds after any element, including the last one. Both HTML and video keep the hold.
- **Wait for a click (等待点击继续).** Pause the whole scene at the end of the timed hold. In the player, click or press Space, Right Arrow or Page Down to continue. Left Arrow and Page Up return to the previous stop. Video and external frame capture skip manual waits.
- **Rehearse (排练).** With manual stops in place, start the rehearsal and speak at each pause. The timer runs while the board is stopped. Click the board or press Space or Right Arrow to continue. You can also skip ahead to a stop. Review the times and click Apply times (应用时间) to convert waits into fixed holds of up to 600 seconds each. This freezes all drawing, including concurrent strokes, and adjusts captions. Undo or restore manual waits at any time. Rehearsal measures time only and does not record audio.
- **Exit (画后退场).** Leave an item visible, fade it out, wipe it away or slide it off the board. Choose a direction for wipes and slides. Exits take 0.1–10 seconds and start after any manual stop. The editing view shows all visible items. Preview or seek to see the actual exit.
- **Presentation.** The player opens on a blank canvas at zero seconds. Press Space to play or pause, F to toggle fullscreen and Esc to leave the embedded player. Preview speed in the editor has no effect on exported timing.

### Align captions and narration

- **Captions (字幕).** Type individual cues or import a UTF-8 SRT file. Choose outlined dark text or white text on a dark background. Click a cue to seek and double-click to edit. The file limit is 1 MiB and 500 chronological, non-overlapping cues. Each cue can contain up to two lines and 120 characters. Export captions separately as SRT or keep them burned into the video.
- **Narration (旁白).** Drag in one local recording or use the narration panel. The browser must be able to decode the file. Supported inputs include MP3, WAV, M4A, OGG and WebM up to five minutes and 12 MiB. Preview the recording, set its volume and start time, click the waveform to seek, or double-click to adjust. Manual waits pause the audio during a presentation. A timed video plays the recording at its original speed. Rehearse before aligning the voice track, since changing the wait times leaves the recording intact.
- **End of the scene.** If captions or narration run longer than the animation, the final frame stays visible until they finish. Check the captions and the original audio before sharing. Both travel with your project and presentation.

## Save and export

| Goal | Action |
| --- | --- |
| Continue editing | Save (保存) downloads the full JSON project, including hidden items. Use Open (打开) or drop the file to reload it. You can also recover the visible contents of a standalone player HTML. |
| Present on another computer | Export HTML (导出 HTML) creates a standalone offline player with visible layers, the stroke data in use and any narration. |
| Make a video | Open the dropdown next to Export HTML and select MP4. Browsers with WebCodecs H.264 encoding can export 720p video at 30 fps locally. Narrated projects also require AAC encoding. Cancel at any time. |
| Render with HyperFrames | Choose HyperFrames project (HyperFrames 工程包) in the same menu. Unzip it and keep the narration file beside the HTML entry point. |
| Save one frame | Seek to a time and choose Current frame PNG (当前帧 PNG). The image excludes selection handles and editor controls. |

The editor supports undo, redo and local draft recovery. When browser storage is available, it writes to one IndexedDB recovery slot. Reopen the editor from the same origin and click Recover draft (恢复草稿). Clearing browser data, switching browsers or moving an offline file can affect access. Keep a JSON copy for long-term storage.

Each scene is **1280 × 720** with up to 40 elements. PNG, JPEG and WebP images are limited to 8 MiB and 24 megapixels each. The project limit is 32 MiB of compact UTF-8 JSON. The reader also accepts legacy indented projects. Ordinary text and fallback glyphs depend on local fonts.

### Render with HyperFrames

Unzip the exported project and enter the directory containing `index.html`. Use the ZIP for narrated scenes so the renderer can find the separate audio file. For silent scenes you can also put a standalone presentation in an empty directory and rename it to `index.html`. With Node.js installed, run this command in that directory. It uses standard screenshot capture for Chrome compatibility.

```sh
npx --yes hyperframes@0.8.65 render . -o drawing-board.mp4 --fps 30 --experimental-fast-capture=false
```

[HyperFrames](https://github.com/heygen-com/hyperframes) is optional. The exported HTML reports readiness through `window.__hf.buildReady` and accepts `hf-seek` events. External tools can also wait for `window.drawingBoard.ready`, call `renderAt(seconds)`, and read `canvas`. The API provides the total duration in seconds as `duration` and a scene copy through `getProject()`.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Play, pause or resume | Space |
| Present / return to editing | Shift + Enter / Esc |
| Select, image, text | V, I, T |
| Library, speech bubble, captions | L, B, C |
| Pen, arrow, circle | P, A, O |
| Block arrow, box, highlighter | Shift + A, R, H |
| Zoom into a region | Z |
| Group for movement | ⌘ / Ctrl + G |
| Nudge position | Arrow keys, plus Shift for 10-pixel steps |
| Save, duplicate, undo, redo | ⌘ / Ctrl + S, D, Z, Shift + Z |
| Show keyboard shortcuts | ? |

## Source and license

`app.mjs` manages editing and file operations. `stage.mjs` handles canvas gestures, `regions.mjs` splits screenshots and `timeline.mjs` handles timeline interaction. `core.mjs`, `trace.mjs` and `renderer.mjs` implement timing, camera moves, image contours and canvas drawing. `pen-font.mjs` contains original paths for English letters, digits and symbols. `captions.mjs`, `rehearsal.mjs` and `narration.mjs` manage captions, rehearsed stops and voice tracks. `export.mjs`, `video.mjs` and `package.mjs` produce HTML, MP4 and ZIP files.

Copyright 2026 GenLix. Application code is distributed under the [Apache License 2.0](LICENSE).

- The unmodified hand photo comes from [Inkplainer-OS](https://github.com/NadirWeb-App/Inkplainer-OS/blob/760af54d3c7e0cf3a846fdf3c7bbe278c9f6df3e/images/hand2-720p.png), Copyright 2026 Nadir. HTML exports retain its [attribution and license](assets/LICENSE-hand.txt).
- The [handwriting data](assets/strokes.json) was created on 2026-12-30 by extracting and combining stroke medians from [Hanzi Writer Data 2.0.1](https://github.com/chanind/hanzi-writer-data) and omitting outlines. It originates from [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) and is distributed separately under the [Arphic Public License](assets/ARPHICPL.TXT). HTML exports that use these paths include the relevant subset, modification notice and license.
- The sunflower, coffee stand, library illustrations and the hand that slides images onto the board were generated for this project with OpenAI's image generation tool.
