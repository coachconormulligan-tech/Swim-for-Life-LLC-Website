// Swim for Life: a backup every night, and a careful restore.
//
// This does not run on the website. It runs in Coach Conor's own Google account, at
// script.google.com, and saves to a private folder in his Google Drive. This file is a reference
// copy: changing it does nothing until it is pasted in there too. Setup and restore steps are in
// backup/README.txt.
//
// Choose one of these at the top of the Apps Script page, then click Run:
//   setUp            makes the first backup and turns on the nightly one. Safe to run again.
//   checkBackup      compares the newest backup with what is saved right now, lesson by lesson
//   previewRestore   lists what a restore would add. Changes nothing in the bookings.
//   restoreMissing   adds what the preview listed. Never overwrites or deletes anything.

// The backup to restore from: the date in its file name, such as '2026-12-22'. If that day has
// more than one, add the time too: '2026-12-22 0312'.
const RESTORE_FROM = '';

const PROJECT = 'swim-team-data-f8300';
const ACCOUNT = 'coach.conor.mulligan@gmail.com';
const FOLDER_NAME = 'Swim for Life backups';
const NIGHTLY_COPIES = 30;
const MONTHLY_COPIES = 12;
// Everything the site stores. If the site starts using another collection, add it here.
const COLLECTIONS = [
  { collectionId: 'swimLessons' },
  { collectionId: 'swimSlots' },
  { collectionId: 'swimSlotOwners' },
  { collectionId: 'swimFamilies' },
  { collectionId: 'swimBookings', allDescendants: true }
];
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const MAX_WRITES = 450; // saved together, all or nothing

// ---- What to run -------------------------------------------------------------------------
function setUp() {
  const me = Session.getEffectiveUser().getEmail();
  if (me !== ACCOUNT) throw new Error(`This is running as ${me}. Sign in as ${ACCOUNT} and set it up there, so the backups go to the right Google Drive.`);
  const saved = saveBackup_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'nightlyBackup').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('nightlyBackup').timeBased().everyDays(1).atHour(3).create();
  sendMonthlyEmail_(saved);
  console.log(`Done. Saved ${saved.lessons} lessons to "${saved.name}". A backup will now run every night between 3 and 4 AM.`);
}

function nightlyBackup() {
  const saved = saveBackup_();
  removeOldBackups_(saved.folderId);
  if (props_().getProperty('lastEmail') !== month_()) sendMonthlyEmail_(saved);
  // Said last, so the backup is made either way. Google emails Coach Conor when a run fails.
  if (saved.shared) throw new Error(`The backup was saved, but the Google Drive folder "${FOLDER_NAME}" is shared. It holds families' private details: open its Share settings and remove everyone else.`);
}

function checkBackup() {
  const file = listBackups_()[0];
  if (!file) throw new Error('There are no backups yet. Run setUp first.');
  const saved = readBackup_(file).documents, live = readEverything_().documents;
  const missing = Object.keys(live).filter(p => !saved[p]);
  const different = Object.keys(live).filter(p => saved[p] && !same_(saved[p], live[p]));
  const lessons = (paths) => paths.filter(isLesson_).length;
  console.log(`Checked "${file.name}".`);
  console.log(`Lessons saved on the site now: ${lessons(Object.keys(live))}. In the backup: ${lessons(Object.keys(saved))}.`);
  console.log(`Lessons missing from the backup: ${lessons(missing)}. Lessons that differ: ${lessons(different)}.`);
  console.log(`Other records missing: ${missing.length - lessons(missing)}. Other records that differ: ${different.length - lessons(different)}.`);
  console.log(missing.length + different.length === 0 ? 'The backup matches the site exactly.' : 'Anything booked or changed after the backup was made shows up here. Run setUp for a fresh backup, then check again.');
}

function previewRestore() {
  const file = chosenBackup_();
  const plan = planRestore_(readBackup_(file).documents, readEverything_().documents);
  const folder = folder_();
  // Names go in a private file in the backup folder, not in the log.
  list_(folder.id).filter(f => f.name.startsWith('Restore preview')).forEach(trash_);
  const name = `Restore preview ${stamp_()}.txt`;
  const preview = Drive.Files.create({ name, parents: [folder.id], mimeType: 'text/plain' },
    Utilities.newBlob(describe_(plan, file.name), 'text/plain', name), { fields: 'id' });
  props_().setProperty('preview', JSON.stringify({ backup: file.id, plan: fingerprint_(plan) }));
  console.log(`Nothing has been changed. Read what would be added here: https://drive.google.com/file/d/${preview.id}/view`);
  console.log(`Lessons to add: ${plan.lessons.length}. Skipped because the time is taken: ${plan.skipped.length}. If the list looks right, run restoreMissing.`);
}

function restoreMissing() {
  const file = chosenBackup_();
  const seen = JSON.parse(props_().getProperty('preview') || '{}');
  if (seen.backup !== file.id) throw new Error('Run previewRestore first and read what it would add. Nothing was changed.');
  const plan = planRestore_(readBackup_(file).documents, readEverything_().documents);
  if (seen.plan !== fingerprint_(plan)) throw new Error('The bookings have changed since the preview. Run previewRestore again. Nothing was changed.');
  if (plan.groups.length === 0) { console.log('Nothing is missing, so there was nothing to add.'); return; }
  saveBackup_(); // how things were just before the restore
  props_().deleteProperty('preview');
  addAll_(plan.groups);
  const live = readEverything_().documents;
  const absent = [].concat(...plan.groups).filter(d => !live[d.path]);
  if (absent.length) throw new Error(`${absent.length} records are still missing. Run previewRestore again to see them.`);
  console.log(`Done. Added ${plan.lessons.length} lessons and ${plan.settings.length} other records. Nothing was overwritten or deleted, and no emails were sent.`);
}

// ---- Making a backup ---------------------------------------------------------------------
function saveBackup_() {
  const { documents, readTime } = readEverything_();
  const lessons = Object.keys(documents).filter(isLesson_).length;
  const folder = folder_();
  const name = `Swim for Life ${stamp_()} (${lessons} lessons).json`;
  const text = JSON.stringify({ project: PROJECT, readTime, lessons, documents }, null, 1);
  const file = Drive.Files.create({ name, parents: [folder.id], mimeType: 'application/json' },
    Utilities.newBlob(text, 'application/json', name), { fields: 'id' });
  if (download_(file.id) !== text) throw new Error(`"${name}" did not save correctly. Older backups were kept.`);
  return { name, lessons, folderId: folder.id, shared: folder.shared };
}

// Every document as { path: fields }, all from the same instant, so a booking made partway
// through can't be half saved. Firestore's own count has to agree with what arrived.
function readEverything_() {
  const documents = {};
  let readTime;
  COLLECTIONS.forEach(from => {
    const at = readTime ? { readTime } : {};
    const rows = firestore_('runQuery', { structuredQuery: { from: [from] }, ...at });
    readTime = readTime || rows[0].readTime;
    const found = rows.filter(r => r.document);
    found.forEach(r => { documents[r.document.name.slice(ROOT.length + 1)] = r.document.fields || {}; });
    const [count] = firestore_('runAggregationQuery', { structuredAggregationQuery: { structuredQuery: { from: [from] }, aggregations: [{ alias: 'n', count: {} }] }, readTime });
    const expected = Number(count.result.aggregateFields.n.integerValue);
    if (found.length !== expected) throw new Error(`Only ${found.length} of ${expected} records arrived from ${from.collectionId}.`);
  });
  return { documents, readTime };
}

function firestore_(method, body) {
  const response = UrlFetchApp.fetch(`https://firestore.googleapis.com/v1/${ROOT}:${method}`, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}`, 'x-goog-user-project': PROJECT },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  const answer = JSON.parse(response.getContentText() || '{}');
  const problem = [].concat(answer).find(a => a.error);
  if (response.getResponseCode() !== 200 || problem) {
    throw new Error(`The database refused (${response.getResponseCode()}): ${problem ? problem.error.message : 'no reason given'}`);
  }
  return answer;
}

// Keeps the newest 30, and the first of each month for the last 12 months. The rest go to the
// Google Drive trash, which empties itself after 30 days.
function removeOldBackups_(folderId) {
  const files = listBackups_(folderId);
  const firstOfMonth = {};
  files.forEach(f => { firstOfMonth[f.name.slice(14, 21)] = f; }); // newest first, so the earliest wins
  const months = Object.keys(firstOfMonth).sort().reverse().slice(0, MONTHLY_COPIES);
  const keep = new Set([...files.slice(0, NIGHTLY_COPIES), ...months.map(m => firstOfMonth[m])].map(f => f.id));
  files.filter(f => !keep.has(f.id)).forEach(trash_);
}

function sendMonthlyEmail_(saved) {
  MailApp.sendEmail(ACCOUNT, `Swim for Life backups are working (${saved.lessons} lessons)`,
    `The latest backup has ${saved.lessons} lessons, counting past and cancelled ones.\n\n` +
    `Backups are here: https://drive.google.com/drive/folders/${saved.folderId}\n\n` +
    'This email comes once a month. If it stops coming, the backups have stopped too.');
  props_().setProperty('lastEmail', month_());
}

// ---- Restoring ---------------------------------------------------------------------------
// Works out what is in the backup but not on the site. Changes nothing.
function planRestore_(saved, live) {
  const plan = { groups: [], lessons: [], skipped: [], different: [], times: [], settings: [], otherSettings: [], connections: [] };
  const holder = {}; // which lesson has each time
  const activeSlot = (f) => (value_(f.cancelled) ? null : `${value_(f.dateKey)}_${value_(f.time)}`);
  const liveLessons = Object.keys(live).filter(isLesson_);
  liveLessons.forEach(p => { const s = activeSlot(live[p]); if (s) holder[s] = p; });
  const adding = new Set();
  const add = (group, path, fields) => {
    if (live[path] || adding.has(path)) return;
    adding.add(path);
    group.push({ path, fields });
  };
  // A lesson's time has to be marked as taken, or someone else could book it.
  const markTaken = (group, slot, path) => {
    const [, familyId, , bookingId] = path.split('/');
    const [dateKey, time] = slot.split('_');
    const [y, m, d] = dateKey.split('-').map(Number);
    const text = (stringValue) => ({ stringValue });
    add(group, `swimSlots/${slot}`, {
      dateKey: text(dateKey), time: text(time), createdAt: { timestampValue: new Date().toISOString() },
      day: text(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
    });
    add(group, `swimSlotOwners/${slot}`, { familyId: text(familyId), bookingId: text(bookingId) });
  };

  // Lessons already on the site whose time isn't marked as taken
  liveLessons.forEach(path => {
    const slot = activeSlot(live[path]);
    if (!slot || live[`swimSlots/${slot}`]) return;
    const group = [];
    markTaken(group, slot, path);
    if (group.length) { plan.groups.push(group); plan.times.push(label_(live[path])); }
  });

  Object.keys(saved).filter(isLesson_).sort((a, b) => when_(saved[a]) - when_(saved[b])).forEach(path => {
    const lesson = saved[path];
    if (live[path]) {
      if (!same_(lesson, live[path])) plan.different.push(difference_(lesson, live[path]));
      return;
    }
    const slot = activeSlot(lesson);
    const owner = slot && live[`swimSlotOwners/${slot}`];
    if (slot && (holder[slot] || (owner && value_(owner.bookingId) !== path.split('/')[3]))) {
      plan.skipped.push(label_(lesson));
      return;
    }
    const group = [];
    add(group, path, lesson);
    if (slot) { holder[slot] = path; markTaken(group, slot, path); }
    plan.groups.push(group);
    plan.lessons.push(label_(lesson));
  });

  Object.keys(saved).filter(p => p.startsWith('swimLessons/')).forEach(path => {
    const name = path.split('/')[1];
    if (live[path]) { if (!same_(saved[path], live[path])) plan.otherSettings.push(name); return; }
    plan.groups.push([{ path, fields: saved[path] }]);
    plan.settings.push(name);
  });

  // Connected private pages are only listed. Coach Conor may have disconnected them on purpose,
  // and connecting them again would show one family another family's lessons.
  Object.keys(saved).filter(p => /^swimFamilies\/[^/]+$/.test(p) && !same_(saved[p], live[p])).forEach(path => {
    const names = Object.keys(saved).filter(p => isLesson_(p) && p.startsWith(path + '/')).map(p => value_(saved[p].swimmer1Name));
    plan.connections.push([...new Set(names)].join(', ') || 'a family with no lessons');
  });
  return plan;
}

function describe_(plan, name) {
  const section = (title, items) => (items.length ? `\n${title} (${items.length})\n${items.map(i => `  - ${i}\n`).join('')}` : '');
  return `What restoring from "${name}" would do. Nothing has been changed yet.\n` +
    (plan.groups.length ? '' : '\nNothing is missing, so nothing would be added.\n') +
    section('LESSONS THAT WOULD BE ADDED. Check for any you removed on purpose', plan.lessons) +
    section('OTHER RECORDS THAT WOULD BE ADDED', plan.settings) +
    section('LESSONS ALREADY ON THE SITE WHOSE TIME WOULD BE MARKED AS TAKEN AGAIN', plan.times) +
    '\n----- Not changed by the restore. Fix any of these by hand in the dashboard. -----\n' +
    section('LESSONS LEFT OUT because someone else now has that time', plan.skipped) +
    section('LESSONS THAT ARE DIFFERENT NOW. Usually these are normal changes', plan.different) +
    section('OTHER RECORDS THAT ARE DIFFERENT NOW', plan.otherSettings) +
    section('FAMILIES WHOSE CONNECTED PAGES ARE DIFFERENT NOW', plan.connections);
}

// Each lesson is saved together with its time, or not at all. "exists: false" makes Firestore
// refuse to write over anything, even something saved a moment ago.
function addAll_(groups) {
  const batches = [[]];
  groups.forEach(group => {
    if (batches[batches.length - 1].length + group.length > MAX_WRITES) batches.push([]);
    batches[batches.length - 1].push(...group);
  });
  batches.forEach((batch, i) => {
    try {
      firestore_('commit', { writes: batch.map(d => ({ update: { name: `${ROOT}/${d.path}`, fields: d.fields }, currentDocument: { exists: false } })) });
    } catch (e) {
      throw new Error(`${i ? 'Only part of the restore was saved' : 'Nothing was added'}. Run previewRestore again to see what is still missing. (${e.message})`);
    }
  });
}

const isLesson_ = (path) => /^swimFamilies\/[^/]+\/swimBookings\/[^/]+$/.test(path);
// The text, number, date or true/false inside one of Firestore's { stringValue: ... } wrappers
const value_ = (field) => (field ? Object.values(field)[0] : undefined);
const sorted_ = (key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const same_ = (a, b) => JSON.stringify(a, sorted_) === JSON.stringify(b, sorted_);
const fingerprint_ = (plan) => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([].concat(...plan.groups).map(d => d.path).sort())));

function when_(lesson) {
  const [y, m, d] = value_(lesson.dateKey).split('-').map(Number); // months count from 0
  const [clock, half] = value_(lesson.time).split(' ');
  const [h, min] = clock.split(':').map(Number);
  return Date.UTC(y, m, d, (h % 12) + (half === 'PM' ? 12 : 0), min);
}
function dayAndTime_(lesson) {
  return `${Utilities.formatDate(new Date(when_(lesson)), 'UTC', 'EEE, MMM d, yyyy')} ${value_(lesson.time)}${value_(lesson.cancelled) ? ' (cancelled)' : ''}`;
}
function label_(lesson) {
  const names = [value_(lesson.swimmer1Name), value_(lesson.swimmer2Name)].filter(Boolean).join(' and ');
  return `${dayAndTime_(lesson)}: ${names} (parent: ${value_(lesson.parentName) || 'not given'})`;
}
function difference_(before, now) {
  if (dayAndTime_(before) !== dayAndTime_(now)) return `${label_(before)}. Now: ${dayAndTime_(now)}`;
  const fields = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter(k => !same_(before[k], now[k]));
  return `${label_(before)}. Changed: ${fields.join(', ')}`;
}

// ---- Google Drive ------------------------------------------------------------------------
// This script can only see files it made itself, not the rest of the Drive.
function folder_() {
  const id = props_().getProperty('folderId');
  if (id) {
    try {
      const folder = Drive.Files.get(id, { fields: 'id,trashed,shared' });
      if (!folder.trashed) return folder;
    } catch (e) {
      if (!/not found/i.test(e.message)) throw e;
    }
  }
  const made = Drive.Files.create({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }, null, { fields: 'id,shared' });
  props_().setProperty('folderId', made.id);
  return made;
}
function list_(folderId) {
  return Drive.Files.list({ q: `'${folderId}' in parents and trashed = false`, pageSize: 1000, fields: 'files(id,name)' }).files || [];
}
// Newest first
function listBackups_(folderId) {
  return list_(folderId || folder_().id).filter(f => /^Swim for Life \d{4}-\d\d-\d\d \d{4} /.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
}
function chosenBackup_() {
  const all = listBackups_();
  const chosen = RESTORE_FROM ? all.filter(f => f.name.startsWith(`Swim for Life ${RESTORE_FROM}`)) : [];
  if (chosen.length === 1) return chosen[0];
  throw new Error(`Set RESTORE_FROM near the top of this script to one backup's date (add the time if a day has two), save, and run this again. Nothing was changed. Backups:\n${all.map(f => f.name).join('\n')}`);
}
function download_(id) {
  return UrlFetchApp.fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` } }).getContentText('UTF-8');
}
function readBackup_(file) {
  const backup = JSON.parse(download_(file.id));
  if (backup.project !== PROJECT || !backup.documents) throw new Error(`"${file.name}" is not a backup this script can read.`);
  return backup;
}
function trash_(file) { Drive.Files.update({ trashed: true }, file.id); }

function props_() { return PropertiesService.getScriptProperties(); }
function stamp_() { return Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd HHmm'); }
function month_() { return Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM'); }
