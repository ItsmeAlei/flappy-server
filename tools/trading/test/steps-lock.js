// 1.0.116: a simulator trade opened from a plan (Next trade of the week, Take this in the simulator, pick button) has locked stop/target lines.
// node tools/trading/test/run.js --only pc --steps tools/trading/test/steps-lock.js
module.exports = async (page, t) => {
  page.on('dialog', (d) => d.accept());
  await page.selectOption('#major', { index: 1 });
  const per = await page.$$eval('#simPeriod option', (o) => o.map((x) => x.value));
  await page.selectOption('#simPeriod', per.includes('1y') ? '1y' : per[per.length - 1]);
  await page.locator('#simStart').scrollIntoViewIfNeeded();
  await page.click('#simStart'); await page.waitForSelector('#simChart canvas'); await page.waitForTimeout(800);
  // try dragging every height of the chart; returns true if the stop or target value changed
  const sweep = async () => {
    await page.locator('#simChart').scrollIntoViewIfNeeded();
    const b = await page.locator('#simChart').boundingBox(); const x = b.x + b.width * 0.4;
    for (let y = b.y + 8; y < b.y + b.height - 30; y += 5) {
      const v0 = await page.inputValue('#simSL') + '|' + await page.inputValue('#simTP');
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 25, { steps: 3 }); await page.mouse.up();
      const v1 = await page.inputValue('#simSL') + '|' + await page.inputValue('#simTP');
      if (v0 !== v1) return true;
    }
    return false;
  };
  // plan trade: Next trade of the week
  await page.waitForTimeout(500); await page.locator('#simNextWk').scrollIntoViewIfNeeded(); await page.click('#simNextWk');
  await page.waitForFunction(() => /Trade of the week for|no trade was opened/.test(document.getElementById('simMsg').textContent), null, { timeout: 30000 });
  t.check(!(await page.isDisabled('#simClose')), 'plan trade is open');
  const v0 = [await page.inputValue('#simSL'), await page.inputValue('#simTP')];
  t.check(await page.evaluate(() => document.getElementById('simSL').readOnly && document.getElementById('simTP').readOnly), 'plan trade: stop/target boxes read-only');
  t.check(!(await sweep()), 'plan trade: dragging does not move the lines');
  await page.evaluate(() => { const e = document.getElementById('simSL'); e.value = '1'; e.dispatchEvent(new Event('change')); });
  t.check(await page.inputValue('#simSL') === v0[0], 'typed stop is put back to the plan (' + v0[0] + ')');
  t.check(/locked/.test(await page.textContent('#simMsg')), 'says the lines are locked');
  await t.shot('sim-locked');
  await page.click('#simClose'); await page.waitForTimeout(200);
  t.check(!(await page.evaluate(() => document.getElementById('simSL').readOnly)), 'boxes editable again after close');
  // manual trade: lines can still be dragged
  await page.fill('#simSL', '20'); await page.fill('#simTP', '20');
  await page.click('#simSell'); await page.waitForTimeout(300);
  t.check(!(await page.evaluate(() => document.getElementById('simSL').readOnly)), 'manual trade: stop box editable');
  t.check(await sweep(), 'manual trade: lines can be dragged');
  await page.click('#simClose');
};
