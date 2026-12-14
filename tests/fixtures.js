const { test: base, expect } = require('@playwright/test');

const test = base.extend({
  context: async ({ context }, use) => {
    await context.clock.install({ time: new Date('2026-12-14T12:00:00Z') });
    await use(context);
  },
});

test.use({ timezoneId: 'UTC', locale: 'en-US' });

module.exports = { test, expect };
