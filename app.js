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
const selectionGuidance = document.querySelector('#selection-window');
let busy = false;
let blocked = false;
let invalidRecord = false;
let resultsUnavailable = false;
let displayedRecord = emptyRecord();
let displayedSelectionDay = selectionWindow().selectionDay;
let rolloverTimer;
let rolloverNotice = false;
let failureMessage = '';

class InvalidRecordError extends Error {}
class CoordinationError extends Error {}

function emptyRecord() {
  return { choice: null, totals: Object.fromEntries(Object.keys(names).map(key => [key, 0])) };
}

function calendarKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseCalendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year === 0) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date
    : null;
}

function followingCalendarDay(day) {
  const date = parseCalendarDay(day);
  date.setUTCDate(date.getUTCDate() + 1);
  return calendarKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function selectionWindow() {
  const now = new Date();
  const selectionDay = calendarKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const snackDate = followingCalendarDay(selectionDay);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(12, 0, 0, 0);
  const targetLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(tomorrow);
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return { selectionDay, snackDate, targetLabel, midnight };
}

function windowSummary(window) {
  return `Tomorrow's snack: ${window.targetLabel}. You can change your pick until midnight in your timezone.`;
}

function updateSelectionWindow(window) {
  displayedSelectionDay = window.selectionDay;
  selectionGuidance.textContent = `Choose your snack for tomorrow, ${window.targetLabel}. Change your pick throughout today until midnight in your timezone.`;
  clearTimeout(rolloverTimer);
  rolloverTimer = setTimeout(refreshSelectionDay, Math.max(1, window.midnight.getTime() - Date.now()));
}

function activeRecord(record, window) {
  return !record.selectionDay || record.selectionDay === window.selectionDay ? record : emptyRecord();
}

function paintRecord(record, window) {
  const active = activeRecord(record, window);
  for (const row of rows) {
    const key = row.dataset.snack;
    row.querySelector('.score strong').textContent = active.totals[key];
    row.querySelector('.chosen').hidden = active.choice !== key;
    row.querySelector('button').disabled = busy || blocked || active.choice === key;
  }
  return active;
}

function refreshSelectionDay() {
  const window = selectionWindow();
  updateSelectionWindow(window);
  if (blocked) {
    if (!resultsUnavailable) paintRecord(displayedRecord, window);
    status.textContent = `${failureMessage} ${windowSummary(window)}`;
    return;
  }
  try {
    render(readRecord());
  } catch (error) {
    fail(error, true);
  }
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
      ![2, 4].includes(Object.keys(record).length) || !Object.hasOwn(record, 'choice') ||
      !Object.hasOwn(record, 'totals') || !record.totals ||
      typeof record.totals !== 'object' || Array.isArray(record.totals)) {
    throw new InvalidRecordError();
  }
  const dated = Object.hasOwn(record, 'selectionDay') && Object.hasOwn(record, 'snackDate');
  if (Object.keys(record).length !== (dated ? 4 : 2) ||
      (dated && (!parseCalendarDay(record.selectionDay) || !parseCalendarDay(record.snackDate) ||
        followingCalendarDay(record.selectionDay) !== record.snackDate))) {
    throw new InvalidRecordError();
  }
  const totalKeys = Object.keys(record.totals);
  const lineup = supportedLineups.find(keys =>
    totalKeys.length === keys.length && keys.every(key => Object.hasOwn(record.totals, key)));
  if (!lineup || !(record.choice === null || lineup.includes(record.choice)) ||
      !lineup.every(key => record.totals[key] === (record.choice === key ? 1 : 0))) {
    throw new InvalidRecordError();
  }
  const normalized = { choice: record.choice, totals: { ...emptyRecord().totals, ...record.totals } };
  return dated ? { ...normalized, selectionDay: record.selectionDay, snackDate: record.snackDate } : normalized;
}

function render(record) {
  resultsUnavailable = false;
  displayedRecord = record;
  const window = selectionWindow();
  updateSelectionWindow(window);
  const active = paintRecord(record, window);
  retryButton.hidden = true;
  resetButton.hidden = true;
  const savedStatus = active.choice
    ? `Your vote for ${names[active.choice]} is saved.`
    : 'Your browser has not voted yet.';
  const dayStatus = rolloverNotice
    ? 'The selection day changed. Your attempted pick was not saved. Choose again for tomorrow. '
    : record.selectionDay && record.selectionDay < window.selectionDay
      ? 'The previous selection day is closed. '
      : record.selectionDay && record.selectionDay > window.selectionDay
        ? 'Your saved choice belongs to a different selection day. '
        : '';
  status.textContent = `${dayStatus}${savedStatus} ${windowSummary(window)}`;
}

function fail(error, hideResults = false) {
  blocked = true;
  invalidRecord = error instanceof InvalidRecordError;
  resultsUnavailable = resultsUnavailable || invalidRecord || hideResults;
  for (const row of rows) {
    row.querySelector('button').disabled = true;
    if (resultsUnavailable) {
      row.querySelector('.score strong').textContent = '—';
      row.querySelector('.chosen').hidden = true;
    }
  }
  retryButton.hidden = error instanceof InvalidRecordError;
  resetButton.hidden = !(error instanceof InvalidRecordError);
  retryButton.disabled = busy;
  resetButton.disabled = busy;
  failureMessage = error instanceof InvalidRecordError
    ? 'Your saved scoreboard is unreadable or inconsistent. Voting is unavailable; your data has not been changed. Reset it only if you want to discard the unreadable data.'
    : error instanceof CoordinationError
      ? 'Safe vote coordination is unavailable. Voting is disabled; try again or use a supported browser.'
      : 'Browser storage is unavailable or your vote could not be saved. Voting is disabled; check storage permissions and try again.';
  const window = selectionWindow();
  updateSelectionWindow(window);
  if (!resultsUnavailable) paintRecord(displayedRecord, window);
  status.textContent = `${failureMessage} ${windowSummary(window)}`;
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
    fail(operationError || new CoordinationError(), true);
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
    fail(operationError || new CoordinationError(), true);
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
  const intendedDay = displayedSelectionDay;
  if (intendedDay !== selectionWindow().selectionDay) {
    rolloverNotice = true;
    refreshSelectionDay();
    return;
  }
  rolloverNotice = false;
  busy = true;
  for (const row of rows) row.querySelector('button').disabled = true;
  let operationError;
  let record;
  try {
    await navigator.locks.request(LOCK_NAME, async () => {
      try {
        if (blocked) return;
        const window = selectionWindow();
        const current = readRecord();
        if (intendedDay !== window.selectionDay) {
          rolloverNotice = true;
          record = current;
          return;
        }
        if (activeRecord(current, window).choice === choice) {
          record = current;
          return;
        }
        const next = { ...emptyRecord(), selectionDay: window.selectionDay, snackDate: window.snackDate };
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

window.addEventListener('focus', refreshSelectionDay);
window.addEventListener('pageshow', refreshSelectionDay);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshSelectionDay();
});

try {
  if (!navigator.locks || typeof navigator.locks.request !== 'function') throw new CoordinationError();
  render(readRecord());
} catch (error) {
  fail(error, true);
}
