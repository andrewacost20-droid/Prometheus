// End-to-end check in a real browser (Playwright, phone size, no Claude host: local mode).
// Run from wall-planner/: node tests/e2e.mjs   (needs Python 3 for the static server)
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import zlib from 'zlib';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(root, 'tests', 'out');
const PORT = 8000 + Math.floor(Math.random() * 900);
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A small PNG made by hand (solid color), so the test needs no image files.
function png(w, h, rgb) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb(x, y), y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('wallplanner.v1') || '{}'));
const wallById = async (page, id) => (await state(page)).walls.find((w) => w.id === id);

async function main() {
  await sleep(500);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL0);
  await page.waitForSelector('text=Start with one wall');
  check(await page.isVisible('text=Saving on this device only'), 'local mode banner shows');

  // Flat wall 144 × 96
  await page.click('text=A flat wall');
  await page.fill('.sheet input[placeholder^="e.g. 12"]', `12'`);
  await page.fill('.sheet input[placeholder^="e.g. 8"]', '96');
  await page.click('text=Create wall');
  await page.waitForSelector('svg.cv');
  const wallId = (await page.evaluate(() => location.hash)).slice(3);
  await sleep(800);
  check((await wallById(page, wallId))?.width === 144, 'wall saved at 144" wide');

  // Three 8×10 frames
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Escape');
    await page.click('#bar >> text=Frame');
    await page.click('.sheet .size >> text=8×10');
  }
  await sleep(800);
  let w = await wallById(page, wallId);
  check(w.pieces.length === 3, '3 frames on the wall');
  const xs = w.pieces.map((p) => p.cx).sort((a, b) => a - b);
  check(xs.join(',') === '58,72,86', `frames placed side by side (${xs.join(', ')})`);

  // Drag the right frame 3" right: it snaps back to the equal 4" gap and shows the gap label.
  const right = w.pieces.find((p) => p.cx === 86);
  const box = await page.locator(`g.pc[data-id="${right.id}"]`).boundingBox();
  const pxIn = box.width / right.w;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + pxIn * 1.5, box.y + box.height / 2, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2 + pxIn * 3, box.y + box.height / 2, { steps: 4 });
  const labels = await page.locator('g.ov text').allTextContents();
  check(labels.includes('4"'), `snapped gap label shows 4" while dragging (${labels.join('|')})`);
  check(await page.isVisible('.live'), `live label shows: ${await page.textContent('.live')}`);
  await page.screenshot({ path: path.join(OUT, '1-drag-snap.png') });
  await page.mouse.up();
  await sleep(800);
  w = await wallById(page, wallId);
  check(Math.abs(w.pieces.find((p) => p.id === right.id).cx - 86) < 0.01, 'frame stays at the snapped spot');

  // Select all three, set a 3" gap.
  await page.keyboard.press('Escape');
  for (const p of w.pieces) {
    const b = await page.locator(`g.pc[data-id="${p.id}"]`).boundingBox();
    await page.keyboard.down('Shift');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.keyboard.up('Shift');
  }
  check(await page.isVisible('text=3 selected'), '3 selected');
  await page.fill('#bar input.num', '3');
  await page.press('#bar input.num', 'Enter');
  await sleep(900);
  w = await wallById(page, wallId);
  const r = w.pieces.map((p) => [p.cx - p.w / 2, p.cx + p.w / 2]).sort((a, b) => a[0] - b[0]);
  const gaps = [r[1][0] - r[0][1], r[2][0] - r[1][1]].map((g) => +g.toFixed(3));
  check(gaps.join(',') === '3,3', `gaps are 3" after setting the gap (${gaps.join(', ')})`);
  await page.click('#bar [aria-label="Space evenly across"]');
  await page.screenshot({ path: path.join(OUT, '2-group.png') });

  // Undo puts the gap back to 4".
  await page.click('#bundo');
  await page.click('#bundo');
  await sleep(900);
  w = await wallById(page, wallId);
  check(w.pieces.map((p) => p.cx).sort((a, b) => a - b).join(',') === '58,72,86', 'undo restores the earlier spacing');

  // Nail map
  await page.click('[aria-label="More"]');
  await page.click('text=Nail map: where each nail goes');
  const nails = await page.locator('.nails li').allTextContents();
  check(nails.length === 3 && /^Nail 1: 58" from the left corner, 62" up from the floor\.$/.test(nails[0]), `nail map text: ${nails[0]}`);
  await page.screenshot({ path: path.join(OUT, '3-nails.png') });
  await page.click('.sheet [aria-label="Close"]');

  // Reload: still there.
  await page.reload();
  await page.waitForSelector('svg.cv g.pc');
  check((await page.locator('svg.cv g.pc').count()) === 3, 'after reload the 3 frames are still there');
  check(await page.isVisible('text=Saving on this device only'), 'banner still shows after reload');

  // On a phone: "Select several", tap three frames, then drag one: the whole group moves.
  await page.click('#bar >> text=Select several');
  w = await wallById(page, wallId);
  for (const p of w.pieces) {
    const b = await page.locator(`g.pc[data-id="${p.id}"]`).boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  }
  check(await page.isVisible('text=3 selected'), 'Select several: 3 selected by tapping');
  const mid = w.pieces.find((p) => p.cx === 72);
  const mb = await page.locator(`g.pc[data-id="${mid.id}"]`).boundingBox();
  const k = mb.width / mid.w;
  await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await page.mouse.down();
  await page.mouse.move(mb.x + mb.width / 2 + 10 * k, mb.y + mb.height / 2 + 6 * k, { steps: 6 });
  await page.mouse.up();
  await sleep(900);
  const moved = (await wallById(page, wallId)).pieces.map((p) => +(p.cx - w.pieces.find((q) => q.id === p.id).cx).toFixed(3));
  check(moved.every((d) => d === moved[0]) && moved[0] > 5, `Select several: dragging one moves all three together (${moved.join(', ')})`);
  check(await page.isVisible('text=3 selected'), 'Select several: still 3 selected after the drag');
  const ob = await page.locator(`g.pc[data-id="${mid.id}"]`).boundingBox();
  await page.mouse.click(ob.x + ob.width / 2, ob.y + ob.height / 2);
  check(await page.isVisible('text=2 selected'), 'Select several: tapping a selected piece drops it');
  await page.click('#bar >> text=Select several');
  await page.keyboard.press('Escape');

  // Paste a picture: becomes a print with the image.
  await page.click('svg.cv', { position: { x: 20, y: 20 } });
  const pngB64 = png(60, 40, (x) => [20 + x * 3, 90, 160]).toString('base64');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'art.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, pngB64);
  await page.waitForSelector('svg.cv g.pc image', { timeout: 5000 }).catch(() => {});
  await sleep(900);
  w = await wallById(page, wallId);
  const pasted = w.pieces.find((p) => p.kind === 'print');
  check(!!pasted?.image?.photoId, 'pasted picture became a print with the image');
  check(pasted && Math.abs(pasted.w / pasted.h - 1.5) < 0.02, `pasted print keeps the picture's shape (${pasted?.w}×${pasted?.h})`);
  check((await page.locator('svg.cv g.pc image').count()) >= 1, 'the picture is drawn on the wall');
  await page.screenshot({ path: path.join(OUT, '4-paste.png') });

  // A pasted non-image: a clear message, nothing added.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([1, 2, 3])], 'x.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  await sleep(600);
  check(/couldn’t be opened/.test(await page.textContent('#toast')), `undecodable paste shows a message: ${await page.textContent('#toast')}`);

  // Staircase wall
  await page.click('[aria-label="All walls"]');
  await page.click('text=Staircase wall');
  await page.click('text=Create wall');
  await page.waitForSelector('svg.cv');
  const stairId = (await page.evaluate(() => location.hash)).slice(3);
  await page.click('#bar >> text=Frame');
  await page.click('.sheet .size >> text=11×14');
  await sleep(800);
  const sw = await wallById(page, stairId);
  check(sw.kind === 'stairs' && sw.stairs.steps === 14 && sw.pieces.length === 1, 'stair wall with 14 steps and a frame');
  check(/above the steps/.test(await page.textContent('.live')), `stair live label: ${await page.textContent('.live')}`);
  await page.screenshot({ path: path.join(OUT, '5-stairs.png') });
  await page.click('[aria-label="More"]');
  await page.click('text=Nail map: where each nail goes');
  const sn = await page.locator('.nails li').allTextContents();
  check(/^Nail 1: stand on step \d+\. From the front edge of step \d+, go .+ to the (right|left) and .+ up\.$/.test(sn[0] || ''), `stair nail text: ${sn[0]}`);
  check(await page.isVisible('text=The ceiling height wasn’t entered'), 'missing ceiling warning shows');
  await page.click('.sheet [aria-label="Close"]');

  // Room view on the flat wall: photo with a known quad; a piece at the wall's center lands at the quad's projective center.
  await page.click('[aria-label="All walls"]');
  await page.click(`[aria-label="Open Living room wall"]`);
  await page.waitForSelector('svg.cv');
  await page.click('#viewseg >> text=Room');
  const photo = png(400, 300, (x, y) => [200 - (y >> 2), 190 - (x >> 3), 170]);
  await page.setInputFiles('.sheet input[type=file]', { name: 'room.png', mimeType: 'image/png', buffer: photo });
  await page.waitForSelector('.align .pt');
  const quad = [[0.1, 0.9], [0.8, 0.8], [0.75, 0.25], [0.15, 0.1]];
  for (let i = 0; i < 4; i++) {
    const fig = await page.locator('.align').boundingBox();
    const dot = await page.locator(`.align .pt[data-i="${i}"] circle`).nth(1).boundingBox();
    await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
    await page.mouse.down();
    await page.mouse.move(fig.x + quad[i][0] * fig.width, fig.y + quad[i][1] * fig.height, { steps: 5 });
    await page.mouse.up();
  }
  await page.click('text=See it in my room');
  await page.waitForSelector('.room .plane svg');
  for (let i = 0; i < 40 && !(await wallById(page, wallId))?.photo?.straightId; i++) await sleep(250);
  check(!!(await wallById(page, wallId))?.photo?.straightId, 'straightened photo made for the flat view');
  await page.screenshot({ path: path.join(OUT, '6a-room.png') });
  // Put a 2" square at the wall's center (72, 48) and reload into the room view.
  await page.evaluate((id) => {
    const d = JSON.parse(localStorage.getItem('wallplanner.v1'));
    const wl = d.walls.find((x) => x.id === id);
    wl.pieces = [{ id: 'center', kind: 'print', shape: 'rect', cx: 72, cy: 48, w: 2, h: 2, landscape: false, frame: null, image: null, label: '', link: '', store: '', price: '', sizeFromListing: false, hanger: { count: 1, drop: 1, spacing: 0 }, z: 1 }];
    localStorage.setItem('wallplanner.v1', JSON.stringify(d));
  }, wallId);
  await page.reload();
  await page.waitForSelector('svg.cv');
  await page.click('#viewseg >> text=Room');
  await page.waitForSelector('.room g.pc');
  await sleep(300);
  const pr = await page.locator('.room .photo').boundingBox();
  const P = quad.map(([u, v]) => ({ x: pr.x + u * pr.width, y: pr.y + v * pr.height }));
  const den = (P[0].x - P[2].x) * (P[1].y - P[3].y) - (P[0].y - P[2].y) * (P[1].x - P[3].x);
  const t = ((P[0].x - P[1].x) * (P[1].y - P[3].y) - (P[0].y - P[1].y) * (P[1].x - P[3].x)) / den;
  const want = { x: P[0].x + t * (P[2].x - P[0].x), y: P[0].y + t * (P[2].y - P[0].y) };
  const pb = await page.locator('.room g.pc[data-id="center"]').boundingBox();
  const got = { x: pb.x + pb.width / 2, y: pb.y + pb.height / 2 };
  const off = Math.hypot(got.x - want.x, got.y - want.y);
  check(off <= 2, `wall center lands on the photo's projective center (off by ${off.toFixed(2)} px)`);
  await page.screenshot({ path: path.join(OUT, '6-room.png') });

  // Walls list
  await page.click('[aria-label="All walls"]');
  await page.screenshot({ path: path.join(OUT, '7-walls.png') });
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await claudePanels(browser);
  await browser.close();
}

// Ask Claude and Shop, with stand-ins for Claude and the store connector (the real ones exist only on claude.ai).
async function claudePanels(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const calls = (window.__calls = []);
    const sample = async () => ({ text: '' });
    sample.limits = async () => ({ images: { maxCount: 4 }, webSearch: true });
    sample.json = async (prompt, opts) => {
      calls.push({ prompt, webSearch: !!opts?.webSearch });
      if (prompt.includes('Suggest 3 different layouts')) return { options: [1, 2, 3].map((i) => ({ name: `Idea ${i}`, why: 'Balanced.', ops: [{ op: 'add', kind: 'frame', w: 18, h: 22, cx: 40 * i, cy: 57, frame: { size: [16, 20], color: 'black', mat: null } }] })) };
      if (prompt.includes('Find wall art prints')) return { results: [{ title: 'Blue abstract', shop: 'Etsy', w: 24, h: 36, price: '$40', url: 'https://example.com/p' }, { title: 'Bad link', shop: 'X', w: 500, h: 2, url: 'javascript:alert(1)' }] };
      return { reason: 'Added an ocean print.', ops: [{ op: 'add', kind: 'print', w: 24, h: 36, cx: 72, cy: 57, label: 'Ocean' }, { op: 'resize', id: 'nope', w: 0, h: 500 }] };
    };
    const mcp = {
      callTool: async (server, tool, input) => {
        calls.push({ server, tool, input });
        if (tool === 'search_catalog') return { payload: { products: [
          { id: 'p1', title: 'Abstract canvas wall art 24x36', product_url: 'https://supraise.com/p/p1', offers: [{ seller: 'amazon.com', price: { amount: '49.99', currency: 'USD' } }] },
          { id: 'p2', title: 'Botanical print set <b>3</b>', product_url: 'https://supraise.com/p/p2', offers: [{ seller: 'target.com', price: { amount: '30', currency: 'USD' } }] }] } };
        if (tool === 'get_product') return { payload: { specs: { Size: '16 x 20 inches' } } };
        throw Object.assign(new Error('x'), { code: 'tool_error' });
      },
    };
    window.claude = { use: async (n) => (n === 'sample' ? sample : n === 'mcp' ? mcp : null) };
  });
  await page.goto(URL0);
  await page.click('text=A flat wall');
  await page.fill('.sheet input[placeholder^="e.g. 12"]', '144');
  await page.fill('.sheet input[placeholder^="e.g. 8"]', '96');
  await page.click('text=Create wall');
  await page.waitForSelector('#bar >> text=Ask Claude');
  const id = (await page.evaluate(() => location.hash)).slice(3);
  const wall = async () => { await sleep(800); return (await state(page)).walls.find((w) => w.id === id); };

  await page.click('#bar >> text=Ask Claude');
  await page.fill('.sheet textarea', 'a 24x36 ocean print over the couch');
  await page.click('.sheet >> text=Do it');
  let w = await wall();
  check(w.pieces.length === 1 && w.pieces[0].label === 'Ocean' && w.pieces[0].w === 24, 'Ask Claude adds the print it describes');
  check(/1 change, 1 skipped/.test(await page.textContent('#toast')), `bad change skipped and counted: ${await page.textContent('#toast')}`);
  const prompt = (await page.evaluate(() => window.__calls[0].prompt));
  check(prompt.includes('"width":144') && !prompt.includes('@'), 'Claude gets the wall context');

  await page.keyboard.press('Escape');
  await page.click('#bar >> text=Ask Claude');
  await page.click('.sheet >> text=Ideas for this wall');
  await page.waitForSelector('.idea');
  check((await page.locator('.idea').count()) === 3, '3 ideas with previews');
  await page.click('.idea >> nth=1');
  w = await wall();
  check(w.pieces.length === 2 && w.pieces.some((p) => p.frame && p.frame.size[1] === 20 && p.w === 18), 'tapping an idea applies it (frame size kept in step)');

  await page.keyboard.press('Escape');
  await page.click('#bar >> text=Ask Claude');
  await page.fill('.sheet input[aria-label="What kind of print?"]', 'abstract blue 24x36');
  await page.click('.sheet button:text-is("Search")');
  await page.waitForSelector('.result');
  check((await page.locator('.result a[href^="javascript"]').count()) === 0, 'non-https links from the web are not linked');
  const ws = await page.evaluate(() => window.__calls.at(-1));
  check(ws.webSearch && !/ocean|couch/i.test(ws.prompt), 'web search prompt carries only the style words');
  await page.click('.result >> nth=0 >> text=Put on wall');
  w = await wall();
  check(w.pieces.some((p) => p.label === 'Blue abstract' && p.sizeFromListing && p.link === 'https://example.com/p'), 'a found print goes on the wall at its listed size');

  await page.keyboard.press('Escape');
  await page.click('#bar >> text=Shop');
  await page.click('.sheet button:text-is("Search")');
  await page.waitForSelector('.result');
  check(await page.isVisible('text=Botanical print set <b>3</b>'), 'store titles shown as text, not markup');
  const sc = await page.evaluate(() => window.__calls.find((c) => c.tool === 'search_catalog'));
  check(sc.server === 'Shopping by Supraise' && sc.input.limit === 12, 'store search calls Shopping by Supraise');
  await page.click('.result >> nth=1 >> text=Check size');
  await page.waitForSelector('.result >> nth=1 >> text=16" × 20" (from the listing)');
  await page.click('.result >> nth=1 >> text=Put on wall');
  w = await wall();
  const bot = w.pieces.find((p) => p.label.startsWith('Botanical'));
  check(bot && bot.w === 16 && bot.h === 20 && bot.store === 'Target' && bot.price === '$30.00', 'size from the product details; store and price kept');
  await page.screenshot({ path: path.join(OUT, '8-claude.png') });

  // A link saved by someone else that isn't https is never made clickable.
  await page.evaluate((wid) => {
    const d = JSON.parse(localStorage.getItem('wallplanner.v1'));
    for (const p of d.walls.find((x) => x.id === wid).pieces) { p.kind = 'print'; p.link = 'javascript:alert(1)'; }
    localStorage.setItem('wallplanner.v1', JSON.stringify(d));
  }, id);
  await page.reload();
  await page.waitForSelector('svg.cv g.pc');
  await page.click('[aria-label="More"]');
  await page.click('text=Shopping list for this wall');
  check((await page.locator('.sheet a[href^="javascript"]').count()) === 0, 'shopping list never links a non-https address');
  await page.click('.sheet [aria-label="Close"]');
  const first = (await state(page)).walls.find((x) => x.id === id).pieces[0].id;
  const fb = await page.locator(`g.pc[data-id="${first}"]`).boundingBox();
  await page.mouse.click(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.click('#bar >> text=Details');
  check((await page.locator('.sheet a[href^="javascript"]').count()) === 0, 'details never link a non-https address');
  await page.click('.sheet [aria-label="Close"]');
  check(errors.length === 0, `no page errors in Claude panels${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();
}

main().catch((e) => { console.error(e); failures++; }).finally(() => { server.kill(); console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed'); process.exit(failures ? 1 : 0); });
