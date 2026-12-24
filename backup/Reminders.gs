// Swim for Life: reminder emails the afternoon before a lesson.
//
// This runs in Coach Conor's own Google account, in the same Apps Script project as Backup.gs,
// and uses it to read the bookings. It has its own schedule, so a problem here can't stop the
// nightly backup. This file is a reference copy: changing it does nothing until it is pasted in
// at script.google.com too. The steps are in backup/README.txt.
//
// Choose one of these at the top of the Apps Script page, then click Run:
//   previewReminders   sends every email for one day to Coach Conor only
//   startReminders     turns the reminders on, once there has been a preview. Safe to run again.
//   stopReminders      turns them off
// dailyReminders is the one Google runs each day. It does nothing unless reminders are on.

// The day of lessons to preview, such as '2027-06-16'. Left as '', it is the next day with
// lessons or, if none are coming up, the last day that had any.
const PREVIEW_DATE = '';

const REMINDER_HOUR = 16; // sent between 4 and 5 PM, Eastern
const TIME_ZONE = 'America/New_York';
const SITE = 'https://swimforlifellc.com/';
const PHONE = '919-695-1534';

// ---- What to run -------------------------------------------------------------------------
function previewReminders() {
  checkAccount_();
  const book = readBookings_();
  const today = dayNumber_(today_());
  const days = [...new Set(book.lessons.map(l => l.dateKey))].sort((a, b) => dayNumber_(a) - dayNumber_(b));
  const [y, m, d] = PREVIEW_DATE.split('-').map(Number);
  const dateKey = PREVIEW_DATE ? `${y}-${m - 1}-${d}` : days.find(k => dayNumber_(k) > today) || days[days.length - 1];
  if (!days.includes(dateKey)) throw new Error(`There are no lessons ${PREVIEW_DATE ? `on ${PREVIEW_DATE}` : 'yet'}, so there is nothing to preview. No emails were sent.`);

  const { lessons, families, unreached } = planReminders_(book, dateKey);
  const emails = [
    ...families.map(f => ({ ...f.email, subject: `[Preview for ${f.name}] ${f.email.subject}` })),
    coachEmail_(dateKey, lessons, families, unreached)
  ];
  const left = MailApp.getRemainingDailyQuota();
  if (left < emails.length) throw new Error(`This preview is ${emails.length} emails, but Google will only send ${left} more today. Try again tomorrow. No emails were sent.`);
  emails.forEach((email, i) => send_(ACCOUNT, i < families.length ? email : { ...email, subject: `[Preview] ${email.subject}` }));
  props_().setProperty('remindersPreviewed', 'yes');
  console.log(`Sent ${emails.length} preview emails to ${ACCOUNT} for the lessons on ${dayText_(dateKey)}. No family was emailed. If they look right, run startReminders.`);
}

function startReminders() {
  checkAccount_();
  if (!props_().getProperty('remindersPreviewed')) throw new Error('Run previewReminders first and read the emails it sends you. Reminders are still off.');
  removeReminderTriggers_();
  ScriptApp.newTrigger('dailyReminders').timeBased().everyDays(1).atHour(REMINDER_HOUR).inTimezone(TIME_ZONE).create();
  props_().setProperty('remindersOn', 'yes');
  console.log('Reminders are on. They go out between 4 and 5 PM on the day before a lesson.');
}

function stopReminders() {
  props_().deleteProperty('remindersOn');
  removeReminderTriggers_();
  console.log('Reminders are off. The nightly backup is still on.');
}

function dailyReminders() {
  if (!props_().getProperty('remindersOn')) throw new Error('Reminders are off, so nothing was sent. Run previewReminders, then startReminders.');
  if (Number(Utilities.formatDate(new Date(), TIME_ZONE, 'H')) < 12) throw new Error('Reminders only go out in the afternoon. Nothing was sent.');
  const lock = LockService.getScriptLock();
  lock.waitLock(60000); // so two runs at once can't both send
  try { sendReminders_(tomorrow_()); } finally { lock.releaseLock(); }
}

// ---- Sending -----------------------------------------------------------------------------
function sendReminders_(dateKey) {
  let plan;
  try {
    plan = planReminders_(readWithRetries_(), dateKey);
  } catch (e) {
    MailApp.sendEmail(ACCOUNT, `Reminders did not go out for ${dayText_(dateKey, 'MMMM d')}`,
      `Something went wrong before any reminders were sent, so no family has been reminded about lessons on ${dayText_(dateKey)}. Please check the dashboard and call or text anyone who needs one.\n\nThe problem: ${e.message}`);
    throw e;
  }
  const { lessons, families, unreached } = plan;
  if (lessons.length === 0) { console.log(`There are no lessons on ${dayText_(dateKey)}, so nothing was sent.`); return; }

  // Each reminder is written down just before it is sent and never tried again, so a family can
  // miss one (Coach Conor is told) but can't get it twice.
  const saved = JSON.parse(props_().getProperty('remindersSent') || '{}');
  const sent = saved.dateKey === dateKey ? saved.sent : [];
  const writeDown = (who) => { sent.push(who); props_().setProperty('remindersSent', JSON.stringify({ dateKey, sent })); };
  let left = MailApp.getRemainingDailyQuota() - 1; // one is kept for Coach Conor
  const reached = [];
  families.filter(f => !sent.includes(f.key)).forEach(f => {
    if (left < 1) { unreached.push(`${f.name}: Google's daily email limit was reached. ${f.phone}`.trim()); return; }
    try {
      writeDown(f.key);
      send_(f.to, f.email);
      left--;
      reached.push(f);
    } catch (e) {
      unreached.push(`${f.name}: the email to ${f.to} failed. ${f.phone}`.trim());
    }
  });
  if (!sent.includes('coach')) {
    writeDown('coach');
    send_(ACCOUNT, coachEmail_(dateKey, lessons, reached, unreached));
  }
  // No names here: the log is not the place for them.
  console.log(`Lessons on ${dayText_(dateKey)}: ${lessons.length}. Reminders sent: ${reached.length}. Not reached: ${unreached.length}.`);
}

function send_(to, email) {
  MailApp.sendEmail(to, email.subject, asText_(email), { name: 'Swim for Life', htmlBody: asHtml_(email) });
}

function readWithRetries_() {
  for (let attempt = 1; ; attempt++) {
    try { return readBookings_(); } catch (e) { if (attempt === 3) throw e; }
    Utilities.sleep(20000);
  }
}

function removeReminderTriggers_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'dailyReminders').forEach(t => ScriptApp.deleteTrigger(t));
}

function checkAccount_() {
  const me = Session.getEffectiveUser().getEmail();
  if (me !== ACCOUNT) throw new Error(`This is running as ${me}. Sign in as ${ACCOUNT} and run it there. No emails were sent.`);
}

// ---- Who gets what -----------------------------------------------------------------------
// The bookings as plain values. Cancelled lessons are dropped here, so nothing below sees them.
function readBookings_() {
  const { documents } = readEverything_();
  const setting = (name) => (documents[`swimLessons/${name}`] || {}).data;
  const items = (field) => (value_(field) || {}).values || [];
  const plain = (fields) => Object.fromEntries(Object.entries(fields || {}).map(([k, f]) => [k, value_(f)]));
  const paid = new Set(items(setting('paid')).map(value_));
  const linked = {};
  Object.keys(documents).filter(p => /^swimFamilies\/[^/]+$/.test(p)).forEach(p => { linked[p.split('/')[1]] = items(documents[p].linked).map(value_); });
  const lessons = Object.keys(documents).filter(isLesson_).filter(p => !value_(documents[p].cancelled) && value_(documents[p].dateKey)).map(path => {
    const l = plain(documents[path]), [, familyId, , id] = path.split('/');
    const swimmers = [[l.swimmer1Name, l.swimmer1Birthday], l.lessonType === 'group' && [l.swimmer2Name, l.swimmer2Birthday]]
      .filter(s => s && tidy_(s[0])).map(([name, birthday]) => ({ name: tidy_(name), birthday }));
    return { ...l, id, familyId, swimmers, parentName: tidy_(l.parentName), phone: tidy_(l.phone), to: tidy_(l.email), key: tidy_(l.email).toLowerCase(), owed: !paid.has(id) && Number(l.price) !== 0 };
  });
  return {
    lessons, linked,
    pools: Object.fromEntries(items(setting('pools')).map(p => plain(value_(p).fields)).map(p => [p.id, p])),
    marks: plain((value_(setting('families')) || {}).fields)
  };
}

// One email for each parent address: the lessons they booked, and those of a parent they are
// connected to. Changes and sends nothing.
function planReminders_({ lessons, linked, pools, marks }, dateKey) {
  const byDay = (a, b) => dayNumber_(a.dateKey) - dayNumber_(b.dateKey);
  const lessonsThatDay = lessons.filter(l => l.dateKey === dateKey)
    .map(l => ({ ...l, at: minutes_(l.time), pool: pools[l.poolId] })).sort((a, b) => a.at - b.at);

  const parents = {};
  [...lessons].sort(byDay).filter(l => isAddress_(l.to)).forEach(l => {
    const p = parents[l.key] = parents[l.key] || { key: l.key, pages: new Set(), family: new Set() };
    Object.assign(p, { to: l.to, page: l.familyId, name: l.parentName || p.name || l.to, phone: l.phone || p.phone || '' }); // the latest
    [l.familyId, ...(linked[l.familyId] || [])].forEach(id => p.pages.add(id));
    l.swimmers.forEach(s => p.family.add(familyMark_(marks, s.name)));
  });

  // Another parent's lesson is shared only when both of these are so:
  //   - it is on this parent's private page, or on one Coach Conor connected to it
  //   - its swimmers are family: marked together, or the same child booked by both parents. A
  //     swimmer with no mark goes with the parent who booked, as on the dashboard.
  // Either alone could show one family another's lessons: a friend can be booked on the same
  // phone, and two children can have the same name.
  const isShared = (p, l) => {
    const booker = parents[l.key];
    const together = !!booker && [...booker.family].some(f => p.family.has(f));
    return p.pages.has(l.familyId) && l.swimmers.length > 0 && l.swimmers.every(s => p.family.has(familyMark_(marks, s.name)) || (together && !marks[s.name.toLowerCase()]));
  };

  const families = Object.values(parents).map(p => ({ ...p, lessons: lessonsThatDay.filter(l => l.key === p.key || isShared(p, l)) }))
    .filter(p => p.lessons.length > 0)
    .map(p => {
      const own = p.lessons.find(l => l.key === p.key);
      return { ...p, email: familyEmail_(dateKey, { ...p, page: own ? own.familyId : p.page }) };
    });
  const covered = new Set([].concat(...families.map(f => f.lessons.map(l => l.id))));
  const unreached = [...new Set(lessonsThatDay.filter(l => !covered.has(l.id)).map(l =>
    `${l.parentName || listOf_(l.swimmers.map(s => s.name)) || 'A parent'}: ${l.to ? `"${l.to}" is not an email address` : 'no email on file'}. ${l.phone}`.trim()))];
  return { lessons: lessonsThatDay, families, unreached };
}

const familyMark_ = (marks, name) => marks[name.toLowerCase()] || `name:${name.toLowerCase()}`;
// One plain address. Anything else, such as two with a comma between, would go to more people.
const isAddress_ = (text) => /^[^\s@,;:<>()"]+@[^\s@,;:<>()"]+\.[^\s@,;:<>()"]+$/.test(text);

// ---- The emails --------------------------------------------------------------------------
// The wording follows the site's emails (emails.js), and the design is a copy of
// email-template.html. A section has a title, and either text in a box or rows of
// [label, value].
function familyEmail_(dateKey, { name, page, lessons }) {
  const date = dayText_(dateKey, 'MMMM d'), day = dayText_(dateKey), one = lessons.length === 1;
  const everyone = [...new Set([].concat(...lessons.map(shortNames_)))];
  const who = listOf_(everyone) || 'Your swimmer';
  const at = lessons[0].time;
  return {
    subject: one ? `${who}'s lesson is tomorrow, ${date} at ${at}` : `${who}'s lessons are tomorrow, ${date}`,
    heading: one ? 'Your lesson is tomorrow' : 'Your lessons are tomorrow',
    greeting: `Hi ${isAddress_(name) ? 'there' : splitName_(name).first},`,
    message: one ? `${who}'s lesson is tomorrow, ${day} at ${at}.`
      : everyone.length > 1 ? `${who} have lessons tomorrow, ${day}.` : `${who} has ${lessons.length} lessons tomorrow, ${day}.`,
    sections: [
      ...byPool_(lessons).map(({ pool, lessons: here }) => ({
        title: pool ? 'Location' : 'Your lessons',
        rows: [pool && ['Pool', poolText_(pool)], ...(one ? [] : here.map(l => [l.time, listOf_(shortNames_(l)) || 'Your swimmer']))].filter(Boolean)
      })).filter(s => s.rows.length),
      { title: 'What to bring', text: `Swimsuit, goggles, and a towel.${lessons.some(l => l.owed) ? '\nPayment is by cash, check, or Zelle.' : ''}`, color: ['#f0fdf4', '#16a34a'] },
      { title: 'Need to change something?', text: `Online changes close 24 hours before a lesson, so please call or text ${PHONE}.`, color: ['#fffbeb', '#f59e0b'] }
    ],
    button: ['See your lessons', `${SITE}?lessons${/^[0-9a-f]{32,}$/.test(page) ? `#family=${page}` : ''}`],
    closing: 'If you have any questions, just reply to this email or call or text.\nSee you at the pool!',
    footer: "The button in this email is private to you, so please don't forward it."
  };
}

function coachEmail_(dateKey, lessons, reached, unreached) {
  const n = lessons.length, count = `${n} lesson${n === 1 ? '' : 's'}`, first = lessons[0], last = lessons[n - 1];
  const about = (l) => [
    `${listOf_(l.swimmers.map(s => s.name + age_(s.birthday, dateKey))) || 'A swimmer'}, ${l.lessonType === 'group' ? 'group' : 'private'}`,
    [l.parentName, l.phone].filter(Boolean).join(', '),
    tidy_(l.familyNotes) && `Note from ${splitName_(l.parentName).first || 'the family'}: ${tidy_(l.familyNotes)}`
  ].filter(Boolean).join('\n');
  return {
    subject: `Tomorrow: ${count}, ${dayText_(dateKey, 'MMMM d')}`,
    heading: n === 1 ? "Tomorrow's lesson" : "Tomorrow's lessons",
    message: `You have ${count} on ${dayText_(dateKey)}${n === 1 ? ` at ${first.time}` : `, from ${first.time} to ${clock_(last.at + 30)}`}.`,
    sections: [
      ...byPool_(lessons).map(({ pool, lessons: here }) => ({ title: pool ? tidy_(pool.name) : 'No pool chosen', rows: [pool && tidy_(pool.address) && ['Address', tidy_(pool.address)], ...here.map(l => [l.time, about(l)])].filter(Boolean) })),
      { title: 'Reminders', rows: [reached.length > 0 && ['Sent to', listOf_(reached.map(f => f.name))], unreached.length > 0 && ['Not reached', `${unreached.join('\n')}\nPlease call or text.`]].filter(Boolean) }
    ].filter(s => s.rows.length),
    button: ['Open the dashboard', `${SITE}?admin`],
    footer: 'Sent automatically by the Swim for Life reminders.'
  };
}

// Lessons at each pool, starting with the pool that has the earliest one
function byPool_(lessons) {
  const groups = new Map();
  lessons.forEach(l => { const id = l.pool ? l.poolId : ''; groups.set(id, [...(groups.get(id) || []), l]); });
  return [...groups.values()].map(group => ({ pool: group[0].pool, lessons: group }));
}
const poolText_ = (pool) => [tidy_(pool.name), tidy_(pool.address)].filter(Boolean).join('\n');

// Parents see just the first name when the child shares their last name.
function shortNames_(lesson) {
  const parentLast = splitName_(lesson.parentName).last.toLowerCase();
  return lesson.swimmers.map(({ name }) => { const { first, last } = splitName_(name); return last && last.toLowerCase() === parentLast ? first : name; });
}
function splitName_(name) {
  const i = name.lastIndexOf(' ');
  return i < 0 ? { first: name, last: '' } : { first: name.slice(0, i), last: name.slice(i + 1) };
}
// ' (age 7)' on the day of the lesson, or nothing if there is no birthday
function age_(birthday, dateKey) {
  const born = /^(\d{4})-(\d\d)-(\d\d)$/.exec(birthday || '');
  if (!born) return '';
  const [y, m, d] = dateKey.split('-').map(Number), [by, bm, bd] = born.slice(1).map(Number);
  return ` (age ${y - by - (m + 1 < bm || (m + 1 === bm && d < bd) ? 1 : 0)})`;
}
const listOf_ = (items) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`);
const tidy_ = (text) => String(text || '').replace(/\s+/g, ' ').trim();

function asText_({ greeting, message, sections, button, closing, footer }) {
  return [greeting, message,
    ...sections.map(s => `${s.title.toUpperCase()}\n${s.text || s.rows.map(([label, value]) => `${label}: ${value.replace(/\n/g, '\n  ')}`).join('\n')}`),
    `${button[0]}: ${button[1]}`, closing && `${closing}\n\nCoach Conor\n${PHONE}`, footer].filter(Boolean).join('\n\n');
}

function asHtml_({ heading, greeting, message, sections, button, closing, footer }) {
  // Names and notes are typed in by families, so everything is shown as plain text.
  const safe = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br />');
  const row = ([label, value]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="padding:7px 12px 7px 0;color:#64748b;font-size:14px;width:35%;vertical-align:top;">${safe(label)}</td>
<td style="padding:7px 0;color:#1e293b;font-size:15px;font-weight:600;vertical-align:top;">${safe(value)}</td></tr></table>`;
  const section = ({ title, text, rows, color }) => `<div style="margin:0 0 28px;">
<div style="color:#0369a1;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;margin:0 0 12px;border-bottom:2px solid #e2e8f0;padding-bottom:6px;">${safe(title)}</div>
${text ? `<div style="background-color:${color[0]};border-left:4px solid ${color[1]};border-radius:8px;padding:14px 18px;color:#1e293b;font-size:15px;line-height:1.9;">${safe(text)}</div>` : rows.map(row).join('\n')}
</div>`;
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Swim for Life</title></head>
<body style="margin:0;padding:0;background-color:#f0f7ff;font-family:'Segoe UI',Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f7ff;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
<tr><td style="background-color:#115e59;background-image:linear-gradient(135deg,#115e59 0%,#0f766e 100%);border-radius:16px 16px 0 0;padding:0;text-align:center;">
<div style="padding:36px 32px 24px;">
<div style="color:#ffffff;font-size:15px;font-weight:600;letter-spacing:0.5px;">Swim for Life</div>
<div style="display:inline-block;width:52px;height:52px;line-height:52px;margin:18px 0 12px;border:2px solid #ffffff;border-radius:50%;color:#ffffff;font-size:26px;font-weight:700;text-align:center;">i</div>
<div style="color:#ffffff;font-size:27px;font-weight:700;line-height:1.3;">${safe(heading)}</div>
</div>
<svg viewBox="0 0 600 30" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:auto;margin-bottom:-1px;"><path d="M0,20 C150,40 450,0 600,20 L600,31 L0,31 Z" fill="#ffffff" /></svg>
</td></tr>
<tr><td style="background-color:#ffffff;border-radius:0 0 16px 16px;padding:24px 32px 32px;">
${greeting ? `<p style="margin:0 0 10px;color:#1e293b;font-size:16px;line-height:1.6;">${safe(greeting)}</p>` : ''}
<p style="margin:0 0 28px;color:#1e293b;font-size:17px;font-weight:600;line-height:1.6;">${safe(message)}</p>
${sections.map(section).join('\n')}
<div style="margin:0 0 28px;text-align:center;"><a href="${safe(button[1])}" style="display:inline-block;background-color:#1e40af;border-radius:10px;padding:14px 28px;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;">${safe(button[0])}</a></div>
${closing ? `<div style="border-top:1px solid #e2e8f0;padding-top:22px;">
<p style="margin:0;color:#1e293b;font-size:15px;line-height:1.7;">${safe(closing)}</p>
<p style="margin:12px 0 0;color:#1e293b;font-size:15px;line-height:1.6;"><strong style="color:#1e40af;">Coach Conor</strong><br />${PHONE}</p>
</div>` : ''}
</td></tr>
<tr><td style="text-align:center;padding:18px 0 8px;color:#64748b;font-size:12px;line-height:1.5;">${safe(footer)}</td></tr>
</table></td></tr></table>
</body>
</html>`;
}

// ---- Days and times. A dateKey is year-month-day with the month counted from 0. ----------
const dayNumber_ = (dateKey) => { const [y, m, d] = dateKey.split('-').map(Number); return Date.UTC(y, m, d); };
const dayText_ = (dateKey, format = 'EEEE, MMMM d') => Utilities.formatDate(new Date(dayNumber_(dateKey)), 'UTC', format);
function today_(add = 0) {
  const [y, m, d] = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd').split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d + add));
  return `${day.getUTCFullYear()}-${day.getUTCMonth()}-${day.getUTCDate()}`;
}
const tomorrow_ = () => today_(1);
// '4:00 PM' as minutes after midnight, and back again
function minutes_(time) {
  const [, h, min, half] = /^(\d{1,2}):(\d\d) (AM|PM)$/.exec(time || '') || [];
  if (!h) throw new Error('A lesson that day has no time the script can read.');
  return (Number(h) % 12) * 60 + Number(min) + (half === 'PM' ? 720 : 0);
}
const clock_ = (minutes) => `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${minutes % 1440 < 720 ? 'AM' : 'PM'}`;
