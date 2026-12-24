// Tests for Backup.gs and Reminders.gs, with a pretend database, Google Drive and email. Nothing
// real is touched and nothing is sent. The two scripts are loaded together, as they are at
// script.google.com.
// Run from the site's folder, on a Mac (it uses the JavaScript engine that comes with macOS):
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc backup/test.js
const source = read('backup/Backup.gs') + '\n' + read('backup/Reminders.gs');
let clock, quota, badAddresses, readFailures, onSend, db, drive, props, triggers, emails, log, user, nextId, onCommit, loseRow, spoilUpload;

const reset = () => { clock = null; quota = 100; badAddresses = []; readFailures = 0; onSend = null; db = {}; drive = {}; props = {}; triggers = []; emails = []; log = []; user = 'coach.conor.mulligan@gmail.com'; nextId = 1; onCommit = null; loseRow = false; spoilUpload = false; };
const copy = (x) => JSON.parse(JSON.stringify(x));
const reply = (body, code = 200) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const ROOT_ = 'projects/swim-team-data-f8300/databases/(default)/documents/';
const inCollection = ({ collectionId, allDescendants }) => Object.keys(db).filter(p => { const s = p.split('/'); return s[s.length - 2] === collectionId && (allDescendants || s.length === 2); }).sort();

const RealDate = Date;
const fakes = {
  // The real time, unless a test sets `clock`
  Date: class extends RealDate { constructor(...a) { if (a.length || !clock) super(...a); else super(clock); } },
  console: { log: (t) => log.push(t) },
  Session: { getEffectiveUser: () => ({ getEmail: () => user }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
  MailApp: {
    getRemainingDailyQuota: () => quota,
    sendEmail: (...a) => {
      if (onSend) onSend(a);
      if (badAddresses.includes(a[0])) throw new Error('Failed to send email');
      if (quota < 1) throw new Error('Service invoked too many times for one day: email.');
      quota--; emails.push(a);
    }
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ScriptApp: {
    getOAuthToken: () => 'token', getProjectTriggers: () => [...triggers], deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
    newTrigger: (name) => ({ timeBased() { return this; }, everyDays() { return this; }, atHour(h) { this.hour = h; return this; }, inTimezone(z) { this.zone = z; return this; }, create() { triggers.push({ getHandlerFunction: () => name, hour: this.hour, zone: this.zone }); } })
  },
  Utilities: {
    sleep: () => {}, DigestAlgorithm: {}, computeDigest: (_, t) => t, base64Encode: t => t, newBlob: (text) => text,
    formatDate: (date, timeZone, f) => {
      if (f === 'EEEE, MMMM d') return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(date);
      if (f === 'MMMM d') return new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', day: 'numeric' }).format(date);
      if (f === 'H') return String(Number(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit' }).format(date)));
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
      if (readFailures > 0) { readFailures--; return reply({ error: { message: 'unavailable' } }, 503); }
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
const script = (restoreFrom = '', previewDate = '') => new Function(...Object.keys(fakes),
  source.replace("RESTORE_FROM = ''", `RESTORE_FROM = '${restoreFrom}'`).replace("PREVIEW_DATE = ''", `PREVIEW_DATE = '${previewDate}'`)
  + '\nreturn { setUp, nightlyBackup, checkBackup, previewRestore, restoreMissing, previewReminders, startReminders, stopReminders, dailyReminders };')(...Object.values(fakes));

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

// ---- For the reminders. Every address ends in .test, so none could be real.
const JUNE_16 = '2027-5-16'; 
const AFTERNOON = '2027-06-15T20:20:00Z'; // the day before, at 4:20 PM Eastern
const page = (letter) => letter.repeat(48);
const book = (letter, id, time, swimmer, parent, more = {}) => {
  const fields = { dateKey: JUNE_16, time, swimmer1Name: swimmer, parentName: parent, email: `${parent.split(' ')[0].toLowerCase()}@mail.test`, phone: '919-555-0100', lessonType: 'private', poolId: 'p1', ...more };
  db[`swimFamilies/${page(letter)}/swimBookings/${id}`] = { ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, s(v)])), price: { integerValue: '40' }, cancelled: { booleanValue: !!more.cancelled } };
};
const connect = (a, b) => { [[a, b], [b, a]].forEach(([x, y]) => { db[`swimFamilies/${page(x)}`] = { linked: { arrayValue: { values: [s(page(y))] } } }; }); };
const mark = (marks) => { db['swimLessons/families'] = { data: { mapValue: { fields: Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, s(v)])) } } }; };
const season = () => {
  wipe(/./);
  const pool = (id, name, address) => ({ mapValue: { fields: { id: s(id), name: s(name), address: s(address) } } });
  db['swimLessons/pools'] = { data: { arrayValue: { values: [pool('p1', 'Oak Pool', '1 Oak St'), pool('p2', 'Elm Pool', '2 Elm St')] } } };
  clock = AFTERNOON;
  props.remindersOn = 'yes';
};
const remind = () => { emails = []; script().dailyReminders(); return emails; };
const sentTo = () => emails.map(e => e[0]).sort();
const emailTo = (address) => { const found = emails.filter(e => e[0] === address); same(found.length, 1, `Emails to ${address}`); const [, subject, text, { htmlBody }] = found[0]; return { subject, text, html: htmlBody }; };
const COACH = 'coach.conor.mulligan@gmail.com';
const has = (text, ...words) => words.forEach(w => check(text.includes(w), `Missing "${w}" in:\n${text}`));
const hasNot = (text, ...words) => words.forEach(w => check(!text.includes(w), `Should not have "${w}" in:\n${text}`));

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
  },
  'Reminders: one lesson, worded as agreed'() {
    season(); book('a', 'a1', '4:00 PM', 'Lily Smith', 'Dana Smith', { swimmer1Birthday: '2020-06-17' });
    remind();
    same(sentTo(), [COACH, 'dana@mail.test'], 'Wrong people.');
    const { subject, text, html } = emailTo('dana@mail.test');
    same(subject, "Lily's lesson is tomorrow, June 16 at 4:00 PM", 'Subject');
    has(text, 'Hi Dana,', "Lily's lesson is tomorrow, Wednesday, June 16 at 4:00 PM.", 'Oak Pool', '1 Oak St', 'Swimsuit, goggles, and a towel.', 'Payment is by cash', 'call or text 919-695-1534', `https://swimforlifellc.com/?lessons#family=${page('a')}`);
    has(html, 'Your lesson is tomorrow', 'Oak Pool<br />1 Oak St', 'M0,20 C150,40');
    const coach = emailTo(COACH);
    same(coach.subject, 'Tomorrow: 1 lesson, June 16', 'Coach subject');
    has(coach.text, 'You have 1 lesson on Wednesday, June 16 at 4:00 PM.', 'Lily Smith (age 6), private', 'Dana Smith, 919-555-0100', 'Sent to: Dana Smith');
    [subject, text, html, coach.text, coach.html].forEach(t => hasNot(t, 'undefined', 'null', '[object', '\u2014'));
    check(!JSON.stringify(log).includes('Lily') && !JSON.stringify(log).includes('Dana'), 'A name got into the log.');
  },
  'Reminders: a family gets one email with all of its lessons, in order, at each pool'() {
    season();
    book('a', 'a1', '3:30 PM', 'Max Smith', 'Dana Smith', { lessonType: 'group', swimmer2Name: 'Zoe Smith' });
    book('a', 'a2', '10:00 AM', 'Lily Smith', 'Dana Smith', { email: ' DANA@mail.test ', poolId: 'p2' });
    book('b', 'b1', '4:00 PM', 'Sam Lee', 'Chris Lee', { familyNotes: 'Nervous about <b>deep</b> water.' });
    book('a', 'a3', '4:00 PM', 'Lily Smith', 'Dana Smith', { dateKey: '2027-5-17' });
    remind();
    same(emails.length, 3, 'Wrong number of emails.');
    const { subject, text } = emails.map(([to, subject, text]) => ({ to, subject, text })).find(e => /dana/i.test(e.to));
    same(subject, "Lily, Max, and Zoe's lessons are tomorrow, June 16", 'Subject');
    has(text, 'Lily, Max, and Zoe have lessons tomorrow, Wednesday, June 16.', '10:00 AM: Lily', '3:30 PM: Max and Zoe', 'Elm Pool', 'Oak Pool');
    check(text.indexOf('10:00 AM') < text.indexOf('3:30 PM'), 'Out of order.');
    hasNot(text, 'Sam', '4:00 PM');
    const coach = emailTo(COACH);
    has(coach.text, 'You have 3 lessons on Wednesday, June 16, from 10:00 AM to 4:30 PM.', 'Max Smith and Zoe Smith, group', 'Note from Chris: Nervous');
    has(coach.html, '&lt;b&gt;deep'); hasNot(coach.html, '<b>deep');
  },
  'Reminders: cancelled lessons are left out, and a day with nothing sends nothing'() {
    season();
    book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith', { cancelled: true });
    same(remind().length, 0, 'Only a cancelled lesson, so nothing should be sent.');
    book('b', 'b1', '3:00 PM', 'Sam Lee', 'Chris Lee');
    remind();
    same(sentTo(), ['chris@mail.test', COACH], 'Wrong people.');
    hasNot(JSON.stringify(emails), 'Lily');
  },
  'Reminders: never sent twice, even if a run is repeated, fails or stops partway'() {
    season();
    book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith'); book('b', 'b1', '4:00 PM', 'Sam Lee', 'Chris Lee');
    badAddresses = ['dana@mail.test'];
    remind();
    same(sentTo(), ['chris@mail.test', COACH], 'The others should still get theirs.');
    has(emailTo(COACH).text, 'Not reached: Dana Smith: the email to dana@mail.test failed. 919-555-0100', 'Sent to: Chris Lee');
    badAddresses = [];
    same(remind().length, 0, 'A second run sent something.');
    // The next day starts afresh
    clock = '2027-06-16T20:20:00Z'; book('a', 'a2', '3:00 PM', 'Lily Smith', 'Dana Smith', { dateKey: '2027-5-17' });
    same(remind().length, 2, 'The next day.');
    // Google stops a run dead while the first email is going out
    season(); props.remindersSent = '{}'; book('b', 'b1', '4:00 PM', 'Sam Lee', 'Chris Lee');
    const saveProperty = props; onSend = () => { check(JSON.parse(saveProperty.remindersSent).sent.length > 0, 'Sent before it was written down.'); };
    remind();
  },
  'Reminders: connected parents each get all of the family\'s lessons'() {
    season();
    book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith'); book('b', 'b1', '4:00 PM', 'Max Lee', 'Chris Lee');
    remind();
    hasNot(emailTo('dana@mail.test').text, 'Max'); hasNot(emailTo('chris@mail.test').text, 'Lily');
    connect('a', 'b'); mark({ 'lily smith': 'email:dana@mail.test', 'max lee': 'email:dana@mail.test' });
    props.remindersSent = '{}'; remind();
    ['dana@mail.test', 'chris@mail.test'].forEach(to => has(emailTo(to).text, '3:00 PM: Lily', '4:00 PM: Max'));
    has(emailTo('chris@mail.test').text, page('b'));
    // Only Dana's child swims tomorrow, but Chris still hears about it. So does a new sibling's lesson.
    db[`swimFamilies/${page('b')}/swimBookings/b1`].dateKey = s('2027-5-20');
    book('a', 'a2', '3:30 PM', 'Baby Smith', 'Dana Smith');
    props.remindersSent = '{}'; remind();
    has(emailTo('chris@mail.test').text, '3:00 PM: Lily', '3:30 PM: Baby');
  },
  'Reminders: a family never sees lessons that are not its own'() {
    season();
    // A friend booked on the same phone, so on the same private page, which is connected to Chris's
    book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith'); book('a', 'a2', '3:30 PM', 'Ben Hill', 'Pat Hill'); book('b', 'b1', '4:00 PM', 'Max Lee', 'Chris Lee');
    connect('a', 'b'); mark({ 'lily smith': 'email:dana@mail.test', 'max lee': 'email:dana@mail.test' });
    remind();
    has(emailTo('dana@mail.test').text, 'Lily', 'Max'); has(emailTo('chris@mail.test').text, 'Lily', 'Max');
    ['dana@mail.test', 'chris@mail.test'].forEach(to => hasNot(emailTo(to).text, 'Ben'));
    hasNot(emailTo('pat@mail.test').text, 'Lily', 'Max');
    // Dana books for Ben herself, and he is marked as not family: Dana hears about it, Chris doesn't
    book('a', 'a3', '5:00 PM', 'Ben Hill', 'Dana Smith'); mark({ 'lily smith': 'email:dana@mail.test', 'max lee': 'email:dana@mail.test', 'ben hill': 'own:1' });
    props.remindersSent = '{}'; remind();
    has(emailTo('dana@mail.test').text, 'Ben'); hasNot(emailTo('chris@mail.test').text, 'Ben');
    // Two families whose children have the same name, marked but not connected
    season(); book('c', 'c1', '3:00 PM', 'Lily', 'Ann Ray'); book('d', 'd1', '4:00 PM', 'Lily', 'Bo Fox'); mark({ lily: 'own:2' });
    props.remindersSent = '{}'; remind();
    hasNot(emailTo('ann@mail.test').text, '4:00 PM'); hasNot(emailTo('bo@mail.test').text, '3:00 PM');
  },
  'Reminders: no email on file, or two addresses in one, is reported and not sent'() {
    season();
    book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith', { email: '' });
    book('b', 'b1', '4:00 PM', 'Sam Lee', 'Chris Lee', { email: 'chris@mail.test,other@mail.test', poolId: 'gone' });
    remind();
    same(sentTo(), [COACH], 'Wrong people.');
    has(emailTo(COACH).text, 'Dana Smith: no email on file. 919-555-0100', 'Chris Lee: "chris@mail.test,other@mail.test" is not an email address', 'NO POOL CHOSEN');
    hasNot(emailTo(COACH).text, 'Sent to');
  },
  'Reminders: the payment line is left out once every lesson is paid'() {
    season(); book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith'); book('a', 'a2', '3:30 PM', 'Lily Smith', 'Dana Smith');
    const pay = (...ids) => { props.remindersSent = '{}'; db['swimLessons/paid'] = { data: { arrayValue: { values: ids.map(s) } } }; remind(); return emailTo('dana@mail.test'); };
    has(pay('a1').text, 'Payment is by'); hasNot(pay('a1', 'a2').text, 'Payment is by');
    same(emailTo('dana@mail.test').subject, "Lily's lessons are tomorrow, June 16", 'Subject');
    has(emailTo('dana@mail.test').text, 'Lily has 2 lessons tomorrow, Wednesday, June 16.');
  },
  'Reminders: the last email Google allows is kept for Coach Conor'() {
    season(); book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith'); book('b', 'b1', '4:00 PM', 'Sam Lee', 'Chris Lee');
    quota = 2; remind();
    same(sentTo(), [COACH, 'dana@mail.test'], 'Wrong people.');
    has(emailTo(COACH).text, "Chris Lee: Google's daily email limit was reached. 919-555-0100");
  },
  'Reminders: a short outage is waited out, and a long one is reported. Backups go on either way'() {
    season(); book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith');
    readFailures = 2; same(remind().length, 2, 'A short outage.');
    props.remindersSent = '{}'; readFailures = 3; emails = [];
    fails(() => script().dailyReminders(), 'unavailable');
    same(sentTo(), [COACH], 'Only Coach Conor should hear.');
    has(emails[0][1], 'Reminders did not go out for June 16');
    const before = backups().length; script().nightlyBackup();
    same(backups().length, before + 1, 'The backup should still run.');
  },
  'Reminders: a preview goes only to Coach Conor, and has to come first'() {
    season(); delete props.remindersOn;
    book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith', { dateKey: '2027-5-20' }); book('b', 'b1', '4:00 PM', 'Sam Lee', 'Chris Lee', { dateKey: '2027-5-20' }); book('b', 'b0', '4:00 PM', 'Sam Lee', 'Chris Lee', { dateKey: '2027-4-20' });
    fails(() => script().startReminders(), 'Run previewReminders first');
    fails(() => script().dailyReminders(), 'Reminders are off');
    script().previewReminders();
    same(emails.map(e => [e[0], e[1]]), [[COACH, "[Preview for Chris Lee] Sam's lesson is tomorrow, June 20 at 4:00 PM"], [COACH, "[Preview for Dana Smith] Lily's lesson is tomorrow, June 20 at 3:00 PM"], [COACH, '[Preview] Tomorrow: 2 lessons, June 20']], 'Preview emails');
    check(!props.remindersSent, 'A preview should not count as sent.');
    emails = []; script('', '2027-05-20').previewReminders();
    same(emails.length, 2, 'A chosen day'); has(emails[0][1], 'May 20');
    fails(() => script('', '2027-05-21').previewReminders(), 'no lessons on 2027-05-21');
    clock = '2027-12-23T20:20:00Z'; emails = []; script().previewReminders();
    has(emails[0][1], 'June 20');
    quota = 1; emails = []; fails(() => script().previewReminders(), 'No emails were sent'); same(emails.length, 0, 'Half a preview');
    user = 'someone@example.com'; fails(() => script().previewReminders(), 'Sign in as');
  },
  'Reminders: starting twice leaves one, stopping stops, and the nightly backup is untouched'() {
    script().setUp(); props.remindersPreviewed = 'yes';
    script().startReminders(); script().startReminders();
    same(triggers.map(t => t.getHandlerFunction()), ['nightlyBackup', 'dailyReminders'], 'Triggers');
    same([triggers[1].hour, triggers[1].zone], [16, 'America/New_York'], 'When');
    script().setUp(); check(triggers.some(t => t.getHandlerFunction() === 'dailyReminders'), 'Setting up backups turned reminders off.');
    script().stopReminders();
    same(triggers.map(t => t.getHandlerFunction()), ['nightlyBackup'], 'Triggers after stopping');
    fails(() => script().dailyReminders(), 'Reminders are off');
  },
  'Reminders: tomorrow is by the clock in Eastern time, and mornings are refused'() {
    season(); book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith');
    clock = '2027-06-16T03:30:00Z'; same(remind().length, 2, '11:30 PM on the 15th, already the 16th in London'); // still the day before
    props.remindersSent = '{}'; clock = '2027-06-15T14:00:00Z'; fails(remind, 'only go out in the afternoon');
    // The last day of a month, and the day the clocks change
    [['2027-06-30T20:00:00Z', '2027-6-1', 'July 1'], ['2027-12-31T21:00:00Z', '2028-0-1', 'January 1'], ['2027-11-06T20:00:00Z', '2027-10-7', 'November 7']].forEach(([now, dateKey, day]) => {
      season(); clock = now; book('a', 'a1', '3:00 PM', 'Lily Smith', 'Dana Smith', { dateKey });
      remind(); has(emailTo('dana@mail.test').subject, day);
    });
  }
};
let failed = 0;
Object.entries(tests).forEach(([name, run]) => {
  reset(); start();
  try { run(); print('PASS  ' + name); } catch (e) { failed++; print(`FAIL  ${name}\n      ${e.message}`); }
});
print(`\n${Object.keys(tests).length - failed} passed, ${failed} failed`);
if (failed) quit(1);
