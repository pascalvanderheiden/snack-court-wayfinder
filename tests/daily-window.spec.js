const { test, expect } = require('@playwright/test');

const STORAGE_KEY = 'snack-court-scoreboard';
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
const zeroTotals = Object.fromEntries(snacks.map(([id]) => [id, 0]));

test.use({ timezoneId: 'UTC', locale: 'en-US' });

function datedRecord(choice, selectionDay = '2026-12-14', snackDate = '2026-12-15') {
  return { choice, totals: { ...zeroTotals, [choice]: 1 }, selectionDay, snackDate };
}

async function stored(page) {
  return page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
}

async function openAt(context, page, instant) {
  const time = new Date(instant);
  await context.clock.install({ time: new Date(time.getTime() - 1000) });
  await context.clock.pauseAt(time);
  await page.goto('/');
}

async function seed(page, record) {
  const raw = typeof record === 'string' ? record : JSON.stringify(record, null, 2);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: STORAGE_KEY, value: raw });
  await page.reload();
  return raw;
}

async function expectBoard(page, choice) {
  await expect(page.locator('.score strong')).toHaveText(snacks.map(([id]) => id === choice ? '1' : '0'));
  await expect(page.locator('.chosen:visible')).toHaveCount(choice ? 1 : 0);
  for (const [id] of snacks) {
    const row = page.locator(`[data-snack="${id}"]`);
    if (id === choice) {
      await expect(row.locator('.chosen')).toBeVisible();
      await expect(row.getByRole('button')).toBeDisabled();
    } else {
      await expect(row.locator('.chosen')).toBeHidden();
      await expect(row.getByRole('button')).toBeEnabled();
    }
  }
}

async function expectTomorrow(page, date) {
  await expect(page.locator('#selection-window')).toContainText(`tomorrow, ${date}`);
  await expect(page.locator('#selection-window')).toContainText('midnight in your timezone');
  await expect(page.getByRole('status')).toContainText(date);
}

async function expectSaved(page, choice, selectionDay, snackDate, humanDate) {
  const name = snacks.find(([id]) => id === choice)[1];
  await expect(page.getByRole('status')).toContainText(`Your vote for ${name} is saved.`);
  await expect(page.getByRole('status')).toContainText('midnight in your timezone');
  await expectTomorrow(page, humanDate);
  await expectBoard(page, choice);
  expect(JSON.parse(await stored(page))).toEqual(datedRecord(choice, selectionDay, snackDate));
}

async function holdLock(page) {
  await page.evaluate(() => new Promise(resolve => {
    navigator.locks.request('snack-court-scoreboard', async () => {
      resolve();
      await new Promise(release => { window.releaseDailyLock = release; });
    });
  }));
}

async function releaseAndDrain(page) {
  return page.evaluate(() => {
    window.releaseDailyLock();
    return navigator.locks.request('snack-court-scoreboard', () =>
      localStorage.getItem('snack-court-scoreboard'));
  });
}

test('same-day choices replace one vote, persist calendar dates, and survive reload', async ({ context, page }) => {
  await openAt(context, page, '2026-12-14T12:00:00Z');
  await expectTomorrow(page, 'Tuesday, December 15, 2026');
  await expectBoard(page, null);
  for (const [id, name] of [snacks[0], snacks[1], snacks[0]]) {
    await page.getByRole('button', { name: `Pick ${name}`, exact: true }).click();
    await expectSaved(page, id, '2026-12-14', '2026-12-15', 'Tuesday, December 15, 2026');
  }
  await page.reload();
  await expectSaved(page, 'chips', '2026-12-14', '2026-12-15', 'Tuesday, December 15, 2026');
});

test('an open page rolls over midnight without rewriting the closed choice', async ({ context, page }) => {
  await openAt(context, page, '2026-12-14T23:59:59Z');
  const raw = await seed(page, datedRecord('popcorn'));
  await expectBoard(page, 'popcorn');
  await context.clock.runFor(1000);
  await expectBoard(page, null);
  await expectTomorrow(page, 'Wednesday, December 16, 2026');
  await expect(page.getByRole('status')).toContainText('previous selection day is closed');
  expect(await stored(page)).toBe(raw);
  await page.reload();
  await expectBoard(page, null);
  expect(await stored(page)).toBe(raw);
  await page.getByRole('button', { name: 'Pick Popcorn', exact: true }).click();
  await expectSaved(page, 'popcorn', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
});

for (const event of ['focus', 'visibilitychange']) {
  test(`a suspended page refreshes its local day on ${event}`, async ({ context, page }) => {
    await openAt(context, page, '2026-12-14T20:00:00Z');
    const raw = await seed(page, datedRecord('chips'));
    await expectBoard(page, 'chips');
    await context.clock.setSystemTime(new Date('2026-12-15T09:00:00Z'));
    await page.evaluate(type => {
      if (type === 'focus') window.dispatchEvent(new Event(type));
      else document.dispatchEvent(new Event(type));
    }, event);
    await expectBoard(page, null);
    await expectTomorrow(page, 'Wednesday, December 16, 2026');
    expect(await stored(page)).toBe(raw);
    await page.getByRole('button', { name: 'Pick Pretzels', exact: true }).click();
    await expectSaved(page, 'pretzels', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
  });
}

test('a write queued before midnight cannot change the closed day or retarget itself', async ({ context, page }) => {
  await openAt(context, page, '2026-12-14T23:59:59Z');
  const raw = await seed(page, datedRecord('chips'));
  const holder = await context.newPage();
  await holder.goto('/');
  await holdLock(holder);
  await page.getByRole('button', { name: 'Pick Popcorn', exact: true }).click();
  for (const pick of await page.getByRole('button', { name: /^Pick / }).all()) await expect(pick).toBeDisabled();
  await context.clock.runFor(1000);
  for (const pick of await page.getByRole('button', { name: /^Pick / }).all()) await expect(pick).toBeDisabled();
  expect(await releaseAndDrain(holder)).toBe(raw);
  await expect(page.getByRole('status')).toContainText('attempted pick was not saved');
  await expectTomorrow(page, 'Wednesday, December 16, 2026');
  await expectBoard(page, null);
  expect(await stored(page)).toBe(raw);
  await page.getByRole('button', { name: 'Pick Popcorn', exact: true }).click();
  await expectSaved(page, 'popcorn', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
});

test('the same instant uses different selection and snack dates in different user timezones', async ({ browser }) => {
  const instant = '2026-12-15T00:30:00Z';
  for (const [timezoneId, selectionDay, snackDate, humanDate] of [
    ['America/Los_Angeles', '2026-12-14', '2026-12-15', 'Tuesday, December 15, 2026'],
    ['Asia/Tokyo', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026'],
  ]) {
    const context = await browser.newContext({ timezoneId, locale: 'en-US' });
    try {
      const page = await context.newPage();
      await openAt(context, page, instant);
      await expectTomorrow(page, humanDate);
      await page.getByRole('button', { name: 'Pick Magwinya', exact: true }).click();
      await expectSaved(page, 'magwinya', selectionDay, snackDate, humanDate);
      await page.reload();
      await expectSaved(page, 'magwinya', selectionDay, snackDate, humanDate);
    } finally {
      await context.close();
    }
  }
});

test.describe('daylight-saving local midnight', () => {
  test.use({ timezoneId: 'America/New_York' });

  for (const [label, instant, selectionDay, snackDate, nextSnackDate, humanDate, nextHumanDate, hours] of [
    ['23-hour spring day', '2026-03-08T05:00:00Z', '2026-03-08', '2026-03-09', '2026-03-10', 'Monday, March 9, 2026', 'Tuesday, March 10, 2026', 23],
    ['25-hour autumn day', '2026-11-01T04:00:00Z', '2026-11-01', '2026-11-02', '2026-11-03', 'Monday, November 2, 2026', 'Tuesday, November 3, 2026', 25],
  ]) {
    test(`a ${label} closes at the next local midnight, not after 24 hours`, async ({ context, page }) => {
      await openAt(context, page, instant);
      await page.getByRole('button', { name: 'Pick Potato chips', exact: true }).click();
      await expectSaved(page, 'chips', selectionDay, snackDate, humanDate);
      const raw = await stored(page);
      await context.clock.fastForward(hours * 60 * 60 * 1000 - 1);
      await expectBoard(page, 'chips');
      await expectTomorrow(page, humanDate);
      await context.clock.runFor(1);
      await expectBoard(page, null);
      await expectTomorrow(page, nextHumanDate);
      expect(await stored(page)).toBe(raw);
      await page.getByRole('button', { name: 'Pick Popcorn', exact: true }).click();
      await expectSaved(page, 'popcorn', snackDate, nextSnackDate, nextHumanDate);
    });
  }
});

for (const [instant, selectionDay, snackDate, humanDate, nextSnackDate, nextHumanDate] of [
  ['2026-01-31T23:59:59Z', '2026-01-31', '2026-02-01', 'Sunday, February 1, 2026', '2026-02-02', 'Monday, February 2, 2026'],
  ['2026-12-31T23:59:59Z', '2026-12-31', '2027-01-01', 'Friday, January 1, 2027', '2027-01-02', 'Saturday, January 2, 2027'],
  ['2028-02-28T23:59:59Z', '2028-02-28', '2028-02-29', 'Tuesday, February 29, 2028', '2028-03-01', 'Wednesday, March 1, 2028'],
]) {
  test(`local calendar dates cross ${selectionDay} without UTC slicing or day overflow`, async ({ context, page }) => {
    await openAt(context, page, instant);
    await page.getByRole('button', { name: 'Pick Potato chips', exact: true }).click();
    await expectSaved(page, 'chips', selectionDay, snackDate, humanDate);
    await context.clock.runFor(1000);
    await expectBoard(page, null);
    await expectTomorrow(page, nextHumanDate);
    await page.getByRole('button', { name: 'Pick Pretzels', exact: true }).click();
    await expectSaved(page, 'pretzels', snackDate, nextSnackDate, nextHumanDate);
  });
}

test.describe('live timezone changes', () => {
  test.use({ timezoneId: undefined });

  test('a timezone change refreshes a suspended page and requires a new-day choice', async ({ context, page }) => {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
    await openAt(context, page, '2026-12-14T23:30:00Z');
    const raw = await seed(page, datedRecord('chips'));
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expectBoard(page, null);
    await expectTomorrow(page, 'Wednesday, December 16, 2026');
    expect(await stored(page)).toBe(raw);
    await page.getByRole('button', { name: 'Pick Phaphatha', exact: true }).click();
    await expectSaved(page, 'phaphatha', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
  });
});

test('a future-day record stays inactive and unchanged until an explicit current-day save', async ({ context, page }) => {
  await openAt(context, page, '2026-12-14T12:00:00Z');
  const raw = await seed(page, datedRecord('popcorn', '2026-12-15', '2026-12-16'));
  await expectBoard(page, null);
  await expectTomorrow(page, 'Tuesday, December 15, 2026');
  await expect(page.getByRole('status')).toContainText('different selection day');
  expect(await stored(page)).toBe(raw);
  await page.reload();
  await expectBoard(page, null);
  expect(await stored(page)).toBe(raw);
  const second = await context.newPage();
  await second.goto('/');
  await second.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: STORAGE_KEY,
    value: JSON.stringify(datedRecord('pretzels', '2026-12-16', '2026-12-17')),
  });
  await expectBoard(page, null);
  await expect(page.getByRole('status')).toContainText('different selection day');
  expect(JSON.parse(await stored(page))).toEqual(datedRecord('pretzels', '2026-12-16', '2026-12-17'));
  await page.getByRole('button', { name: 'Pick Popcorn', exact: true }).click();
  await expectSaved(page, 'popcorn', '2026-12-14', '2026-12-15', 'Tuesday, December 15, 2026');
  await expectSaved(second, 'popcorn', '2026-12-14', '2026-12-15', 'Tuesday, December 15, 2026');
});

for (const size of [3, 6, 9]) {
  test(`an undated ${size}-snack legacy choice stays untouched until a successful dated replacement`, async ({ context, page }) => {
    await openAt(context, page, '2026-12-14T12:00:00Z');
    const totals = Object.fromEntries(snacks.slice(0, size).map(([id]) => [id, id === 'popcorn' ? 1 : 0]));
    const raw = await seed(page, JSON.stringify({ totals, choice: 'popcorn' }, null, 2));
    await expectBoard(page, 'popcorn');
    await expectTomorrow(page, 'Tuesday, December 15, 2026');
    expect(await stored(page)).toBe(raw);
    await page.reload();
    expect(await stored(page)).toBe(raw);
    await page.getByRole('button', { name: 'Pick Fried mopane worms', exact: true }).click();
    await expectSaved(page, 'fried-mopane-worms', '2026-12-14', '2026-12-15', 'Tuesday, December 15, 2026');
  });
}

const valid = datedRecord('popcorn');
for (const [label, record] of [
  ['missing snack date', { choice: valid.choice, totals: valid.totals, selectionDay: valid.selectionDay }],
  ['missing selection day', { choice: valid.choice, totals: valid.totals, snackDate: valid.snackDate }],
  ['non-calendar selection day', { ...valid, selectionDay: '2026-02-30', snackDate: '2026-03-03' }],
  ['non-calendar snack date', { ...valid, selectionDay: '2026-02-28', snackDate: '2026-02-29' }],
  ['invalid month', { ...valid, selectionDay: '2026-13-14' }],
  ['un-padded date', { ...valid, selectionDay: '2026-2-14' }],
  ['timestamp instead of calendar date', { ...valid, selectionDay: '2026-12-14T00:00:00Z' }],
  ['non-string date', { ...valid, selectionDay: 20261214 }],
  ['null metadata', { ...valid, selectionDay: null, snackDate: null }],
  ['same-day snack date', { ...valid, snackDate: '2026-12-14' }],
  ['two-days-later snack date', { ...valid, snackDate: '2026-12-16' }],
  ['extra dated metadata', { ...valid, timezone: 'UTC' }],
]) {
  test(`invalid dated metadata is blocked without rewriting storage: ${label}`, async ({ context, page }) => {
    await openAt(context, page, '2026-12-14T12:00:00Z');
    const raw = await seed(page, record);
    await expect(page.getByRole('status')).toContainText('unreadable or inconsistent');
    await expect(page.getByRole('button', { name: 'Reset unreadable scoreboard' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeHidden();
    for (const pick of await page.getByRole('button', { name: /^Pick / }).all()) await expect(pick).toBeDisabled();
    await expect(page.locator('.score strong')).toHaveText(Array(9).fill('—'));
    await expect(page.locator('.chosen:visible')).toHaveCount(0);
    expect(await stored(page)).toBe(raw);
  });
}

test('a failed new-day save and Retry preserve the closed record until an explicit successful pick', async ({ context, page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    window.dailyWriteBlocked = false;
    Storage.prototype.setItem = function (key, value) {
      if (window.dailyWriteBlocked) throw new DOMException('full', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await openAt(context, page, '2026-12-15T09:00:00Z');
  const raw = await seed(page, datedRecord('chips'));
  await expectBoard(page, null);
  await page.evaluate(() => { window.dailyWriteBlocked = true; });
  await page.getByRole('button', { name: 'Pick Magwinya', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('could not be saved');
  await expect(page.getByRole('status')).not.toContainText('Your vote for Magwinya is saved.');
  expect(await stored(page)).toBe(raw);
  await expect(page.locator('.score strong')).toHaveText(Array(9).fill('0'));
  await expect(page.locator('.chosen:visible')).toHaveCount(0);
  for (const pick of await page.getByRole('button', { name: /^Pick / }).all()) await expect(pick).toBeDisabled();
  await page.evaluate(() => { window.dailyWriteBlocked = false; });
  await page.getByRole('button', { name: 'Retry' }).click();
  await expectBoard(page, null);
  await expectTomorrow(page, 'Wednesday, December 16, 2026');
  expect(await stored(page)).toBe(raw);
  await page.getByRole('button', { name: 'Pick Magwinya', exact: true }).click();
  await expectSaved(page, 'magwinya', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
});

test('daily tabs roll over, serialize replacements, and apply active-day rules to external storage', async ({ context, page }) => {
  await openAt(context, page, '2026-12-14T23:59:59Z');
  const raw = await seed(page, datedRecord('chips'));
  const second = await context.newPage();
  await second.goto('/');
  await expectBoard(second, 'chips');
  await context.clock.runFor(1000);
  for (const tab of [page, second]) {
    await expectBoard(tab, null);
    await expectTomorrow(tab, 'Wednesday, December 16, 2026');
  }
  expect(await stored(page)).toBe(raw);
  const holder = await context.newPage();
  await holder.goto('/');
  await holdLock(holder);
  await Promise.all([
    page.getByRole('button', { name: 'Pick Popcorn', exact: true }).click(),
    second.getByRole('button', { name: 'Pick Pretzels', exact: true }).click(),
  ]);
  const final = JSON.parse(await releaseAndDrain(holder));
  expect(['popcorn', 'pretzels']).toContain(final.choice);
  expect(final).toEqual(datedRecord(final.choice, '2026-12-15', '2026-12-16'));
  for (const tab of [page, second, holder]) {
    await expectSaved(tab, final.choice, '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
  }
  await holder.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: STORAGE_KEY, value: raw });
  for (const tab of [page, second]) {
    await expectBoard(tab, null);
    await expectTomorrow(tab, 'Wednesday, December 16, 2026');
    await expect(tab.getByRole('status')).toContainText('previous selection day is closed');
  }
  expect(await stored(page)).toBe(raw);
});

test('reset of invalid dated data recovers every tab into the current daily window', async ({ context, page }) => {
  await openAt(context, page, '2026-12-15T09:00:00Z');
  const raw = await seed(page, { ...datedRecord('chips'), snackDate: '2026-12-17' });
  const second = await context.newPage();
  await second.goto('/');
  for (const tab of [page, second]) {
    await expect(tab.getByRole('button', { name: 'Reset unreadable scoreboard' })).toBeVisible();
  }
  expect(await stored(page)).toBe(raw);
  await second.getByRole('button', { name: 'Reset unreadable scoreboard' }).click();
  for (const tab of [page, second]) {
    await expectBoard(tab, null);
    await expectTomorrow(tab, 'Wednesday, December 16, 2026');
    await expect(tab.getByRole('button', { name: 'Reset unreadable scoreboard' })).toBeHidden();
  }
  expect(await stored(page)).toBeNull();
  await page.getByRole('button', { name: 'Pick Kroketten', exact: true }).click();
  await expectSaved(second, 'kroketten', '2026-12-15', '2026-12-16', 'Wednesday, December 16, 2026');
});
