// Tests for Backup.gs, with a pretend database and Google Drive. Nothing real is touched.
// Run from the site's folder, on a Mac (it uses the JavaScript engine that comes with macOS):
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc backup/test.js
const source = read('backup/Backup.gs');
let db, drive, props, triggers, emails, log, user, nextId, onCommit, loseRow, spoilUpload;

const reset = () => { db = {}; drive = {}; props = {}; triggers = []; emails = []; log = []; user = 'coach.conor.mulligan@gmail.com'; nextId = 1; onCommit = null; loseRow = false; spoilUpload = false; };
const copy = (x) => JSON.parse(JSON.stringify(x));
const reply = (body, code = 200) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const ROOT_ = 'projects/swim-team-data-f8300/databases/(default)/documents/';
const inCollection = ({ collectionId, allDescendants }) => Object.keys(db).filter(p => { const s = p.split('/'); return s[s.length - 2] === collectionId && (allDescendants || s.length === 2); }).sort();

const fakes = {
  console: { log: (t) => log.push(t) },
  Session: { getEffectiveUser: () => ({ getEmail: () => user }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
  MailApp: { sendEmail: (...a) => emails.push(a) },
  ScriptApp: {
    getOAuthToken: () => 'token', getProjectTriggers: () => [...triggers], deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
    newTrigger: (name) => ({ timeBased() { return this; }, everyDays() { return this; }, atHour() { return this; }, create() { triggers.push({ getHandlerFunction: () => name }); } })
  },
  Utilities: {
    DigestAlgorithm: {}, computeDigest: (_, t) => t, base64Encode: t => t, newBlob: (text) => text,
    formatDate: (date, timeZone, f) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date).map(x => [x.type, x.value]));
      return f === 'yyyy-MM' ? `${p.year}-${p.month}` : f === 'yyyy-MM-dd HHmm' ? `${p.year}-${p.month}-${p.day} ${p.hour}${p.minute}` : `${p.year}-${p.month}-${p.day}`;
    }
  },
  Drive: { Files: {
    create: (f, text) => { const id = `f${nextId++}`; drive[id] = { ...f, id, trashed: false, shared: false, text: spoilUpload && text ? text.slice(0, -5) : text }; return copy(drive[id]); },
    get: (id) => { if (!drive[id]) throw new Error('File not found: ' + id); return copy(drive[id]); },
    update: (f, id) => Object.assign(drive[id], f),
    list: ({ q }) => ({ files: Object.values(drive).filter(f => !f.trashed && f.parents && f.parents[0] === q.split("'")[1]).map(copy) })
  } },
  UrlFetchApp: { fetch: (url, options) => {
    const file = /files\/(\w+)\?alt=media/.exec(url);
    if (file) return reply(drive[file[1]].text);
    const body = JSON.parse(options.payload), method = url.split(':').pop();
    if (method === 'runQuery') {
      const rows = inCollection(body.structuredQuery.from[0]).map(p => ({ document: { name: ROOT_ + p, fields: copy(db[p]) }, readTime: 'T' }));
      if (loseRow && rows.length > 1) rows.pop();
      return reply(rows.length ? rows : [{ readTime: 'T' }]);
    }
    if (method === 'runAggregationQuery') return reply([{ result: { aggregateFields: { n: { integerValue: String(inCollection(body.structuredAggregationQuery.structuredQuery.from[0]).length) } } } }]);
    if (method !== 'commit') throw new Error('Unknown request ' + method);
    if (onCommit) onCommit();
    const paths = body.writes.map(w => { if (!w.currentDocument || w.currentDocument.exists !== false) throw new Error('A write could overwrite something'); return w.update.name.slice(ROOT_.length); });
    if (new Set(paths).size !== paths.length || paths.some(p => db[p])) return reply({ error: { message: 'already exists' } }, 409);
    body.writes.forEach((w, i) => { db[paths[i]] = copy(w.update.fields); });
    return reply({});
  } }
};
// The script, set to restore from a given backup
const script = (restoreFrom = '') => new Function(...Object.keys(fakes),
  source.replace("RESTORE_FROM = ''", `RESTORE_FROM = '${restoreFrom}'`) + '\nreturn { setUp, nightlyBackup, checkBackup, previewRestore, restoreMissing };')(...Object.values(fakes));

const check = (ok, message) => { if (!ok) throw new Error(message); };
const same = (a, b, message) => check(JSON.stringify(a) === JSON.stringify(b), `${message}\n      expected ${JSON.stringify(b)}\n      got      ${JSON.stringify(a)}`);
const fails = (run, words) => { try { run(); } catch (e) { check(e.message.includes(words), `Wrong error: ${e.message}`); return; } throw new Error(`Should have stopped with "${words}"`); };
const s = (stringValue) => ({ stringValue });
const lesson = (family, id, dateKey, time, name, cancelled = false) => {
  db[`swimFamilies/${family}/swimBookings/${id}`] = { dateKey: s(dateKey), time: s(time), swimmer1Name: s(name), parentName: s(name + ' Parent'), price: { integerValue: '40' }, cancelled: { booleanValue: cancelled }, createdAt: { timestampValue: '2026-06-01T12:00:00.123456Z' } };
  if (cancelled) return;
  const [y, m, d] = dateKey.split('-').map(Number);
  db[`swimSlots/${dateKey}_${time}`] = { dateKey: s(dateKey), time: s(time), day: s(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`), createdAt: { timestampValue: '2026-06-01T12:00:00Z' } };
  db[`swimSlotOwners/${dateKey}_${time}`] = { familyId: s(family), bookingId: s(id) };
};
const start = () => {
  lesson('famA', 'a1', '2027-6-15', '4:00 PM', 'Amy');
  lesson('famA', 'a2', '2027-6-16', '4:00 PM', 'Amy');
  lesson('famB', 'b1', '2027-6-17', '3:30 PM', 'Ben');
  lesson('famB', 'b2', '2027-6-15', '3:30 PM', 'Ben', true);
  db['swimFamilies/famA'] = { linked: { arrayValue: { values: [s('famB')] } } };
  db['swimLessons/settings'] = { blockedDates: { arrayValue: {} } };
  db['swimLessons/bookingStatus'] = { open: { booleanValue: true } };
  db['swimLessons/paid'] = { data: { arrayValue: { values: [s('a1')] } } };
};
const A1 = 'swimFamilies/famA/swimBookings/a1';
const backups = () => Object.values(drive).filter(f => /^Swim for Life \d/.test(f.name) && !f.trashed);
const makeBackup = () => { script().setUp(); const [f] = backups(); f.name = f.name.replace(/\d{4}-\d\d-\d\d \d{4}/, '2026-01-05 0310'); };
const wipe = (pattern) => Object.keys(db).filter(p => pattern.test(p)).forEach(p => { delete db[p]; });
const preview = () => { script('2026-01-05').previewRestore(); return Object.values(drive).filter(f => f.name.startsWith('Restore preview') && !f.trashed).map(f => f.text).join('=====SECOND PREVIEW====='); };
const restore = () => script('2026-01-05').restoreMissing();
const noTime = (docs) => Object.fromEntries(Object.entries(copy(docs)).sort().map(([p, f]) => { if (p.startsWith('swimSlots/')) delete f.createdAt; return [p, Object.fromEntries(Object.entries(f).sort())]; }));

const tests = {
  'A backup holds every record exactly, and the check agrees'() {
    script().setUp();
    const saved = JSON.parse(backups()[0].text);
    same(noTime(saved.documents), noTime(db), 'The backup is not the same as the database.');
    same(saved.lessons, 4, 'Wrong number of lessons.');
    script().checkBackup();
    check(log.includes('The backup matches the site exactly.'), log.join('\n'));
    lesson('famC', 'c1', '2027-6-20', '3:00 PM', 'Cal');
    log = []; script().checkBackup();
    check(log.join().includes('Lessons missing from the backup: 1'), 'The check missed a new lesson.');
    check(!JSON.stringify(log).includes('Cal') && !JSON.stringify(emails).includes('Amy'), 'A name got into the log or an email.');
  },
  'Setting up twice leaves one nightly backup, and the wrong account is refused'() {
    script().setUp(); script().setUp();
    same(triggers.length, 1, 'There should be one trigger.');
    reset(); start(); user = 'someone@example.com';
    fails(() => script().setUp(), 'Sign in as');
    same([Object.keys(drive).length, triggers.length], [0, 0], 'Nothing should have been made.');
  },
  'A backup that arrives or saves incomplete is an error, and old ones are kept'() {
    makeBackup();
    loseRow = true; fails(() => script().nightlyBackup(), 'records arrived'); loseRow = false;
    spoilUpload = true; fails(() => script().nightlyBackup(), 'did not save correctly');
    check(backups().some(f => f.name.includes('2026-01-05')), 'The good backup is gone.');
  },
  'Old backups: the newest 30 and the first of each of 12 months are kept'() {
    script().setUp();
    const parent = backups()[0].parents[0];
    for (let i = 1; i <= 500; i++) {
      const day = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
      drive['old' + i] = { id: 'old' + i, name: `Swim for Life ${day} 0310 (4 lessons).json`, parents: [parent], trashed: false };
    }
    drive.mine = { id: 'mine', name: 'Notes.txt', parents: [parent], trashed: false };
    script().nightlyBackup();
    const names = backups().map(f => f.name.slice(14, 24)).sort();
    const months = [...new Set(names.map(n => n.slice(0, 7)))];
    same(months.length, 12, 'Wrong number of months.');
    check(names.length >= 40 && names.length <= 42, `Kept ${names.length}`);
    check(months.slice(1, 9).every(m => names.includes(m + '-01')), 'The first of a month is missing.');
    check(!drive.mine.trashed, 'A file that is not a backup was removed.');
  },
  'The monthly email comes once, and a shared folder is reported after saving'() {
    script().setUp(); script().nightlyBackup();
    same(emails.length, 1, 'Wrong number of emails.');
    props.lastEmail = '2000-01'; script().nightlyBackup();
    same(emails.length, 2, 'The next month should send one.');
    drive[props.folderId].shared = true;
    const before = backups().length;
    fails(() => script().nightlyBackup(), 'is shared');
    same(backups().length, before + 1, 'The backup should still be saved.');
  },
  'After a full reset, everything comes back except connections, which are listed'() {
    makeBackup();
    const before = copy(db);
    wipe(/^swim(Slots|SlotOwners|Families)\//);
    const text = preview();
    check(text.includes('WOULD BE ADDED') && text.includes('Amy') && text.includes('CONNECTED PAGES'), text);
    same(Object.keys(db).length, 3, 'The preview changed something.');
    restore();
    delete before['swimFamilies/famA'];
    same(noTime(db), noTime(before), 'The restored database is different.');
    same(emails.length, 1, 'A restore should not send email.');
    preview(); restore();
    check(log.join().includes('nothing to add'), 'A second restore should do nothing.');
  },
  'A lesson whose time was booked by someone else is left out, and theirs is untouched'() {
    makeBackup();
    delete db[A1];
    lesson('famC', 'c1', '2027-6-15', '4:00 PM', 'Cal');
    const before = noTime(db);
    check(/LEFT OUT[^\n]*\n[^\n]*Amy/.test(preview()), 'The skipped lesson is not listed.');
    restore();
    same(noTime(db), before, 'Something changed.');
  },
  'Changes made since the backup are kept and listed'() {
    makeBackup();
    db[A1].cancelled = { booleanValue: true }; wipe(/2027-6-15_4:00 PM$/);
    db['swimFamilies/famB/swimBookings/b1'].phone = s('555');
    db['swimLessons/paid'] = { data: { arrayValue: {} } };
    delete db['swimFamilies/famA/swimBookings/a2']; wipe(/2027-6-16_/);
    const text = preview();
    check(text.includes('Now: 2027-07-15 4:00 PM (cancelled)') && text.includes('Changed: phone') && text.includes('- paid'), text);
    restore();
    check(db[A1].cancelled.booleanValue && !db['swimSlots/2027-6-15_4:00 PM'], 'A cancelled lesson came back.');
    same([db['swimFamilies/famB/swimBookings/b1'].phone, db['swimLessons/paid'].data], [s('555'), { arrayValue: {} }], 'A change was undone.');
    check(db['swimFamilies/famA/swimBookings/a2'] && db['swimSlots/2027-6-16_4:00 PM'], 'The missing lesson was not restored.');
  },
  'If only the taken times are lost, they are marked again'() {
    makeBackup();
    const before = copy(db);
    wipe(/^swimSlots\//);
    check(preview().includes('MARKED AS TAKEN'), 'Not in the preview.');
    restore();
    same(noTime(db), noTime(before), 'The taken times are different.');
  },
  'No restore without a preview, or if the bookings changed since'() {
    makeBackup();
    wipe(/a1$|2027-6-15_4/);
    const before = noTime(db);
    fails(restore, 'Run previewRestore first');
    fails(() => script().previewRestore(), 'Set RESTORE_FROM');
    preview();
    lesson('famC', 'c1', '2027-6-15', '4:00 PM', 'Cal');
    fails(restore, 'changed since the preview');
    wipe(/c1$|2027-6-15_4/);
    same(noTime(db), before, 'Something changed.');
  },
  'A booking made at the very last moment stops the restore, with nothing half saved'() {
    makeBackup();
    wipe(/^swim(Slots|SlotOwners|Families)\//);
    preview();
    onCommit = () => { onCommit = null; lesson('famC', 'c1', '2027-6-16', '4:00 PM', 'Cal'); };
    fails(restore, 'Nothing was added');
    same(inCollection({ collectionId: 'swimBookings', allDescendants: true }).length, 1, 'Something was half saved.');
  },
  'More records than fit in one save are all restored'() {
    for (let i = 0; i < 400; i++) lesson('famD', 'd' + i, `2028-${i % 12}-${1 + (i % 28)}`, `${1 + (i % 11)}:${10 + (i % 50)} PM`, 'Dee' + i);
    makeBackup();
    const before = copy(db); delete before['swimFamilies/famA'];
    wipe(/^swim(Slots|SlotOwners|Families)\//);
    preview(); restore();
    same(noTime(db), noTime(before), 'The restored database is different.');
  }
};
let failed = 0;
Object.entries(tests).forEach(([name, run]) => {
  reset(); start();
  try { run(); print('PASS  ' + name); } catch (e) { failed++; print(`FAIL  ${name}\n      ${e.message}`); }
});
print(`\n${Object.keys(tests).length - failed} passed, ${failed} failed`);
if (failed) quit(1);
