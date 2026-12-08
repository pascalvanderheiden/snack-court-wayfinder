const { test, expect } = require('@playwright/test');

const snacks = [
  ['chips', 'Potato chips'],
  ['popcorn', 'Popcorn'],
  ['pretzels', 'Pretzels'],
  ['stroopwafels', 'Stroopwafels'],
  ['bitterballen', 'Bitterballen'],
  ['kroketten', 'Kroketten'],
];

async function expectBallot(page, choice) {
  await expect(page.getByRole('listitem')).toHaveCount(6);
  for (const [id, name] of snacks) {
    const row = page.locator(`[data-snack="${id}"]`);
    await expect(row).toHaveCount(1);
    await expect(row.locator('.snack-name')).toContainText(name);
    await expect(row.locator('.score strong')).toHaveText(choice === id ? '1' : '0');
    const pick = row.getByRole('button', { name: `Pick ${name}`, exact: true });
    if (choice === null) {
      await expect(pick).toBeEnabled();
    } else {
      await expect(pick).toBeDisabled();
    }
    if (choice === id) {
      await expect(row.getByText('Your pick')).toBeVisible();
    } else {
      await expect(row.getByText('Your pick')).toBeHidden();
    }
  }
}

test('a fresh browser can save Stroopwafels with the other snacks at zero', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button', { name: 'Pick Stroopwafels' }).click();
  await expect(page.getByRole('status')).toHaveText('Your vote for Stroopwafels is saved.');
  await expect(page.locator('.score strong')).toHaveText(['0', '0', '0', '1', '0', '0']);
  await expect(page.getByRole('listitem').filter({ hasText: 'Stroopwafels' }).getByText('Your pick')).toBeVisible();
  for (const button of await page.getByRole('button', { name: /^Pick / }).all()) {
    await expect(button).toBeDisabled();
  }
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('snack-court-scoreboard')))).toEqual({
    choice: 'stroopwafels',
    totals: { chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 1, bitterballen: 0, kroketten: 0 },
  });
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('Your vote for Stroopwafels is saved.');
});

test('a fresh browser can save a vote and restore it after reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'The scoreboard.' })).toBeVisible();
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('Popcorn');
  await expect(page.getByRole('listitem').filter({ hasText: 'Popcorn' })).toContainText('1');
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Popcorn');
  await expect(page.getByRole('button', { name: 'Pick Pretzels' })).toBeDisabled();
});

test('a fresh browser shows each configured snack exactly once', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('Your browser has not voted yet.');
  await expectBallot(page, null);
});

for (const [id, name] of snacks) {
  test(`one ${name} choice is saved despite repeated clicks`, async ({ page }) => {
    await page.goto('/');
    const pick = page.getByRole('button', { name: `Pick ${name}` });
    await pick.dblclick({ force: true });
    await expect(page.getByRole('status')).toHaveText(`Your vote for ${name} is saved.`);
    await expectBallot(page, id);
    await page.reload();
    await expect(page.getByRole('status')).toHaveText(`Your vote for ${name} is saved.`);
    await expectBallot(page, id);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('snack-court-scoreboard')));
    expect(saved.choice).toBe(id);
    expect(saved.totals).toEqual(Object.fromEntries(snacks.map(([key]) => [key, key === id ? 1 : 0])));
  });
}

for (const choice of [null, 'chips', 'popcorn', 'pretzels']) {
  test(`the original three-snack record with ${choice || 'no'} choice remains usable`, async ({ page }) => {
    const legacy = {
      choice,
      totals: {
        chips: choice === 'chips' ? 1 : 0,
        popcorn: choice === 'popcorn' ? 1 : 0,
        pretzels: choice === 'pretzels' ? 1 : 0,
      },
    };
    await page.goto('/');
    await page.evaluate(record => localStorage.setItem('snack-court-scoreboard', JSON.stringify(record)), legacy);
    await page.reload();
    const name = snacks.find(([id]) => id === choice)?.[1];
    await expect(page.getByRole('status')).toHaveText(name
      ? `Your vote for ${name} is saved.`
      : 'Your browser has not voted yet.');
    await expectBallot(page, choice);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('snack-court-scoreboard')))).toEqual(legacy);
    await page.reload();
    await expectBallot(page, choice);

    if (choice === null) {
      await page.getByRole('button', { name: 'Pick Kroketten' }).click();
      await expect(page.getByRole('status')).toHaveText('Your vote for Kroketten is saved.');
      await expectBallot(page, 'kroketten');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('snack-court-scoreboard')))).toEqual({
        choice: 'kroketten',
        totals: { chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 0, bitterballen: 0, kroketten: 1 },
      });
      await page.reload();
      await expectBallot(page, 'kroketten');
    }
  });
}

test('simultaneous tabs accept one vote from a legacy ballot, and a new tab restores it', async ({ context, page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('snack-court-scoreboard', JSON.stringify({
    choice: null, totals: { chips: 0, popcorn: 0, pretzels: 0 },
  })));
  await page.reload();
  const second = await context.newPage();
  await second.goto('/');
  await page.evaluate(() => new Promise(resolve => {
    navigator.locks.request('snack-court-scoreboard', async () => {
      resolve();
      await new Promise(release => { window.releaseScoreboardLock = release; });
    });
  }));
  await Promise.all([
    page.getByRole('button', { name: 'Pick Stroopwafels' }).click(),
    second.getByRole('button', { name: 'Pick Pretzels' }).click(),
  ]);
  await page.evaluate(() => window.releaseScoreboardLock());
  await expect(page.getByRole('status')).toContainText('is saved');
  await expect(second.getByRole('status')).toHaveText(await page.getByRole('status').textContent());
  const third = await context.newPage();
  await third.goto('/');
  await expect(third.getByRole('status')).toHaveText(await page.getByRole('status').textContent());
  const scores = await third.locator('.score strong').allTextContents();
  expect(scores.filter(score => score === '1')).toHaveLength(1);
  expect(scores.filter(score => score === '0')).toHaveLength(5);
});

test('a failed coordination request disables voting with an explanation', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.locks.request = () => Promise.reject(new Error('lock failure'));
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('coordination');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeDisabled();
  await expect(page.getByRole('listitem').filter({ hasText: 'Popcorn' })).toContainText('0');
});

test('a damaged record appearing after load is not overwritten by a vote', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('snack-court-scoreboard', 'damaged'));
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('snack-court-scoreboard'))).toBe('damaged');
});
test('missing safe coordination disables voting before a choice', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('coordination');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeDisabled();
});

test('blocked storage fails closed', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
  });
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('storage');
  await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeDisabled();
});

test('failed write does not claim or display a saved vote', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pick Popcorn' }).click();
  await expect(page.getByRole('status')).toContainText('could not be saved');
  await expect(page.getByRole('listitem').filter({ hasText: 'Popcorn' })).toContainText('0');
  await expect(page.getByRole('button', { name: 'Pick Pretzels' })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('status')).toContainText('has not voted');
});

const sixZeroTotals = { chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 0, bitterballen: 0, kroketten: 0 };

test('a saved six-snack record with no choice still allows a vote', async ({ page }) => {
  await page.addInitScript(totals => localStorage.setItem('snack-court-scoreboard', JSON.stringify({
    choice: null, totals,
  })), sixZeroTotals);
  await page.goto('/');
  await expectBallot(page, null);
  await page.getByRole('button', { name: 'Pick Bitterballen' }).click();
  await expect(page.getByRole('status')).toHaveText('Your vote for Bitterballen is saved.');
  await expectBallot(page, 'bitterballen');
});

for (const [description, raw] of [
  ['malformed JSON', '{not json'],
  ['an array record', '[]'],
  ['array totals', JSON.stringify({ choice: null, totals: [0, 0, 0, 0, 0, 0] })],
  ['two legacy votes', JSON.stringify({ choice: 'popcorn', totals: { chips: 1, popcorn: 1, pretzels: 0 } })],
  ['a non-string choice', JSON.stringify({ choice: ['popcorn'], totals: { chips: 0, popcorn: 0, pretzels: 0 } })],
  ['an unknown choice', JSON.stringify({ choice: 'unknown', totals: sixZeroTotals })],
  ['a prototype-name choice', JSON.stringify({ choice: 'constructor', totals: sixZeroTotals })],
  ['an unknown total', JSON.stringify({ choice: null, totals: { ...sixZeroTotals, unknown: 0 } })],
  ['an unknown record field', JSON.stringify({ choice: null, totals: sixZeroTotals, extra: true })],
  ['missing choice', JSON.stringify({ totals: sixZeroTotals })],
  ['a partially expanded lineup', JSON.stringify({
    choice: null, totals: { chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 0 },
  })],
  ['a missing current total', JSON.stringify({
    choice: null, totals: { chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 0, bitterballen: 0 },
  })],
  ['a new choice in a legacy lineup', JSON.stringify({
    choice: 'kroketten', totals: { chips: 0, popcorn: 0, pretzels: 0 },
  })],
  ['a choice with no vote', JSON.stringify({ choice: 'bitterballen', totals: sixZeroTotals })],
  ['a vote without a choice', JSON.stringify({ choice: null, totals: { ...sixZeroTotals, kroketten: 1 } })],
  ['two current votes', JSON.stringify({
    choice: 'stroopwafels', totals: { ...sixZeroTotals, stroopwafels: 1, bitterballen: 1 },
  })],
  ['a nonnumeric total', JSON.stringify({ choice: 'kroketten', totals: { ...sixZeroTotals, kroketten: '1' } })],
]) {
  test(`invalid stored record fails closed without being overwritten: ${description}`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('snack-court-scoreboard', value), raw);
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
    await expect(page.getByRole('button', { name: 'Pick Popcorn' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Pick Kroketten' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Reset unreadable scoreboard' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeHidden();
    await expect(page.locator('.score strong')).toHaveText(['—', '—', '—', '—', '—', '—']);
    expect(await page.evaluate(() => localStorage.getItem('snack-court-scoreboard'))).toBe(raw);
  });
}

test('saved vote survives a new browser session with retained storage', async ({ browser }) => {
  const first = await browser.newContext();
  const page = await first.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Pick Stroopwafels' }).click();
  await expect(page.getByRole('status')).toContainText('Stroopwafels');
  const storageState = await first.storageState();
  await first.close();
  const next = await browser.newContext({ storageState });
  const returned = await next.newPage();
  await returned.goto('/');
  await expect(returned.getByRole('status')).toContainText('Stroopwafels');
  await expect(returned.getByRole('button', { name: 'Pick Potato chips' })).toBeDisabled();
  await next.close();
});

for (const [index, [id, name]] of snacks.entries()) {
  test(`keyboard voting selects ${name} on a narrow screen`, async ({ page }) => {
    await page.setViewportSize({ width: 280, height: 700 });
    await page.goto('/');
    await page.keyboard.press('Tab');
    for (let position = 0; position <= index; position++) await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: `Pick ${name}` })).toBeFocused();
    await page.keyboard.press(index % 2 === 0 ? 'Enter' : 'Space');
    await expect(page.getByRole('status')).toHaveText(`Your vote for ${name} is saved.`);
    await expect(page.locator(`[data-snack="${id}"] .score strong`)).toHaveText('1');
    await expect(page.locator(`[data-snack="${id}"] .chosen`)).toBeVisible();
  });
}

test('all six snacks can be reached by keyboard on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/');
  for (const width of [320, 280]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await page.locator('.snack').evaluateAll(rows => rows.every(row => {
      const name = row.querySelector('.snack-name');
      const score = row.querySelector('.score').getBoundingClientRect();
      const button = row.querySelector('button').getBoundingClientRect();
      return name.scrollWidth <= name.clientWidth && score.right <= button.left &&
        button.left >= 0 && button.right <= innerWidth;
    }))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.keyboard.press('Tab');
  for (const snack of ['Potato chips', 'Popcorn', 'Pretzels', 'Stroopwafels', 'Bitterballen', 'Kroketten']) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: `Pick ${snack}` })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Kroketten');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
