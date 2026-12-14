const { test, expect } = require('./fixtures');

async function openSynced(page) {
  await page.goto('/');
}

test('a vote appears in another open tab without a reload', async ({ context, page }) => {
  await openSynced(page);
  const second = await context.newPage();
  await openSynced(second);

  await page.getByRole('button', { name: 'Pick Fried mopane worms' }).click();
  await expect(second.getByRole('status')).toContainText('Your vote for Fried mopane worms is saved.');
  await expect(second.locator('.score strong')).toHaveText([...Array(8).fill('0'), '1']);
  await expect(second.getByRole('listitem').filter({ hasText: 'Fried mopane worms' }).getByText('Your pick')).toBeVisible();
  await expect(second.getByRole('button', { name: 'Pick Pretzels' })).toBeEnabled();
  await expect(second.getByRole('button', { name: 'Pick Magwinya' })).toBeEnabled();
  await expect(second.getByRole('button', { name: 'Pick Fried mopane worms' })).toBeDisabled();
  await second.getByRole('button', { name: 'Pick Pretzels' }).click();
  await expect(page.getByRole('status')).toContainText('Your vote for Pretzels is saved.');
  await expect(page.locator('.score strong')).toHaveText(['0', '0', '1', ...Array(6).fill('0')]);
  await expect(page.getByRole('button', { name: 'Pick Fried mopane worms' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Pick Pretzels' })).toBeDisabled();
});

test('removing saved data updates the open scoreboard and a later tab', async ({ context, page }) => {
  await openSynced(page);
  await page.getByRole('button', { name: 'Pick Pretzels' }).click();
  await expect(page.getByRole('status')).toContainText('Pretzels');
  const second = await context.newPage();
  await openSynced(second);
  await expect(second.getByRole('status')).toContainText('Pretzels');

  await second.evaluate(() => localStorage.removeItem('snack-court-scoreboard'));
  await expect(page.getByRole('status')).toContainText('Your browser has not voted yet.');
  await expect(page.getByRole('listitem').filter({ hasText: 'Pretzels' }).locator('.score strong')).toHaveText('0');
  await expect(page.getByRole('button', { name: 'Pick Pretzels' })).toBeEnabled();

  const third = await context.newPage();
  await openSynced(third);
  await expect(third.getByRole('status')).toContainText('Your browser has not voted yet.');
});

test('malformed external data blocks voting without presenting a stale result as saved', async ({ context, page }) => {
  await openSynced(page);
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('Popcorn');
  const second = await context.newPage();
  await openSynced(second);
  await second.evaluate(() => localStorage.setItem('snack-court-scoreboard', '{broken'));

  await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeDisabled();
  await expect(page.getByRole('listitem').filter({ hasText: 'Popcorn' }).locator('.score strong')).not.toHaveText('1');
  await expect(page.locator('.chosen:visible')).toHaveCount(0);
  expect(await second.evaluate(() => localStorage.getItem('snack-court-scoreboard'))).toBe('{broken');

  await second.evaluate(() => localStorage.removeItem('snack-court-scoreboard'));
  await expect(page.getByRole('status')).toContainText('has not voted');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeEnabled();
  await second.evaluate(() => localStorage.setItem('snack-court-scoreboard', JSON.stringify({
    choice: 'pretzels', totals: { chips: 0, popcorn: 0, pretzels: 1 },
  })));
  await expect(page.getByRole('status')).toContainText('Pretzels');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Pick Pretzels' })).toBeDisabled();
  await expect(page.locator('.score strong')).toHaveText(['0', '0', '1', ...Array(6).fill('0')]);
});

test('simultaneous Dutch and Botswana snack replacements converge on the one saved result', async ({ context, page }) => {
  await openSynced(page);
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('Your vote for Popcorn is saved.');
  const second = await context.newPage();
  await openSynced(second);
  const holder = await context.newPage();
  await openSynced(holder);
  await holder.evaluate(() => new Promise(resolve => {
    navigator.locks.request('snack-court-scoreboard', async () => {
      resolve();
      await new Promise(release => { window.releaseTestLock = release; });
    });
  }));
  await Promise.all([
    page.getByRole('button', { name: 'Pick Magwinya' }).click(),
    second.getByRole('button', { name: 'Pick Bitterballen' }).click(),
  ]);
  for (const tab of [page, second]) {
    for (const pick of await tab.getByRole('button', { name: /^Pick / }).all()) {
      await expect(pick).toBeDisabled();
    }
  }
  expect(await holder.evaluate(() => JSON.parse(localStorage.getItem('snack-court-scoreboard')).choice)).toBe('popcorn');
  const saved = await holder.evaluate(() => {
    window.releaseTestLock();
    return navigator.locks.request('snack-court-scoreboard', () =>
      JSON.parse(localStorage.getItem('snack-court-scoreboard')));
  });
  const third = await context.newPage();
  await openSynced(third);
  expect(['magwinya', 'bitterballen']).toContain(saved.choice);
  expect(saved.totals).toEqual({
    chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 0, bitterballen: 0, kroketten: 0,
    magwinya: 0, phaphatha: 0, 'fried-mopane-worms': 0,
    [saved.choice]: 1,
  });
  const name = saved.choice === 'magwinya' ? 'Magwinya' : 'Bitterballen';
  for (const tab of [page, second, holder, third]) {
    await expect(tab.getByRole('status')).toContainText(`Your vote for ${name} is saved.`);
    expect((await tab.locator('.score strong').allTextContents()).sort()).toEqual([...Array(8).fill('0'), '1']);
  }
  const winner = third.locator(`[data-snack="${saved.choice}"]`);
  await expect(winner.locator('.chosen')).toBeVisible();
  await expect(winner.locator('.score strong')).toHaveText('1');
  for (const tab of [page, second, holder, third]) {
    await expect(tab.getByRole('button', { name: 'Pick Popcorn' })).toBeEnabled();
    await expect(tab.locator(`[data-snack="${saved.choice}"] button`)).toBeDisabled();
    await expect(tab.locator('.chosen:visible')).toHaveCount(1);
  }
});

test('storage changes cannot enable a ballot while a vote waits for coordination', async ({ context, page }) => {
  await openSynced(page);
  const second = await context.newPage();
  await openSynced(second);
  await second.evaluate(() => new Promise(resolve => {
    navigator.locks.request('snack-court-scoreboard', async () => {
      resolve();
      await new Promise(release => { window.releaseTestLock = release; });
    });
  }));
  await page.getByRole('button', { name: 'Pick Phaphatha' }).click();
  await second.evaluate(() => localStorage.setItem('snack-court-scoreboard', JSON.stringify({
    choice: 'pretzels', totals: { chips: 0, popcorn: 0, pretzels: 1 },
  })));
  await expect(page.getByRole('status')).toContainText('Pretzels');
  await second.evaluate(() => localStorage.clear());
  await expect(page.getByRole('status')).toContainText('Your browser has not voted yet.');
  await expect(page.getByRole('button', { name: 'Pick Potato chips' })).toBeDisabled();
  await second.evaluate(() => window.releaseTestLock());
  await expect(page.getByRole('status')).toContainText('Your vote for Phaphatha is saved.');
  await expect(second.getByRole('status')).toContainText('Your vote for Phaphatha is saved.');
});

test('a storage read failure hides stale results and remains blocked after a later change', async ({ context, page }) => {
  await openSynced(page);
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('Popcorn');
  const second = await context.newPage();
  await openSynced(second);
  await page.evaluate(() => {
    window.originalGetItem = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
  });
  await second.evaluate(() => localStorage.removeItem('snack-court-scoreboard'));
  await expect(page.getByRole('status')).toContainText('storage');
  await expect(page.locator('.score strong')).toHaveText(Array(9).fill('—'));
  await expect(page.locator('.chosen:visible')).toHaveCount(0);
  await page.evaluate(() => { Storage.prototype.getItem = window.originalGetItem; });
  await second.evaluate(() => localStorage.setItem('snack-court-scoreboard', JSON.stringify({
    choice: null, totals: { chips: 0, popcorn: 0, pretzels: 0 },
  })));
  for (const event of ['focus', 'pageshow', 'visibilitychange']) {
    await page.evaluate(type => {
      if (type === 'visibilitychange') document.dispatchEvent(new Event(type));
      else window.dispatchEvent(new Event(type));
    }, event);
    await expect(page.getByRole('status')).toContainText('storage');
    await expect(page.locator('.score strong')).toHaveText(Array(9).fill('—'));
    await expect(page.locator('.chosen:visible')).toHaveCount(0);
    for (const pick of await page.getByRole('button', { name: /^Pick / }).all()) await expect(pick).toBeDisabled();
  }
  await context.clock.fastForward(12 * 60 * 60 * 1000);
  await expect(page.getByRole('status')).toContainText('storage');
  await expect(page.locator('.score strong')).toHaveText(Array(9).fill('—'));
  await expect(page.locator('.chosen:visible')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('status')).toContainText('has not voted');
  await expect(page.locator('.score strong')).toHaveText(Array(9).fill('0'));
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeEnabled();
});

test('a failed storage update cannot leave a pending vote to be saved after the failure', async ({ context, page }) => {
  await openSynced(page);
  const second = await context.newPage();
  await openSynced(second);
  await second.evaluate(() => new Promise(resolve => {
    navigator.locks.request('snack-court-scoreboard', async () => {
      resolve();
      await new Promise(release => { window.releaseTestLock = release; });
    });
  }));
  await page.getByRole('button', { name: 'Pick Bitterballen' }).click();
  await second.evaluate(() => localStorage.setItem('snack-court-scoreboard', '{broken'));
  await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
  await expect(page.getByRole('button', { name: /reset/i })).toBeDisabled();
  await second.evaluate(() => localStorage.removeItem('snack-court-scoreboard'));
  await second.evaluate(() => window.releaseTestLock());
  await second.evaluate(() => navigator.locks.request('snack-court-scoreboard', () => {}));
  await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
  await expect(page.getByRole('button', { name: /reset/i })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Pick Bitterballen' })).toBeDisabled();
  await expect(second.getByRole('status')).not.toContainText('is saved');
  expect(await second.evaluate(() => localStorage.getItem('snack-court-scoreboard'))).toBeNull();
});
