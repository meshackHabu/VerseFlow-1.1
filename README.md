# VerseFlow

Church presentation software that keeps the **EasyWorship workflow** (schedule, preview, live, resource library) and adds the
**EasyVerse idea**: it listens to the sermon and the singing and puts the right verse or lyric slide on the screen.
Runs on **Windows** and **Ubuntu Linux**. Speech recognition runs on your own computer; no subscription, no cloud needed.

> VerseFlow is an independent program. It is not made by, or affiliated with, Softouch (EasyWorship) or EasyVerse.
> "VerseFlow" is a working name; change `productName` in `package.json` to rename it.

## What you get

| From EasyWorship (kept, same layout and habits) | Added from EasyVerse (not in EasyWorship) | Your requested changes |
|---|---|---|
| Schedule / Preview / Live panels and a resource browser underneath | Listens to the sermon; shows a spoken reference such as "John chapter three verse sixteen" | Songs and scripture slides **advance by voice** while they are sung or read |
| Song library with search, lyric editor, CCLI field | Recognises a verse that is **quoted without a reference** | **18 transition effects** (zoom, blur dissolve, iris, split, flip, cube, swirl, word cascade...) and slow zoom/pan on pictures |
| Scripture lookup in several Bibles, keyword search | Voice commands: "next", "black", "reference only", "KJV", "go to Romans 8 28" | Long announcements are **automatically shortened to 2 lines** (full text kept) |
| Pictures and videos as backgrounds and as slides | Detects a song from the first lines sung and jumps to the right slide | **Full verse / Reference only** is now a button on the Live panel (and F8) |
| Logo / Black / Clear, output to a second screen | Phone remote (scan a QR code) | Scripture breaks happen only after a **comma, full stop, colon or semicolon** |
| Countdown timers | OBS / vMix overlay as a browser source (no NDI SDK needed) | |

## New in 1.1

* **Double-click sends it live**, wherever you are: a song, a scripture verse, an announcement, a picture, a schedule item or a preview slide.
  A single click only selects. (*Settings > Profile & output* can make a double-click also add the item to the schedule.) **Go Live** button in the Preview panel.
* **Several verses = several slides.** `John 3:16-18` gives three slides, one per verse, each with its own reference and a small verse number
  (as in EasyWorship). A verse that is too long is still split only after `, . : ;`. *Settings > Scripture* has **Break on new verse**, **Show verse numbers** and **Show reference**.
* **Adjustable panes.** Drag the dividers between Schedule | Preview | Live, above the resource panel, and between a list and its side panel
  (or focus a divider and use the arrow keys; double-click resets). Sizes are remembered. The Preview panel has **Ledger view** and large / medium / small icons.
* **Song editor with a heading for every slide** (Verse 1, Chorus, Bridge...) in EasyWorship colours. Headings are only for the operator and are **never shown live**.
  An empty slide headed `Chorus [x2]` repeats the earlier chorus. *Edit as text* lets you paste a whole song.
* **Announcements are now sets of titled slides**, one per announcement; each title is a heading on screen (optional). Long text is still shortened automatically per slide.
* **Right-click menus** on songs, scripture verses, pictures, announcements, schedule items, preview slides and the Live panel, with *More Settings...* in each
  (Go Live, Add to Schedule, Edit, Delete, Update Items in Schedule, Sort by, Refresh, Copy to Theme, Set As Logo Background...).
* **Light and dark window themes** (*Light / Dark* button, or *Settings > Profile & output*, including "same as the computer").
* Separate transition choices for slide, black, clear and logo, as in EasyWorship.

## Install

**Windows 10/11:** build the installer with GitHub Actions (see *Building*) or run `npm run dist:win` on a Windows PC, then run
`VerseFlow Setup 1.1.0.exe`.

**Ubuntu 22.04 / 24.04:** `sudo apt install ./verseflow_1.1.0_amd64.deb`  (or run the `.AppImage` after `chmod +x`).
Start it from the Applications menu or with `verseflow`.

## Bring your EasyWorship profile across

1. **Copy** your EasyWorship profile folder to a USB drive or to the new PC (the folder that contains `Databases`; for
   EasyWorship 6 it is usually under `C:\Users\Public\Documents\Softouch\Easyworship\Default\Profile`). Never point VerseFlow
   at the only copy: it only reads, but a backup is good practice anyway.
2. Open VerseFlow, **Settings > Profile & output**, press **Browse...**, choose the copied folder. A scan report appears.
3. Tick *Songs* and *Pictures & videos* and press **Import**. Your songs are converted to editable lyrics with their
   *Verse / Chorus* labels. Re-importing is safe: songs you edited in VerseFlow are kept.

What is imported: **songs** (title, author, copyright, CCLI, lyrics) from `Songs.db` and `SongWords.db`, and **pictures and videos**
found inside the profile or linked from its databases (links to `C:\...` are re-located by file name when you move to Ubuntu).

What cannot be imported, and why:
* **Bibles bought for EasyWorship (`.ewb`)**: stored in EasyWorship's encoded, licensed format. VerseFlow ships with the
  public-domain **KJV, ASV and BBE**, and imports any Bible in JSON, CSV/TSV, Zefania XML or OSIS XML
  (*Settings > Scripture > Import a Bible*). Bibles you own in those formats (for example from your Bible publisher) work the same way.
* **EasyWorship schedules, themes and presentations**: not read. Rebuild schedules by dragging items in; the Themes tab sets fonts and backgrounds.
* **EasyWorship 2009 profiles**: open them once in EasyWorship 6 (it converts them), then copy that profile.

## Daily use

| Key | Action |
|---|---|
| Space, Right, PageDown / Left, PageUp | Next / previous slide (in the Preview list the arrow keys move the selection; Enter sends it live) |
| F2 / F3 / F4 | Logo / Black / Clear |
| **F8** | **Full verse <-> Reference only** (also the button under the Live monitor and above the Scripture list) |
| F9 | Voice listening on / off |

* Double-click a song, scripture, announcement, picture or schedule item (or a slide in Preview) to send it live. Right-click for Add to Schedule and more.
* Scripture box: type `Jn 3:16-18`, `1 cor 13`, or words to search. Shift-click verses to extend a selection.
* Scripture slides shrink the text to fit, down to the smallest size set in *Settings > Themes*. If it still does not fit, the passage is
  split into several slides, **only after `,` `.` `:` `;` or at the end of a verse**. If a clause is so long that no mark exists inside it,
  the slide shows a small `...` warning in its caption because the break had to be between words. Add `?!` to *Break long passages after*
  if you want question and exclamation marks to count too.
* **Announcements**: paste the full text. If it needs more than the set number of lines (default 2) at the announcement font size, a
  summary is written automatically (what / when / where are kept). Edit it, or untick *Show the summary* to show the full text.
  Optional: turn on *Use Claude for better summaries* and enter an API key (needs internet; the built-in summariser works offline).

### Voice

Press **Voice** (F9). The first time, the speech model downloads once (about 75 MB for the recommended *Base* model); afterwards it works offline.

* **While a song or passage is live** the next slide appears when most of the last line has been heard. It tolerates misheard words
  and ignores unrelated talk. Moving a slide yourself always wins.
* **Spoken references and quoted verses** go to Preview with a green bar: *Go live* or *Dismiss*. In *Settings > Voice* you can let them go live
  automatically. Chapter-only references ("Psalm 23") preview the first verses and always ask.
* Commands (whole short sentences only, so "next" inside a sermon is ignored; set a **wake word** to be stricter): *next, previous, black,
  clear, logo, reference only, full verse, KJV (or any loaded Bible), go to Romans 8 28*.
* Best results: a close microphone on the preacher or lead singer (a feed from the sound desk is ideal), not a room microphone beside the band.
  Choose the microphone under *Settings > Voice*. Quoted-verse matching works best when the preacher reads the same version that is loaded.

### Phone remote and OBS

*Settings > Phone & OBS* shows a QR code. Scan it on a phone on the same Wi-Fi to move slides, show a scripture, or jump to a schedule item.
For live streaming, add a **Browser Source** (1920x1080) in OBS or vMix with the overlay address shown there (add `&lower=1` for a lower-third caption,
`&bg=1` to include the background). The access token in the address keeps strangers on the network out. NDI is not included because it needs the proprietary NDI SDK.

## What has and has not been tested

Tested automatically (25 unit tests, `npm test`, plus 57 end-to-end checks that drive the real app headlessly, `npm run smoke`; set `SMOKE_STEPS=scripts/smoke-steps2.js` or `smoke-steps3.js` for the projector/remote/overlay and the editing/menus/panes/theme sets): scripture/lyric slide splitting, reference and command parsing, lyric following with simulated
mishearings, verse and song matching, summaries, importing a synthetic EasyWorship 6 profile, the whole control window, the projector window, picture/countdown slides,
all 18 transitions, the phone remote, the overlay, packaging, and installing/launching the Ubuntu `.deb`.

**Not yet tested, so please check on your own equipment before a service:** a *real* EasyWorship profile (the importer follows the documented EasyWorship 6 SQLite layout
but I had no real profile; if a scan looks wrong, send the "Database layout (for support)" lines from the scan report), the Windows installer, a real microphone with the
speech model (the speech process starts and reports correctly, but the model could not be downloaded in the build environment), and a real projector.
Treat voice auto-advance as an assistant, not a replacement for the operator: keep *Go live automatically* off until you trust it, and keep a hand on Space.

## Building

Needs Node.js 20+ (22 recommended).

```
npm install
npm test            # unit tests
npm start           # run from source
npm run dist:win    # Windows installer (run on Windows)  -> dist/
npm run dist:linux  # .deb and .AppImage (run on Ubuntu)  -> dist/
```
`.github/workflows/build.yml` builds both installers on GitHub (Actions > Build installers > Run workflow).
Add Bibles by dropping `ID.json` files (`{id,name,chapters:[book][chapter][verse]}`) into `data/bibles`.

## Troubleshooting

* *"Speech engine failed to start ... fetch failed"*: first run needs internet once to download the model.
* *No sound level bar moving*: choose the microphone in *Settings > Voice*; on Linux check the input in the system sound settings.
* *Output on the wrong screen*: use the **Output** list at the top right; *Window* gives a movable test window.
* *Pictures missing after moving to Ubuntu*: copy the profile's media folders too; links are matched by file name.

## Licences

VerseFlow: MIT. KJV, ASV and BBE texts are public domain. Speech models (OpenAI Whisper, converted by Xenova) are MIT licensed. Electron, onnxruntime and
transformers.js keep their own open-source licences.
