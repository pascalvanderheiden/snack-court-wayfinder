const { test, expect } = require('./fixtures');

const snacks = [
  ['chips', 'Potato chips'],
  ['popcorn', 'Popcorn'],
  ['pretzels', 'Pretzels'],
  ['stroopwafels', 'Stroopwafels'],
  ['bitterballen', 'Bitterballen'],
  ['kroketten', 'Kroketten'],
  ['magwinya', 'Magwinya'],
  ['phaphatha', 'Phaphatha'],
  ['fried-mopane-worms', 'Fried mopane worms'],
];
const threeZeroTotals = { chips: 0, popcorn: 0, pretzels: 0 };
const sixZeroTotals = { ...threeZeroTotals, stroopwafels: 0, bitterballen: 0, kroketten: 0 };
const nineZeroTotals = Object.fromEntries(snacks.map(([id]) => [id, 0]));

async function storedRecord(page) {
  return page.evaluate(() => localStorage.getItem('snack-court-scoreboard'));
}

async function expectBallot(page, choice) {
  const scoreboard = page.getByRole('list', { name: 'Snack scoreboard' });
  await expect(scoreboard.getByRole('listitem')).toHaveCount(9);
  await expect(scoreboard.getByRole('button')).toHaveCount(9);
  for (const [id, name] of snacks) {
    const row = scoreboard.getByRole('listitem').and(page.locator(`[data-snack="${id}"]`));
    await expect(row).toHaveCount(1);
    await expect(row.locator('.snack-name')).toContainText(name);
    await expect(row.locator('.score strong')).toHaveText(choice === id ? '1' : '0');
    const pick = row.getByRole('button', { name: `Pick ${name}`, exact: true });
    if (choice === id) {
      await expect(pick).toBeDisabled();
    } else {
      await expect(pick).toBeEnabled();
    }
    if (choice === id) {
      await expect(row.getByText('Your pick')).toBeVisible();
    } else {
      await expect(row.getByText('Your pick')).toBeHidden();
    }
  }
}

async function expectSavedVote(page, id, name) {
  await expect(page.getByRole('status')).toContainText(`Your vote for ${name} is saved.`);
  await expectBallot(page, id);
  expect(JSON.parse(await storedRecord(page))).toEqual({
    choice: id,
    totals: { ...nineZeroTotals, [id]: 1 },
    selectionDay: '2026-12-14',
    snackDate: '2026-12-15',
  });
}

test('a snack choice can be replaced repeatedly without accumulating votes', async ({ page }) => {
  await page.goto('/');
  for (const [id, name] of [snacks[0], snacks[1], snacks[0]]) {
    await page.getByRole('button', { name: `Pick ${name}`, exact: true }).click();
    await expectSavedVote(page, id, name);
  }
  await page.reload();
  await expectSavedVote(page, 'chips', 'Potato chips');
});

test('a fresh browser shows exactly nine snacks with accessible Pick controls', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'The scoreboard.' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Your browser has not voted yet.');
  await expectBallot(page, null);
});

for (const [id, name] of snacks) {
  test(`one ${name} vote is saved despite repeated clicks and survives reload`, async ({ page }) => {
    await page.goto('/');
    const pick = page.getByRole('button', { name: `Pick ${name}`, exact: true });
    await pick.dblclick({ force: true });
    await expectSavedVote(page, id, name);
    await page.reload();
    await expectSavedVote(page, id, name);
  });
}

for (const [lineup, totals, nextId, nextName] of [
  ['original three-snack', threeZeroTotals, 'kroketten', 'Kroketten'],
  ['Dutch six-snack', sixZeroTotals, 'magwinya', 'Magwinya'],
]) {
  for (const choice of [null, ...Object.keys(totals)]) {
    test(`the ${lineup} record with ${choice || 'no'} choice is read without rewriting it`, async ({ page }) => {
      const raw = JSON.stringify({ totals: choice ? { ...totals, [choice]: 1 } : totals, choice }, null, 2);
      await page.goto('/');
      await page.evaluate(value => localStorage.setItem('snack-court-scoreboard', value), raw);
      await page.reload();

      const name = snacks.find(([id]) => id === choice)?.[1];
      await expect(page.getByRole('status')).toContainText(name
        ? `Your vote for ${name} is saved.`
        : 'Your browser has not voted yet.');
      await expectBallot(page, choice);
      expect(await storedRecord(page)).toBe(raw);

      await page.getByRole('button', { name: `Pick ${nextName}`, exact: true }).click();
      await expectSavedVote(page, nextId, nextName);
      await page.reload();
      await expectSavedVote(page, nextId, nextName);
    });
  }
}

test('simultaneous tabs serialize replacements from a legacy ballot, and a new tab restores it', async ({ context, page }) => {
  const legacy = JSON.stringify({ choice: null, totals: threeZeroTotals });
  await page.goto('/');
  await page.evaluate(value => localStorage.setItem('snack-court-scoreboard', value), legacy);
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
    page.getByRole('button', { name: 'Pick Magwinya' }).click(),
    second.getByRole('button', { name: 'Pick Pretzels' }).click(),
  ]);
  expect(await storedRecord(page)).toBe(legacy);
  const { choice } = await page.evaluate(() => {
    window.releaseScoreboardLock();
    return navigator.locks.request('snack-court-scoreboard', () =>
      JSON.parse(localStorage.getItem('snack-court-scoreboard')));
  });
  expect(['magwinya', 'pretzels']).toContain(choice);
  const name = snacks.find(([id]) => id === choice)[1];
  await expectSavedVote(page, choice, name);
  await expectSavedVote(second, choice, name);
  const third = await context.newPage();
  await third.goto('/');
  await expectSavedVote(third, choice, name);
});

test('keyboard activation replaces a saved choice and duplicate clicks keep one vote', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pick Potato chips', exact: true }).click();
  await expectSavedVote(page, 'chips', 'Potato chips');
  const popcorn = page.getByRole('button', { name: 'Pick Popcorn', exact: true });
  await popcorn.focus();
  await page.keyboard.press('Space');
  await expectSavedVote(page, 'popcorn', 'Popcorn');
  const chips = page.getByRole('button', { name: 'Pick Potato chips', exact: true });
  await chips.focus();
  await page.keyboard.press('Enter');
  await expectSavedVote(page, 'chips', 'Potato chips');
  await popcorn.dblclick({ force: true });
  await expectSavedVote(page, 'popcorn', 'Popcorn');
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
  expect(await storedRecord(page)).toBe('damaged');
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

const eightTotals = { ...sixZeroTotals, magwinya: 0, phaphatha: 0 };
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
  ['a missing Dutch total', JSON.stringify({
    choice: null, totals: { chips: 0, popcorn: 0, pretzels: 0, stroopwafels: 0, bitterballen: 0 },
  })],
  ['only one of the Botswana totals', JSON.stringify({
    choice: null, totals: { ...sixZeroTotals, phaphatha: 0 },
  })],
  ['a missing current total', JSON.stringify({ choice: null, totals: eightTotals })],
  ['a same-size lineup with an unexpected total', JSON.stringify({
    choice: null, totals: { ...eightTotals, unknown: 0 },
  })],
  ['a new choice in a legacy lineup', JSON.stringify({
    choice: 'kroketten', totals: { chips: 0, popcorn: 0, pretzels: 0 },
  })],
  ['a Botswana choice in the Dutch lineup', JSON.stringify({ choice: 'magwinya', totals: sixZeroTotals })],
  ['a choice with no vote', JSON.stringify({ choice: 'bitterballen', totals: sixZeroTotals })],
  ['a vote without a choice', JSON.stringify({ choice: null, totals: { ...sixZeroTotals, kroketten: 1 } })],
  ['two Dutch-lineup votes', JSON.stringify({
    choice: 'stroopwafels', totals: { ...sixZeroTotals, stroopwafels: 1, bitterballen: 1 },
  })],
  ['a vote on the wrong snack', JSON.stringify({
    choice: 'magwinya', totals: { ...nineZeroTotals, phaphatha: 1 },
  })],
  ['two current votes', JSON.stringify({
    choice: 'magwinya', totals: { ...nineZeroTotals, magwinya: 1, phaphatha: 1 },
  })],
  ['a nonnumeric total', JSON.stringify({ choice: 'kroketten', totals: { ...sixZeroTotals, kroketten: '1' } })],
]) {
  test(`invalid stored record fails closed without being overwritten: ${description}`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('snack-court-scoreboard', value), raw);
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
    const picks = page.getByRole('button', { name: /^Pick / });
    await expect(picks).toHaveCount(9);
    for (const pick of await picks.all()) await expect(pick).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Reset unreadable scoreboard' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeHidden();
    await expect(page.locator('.score strong')).toHaveText(Array(9).fill('—'));
    await expect(page.locator('.chosen:visible')).toHaveCount(0);
    expect(await storedRecord(page)).toBe(raw);
  });
}

test('saved vote survives a new browser session with retained storage', async ({ browser }) => {
  const first = await browser.newContext({ timezoneId: 'UTC', locale: 'en-US' });
  await first.clock.install({ time: new Date('2026-12-14T12:00:00Z') });
  const page = await first.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Pick Stroopwafels' }).click();
  await expect(page.getByRole('status')).toContainText('Stroopwafels');
  const storageState = await first.storageState();
  await first.close();
  const next = await browser.newContext({ storageState, timezoneId: 'UTC', locale: 'en-US' });
  await next.clock.install({ time: new Date('2026-12-14T12:00:00Z') });
  const returned = await next.newPage();
  await returned.goto('/');
  await expect(returned.getByRole('status')).toContainText('Stroopwafels');
  await expect(returned.getByRole('button', { name: 'Pick Potato chips' })).toBeEnabled();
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
    await expect(page.getByRole('status')).toContainText(`Your vote for ${name} is saved.`);
    await expect(page.locator(`[data-snack="${id}"] .score strong`)).toHaveText('1');
    await expect(page.locator(`[data-snack="${id}"] .chosen`)).toBeVisible();
  });
}

async function expectScoreboardFits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const clipped = await page.locator('.snack').evaluateAll(rows => rows.filter(row => {
    const name = row.querySelector('.snack-name');
    const score = row.querySelector('.score').getBoundingClientRect();
    const button = row.querySelector('button').getBoundingClientRect();
    const label = name.getBoundingClientRect();
    if (name.scrollWidth > name.clientWidth || label.right > score.left ||
        score.right > button.left || button.left < 0 || button.right > innerWidth) return true;
    if (row.dataset.snack !== 'fried-mopane-worms') return false;

    const bounds = row.getBoundingClientRect();
    const chosen = name.querySelector('.chosen:not([hidden])');
    const range = document.createRange();
    for (const text of [name.firstChild, chosen?.firstChild].filter(Boolean)) {
      for (const word of text.textContent.matchAll(/\S+/g)) {
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const rects = range.getClientRects();
        if (rects.length !== 1) return true;
        const { left, right, top, bottom } = rects[0];
        if (left < label.left - 1 || right > label.right + 1 ||
            top < bounds.top - 1 || bottom > bounds.bottom + 1) return true;
      }
    }
    return false;
  }).map(row => row.dataset.snack));
  expect(clipped).toEqual([]);
}

for (const width of [280, 320, 1280]) {
  test(`all nine picks are reachable and the long name fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    await expectScoreboardFits(page);
    await page.keyboard.press('Tab');
    for (const [, name] of snacks) {
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: `Pick ${name}`, exact: true })).toBeFocused();
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('Your vote for Fried mopane worms is saved.');
    await expect(page.locator('[data-snack="fried-mopane-worms"]').getByText('Your pick')).toBeVisible();
    await expectScoreboardFits(page);
  });
}
