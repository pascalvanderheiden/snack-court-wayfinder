'use strict';

const STORAGE_KEY = 'snack-court-scoreboard';
const LOCK_NAME = 'snack-court-scoreboard';
const lineupAdditions = [
  { chips: 'Potato chips', popcorn: 'Popcorn', pretzels: 'Pretzels' },
  { stroopwafels: 'Stroopwafels', bitterballen: 'Bitterballen', kroketten: 'Kroketten' },
  { magwinya: 'Magwinya', phaphatha: 'Phaphatha', 'fried-mopane-worms': 'Fried mopane worms' },
];
const names = Object.assign({}, ...lineupAdditions);
const supportedLineups = lineupAdditions.map((_, index) =>
  Object.keys(Object.assign({}, ...lineupAdditions.slice(0, index + 1))));
const rows = [...document.querySelectorAll('[data-snack]')];
const status = document.querySelector('[role="status"]');
const retryButton = document.querySelector('#retry');
const resetButton = document.querySelector('#reset');
let busy = false;
let blocked = false;
let invalidRecord = false;

class InvalidRecordError extends Error {}
class CoordinationError extends Error {}

function emptyRecord() {
  return { choice: null, totals: Object.fromEntries(Object.keys(names).map(key => [key, 0])) };
}

function readRecord() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return emptyRecord();
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw new InvalidRecordError();
  }
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      Object.keys(record).length !== 2 || !Object.hasOwn(record, 'choice') ||
      !Object.hasOwn(record, 'totals') || !record.totals ||
      typeof record.totals !== 'object' || Array.isArray(record.totals)) {
    throw new InvalidRecordError();
  }
  const totalKeys = Object.keys(record.totals);
  const lineup = supportedLineups.find(keys =>
    totalKeys.length === keys.length && keys.every(key => Object.hasOwn(record.totals, key)));
  if (!lineup || !(record.choice === null || lineup.includes(record.choice)) ||
      !lineup.every(key => record.totals[key] === (record.choice === key ? 1 : 0))) {
    throw new InvalidRecordError();
  }
  return { choice: record.choice, totals: { ...emptyRecord().totals, ...record.totals } };
}

function render(record) {
  retryButton.hidden = true;
  resetButton.hidden = true;
  for (const row of rows) {
    const key = row.dataset.snack;
    row.querySelector('.score strong').textContent = record.totals[key];
    row.querySelector('.chosen').hidden = record.choice !== key;
    row.querySelector('button').disabled = busy || blocked || record.choice === key;
  }
  status.textContent = record.choice
    ? `Your vote for ${names[record.choice]} is saved.`
    : 'Your browser has not voted yet.';
}

function fail(error) {
  blocked = true;
  invalidRecord = error instanceof InvalidRecordError;
  for (const row of rows) {
    row.querySelector('button').disabled = true;
    if (error instanceof InvalidRecordError) {
      row.querySelector('.score strong').textContent = '—';
      row.querySelector('.chosen').hidden = true;
    }
  }
  retryButton.hidden = error instanceof InvalidRecordError;
  resetButton.hidden = !(error instanceof InvalidRecordError);
  retryButton.disabled = busy;
  resetButton.disabled = busy;
  status.textContent = error instanceof InvalidRecordError
    ? 'Your saved scoreboard is unreadable or inconsistent. Voting is unavailable; your data has not been changed. Reset it only if you want to discard the unreadable data.'
    : error instanceof CoordinationError
      ? 'Safe vote coordination is unavailable. Voting is disabled; try again or use a supported browser.'
      : 'Browser storage is unavailable or your vote could not be saved. Voting is disabled; check storage permissions and try again.';
}

async function resetUnreadable() {
  if (busy) return;
  busy = true;
  resetButton.disabled = true;
  let operationError;
  let record;
  try {
    if (!navigator.locks || typeof navigator.locks.request !== 'function') throw new CoordinationError();
    await navigator.locks.request(LOCK_NAME, async () => {
      try {
        try {
          record = readRecord();
        } catch (error) {
          if (!(error instanceof InvalidRecordError)) throw error;
          localStorage.removeItem(STORAGE_KEY);
          record = readRecord();
        }
      } catch (error) {
        operationError = error;
        throw error;
      }
    });
    blocked = false;
  } catch {
    fail(operationError || new CoordinationError());
  } finally {
    busy = false;
    retryButton.disabled = false;
    resetButton.disabled = false;
  }
  if (record && !blocked) render(record);
}

resetButton.addEventListener('click', resetUnreadable);

async function retry() {
  if (busy) return;
  busy = true;
  retryButton.disabled = true;
  let operationError;
  let record;
  try {
    if (!navigator.locks || typeof navigator.locks.request !== 'function') throw new CoordinationError();
    await navigator.locks.request(LOCK_NAME, () => {
      try {
        record = readRecord();
      } catch (error) {
        operationError = error;
        throw error;
      }
    });
    blocked = false;
  } catch {
    fail(operationError || new CoordinationError());
  } finally {
    busy = false;
    retryButton.disabled = false;
    resetButton.disabled = false;
  }
  if (record && !blocked) render(record);
}

retryButton.addEventListener('click', retry);

async function vote(choice) {
  if (busy || blocked) return;
  busy = true;
  for (const row of rows) row.querySelector('button').disabled = true;
  let operationError;
  let record;
  try {
    await navigator.locks.request(LOCK_NAME, async () => {
      try {
        if (blocked) return;
        const current = readRecord();
        if (current.choice === choice) {
          record = current;
          return;
        }
        const next = emptyRecord();
        next.choice = choice;
        next.totals[choice] = 1;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        record = next;
      } catch (error) {
        operationError = error;
        throw error;
      }
    });
  } catch {
    fail(operationError || new CoordinationError());
  } finally {
    busy = false;
    retryButton.disabled = false;
    resetButton.disabled = false;
  }
  if (record && !blocked) render(record);
}

for (const row of rows) {
  row.querySelector('button').addEventListener('click', () => vote(row.dataset.snack));
}

try {
  if (!navigator.locks || typeof navigator.locks.request !== 'function') throw new CoordinationError();
  render(readRecord());
} catch (error) {
  fail(error);
}
