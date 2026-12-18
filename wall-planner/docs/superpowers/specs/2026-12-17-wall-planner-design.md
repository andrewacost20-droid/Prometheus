# Wall Planner: design

Date: 2026-12-17
Status: approved by owner 2026-12-18

## Why

The owner just moved into a house with bare walls: the downstairs living room
and a long staircase wall that runs from the bottom floor to the top floor.
They want to decide what to hang, how big, and exactly where, **before**
buying frames or putting holes in the wall. The idea came from a video
in which Claude built someone a to-scale planner of their room: they dragged
frames around on a picture of their real wall, resized them in inches, saw live
measurements ("43" center · 23.5" from corner"), lined groups up with one
tap, and then bought the art.

Success looks like this: the owner sets up a wall (including the staircase)
without help, tries a few arrangements, gets ideas from Claude, and walks away
with a shopping list and a nail map precise enough to hang everything right
the first time.

## What it is

A private web page (a Claude artifact on claude.ai) that works on an iPhone,
an iPad or a laptop. You set up each wall from its measurements and a photo.
You arrange frames, art, and stand-ins for furniture and plants on a flat,
to-scale view of the wall. Then you flip to "see it in my room" to view the
same arrangement drawn onto your actual photo. An "Ask Claude" box suggests
layouts and art, and the page produces a shopping list and a nail map.

## Goals

1. Works for **any wall**: an ordinary flat wall and a staircase wall,
   in any room, set up by the owner without Claude's help.
2. **Real sizes everywhere.** Every piece, gap and distance is in inches and
   matches the wall as measured.
3. **Direct manipulation like the video.** Drag, resize, flip
   portrait/landscape, duplicate, delete and layer pieces, with live
   measurements shown while you move them.
4. **Snapping.** Pieces snap to equal gaps, to aligned edges and centers,
   to the wall's center, to the center of furniture below, and to guide lines
   (eye level, and the stair slope on stairs).
5. **Groups.** Select several pieces, move them as one, align them (left,
   center, right, top, middle, bottom), distribute them evenly, or type a gap
   ("3 in") and re-space them all.
6. **Your own photos and art to buy, mixed.** Upload photos from the camera
   roll, add art you already own, and add prints suggested by Claude.
7. **See it in my room.** The arrangement is drawn onto the real photo of
   the wall at the right angle, so it looks like his screenshots.
8. **Ask Claude** for design ideas: layouts for a wall, which photos go
   together, prints to buy, or any change described in words.
9. **Shopping list and nail map** at the end, precise enough to hang from.
10. Saved automatically, and the same plan opens on any device.

## Non-goals (for now)

- **A full 3D room you can walk through.** The owner wants this
  eventually; it's deferred, not dropped (see "Later").
- **A lighting preview.** The owner said it isn't needed.
- **Buying inside the page.** Art suggestions link out to the store.
- **Live camera / AR.** The page can't use the camera live; photos come in
  through the normal photo picker.
- **Measuring the wall from the photo automatically.** The owner types the
  measurements; the photo is for looks and for lining up.
- **Free rotation of pieces.** Pieces are portrait or landscape only.
- **Live co-editing** (two people dragging on the same wall at once).

## Anti-goals (fails even if it "works")

- **A wrong nail position.** Holes in drywall are the cost of a mistake.
  The nail map must follow exactly from the entered numbers. It must never
  present a guessed number as a measured one; anything not measured is
  labelled as such.
- **Lost work.** Every change saves without a Save button.
- **Fiddly on a phone.** The owner is on an iPhone. If precise placement
  needs a mouse, the page has failed.
- **Private photos leaking.** Family photos stay inside the page. They are
  never sent in web-search prompts and never visible to anyone the owner
  hasn't shared the page with.
- **A cluttered editor.** The wall is the picture; controls stay out of
  its way.

## Who uses it, and where

- The owner, mostly on an iPhone, sometimes on an iPad or laptop.
- Possibly someone they live with. *(My call:)* there is one shared plan.
  Anyone the owner shares the page with sees and edits the same walls; the
  last change wins.

## The experience

### 1. Walls

A list of walls grouped by room ("Living room: couch wall", "Stairs").
You can add, rename, duplicate and delete walls. Each wall card shows a
thumbnail of its current arrangement.

### 2. Setting up a wall

**Choose a kind:** a flat wall or a stair wall.

**Flat wall.** Enter its width and its height (floor to ceiling). Optionally,
add things already on the wall as rectangles at measured positions: doors,
windows, outlets, switches, thermostats, a mounted TV. These are drawn on the
flat view and pieces snap away from them.

**Stair wall.** Ask only for things a normal tape measure can reach:

- The number of steps, counted as the steps you step up onto, including the
  last one onto the upper floor.
- One step's height (rise) and depth (run). Every step in a run is built the
  same, so this gives the whole stair line.
- Whether the stairs go up to the left or to the right.
- The wall's length, measured in pieces a tape can reach: on the lower floor,
  from the wall's end to the first step; on the upper floor, from the top
  step to the wall's other end. The stairs in between are worked out from
  the steps: the flight's horizontal length is (number of steps − 1) × step
  depth, plus any landings.
- Landings, if any: a flat stretch of a given length after step N. *(My
  call:)* each wall supports any mix of flights and landings, so straight
  stairs, stairs with a mid landing, and L- or U-shaped stairs (one wall per
  side) all work.
- The ceiling is **optional**. Ask for the height from a step to the ceiling
  at the bottom and at the top (it may slope), and suggest a laser measure or
  the iPhone Measure app. If skipped, draw the wall up to 8 ft above the stair
  line and label the top "ceiling not measured". Art lives roughly 3–7 ft
  above the steps, so the full two-story height isn't needed.
- A short illustrated "how to measure your stairs" helper sits inline.

**The photo (optional but encouraged).** Take or choose a photo of the wall,
ideally from where you usually sit or stand, since that's the view
"see it in my room" will show. Then line it up by dragging 4 handles onto 4
points whose real positions are known:

- **Flat wall:** its 4 corners. A corner hidden behind furniture is dragged
  to where it would be.
- **Stair wall** *(my call)*, either of two methods:
  - the bottom and top ends of the stair line, plus the ceiling above
    each; or
  - **painter's tape:** before taking the photo, stick 4 small pieces of
    tape on the wall, measure where each is (how far along, how high above
    the step below), take the photo, and tap them. This is the most accurate
    way on a tall stairwell.

These 4 point pairs define the mapping between the photo and the flat wall
(a perspective transform). One photo can serve several walls. A corner shot
showing two walls is lined up once per wall, and "see it in my room" then
draws the pieces of every wall lined up in that photo. The flat view can also show the straightened
photo faintly behind the pieces, so outlets and trim are visible while you
arrange.

### 3. The flat editor (the main screen)

The wall straight on, to scale, filling the screen. Pinch or scroll to zoom;
drag with two fingers to pan.

**Pieces.** A piece is anything that hangs:

- A **frame:** pick a standard frame size (4×6, 5×7, 8×10, 11×14, 12×16,
  16×20, 18×24, 20×24, 24×36, 30×40, or custom), a frame color (black,
  white, wood, metal), a border width (default 1"), and an optional mat with
  its opening size. The outer size (what takes up wall space) follows from
  these. The frame holds a photo from the library; drag inside the opening
  to adjust the crop.
- **Art you already own:** photograph it, drag 4 corners onto its edges to
  straighten it (the same tool as the wall photo), and type its real size.
- **A print from a store**, suggested by Claude or found by the owner:
  shows the real picture once it's pasted in (see "Store prints: copy and
  paste" below).
- **Shape:** rectangle (default), rounded rectangle, or circle/oval. This
  covers mirrors, skateboard decks and round frames.

**Live measurements while dragging or resizing**, shown in a small label
like the video's:

- Flat walls: the height of the piece's center above the floor, and its
  distance from the nearest wall edge or corner.
- Stair walls: its center's height above the step line directly below it.
- The gaps to neighboring pieces, as they change.

**Selected-piece bar:** width and height in inches (typed, aspect lock on by
default), flip portrait/landscape, bring forward, send back, duplicate,
delete. On a phone, nudge arrows move the piece ½" (or ⅛" in fine mode).

**Snapping** while dragging, with a toggle to turn it off:

- Edges and centers line up with other pieces (a thin guide line appears).
- Equal gaps: a piece snaps where its gap matches the gap between the other
  pieces in that row or column, with the gap labelled ("2.5" apart").
- The wall's center line, and the center of furniture below.
- Eye level: a dashed line at the group-center height (default 57", can be
  changed to 57–60").
- Stairs: a dashed line parallel to the stair line at the same eye level,
  measured up from the steps, so a staircase gallery climbs with the stairs.
- Snapped values are exact. No 56.98" positions after a snap.

**Groups:**

- On a laptop: shift-click, or drag a box around pieces.
- On a phone: a "Select several" button, then tap pieces or drag a box.
- A selected group moves as one. Its bar has: align left, center or right;
  align top, middle or bottom; distribute horizontally or vertically; a
  "gap" field that re-spaces the group evenly to the typed gap; duplicate;
  delete. On stairs, "distribute" also has a "follow the stairs" option that
  steps pieces up along the slope.

**Furniture and plants (stand-ins).** These are simple flat drawings at real
sizes: sofa, loveseat, armchair, console table, sideboard, bench, floor lamp,
tall plant, small plant, bed headboard. They stand on the floor and you move
them sideways; their sizes are editable. Their job is to show the art in
relation to what's below it, and to drive the "above the couch" rules and
snaps. Each has an "already in my photo" switch. When it's on, the stand-in
is hidden in "see it in my room", because the real one is in the photo.

**Undo/redo** for every change, including Ask Claude changes, which undo
as one step.

### 4. See it in my room

A switch at the top flips between the flat view and the photo view.

- The photo view shows the wall photo with every piece drawn onto it at the
  correct angle and scale, using the 4-point mapping, with a soft shadow
  so the pieces read as hanging. It also shows any stand-ins not marked
  "already in my photo".
- You can select and drag pieces in this view too. Pointer positions map
  back to the flat wall, and live measurements show in inches.
- Typed sizes and the group tools work the same. Precise work is easiest in
  the flat view.
- A wall with no photo shows a prompt to add one.
- Stand-ins are drawn flat against the wall in this view, so a sofa will
  look pressed against it. That's accepted for now; the later 3D view fixes
  it. Pieces standing on the floor away from the walls (his plant in the
  corner) are also left for 3D.

### 5. Ask Claude

A text box along the bottom: "Describe what to add or change", with an
example like "a 24×36 ocean print centered over the couch". There are also
three buttons:

- **Ideas for this wall:** Claude returns 3 layout options, shown side by
  side as small previews. Tap one to apply it.
- **Which photos go together:** Claude looks at thumbnails of the uploaded
  photos and proposes groupings, with sizes for each photo.
- **Find prints for this wall:** uses web search. Each result comes back
  with title, artist or shop, available sizes, approximate price and a link.

What the page sends Claude: the wall's measurements and shape (stairs
included), the things on it, the furniture, the hanging rules below, the
current pieces (sizes, positions, labels), the straightened wall photo, and
photo thumbnails when the request is about photos. It sends only as many
images as the platform allows per request.

What Claude sends back: structured changes, such as "add a frame, size,
position", "move", "resize", "remove" or "align these". Sizes come from
standard frame sizes, followed by a one-line reason. The page applies them,
and each request is one undo step.

**Store search** *(owner's choice)*. A "Shop" panel searches stores
through the owner's Supraise shopping connector (Amazon, Walmart, Target,
Wayfair, Home Depot and others). It uses the page's connector capability
with the tools `search_catalog` and `get_product`, and asks permission the
first time.

- You type what you want ("abstract print 24x36 under $100"). Results show
  title, store, price and size. The size is read from the listing's specs
  (e.g. `size: 24" x 36"`) or its title.
- "Put on wall" places it at that size as a placeholder with its link. The
  size is marked "from the listing, check before buying" and stays
  editable, because listings usually give the art size, not always the
  outside of the frame.
- "Open" goes to the product page, which is Supraise's page: checkout
  happens there, and prices include Supraise's service fee. Never buy from
  inside the planner.
- If the connector isn't available or fails, the panel says so and web
  search (below) still works.

**Web search** (owner's choice, alongside store search): Ask Claude's
"Find prints" searches the whole web (Etsy, Minted, smaller shops). Results
come back the same way: name, shop, size as stated, price if known, link.

**Store prints: copy and paste** *(owner's choice)*. The owner wants to
see the real print on the wall, not a placeholder. The page can't load
pictures from store websites (the platform blocks it), so the picture comes
in through the owner:

1. A suggested print lands on the wall at its real size as a placeholder in
   its main colors, with its title and "Open store" and "Paste picture"
   buttons.
2. The owner taps "Open store", presses and holds the product picture, and
   taps Copy.
3. Back in the planner, they tap "Paste picture" and the real image replaces
   the placeholder, cropped to the print's size.

The same works for any print the owner finds on their own: "Add print",
paste the picture, type the size, and optionally paste the store link.
Pasting onto the wall with nothing selected adds a new print.

Fallback, always offered beside Paste: save the picture to Photos, then
"Choose from Photos". Pasting images into a page inside the Claude iPhone
app is unproven, so the builder checks it early on a real iPhone. If it
doesn't work there, the fallback becomes the main path on the phone and
paste stays for laptops.

**Privacy:** web-search requests carry only style, color and size words,
never photo contents or anything personal.

Ask Claude runs only when a button is pressed, uses the viewer's own Claude
usage, and asks for permission the first time. If it's unavailable, the box
is hidden and everything else works.

### 6. Photo and art library

- One library shared by all walls.
- Add photos from the camera roll, several at a time. The page shows them
  as a strip or drawer, and you drag one onto a frame or onto the wall.
- On upload, record the original pixel size. Then store a downscaled copy
  for display.
- **Print-sharpness check:** for each photo in a frame, compute pixels per
  inch at its print size. Show a mark when it's under 150 ppi ("may look
  soft at 16×20") and a warning under 100 ppi.

### 7. Shopping list and nail map

**Shopping list** (all walls, or one wall), with a Copy button:

- Frames by size, color and mat, with counts.
- Prints to order: which photo, at what print size, for which frame.
- Art to buy: title, size, link.
- Hanging hardware count: one or two hooks per piece.

**Nail map**, per wall: the flat view with numbered nail dots, and a list.

- Each piece has a hanger setting. *(My call:)* the default is one center
  hanger for pieces under 24" wide and two hangers for wider ones, with
  editable spacing. The "drop" is the distance from the top of the frame
  down to where the wire or hook catches. Default 1", with a hint on how to
  measure it.
- Distances are in fractions to the nearest ⅛" *(my call)*, since that's
  how a tape measure reads.
- Flat wall: "Nail 3: 34⅜" from the left corner, 61¼" up from the floor."
  The reference corner can be switched to the right corner.
- Stair wall: "Nail 4: stand on step 7. From the front edge of step 7,
  go 8½" to the right and 58" up." Steps are counted from the bottom; step 1
  is the first one you step onto. The step named is the nearest one whose
  front edge is on the downhill side of the nail. "Up" is measured straight
  up from that step's surface.
- If anything the nail map depends on wasn't measured (for example the
  ceiling), the map says so.

## Built-in hanging rules (defaults, all editable)

These drive the guide lines, the snapping and what Claude is told:

- Center of a piece or group at 57" above the floor (range 57–60").
- Above furniture: the bottom of the art 6–10" above the top of the sofa
  or table, and the group about ⅔ of the furniture's width.
- Gaps in a gallery: 2–3" (up to 4–5" between large pieces).
- A single statement piece: about ⅔–¾ of the open wall section's width.
- Stairs: centers about 57–60" above the step line, measured straight up
  from the steps, following the slope.
- Print sharpness: 150 ppi or more is good, under 100 ppi is poor.

## Measurements and precision

- All positions and sizes are stored in inches, as decimals.
- The editor shows tenths of an inch ("16.5", like the video). The nail map
  shows ⅛" fractions.
- Entry fields accept decimals or fractions ("34 3/8", "34.375").
- Every measurement shown is computed from what the owner entered. Nothing
  is estimated from the photo.

## Saving and sharing

- Everything (walls, pieces, furniture, photo library, settings) saves
  automatically with the page, so the same plan opens on the iPhone, an iPad
  or a laptop.
- Uploaded photos are stored with the page (images only: JPEG, PNG or WebP;
  convert anything else on upload).
- The page starts private to the owner. They can share it from claude.ai,
  and whoever they share it with sees the same plan.

## Platform and constraints

These come from the Claude artifact platform:

- One web page, which may be published from several files. Libraries can
  only come from approved CDNs (cdnjs, jsdelivr, unpkg). It can't make
  network requests to other sites, and remote images don't load.
- Saving across devices, storing photos, and asking Claude (with images and
  web search) are page capabilities. They must be declared and must degrade
  gracefully when unavailable.
- No alert/confirm/prompt dialogs, no file downloads started by the page,
  no camera access. Photo input goes through the file picker, and "export"
  means a Copy button (or the downloads capability, if the builder wants
  one).
- It must work well at phone width (360px and up) with touch, and on
  desktop with mouse and keyboard (arrow keys nudge, delete key, undo
  shortcuts).
- *(My call:)* the source lives in `wall-planner/` in this repository, on
  the session's working branch, as plain HTML/CSS/JS with no build step.
  It must not touch or be picked up by the Prometheus workout app (no `.ts`
  files there, or exclude the folder from the app's TypeScript config).

## Approaches considered

**What to build it as:**

1. **A private web page on claude.ai (picked).** No install, works on the
   phone, an iPad and a laptop, shareable, with Ask Claude built in.
   Downside: precise dragging on a phone is fiddly. This is mitigated with
   nudge buttons and typed inches.
2. **A phone app built like the owner's Prometheus app (Expo).** Smoother
   finger dragging, but it opens through Expo Go, is harder to share, and is
   more work for the same features.
3. **No program, just layout pictures in chat.** Quickest to start, but the
   owner can't move anything themselves, which is the part they liked most.
   Ruled out.

The owner didn't object to the web page when it was proposed.

**How much of the room to show:**

- A. Flat walls only. The simplest and most exact, but it doesn't look like
  their room.
- **B. Flat walls plus "see it in my room" (picked by the owner).** It looks
  like the video, the arranging stays precise, and it handles stairs, since
  each stair wall is still one flat wall.
- C. A full 3D room you can walk through. The owner wants this eventually.
  It's much more work, room setup is harder, and stairs are the hardest case.

## Decided by the owner

- Both their own photos and art they'd buy.
- No lighting preview.
- Dragging and resizing with live measurements, and snapping to equal gaps
  and alignment, as in the video.
- Groups: select several, move them as a unit, and change the spacing
  between them.
- Universal: any wall in any room, not only the stairs.
- Design ideas from Claude.
- Option B now. 3D is wanted later.
- Store prints show as the real picture, brought in by copy and paste
  (rather than a built-in gallery of free museum art).
- Both store search (through the Supraise shopping connector) and web
  search through Ask Claude, with sizes filled in from listings.

## Calls made by Claude (open to correction)

- A private web page on claude.ai (proposed; no objection).
- One shared plan for anyone the page is shared with; no live co-editing.
- Stair walls support flights and landings. The ceiling is optional, and
  painter's tape is offered for lining up the photo.
- Portrait/landscape only, no free rotation.
- Hanger defaults: one hanger under 24" wide, two at 24" and over, 1" drop.
- Inches; the editor shows tenths, the nail map shows ⅛" fractions.
- The default hanging rules listed above.
- The code lives in `wall-planner/` on the working branch, separate from the
  workout app.

## Left to the builder

- Drawing technology (DOM, SVG or canvas) and the perspective math.
- Which saving capability to use, and the data layout. It must keep walls,
  pieces and furniture in real inches, grouped by room.
- Photo downscaling sizes and storage limits.
- The snapping algorithm and its thresholds (in screen pixels, so it feels
  the same at any zoom).
- The exact screen layout, the stand-in drawings and the visual style
  (following the platform's design guidance).
- The Ask Claude prompts and response format, and the image limits per
  request.
- The order of building. A sensible order: an early check that pasting an
  image works in the Claude iPhone app; flat wall setup and the editor; then snapping and groups; then the photo and "see it in my room";
  then stair walls; then the shopping list and nail map; then Ask Claude.

## Later

- **3D room walk-through.** Because walls are stored in real inches and
  grouped by room, a later version can add where each wall sits in the room
  and build a 3D view from the same data.
- A lighting preview, if the owner changes their mind.
- Free rotation, and live co-editing.
