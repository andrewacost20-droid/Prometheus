# Wall Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A private claude.ai web page where the owner sets up any wall (flat or stairs), arranges frames/art/furniture at real size with snapping and group tools, sees it on their own photo, asks Claude or searches stores for prints, and gets a shopping list and nail map.

**Architecture:** Plain HTML/CSS/ES modules, no build step, published as a multi-file artifact. Pure logic (units, perspective math, stairs, snapping, arranging, nails, shopping, listing sizes, Claude ops) lives in small modules tested with `node --test`. UI modules render the flat wall as one SVG in inches (y up, flipped by a group transform) and reuse that SVG in the room view through a CSS `matrix3d` from a 4-point homography. Data lives in the `db` capability (one doc per wall, one per photo), images in `assets`; when either is missing the page falls back to localStorage/in-memory and says so.

**Tech Stack:** Vanilla JS (ES2022 modules), SVG, Node 22 `node:test`, Playwright (pre-installed) for one end-to-end scenario, claude.ai artifact capabilities `db`, `assets`, `sample` (images + webSearch), `mcp` (Shopping by Supraise: `search_catalog`, `get_product`).

**Spec:** `wall-planner/docs/superpowers/specs/2026-12-17-wall-planner-design.md`

## Global Constraints

- All lengths stored in inches (decimals); wall origin is the bottom-left at the lower floor, y up.
- Editor shows tenths (`16.5"`, `43"`); nail map shows nearest ⅛" with unicode fractions (`34⅜"`).
- Hanging defaults: eye level 57" (editable 57–60); above furniture 6–10"; gallery gap 2–3"; hanger: 1 under 24" wide, 2 at ≥24", drop 1".
- Print sharpness: ≥150 ppi good, 100–150 soft, <100 poor.
- Frame sizes: 4×6, 5×7, 8×10, 11×14, 12×16, 16×20, 18×24, 20×24, 24×36, 30×40, custom; colors black/white/wood/metal; default border 1".
- Furniture presets (w×h): sofa 84×34, loveseat 64×34, armchair 32×34, console table 48×30, sideboard 60×32, bench 48×18, floor lamp 14×62, tall plant 24×60, small plant 12×24, headboard 60×50.
- Stair wall without ceiling: drawn 96" above the step line, labelled "ceiling not measured".
- No alert/confirm/prompt, no page-started downloads, no remote images, no fetch to other hosts; values from Claude/connectors/db set with textContent; only `https://` links.
- Works at 360px wide with touch (44px targets, 16px inputs) and on desktop (shift-click, arrow-key nudge, Delete, Ctrl/Cmd-Z).
- Never write starter data before a db read has answered; every edit autosaves (debounced 600 ms per wall).
- Lives only in `wall-planner/`; no `.ts` files (the workout app's tsconfig would pick them up).

## Review Focus

1. Fraction rounding at boundaries (15.9999 → `16"`, never `15⅞⅛`), and 0 / negative inputs rejected by `parseInches`. → Task 1 tests.
2. A wall shrunk after pieces were placed: pieces outside the wall are flagged in the nail map, never silently clipped or moved. → Task 6 test.
3. Claude returns malformed or out-of-range ops (unknown id, 0 or 500" sizes, NaN): skipped with a count, nothing else breaks, one undo step. → Task 7 tests.
4. A big iPhone photo (12 MP) or a pasted non-image: downscaled without hanging the page; a clear message for undecodable files. → Task 11 e2e check.
5. db unavailable (signed out / outside viewer): page still works on this device with a visible "saved on this device only" note. → Task 8 e2e check.

---

### Task 1: Scaffold and units

**Files:** Create `wall-planner/package.json` (`{"type":"module","scripts":{"test":"node --test tests/"}}`), `wall-planner/js/units.js`, `wall-planner/tests/units.test.js`

**Interfaces — Produces:** `parseInches(text: string): number|null`, `fmtIn(x: number): string`, `fmtFrac(x: number): string`, `round8(x: number): number`

- [ ] Tests: `parseInches("34")===34`, `("34.5")===34.5`, `("34 3/8")===34.375`, `('34 3/8"')===34.375`, `("3/8")===0.375`, `("2' 10")===34`, `("2ft 10in")===34`, `("")===null`, `("abc")===null`, `("-3")===null`, `("0")===null`; `fmtIn(16.5)==='16.5"'`, `fmtIn(43)==='43"'`, `fmtIn(43.04)==='43"'`; `fmtFrac(34.375)==='34⅜"'`, `fmtFrac(61.25)==='61¼"'`, `fmtFrac(15.9999)==='16"'`, `fmtFrac(0.5)==='½"'`, `fmtFrac(8.06)==='8"'`.
- [ ] Run `cd wall-planner && npm test` → fails; implement; passes; commit.

### Task 2: Perspective math

**Files:** Create `wall-planner/js/geometry.js`, `tests/geometry.test.js`

**Produces:** `homography(src: {x,y}[4], dst: {x,y}[4]): number[9]` (row-major, h33=1), `applyH(H, p): {x,y}`, `invertH(H): number[9]`, `cssMatrix3d(H): string`

- [ ] Tests: square→itself is identity (applyH within 1e-9); a known quad mapping sends all 4 src corners to dst within 1e-6 and the center to the projective center; `applyH(invertH(H), applyH(H,p))≈p`; `cssMatrix3d` of identity is `matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)`.
- [ ] Implement by solving the 8×8 linear system (Gaussian elimination with partial pivoting). `cssMatrix3d` maps H to column-major `[h0,h3,0,h6, h1,h4,0,h7, 0,0,1,0, h2,h5,0,h8]`. Commit.

### Task 3: Stair geometry

**Files:** Create `wall-planner/js/stairs.js`, `tests/stairs.test.js`

**Consumes:** wall `{kind:'stairs', stairs:{dir:'right'|'left', lowerLen, upperLen, steps, rise, run, landings:[{afterStep,length}], ceilBottom:number|null, ceilTop:number|null}}`
**Produces:** `stairGeom(stairs): {width, topLevel, nosings:{x,y}[], lineY(x), topY(x), height, outline:{x,y}[], stepBelow(x):{step, nosingX, surfaceY}, ceilingMeasured:boolean}`

Nosing k (1..N) at height k·rise; x₁ = lowerLen; xₖ₊₁ = xₖ + (landing after k ? its length : run). width = x_N + upperLen; topLevel = N·rise. `lineY`: 0 left of x₁−run, linear through nosings, flat across a landing (extra vertex at (xₖ₊₁−run, k·rise)), topLevel after x_N. `topY`: lower floor part flat at ceilBottom, upper part flat at topLevel+ceilTop, linear between x₁ and x_N; unmeasured ceiling → lineY(x)+96. `dir:'left'` mirrors x (x′ = width − x) in every returned function and point. `stepBelow(x)`: highest k whose nosing is at or downhill of x (k=0 = lower floor, surfaceY 0, nosingX = x₁).

- [ ] Tests (rise 7.5, run 10, steps 14, lowerLen 36, upperLen 24, no landings): width = 36+13·10+24 = 190; topLevel 105; lineY(36)=7.5; lineY(41)=11.25; lineY(10)=0; lineY(185)=105; stepBelow(48)= {step:2, nosingX:46, surfaceY:15}; stepBelow(20).step=0. Landing `{afterStep:7,length:36}`: nosing 8 at x=36+60+36=132; lineY(110)=52.5 (flat). `dir:'left'`: lineY(190−41)=11.25. Ceiling null → topY(x)=lineY(x)+96, ceilingMeasured false.
- [ ] Implement; pass; commit.

### Task 4: Model, print check, listing sizes

**Files:** Create `wall-planner/js/model.js`, `js/print.js`, `js/listing.js`, `tests/model.test.js`

**Produces (model.js):** `FRAME_SIZES`, `FRAME_COLORS`, `FURNITURE`, `uid(): string`, `newWall({kind,name,room}): Wall`, `newPiece(p): Piece`, `newFurniture(type): Furniture`, `outerSize(frame, landscape): {w,h}`, `openingSize(frame, landscape): {w,h}`, `wallSize(wall): {width,height}`, `lineY(wall,x): number` (0 for flat), `defaultHanger(w): {count,drop,spacing}`, `rectOf(item): {x0,y0,x1,y1}`

Wall: `{id,name,room,kind,width,height,stairs|null,features:[{id,type,x,y,w,h}],pieces:[],furniture:[],photo:null|{photoId,pts:[{px,py,x,y}×4],method},eyeLevel:57,updatedAt}`. Piece: `{id,kind:'frame'|'art'|'print'|'object',shape:'rect'|'rounded'|'oval',cx,cy,w,h,landscape,frame:null|{size:[w,h],color,border,mat:null|[w,h]},image:null|{photoId,ox,oy,zoom},label,link,store,price,sizeFromListing,hanger,z}`. Furniture: `{id,type,label,x,w,h,inPhoto}` (bottom on lineY).

**Produces (print.js):** `printPpi({pxW,pxH},{w,h},zoom=1): number` = min(pxW/w, pxH/h)/zoom; `ppiRating(ppi): 'good'|'soft'|'poor'`
**Produces (listing.js):** `parseListingSize(title: string, specs?: string[]): {w,h}|null` — specs first; accepts `24" x 36"`, `24 × 36`, `24x36`, `24 X 36 in`, `24 by 36 inches`, `60x90cm` (→ inches, 2 decimals); rejects sides <2 or >120.

- [ ] Tests: `outerSize({size:[16,20],border:1},false)` → 18×22, landscape → 22×18; mat `[11,14]` opening 11×14; `defaultHanger(30).count===2`, `(20).count===1`; `printPpi({pxW:4032,pxH:3024},{w:16,h:12})===252`; `ppiRating(120)==='soft'`; listing cases above, including `'size: 24" x 36"'` in specs beating a title "Set of 3 8x10".
- [ ] Implement; pass; commit.

### Task 5: Snapping and arranging

**Files:** Create `wall-planner/js/snap.js`, `js/arrange.js`, `tests/snap.test.js`

**Produces:** `snapMove(r: Rect, others: Rect[], ctx: {xs:number[], eyeY:(cx)=>number|null, tol:number}): {dx,dy,guides:Guide[]}`; Guide `{axis:'x'|'y', at:number, kind:'edge'|'center'|'eye'|'gap', label?:string, from?:number, to?:number}`. `align(rects, mode:'left'|'hcenter'|'right'|'top'|'vmiddle'|'bottom'): Rect[]`, `distribute(rects, axis): Rect[]`, `setGap(rects, axis, gap): Rect[]` (keeps the group center), `followStairs(rects, lineY, eye): Rect[]`.

Snap candidates per axis: other rects' edges and centers, `ctx.xs` (wall center, furniture centers), eye line (center y = eyeY(cx)), and equal gaps: for row neighbors (vertical overlap) the gaps already used between `others` in that row; snap the moving rect so its gap to the nearest neighbor equals one of them. Closest candidate within `tol` wins per axis; result is exact.

- [ ] Tests: rect 0.3 off another's left edge with tol 0.5 snaps exactly (dx=−0.3) and yields an `edge` guide; nothing within tol → dx=0; two frames 2.5" apart and a third dragged to 2.7" from the second snaps to 2.5 with guide label `2.5"`; eye: center 57.2 with eyeY→57 snaps dy=−0.2; `align(...,'top')` equalizes y1 to the max; `distribute` of 3 rects yields equal gaps; `setGap(...,3)` gives gaps of exactly 3 and the same group center; `followStairs` puts each center at lineY(cx)+57.
- [ ] Implement; pass; commit.

### Task 6: Nail map and shopping list

**Files:** Create `wall-planner/js/nails.js`, `js/shopping.js`, `tests/nails.test.js`

**Consumes:** model.js, stairs.js, units.js `fmtFrac`
**Produces:** `nailPoints(piece): {x,y}[]`; `nailMap(wall, ref:'left'|'right'): {items:[{n,pieceId,label,x,y,text}], warnings:string[]}`; `shoppingList(walls, photosById): {frames:[{key,size,color,mat,count}], prints:[{photo,size,wall}], art:[{label,size,link,price,store,fromListing}], hooks:number}`; `shoppingText(list): string`

Flat text: `Nail 3: 34⅜" from the left corner, 61¼" up from the floor.` Stairs: `Nail 4: stand on step 7. From the front edge of step 7, go 8½" to the right and 58" up.`; step 0: `Nail 1: on the lower floor, 12" to the left of the first step's front edge, 60" up from the floor.` Numbering left→right by x, then top→bottom.

- [ ] Tests: piece cx 40 cy 60 w 16 h 20 drop 1 (one hook) → nail (40, 69); w 30 two hooks spacing 15 → x 32.5/47.5; flat wall text exact as above for a nail at (34.375, 61.25); stairs (Task 3 wall): nosing 7 is at x=96, surface 52.5; a nail at (104.5, 110.5) → "stand on step 7 … go 8½" to the right and 58" up"; piece outside wall width → warning `"… is partly off the wall"`; ceiling null → warning mentions "ceiling"; shopping groups two black 16×20 frames into count 2 and counts hooks.
- [ ] Implement; pass; commit.

### Task 7: Claude operations

**Files:** Create `wall-planner/js/ops.js`, `tests/ops.test.js`

**Produces:** `wallContext(wall, photos): object` (compact JSON for prompts: size, kind, stairs summary, eye level, features, furniture, pieces with id/label/size/center, photo ids with orientation); `applyOps(wall, ops, photosById): {wall, applied:number, skipped:number}` (returns a new wall; never mutates input). Ops: `{op:'add', kind, label, w, h, cx, cy, frame?, photoId?, link?, store?, price?}`, `{op:'move', id, cx, cy}`, `{op:'resize', id, w, h}`, `{op:'remove', id}`. Valid sizes 2–120", centers must be numbers; unknown ids or photoIds skip; `link` kept only if `https://`.

- [ ] Tests: add+move+remove applied=3; unknown id skipped=1; `w:0` and `w:500` skipped; `NaN` skipped; non-array input → applied 0; `http://` link dropped; input wall unchanged (deep-equal before/after).
- [ ] Implement; pass; commit.

### Task 8: Persistence and images

**Files:** Create `wall-planner/js/store.js`, `js/images.js`

**Produces (store.js):** `initStore(): Promise<{mode:'db'|'local', walls: Map, photos: Map}>`; `saveWall(wall)` (debounced 600 ms per id, stamps `updatedAt`), `deleteWall(id)`, `savePhoto(photo)`, `onRemote(fn)` (db `onSnapshot` on `walls`/`photos`, ignoring echoes of this tab's own writes by `updatedAt`+`by` session id); history: `pushUndo(wall)`, `undo(wallId): Wall|null`, `redo(wallId): Wall|null` (in memory, 100 deep).
**Produces (images.js):** `readImage(fileOrBlob): Promise<{blob, pxW, pxH}>` (decode via `createImageBitmap`, keep original px size, re-encode JPEG 0.86 with longest side ≤ 2400); `storeImage(blob): Promise<{assetId|null, url}>` (assets upload → `/_blob/`+id; else object URL, local only); `photoUrl(photo): string`.

db layout: `walls/{id}` (whole wall incl. pieces/furniture), `photos/{id}` `{id,assetId,name,pxW,pxH,kind,addedAt}`. 10 s load timer: on timeout show "still loading" and never seed. No db → localStorage key `wallplanner.v1` and a banner "Saving on this device only".

- [ ] Verified in Task 15's e2e (local mode). Commit.

### Task 9: Shell, walls list, wall setup

**Files:** Create `wall-planner/index.html`, `css/app.css`, `js/app.js`, `js/setup.js`, `js/ui.js` (tiny DOM helpers: `h(tag, attrs, ...children)`, `sheet(title, body)`, `toast(text)`)

Screens: walls list (grouped by room, add/rename/duplicate/delete with an in-page confirm), setup sheet (flat: width, height, features; stairs: dir, steps, rise, run, lowerLen, upperLen, landings, optional ceilings, inline "how to measure" figure), editor. Hash routes `#walls`, `#w-<id>`.

- [ ] Manual check in Playwright: create a flat 144×96 wall and a 14-step stair wall; both appear in the list and open the editor. Commit.

### Task 10: Flat editor

**Files:** Create `js/editor.js`, `js/bars.js`

**Consumes:** model, stairs, snap, arrange, store, units.
Render one `<svg>` viewBox in inches, content in `<g transform="matrix(1 0 0 -1 0 H)">`, text un-flipped. Layers: wall + stair fill + features, straightened photo (Task 12), guides (eye line / stair eye line), furniture stand-ins, pieces by z (frame border, mat, clipped image, label), selection handles, live label. Wall features (doors, windows, outlets) count as `others` for snapping. Pointer events: tap select, shift/“Select several” toggle, box select on empty-area drag in select-several mode, drag with snapping (`tol` = 10 px / scale; toggle off), corner resize (aspect lock default), two-finger pinch/pan + wheel zoom. Live label: flat `43" center · 23.5" from corner`; stairs `58" above the steps`; gaps to neighbors. Bars: none-selected (Add frame / photo / art / furniture / Paste / Library / Shop / Ask Claude), single (W, lock, H, flip, back, forward, duplicate, delete, nudge ½" / fine ⅛", Details), multi (6 aligns, 2 distributes, gap field, follow stairs on stair walls, duplicate, delete). Keyboard: arrows (shift = 1"), Delete, Ctrl/Cmd-Z / shift-Z. Undo step per completed gesture.

- [ ] Playwright check: drag a frame near another and read the snapped gap label; select 3, "distribute" → equal gaps in saved state. Commit.

### Task 11: Library, frames with photos, paste

**Files:** Create `js/library.js`, `js/details.js`

Library drawer: add photos (file input, multiple, `accept="image/*"`), thumbnails, drag/tap onto a selected frame or the wall (new 8×10 frame sized to orientation). Details sheet: kind, frame size/color/border/mat, landscape, shape, label, link (https only), hanger count/drop/spacing, crop pan/zoom by dragging inside the opening, ppi mark (`may look soft at 16×20`). Paste: document `paste` listener (images → new print or into the selected piece); "Paste picture" sheet with a contenteditable target ("Press and hold here, then tap Paste") plus "Choose from Photos" fallback.

- [ ] Playwright check: dispatch a paste with a PNG → a print appears with the image. Commit.

### Task 12: Photo alignment and room view

**Files:** Create `js/align.js`, `js/room.js`

Align sheet: photo with 4 draggable handles; methods: flat "corners" (0,0)(W,0)(W,H)(0,H); stairs "stair line + ceiling" (needs measured ceiling) or "painter's tape" (each point: step #, along, up → wall coords via `stairGeom`); flat "tape" (from left corner, up from floor). Store `wall.photo.pts`. Room view: photo as background, the editor's SVG placed in a box of W×H px-per-inch k and transformed with `cssMatrix3d(H·S)` where S maps local px→wall inches; pieces get a soft shadow; furniture with `inPhoto` hidden; pointer → inverse homography → reuse editor drag code. Flat view shows the straightened photo at 35% opacity (toggle). Photo shared by several walls: room view draws every wall whose `photo.photoId` matches.

- [ ] Playwright check: synthetic photo with a known quad; a piece at wall center lands at the quad's projective center (±2 px). Commit.

### Task 13: Shopping list and nail map sheets

**Files:** Create `js/lists.js`

Shopping sheet (all walls / this wall) from `shoppingList`, Copy button (`navigator.clipboard.writeText` on click, catch → select text). Nail map sheet: wall drawing with numbered dots, `nailMap` list, left/right reference toggle, warnings on top.

- [ ] Playwright check: the Task 6 flat example text appears verbatim. Commit.

### Task 14: Ask Claude and Shop

**Files:** Create `js/claude.js`, `js/shop.js`

Ask Claude bar (hidden when `use("sample")` is null or rejects `not_granted`): free-text → `sample.json` with `wallContext` + rules + op schema → `applyOps` (one undo step) + one-line reason. Buttons: Ideas (3 options `{name, why, ops}` → mini SVG previews → tap applies), Which photos go together (thumbnails as `images`, up to `limits().images.maxCount`; returns ops with photoIds), Find prints (`webSearch:true`, only if `limits().webSearch`; prompt carries only style/size words; returns `{results:[{title,shop,w,h,price,url}]}`). Shop panel (`use("mcp")`): `callTool("Shopping by Supraise","search_catalog",{query,limit:12})` → cards (title, seller, price, size via `parseListingSize(title)`; if null, "Check size" calls `get_product` and parses `specs`). "Put on wall" adds a `print` piece with `sizeFromListing:true`, link = product_url. Error copy per code: `server_not_connected`/`needs_reauth` → "Connect Shopping by Supraise in claude.ai Settings → Connectors"; `not_in_manifest` → "not allowed for this page"; `server_unavailable` → one retry on a new click.

- [ ] Manual check after publish (capabilities only exist on claude.ai). Commit.

### Task 15: End-to-end, publish, declare

**Files:** Create `tests/e2e.mjs` (Playwright, local static server, no `window.claude`)

- [ ] Script: phone viewport 390×844; create flat wall 144×96; add 3 frames; drag with snap; select all → distribute + gap 3; open nail map; reload → state persisted (local mode banner visible); paste PNG; screenshot `wall-planner/tests/out/*.png` (gitignored).
- [ ] `npm test` all green; run e2e; fix.
- [ ] Publish with `publish_files` (index.html, css, js), then `declare_capabilities` `{db:{}, assets:{}, sample:{images:true, webSearch:true}, mcp:{servers:[{server:"Shopping by Supraise", tools:["search_catalog","get_product"]}]}, ui:{claims:"all"}}`; `db_list` walls once to confirm the page wrote. Commit and push.
