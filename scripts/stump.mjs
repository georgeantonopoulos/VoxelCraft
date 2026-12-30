/** The player's hands at the stump, for the checks that make something: pick a thing up in the pack or the pouch, lay it on the wood, take up what comes of it. */

const thing = (page, name) => page.locator(`.grove-slot[data-item="${name}"], .grove-pouch-thing[data-thing="${name}"]`).first();
/** A free place on the wood, whatever the size of the window. */
const wood = async (page) => { const { width, height } = page.viewportSize(); return { x: width * 0.36, y: height * 0.2 }; };

export const openStump = async (page) => { await page.keyboard.press('KeyC', { delay: 80 }); await page.waitForSelector('.stump-foot', { state: 'attached', timeout: 8000 }); await page.waitForTimeout(1200); };

/** With clicks: up, and down on the wood. */
export const lay = async (page, ...names) => {
  for (const name of names) {
    await thing(page, name).click();
    const at = await wood(page);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await page.waitForTimeout(320);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(250);
  }
};

/** With the button held down all the way. */
export const drag = async (page, name) => {
  const from = await thing(page, name).boundingBox(), to = await wood(page);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
};

/** What has come together on the wood, by its name; `false` when it is not there to be taken. */
export const take = async (page, item) => {
  const it = page.locator(`.stump-made[data-made="${item}"][data-ready="true"]`);
  if (!(await it.count())) return false;
  await it.click();
  await page.waitForTimeout(700);
  return true;
};

/** The tool that was bound. */
export const takeTool = async (page) => { await page.getByTestId('take-tool').click(); await page.waitForTimeout(500); };

/** What each thing is laid together from. */
const OF = { spyglass: ['bronze', 'crystal', 'stone'], suncatcher: ['stick', 'crystal', 'fibre'], bronzeblade: ['bronze', 'stone'], rod: ['stick', 'rope', 'feather'], skewer: ['mushroom', 'stick'], roast: ['fish', 'stick'], rope: ['fibre'], bag: ['fibre'], ladder: ['rope', 'stick', 'fibre'], shovel: ['stick', 'shard', 'fibre'], glasslamp: ['glass', 'resin', 'fibre'], lantern: ['stick', 'fibre'], pitch: ['torch', 'resin'], marker: ['stick', 'feather', 'fibre'], chime: ['stick', 'shell', 'fibre'], whistle: ['antler', 'shard'], hanging: ['stick', 'fibre', 'feather', 'shell'], antlers: ['antler', 'stick', 'fibre'] };

/** The whole of it, whatever is in the hand; `shot` gets the stump with everything on it. False when it did not come to be. */
export const makeByHand = async (page, item, shot = async () => {}) => {
  await openStump(page);
  // A stick that was in the hand lies there already: off with it when it is not wanted.
  if (!OF[item].includes('stick') && await page.evaluate(() => !document.querySelector('.stump-wood'))) { await page.mouse.click(page.viewportSize().width / 2, page.viewportSize().height * 0.46); await page.waitForTimeout(300); }
  await lay(page, ...OF[item]);
  await page.waitForTimeout(600);
  await shot();
  return take(page, item);
};
