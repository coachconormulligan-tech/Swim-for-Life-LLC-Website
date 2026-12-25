// The tests. Each one starts with an empty schedule, on Tuesday, June 1, 2027. Test Pool is open
// June 7 to July 17 and offers 4:00, 3:30, 3:00 and 2:30 every day. See harness.js for the tools.

// Checks that exactly one email went to the family and one to Coach Conor, and returns them.
const oneEmailEach = async () => {
    await until(() => world.emails.length >= 2, 'the emails');
    await settle();
    same(world.emails.map(e => e.to).sort(), ['coach', 'family'], 'There should be one email to the family and one to Coach Conor.');
    const email = Object.fromEntries(world.emails.map(e => [e.to, e.fields]));
    same(email.family.parent_email, 'smith@example.com', 'The family email went to the wrong address.');
    return email;
};
const mentions = (email, text) => check(JSON.stringify(email).includes(text), `The email "${email.subject}" does not mention ${text}.`);
const nothingYet = async (when) => {
    await settle();
    same(savedLessons('Amy'), [], `Nothing should be saved ${when}.`);
    same(world.emails.length, 0, `Nothing should be emailed ${when}.`);
};
const isBooked = (page) => page.dialog('Your lessons are booked');
const lessonRows = (page) => [...page.doc.querySelectorAll('.lessons-table tbody tr')].map(r => r.innerText);

// ---- Rebooking a cancelled slot ----------------------------------------------------------
test('A cancelled time can be booked again, and the new lesson is not cancelled', async () => {
    const old = putLesson({ month: 7, day: 17, time: '4:00 PM' });
    const visit = await Page.open();
    await visit.window.SwimBookings.changeLesson(visit.window.db, old, null); // the first family cancels
    await visit.book('July', 17, 'Single');
    await isBooked(visit);
    same(savedLessons('Amy'), ['July 17 4:00 PM'], 'The new lesson was not saved correctly.');
    same(savedLessons('Zoe Jones'), ['July 17 4:00 PM (cancelled)'], 'The old lesson should stay cancelled.');
    visit.close();

    world.admin = true;
    const dashboard = await Page.open('?admin');
    const row = await until(() => lessonRows(dashboard).find(r => r.includes('Amy')), 'the new lesson on the dashboard');
    check(!row.includes('Cancelled'), 'The dashboard shows the new lesson as cancelled.');
});

test('A lesson Coach Conor adds at a cancelled time is not cancelled', async () => {
    putLesson({ month: 7, day: 17, time: '4:00 PM', cancelled: true });
    world.admin = true;
    const page = await Page.open('?admin');
    await page.click('Students');
    (await until(() => [...page.doc.querySelectorAll('#app-root div')].filter(d => d.style.cursor === 'pointer' && d.innerText.includes('Zoe Jones')).pop(), 'Zoe Jones in the student list')).click();
    await page.click('+ Add Lesson');
    await page.fill('.modal input[type=date]', '2027-07-17');
    await page.fill('.modal select:has(option[value="pool-a"])', POOL);
    await page.fill('.modal select:has(option[value="4:00 PM"])', '4:00 PM');
    await page.click('Save Lesson');
    same(savedLessons(), ['July 17 4:00 PM (cancelled)'], 'Nothing should be saved before Done is clicked.');
    await page.click('Done', '.done-bar');
    await until(() => savedLessons().includes('July 17 4:00 PM'), 'the new lesson to be saved');
    await page.click('Upcoming Lessons');
    const rows = await until(() => { const r = lessonRows(page); return r.some(t => t.includes('Zoe')) && r; }, 'the new lesson on the dashboard');
    check(rows.length === 1 && !rows[0].includes('Cancelled'), `The dashboard should show one active lesson, but shows: ${rows.join(' / ')}`);
});

// ---- The last day of a pool's dates --------------------------------------------------------
test('The last day of the pool dates can be booked, and the day after cannot', async () => {
    const page = await Page.open();
    await page.openCalendar('July');
    check(!page.day('July', 17).disabled, 'July 17, the last day, cannot be picked.');
    check(page.day('July', 17).innerText.includes('Last day of lessons'), 'July 17 is not marked as the last day.');
    check(page.day('July', 18).disabled, 'July 18, after the last day, can be picked.');
    page.close();
    const visit = await Page.open();
    await visit.book('July', 17, 'Single');
    await isBooked(visit);
    same(savedLessons(), ['July 17 4:00 PM'], 'The lesson on the last day was not saved.');
});

test('Weekly lessons run through the last day', async () => {
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    await isBooked(page);
    same(savedLessons(), ['July 3 4:00 PM', 'July 10 4:00 PM', 'July 17 4:00 PM'], 'The wrong weeks were booked.');
});

// ---- Weekly booking conflicts --------------------------------------------------------------
test('With a conflict, nothing is saved or emailed until the final Book button', async () => {
    putSlot(7, 10, '4:00 PM');
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    const conflicts = await page.dialog('Scheduling conflicts');
    same([...conflicts.querySelectorAll('.conflict-date')].map(d => d.innerText), ['7/10/2027'], 'The wrong dates are listed as conflicts.');
    await nothingYet('while a conflict is waiting');
    await page.click('Reschedule Conflicts');
    await page.click('Use This Time');
    await page.dialog('Book these lessons');
    await nothingYet('before the final Book button');

    await page.click('Book These 3 Lessons');
    await isBooked(page);
    same(savedLessons(), ['July 3 4:00 PM', 'July 10 3:30 PM', 'July 17 4:00 PM'], 'The wrong lessons were booked.');
    same(world.database.saves.length, 1, 'All the weeks should be saved together, all or nothing.');
    const { family, coach } = await oneEmailEach();
    ['July 3, 2027 at 4:00 PM', 'July 10, 2027 at 3:30 PM', 'July 17, 2027 at 4:00 PM'].forEach(t => { mentions(family, t); mentions(coach, t); });
});

test('Skipping a conflict books only the other weeks', async () => {
    putSlot(7, 10, '4:00 PM');
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    await page.dialog('Scheduling conflicts');
    await page.click('Skip All');
    await page.click('Book These 2 Lessons');
    await isBooked(page);
    same(savedLessons(), ['July 3 4:00 PM', 'July 17 4:00 PM'], 'The wrong lessons were booked.');
    await oneEmailEach();
});

test('Leaving with a conflict unsettled books and emails nothing', async () => {
    putSlot(7, 10, '4:00 PM');
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    await page.dialog('Scheduling conflicts');
    page.close();
    await nothingYet('after leaving');
});

test('If someone takes one of the weeks first, nothing is booked until that is settled', async () => {
    putSlot(7, 10, '4:00 PM');
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    await page.dialog('Scheduling conflicts');
    await page.click('Skip All');
    await page.dialog('Book these lessons');
    putSlot(7, 17, '4:00 PM'); // booked by someone else, and this page hasn't heard yet
    await page.click('Book These 2 Lessons');
    await until(() => page.text.includes('Someone else just booked Saturday, July 17 at 4:00 PM'), 'the family to be told');
    await nothingYet('when one of the times was just taken');

    world.database.notify();
    await page.click('Use This Time');
    await page.click('Book These 2 Lessons');
    await isBooked(page);
    same(savedLessons(), ['July 3 4:00 PM', 'July 17 3:30 PM'], 'The wrong lessons were booked.');
    await oneEmailEach();
});

// ---- One email per booking -----------------------------------------------------------------
test('A single lesson sends one email to the family and one to Coach Conor', async () => {
    const page = await Page.open();
    await page.book('June', 15, 'Single');
    await isBooked(page);
    const { family, coach } = await oneEmailEach();
    mentions(family, 'June 15, 2027 at 4:00 PM');
    mentions(coach, 'June 15, 2027 at 4:00 PM');
    page.close();
    await settle();
    same(world.emails.length, 2, 'Closing the page afterwards should not send anything more.');
});

test('Weekly lessons send one email with every date, not one per lesson', async () => {
    const page = await Page.open();
    await page.book('June', 15, 'Weekly');
    await isBooked(page);
    const { family, coach } = await oneEmailEach();
    ['June 15', 'June 22', 'June 29', 'July 6', 'July 13'].forEach(d => { mentions(family, `${d}, 2027 at 4:00 PM`); mentions(coach, `${d}, 2027 at 4:00 PM`); });
});

test('Closing the page while the email is going out does not send it twice', async () => {
    world.holdEmails = true;
    const page = await Page.open();
    await page.book('June', 15, 'Single');
    await isBooked(page);
    await until(() => world.emails.length >= 2, 'the emails');
    page.close();
    const again = await Page.open(); // and nothing is left over for the next visit
    await oneEmailEach();
    check(!again.window.ChangeEmails.family.isWaiting(), 'The next visit would send the email again.');
});

// ---- A pool with nothing to book -----------------------------------------------------------
// Changes Test Pool's dates, and adds Second Pool, which is open June 7 to July 17.
const twoPools = (dates) => {
    const open = { weekdayTimeSettings: {}, dateWindowStart: FIRST_DAY, dateWindowEnd: LAST_DAY, blockedDates: [], blockedWeekdays: [] };
    world.database.put('swimLessons/pools', { data: [{ id: POOL, name: 'Test Pool', address: '1 Test Street' }, { id: 'pool-b', name: 'Second Pool', address: '2 Test Street' }] });
    world.database.put('swimLessons/poolSettings', { data: { [POOL]: { ...open, ...dates }, 'pool-b': open } });
};

test('A pool whose dates are over says so, and points to a pool that is open', async () => {
    twoPools({ dateWindowStart: '2026-05-26', dateWindowEnd: '2026-08-01' });
    const page = await Page.open();
    await page.click(/^1 Swimmer/); // a price card, which normally opens the booking form right away
    await page.fill('#book-pool', POOL);
    await until(() => page.text.includes('No lesson dates are open at Test Pool right now'), 'the notice');
    check(!page.doc.querySelector('.days-grid') && !page.doc.querySelector('.booking-panel'), 'The calendar or the booking form is showing for a closed pool.');
    await page.click('See dates at Second Pool');
    await until(() => page.text.includes('June 2027') && page.doc.querySelector('.booking-panel'), 'the open pool to be ready to book');
    check(!page.text.includes('No lesson dates are open'), 'The notice is still showing for the open pool.');
});

test('A pool with every time taken says it is fully booked', async () => {
    twoPools({ dateWindowStart: '2027-06-08', dateWindowEnd: '2027-06-08' });
    ['4:00 PM', '3:30 PM', '3:00 PM', '2:30 PM'].forEach(time => putSlot(6, 8, time));
    const page = await Page.open();
    await page.click('Book a private lesson');
    await page.fill('#book-pool', POOL);
    await until(() => page.text.includes('Every lesson at Test Pool is booked right now'), 'the notice');
});

test('Booking the very last time at a pool still shows that it worked', async () => {
    twoPools({ dateWindowStart: '2027-06-08', dateWindowEnd: '2027-06-08' });
    ['3:30 PM', '3:00 PM', '2:30 PM'].forEach(time => putSlot(6, 8, time));
    const page = await Page.open();
    await page.book('June', 8, 'Single');
    await isBooked(page);
    await oneEmailEach();
    await isBooked(page);
});

// ---- The calendar file ---------------------------------------------------------------------
test('The calendar file has each lesson, the pool address and a reminder', async () => {
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    await isBooked(page);
    let file;
    page.window.URL.createObjectURL = (blob) => { file = blob; return '#'; };
    await page.click('Add to My Calendar');
    const text = await file.text();
    check(text.split('\r\n').every(line => line.length <= 75) && !/[^\r]\n/.test(text), 'The calendar file has lines that are too long or end the wrong way.');
    const lines = text.replace(/\r\n /g, '').split('\r\n');
    const values = (name) => lines.filter(l => l.startsWith(`${name}:`)).map(l => l.slice(name.length + 1));
    same(values('DTSTART'), ['20270703T200000Z', '20270710T200000Z', '20270717T200000Z'], 'The calendar file has the wrong times.');
    same(values('LOCATION'), Array(3).fill('Test Pool\\, 1 Test Street'), 'The calendar file has the wrong place.');
    same(values('TRIGGER'), Array(3).fill('-P1D'), 'The calendar file should remind the family the day before.');
});

// ---- Birthdays and the order of lessons ----------------------------------------------------
test('Birthdays keep their date, and ages change on the birthday', async () => {
    const page = await Page.open();
    same(page.window.eval('["2019-06-15", "2019-01-01"].map(formatBirthday)'), ['6/15/2019', '1/1/2019'], 'Birthdays are shown on the wrong day.');
    same(page.window.eval('["2019-06-01", "2019-06-02"].map(calculateAge)'), [8, 7], 'On June 1, a child born June 1, 2019 is 8 and one born June 2 is still 7.');
});

test('Lessons on the same day are listed by the clock', async () => {
    [['1:00 PM', 'One'], ['9:00 AM', 'Nine'], ['12:30 PM', 'Twelve'], ['10:00 AM', 'Ten']].forEach(([time, swimmer]) => putLesson({ month: 6, day: 10, time, swimmer, id: swimmer }));
    world.admin = true;
    const page = await Page.open('?admin');
    const rows = await until(() => { const r = lessonRows(page); return r.length === 4 && r; }, 'the lessons on the dashboard');
    same(rows.map(r => /Nine|Ten|Twelve|One/.exec(r)[0]), ['Nine', 'Ten', 'Twelve', 'One'], 'The lessons are in the wrong order.');
});

// ---- A note from the family ----------------------------------------------------------------
test('A note from the family reaches Coach Conor by email and in the dashboard', async () => {
    const page = await Page.open();
    await page.book('June', 15, 'Weekly', '  Nervous about deep water.\nWants to join a swim team.  ');
    await isBooked(page);
    const saved = world.database.find('/swimBookings/');
    check(saved.length === 5 && saved.every(l => l.familyNotes === 'Nervous about deep water.\nWants to join a swim team.'), 'The note was not saved with every lesson.');
    const { family, coach } = await oneEmailEach();
    mentions(coach, 'Nervous about deep water.');
    check(!JSON.stringify(family).includes('Nervous'), 'The note should only be emailed to Coach Conor.');
    page.close();

    world.admin = true;
    const dashboard = await Page.open('?admin');
    await dashboard.click('Students');
    (await until(() => [...dashboard.doc.querySelectorAll('#app-root div')].filter(d => d.style.cursor === 'pointer' && d.innerText.includes('Amy')).pop(), 'Amy in the student list')).click();
    const notes = await until(() => dashboard.doc.querySelector('.family-notes'), 'the note on Amy\'s page');
    same(notes.querySelectorAll('.family-note').length, 1, 'The note should be listed once, not once per lesson.');
    check(notes.innerText.includes('Wants to join a swim team.') && notes.innerText.includes('June 1, 2027'), 'The note or its date is missing.');
});

test('Leaving the note blank books as usual and adds nothing', async () => {
    const page = await Page.open();
    await page.book('June', 15, 'Single', '   ');
    await isBooked(page);
    const [lesson] = world.database.find('/swimBookings/');
    check(!('familyNotes' in lesson), 'A blank note should not be saved.');
    const { coach } = await oneEmailEach();
    check(!JSON.stringify(coach).includes('Note from'), 'The email has an empty note.');
});

// ---- The booking form ----------------------------------------------------------------------
test('Picking a day slides the page to its times', async () => {
    const page = await Page.open();
    page.frame.style.height = '600px';
    const atTop = (part) => { const el = page.doc.querySelector(part); return el && Math.abs(el.getBoundingClientRect().top) < 60; };
    await page.openCalendar('July');
    await until(() => atTop('#calendar'), 'the page to finish sliding to the calendar');
    await page.pickDay('July', 3);
    await until(() => atTop('.booking-panel'), 'the times to be at the top of the screen');
});

test('Book points out what is missing instead of doing nothing', async () => {
    const page = await Page.open();
    await page.openCalendar('July');
    await page.pickDay('July', 3);
    await page.fill('#book-parent-first', 'Pat');
    await page.fill('#book-email', 'smith');
    await page.fill('#book-birthday1', '2027-06-01'); // today, which a phone's date picker starts on
    await page.click('Book', '.booking-panel');
    const wrong = [...page.doc.querySelectorAll('.booking-panel [aria-invalid=true]')].map(f => f.id);
    same(wrong, ['book-parent-last', 'book-email', 'book-phone', 'book-swimmer1-first', 'book-birthday1'], 'The wrong fields are marked.');
    same(page.doc.activeElement.id, 'book-parent-last', 'The first of them should be selected.');
    check(!page.doc.querySelector('[role=dialog]'), 'It should not ask to confirm yet.');
    await page.fill('#book-parent-last', 'Smith');
    check(!page.doc.querySelector('#book-parent-last-error'), 'A field should stop being marked once it is changed.');
});

test('The total price is shown before booking', async () => {
    const page = await Page.open();
    await page.openCalendar('July');
    await page.pickDay('July', 3);
    await page.fill('#book-type', 'group');
    check(page.doc.querySelector('.booking-type-toggle').innerText.includes('3 lessons × $70 = $210'), 'The weekly choice does not show its total.');
    await page.click('Cancel', '.booking-panel');
    page.close();
    putSlot(7, 10, '4:00 PM');
    const visit = await Page.open();
    await visit.book('July', 3, 'Weekly');
    await visit.click('Skip All');
    check((await visit.dialog('Book these lessons')).innerText.includes('2 lessons × $40 = $80'), 'The last step does not show the total for the lessons left.');
});

test('What a family typed is still there if the page reloads, until they book', async () => {
    const page = await Page.open();
    await page.openCalendar('July');
    await page.pickDay('July', 3);
    await page.click('3:30 PM', '.booking-panel');
    await page.click(/^Single/, '.booking-type-toggle');
    await page.fill('#book-parent-first', 'Pat');
    await page.fill('#book-parent-last', 'Smith');
    await page.fill('#book-email', 'smith@example.com');
    page.close();
    const again = await Page.open();
    await until(() => again.doc.querySelector('.booking-panel'), 'the form to come back');
    check(again.doc.querySelector('#calendar').classList.contains('visible'), 'The booking section is hidden.');
    same(['first', 'last'].map(n => again.doc.querySelector(`#book-parent-${n}`).value), ['Pat', 'Smith'], 'The name is gone.');
    await again.fill('#book-phone', '9195550123');
    await again.fill('#book-swimmer1-first', 'Amy');
    await again.fill('#book-birthday1', '2019-03-04');
    await again.click('Book', '.booking-panel');
    await again.click('Confirm Booking', '[role=dialog]');
    await isBooked(again);
    same(savedLessons(), ['July 3 3:30 PM'], 'The day, time or kind of booking changed.');
    same(again.window.sessionStorage.length, 0, 'The details should not be kept after booking.');
});

test('If the time was taken before the page reloaded, another is offered', async () => {
    const page = await Page.open();
    await page.openCalendar('July');
    await page.pickDay('July', 3);
    page.close();
    putSlot(7, 3, '4:00 PM');
    const again = await Page.open();
    const active = await until(() => again.doc.querySelector('.time-btn.active'), 'a time to be picked');
    same(active.innerText, '3:30 PM', 'The wrong time is picked.');
});

// ---- The dashboard on a phone --------------------------------------------------------------
test('On a phone, lessons come first and show everything without scrolling sideways', async () => {
    for (let day = 7; day <= 18; day++) putLesson({ month: 6, day, time: '4:00 PM', id: `lesson-${day}` });
    putLesson({ month: 6, day: 1, time: '4:00 PM', swimmer: 'Max Jones', id: 'today' });
    world.admin = true;
    const page = await Page.open('?admin');
    page.frame.style.width = '375px';
    const rows = await until(() => { const r = [...page.doc.querySelectorAll('.lessons-table tbody tr')]; return r.length === 13 && r; }, 'the lessons on the dashboard');
    const box = (el) => el.getBoundingClientRect(), shown = () => rows.filter(r => box(r).height > 0).length;
    check(rows[0].innerText.includes('Today') && rows[0].innerText.includes('Max Jones'), "Today's lesson should be first.");
    check(box(rows[0]).top < box(page.doc.querySelector('.admin-stats')).top, 'The lessons should come before the totals.');
    const parts = [...rows[0].querySelectorAll('td, a, button')].filter(el => box(el).width > 0);
    check(parts.every(el => box(el).left >= 0 && box(el).right <= 375), 'Part of the card is off the side of the screen.');
    same([...rows[0].querySelectorAll('a')].map(a => a.getAttribute('href')), ['tel:+19195550100', 'sms:+19195550100', 'mailto:jones@example.com'], 'The contact buttons are wrong.');
    same(shown(), 10, 'Ten lessons should show at first.');
    await page.click('Show all 13 lessons');
    same(shown(), 13, 'Every lesson should show after asking for them.');
    rows[0].querySelector('.btn-due').click();
    await until(() => rows[0].innerText.includes('✓ Paid'), 'the lesson to be marked paid');
});

test('On a phone, Weekly View lists each lesson under its own day', async () => {
    putLesson({ month: 6, day: 5, time: '4:00 PM' });
    world.admin = true;
    const page = await Page.open('?admin');
    page.frame.style.width = '375px';
    await page.click('Weekly View');
    const days = await until(() => { const d = [...page.doc.querySelectorAll('.week-day')]; return d.some(x => x.innerText.includes('Zoe')) && d; }, 'the lesson in the week');
    same(days.filter(d => d.innerText.includes('Zoe')).map(d => d.innerText.split('\n')[0]), ['Saturday, Jun 5'], 'The lesson is under the wrong day.');
    check(days.every(d => d.getBoundingClientRect().right <= 375), 'Part of the week is off the side of the screen.');
});

test('Reset All Data is the last thing on the dashboard', async () => {
    world.admin = true;
    const page = await Page.open('?admin');
    await until(() => page.button('Reset All Data'), 'the reset button');
    for (const tab of ['Past Lessons', 'Weekly View', 'Revenue', 'Students', 'Availability', 'Upcoming Lessons']) {
        await page.click(tab);
        same([...page.doc.querySelectorAll('.admin-panel button')].pop().innerText, 'Reset All Data', `${tab}: the last button`);
    }
});

// ---- Offered times -------------------------------------------------------------------------
// rules.py checks firestore.rules against the same list, so the two can't come to disagree.
test('The calendar offers exactly the times that the database rules accept', async () => {
    const table = await (await fetch('/tests/offered.json')).json();
    world.database.put('swimLessons/poolSettings', { data: { [table.poolId]: table.pool } });
    world.database.put('swimLessons/settings', table.site);
    const page = await Page.open();
    for (const [name, month, days] of [['June', 6, 30], ['July', 7, 5]]) {
        if (month === 6) await page.openCalendar(name); else await page.click('Next month');
        for (let d = 1; d <= days; d++) {
            const expected = (table.offered[isoDay(month, d)] || []).slice(0, 2); // it shows the first two free times
            const open = !page.day(name, d).disabled;
            same(open, expected.length > 0, `${name} ${d}: whether it can be picked`);
            if (!open) continue;
            await page.pickDay(name, d);
            same([...page.doc.querySelectorAll('.time-btn')].map(b => b.innerText), expected, `${name} ${d}: the times`);
        }
    }
});

test('A booking says which pool each of its times is for', async () => {
    const page = await Page.open();
    await page.book('July', 3, 'Weekly');
    await isBooked(page);
    same(world.database.find('swimSlots/').map(s => s.poolId), [POOL, POOL, POOL], 'The database rules need the pool of each time.');
});

// ---- Times marked as taken without a lesson --------------------------------------------------
test('The dashboard lists times that are taken without a lesson, and opens only those', async () => {
    putLesson({ month: 6, day: 15, time: '4:00 PM' });
    putSlot(6, 16, '4:00 PM');
    putSlot(6, 9, '3:30 PM');
    world.database.put(`swimSlotOwners/${dateKey(6, 9)}_3:30 PM`, { familyId: 'c'.repeat(48), bookingId: 'made-up' });
    world.admin = true;
    const page = await Page.open('?admin');
    await until(() => page.text.includes('2 times are marked as taken but have no lesson'), 'the notice');
    check(page.text.includes('June 9, 2027 at 3:30 PM; June 16, 2027 at 4:00 PM'), 'The notice lists the wrong times.');
    await page.click('Open these times for booking');
    await until(() => !page.text.includes('no lesson.'), 'the notice to go away');
    same(world.database.find('swimSlots/').map(s => `${s.dateKey} ${s.time}`), [`${dateKey(6, 15)} 4:00 PM`], 'Only the time with a lesson should still be taken.');
    same(world.database.find('swimSlotOwners/').length, 1, 'The private record of who had each time should go too.');
    same(savedLessons(), ['June 15 4:00 PM'], 'The real lesson should be untouched.');
});

test('The dashboard says nothing when every taken time has a lesson', async () => {
    putLesson({ month: 6, day: 15, time: '6:45 AM' }); // an irregular time that Coach Conor added
    world.admin = true;
    const page = await Page.open('?admin');
    await until(() => lessonRows(page).length === 1, 'the lesson on the dashboard');
    await settle();
    check(!page.text.includes('marked as taken'), 'The notice is showing for a time that has a lesson.');
});

// ---- App Check ---------------------------------------------------------------------------
test('A blocked or slow reCAPTCHA never keeps the site waiting', async () => {
    const page = await Page.open(), w = page.window;
    let provider, answer;
    w.firebase.appCheck = Object.assign(() => ({ activate: (p) => { provider = p; } }), {
        ReCaptchaEnterpriseProvider: class { getToken() { return new Promise(resolve => { answer = resolve; }); } }
    });
    w.APP_CHECK_WAIT = 300;
    w.startAppCheck();
    // How asking for a token ends, or 'still waiting' after two seconds.
    const ask = () => Promise.race([provider.getToken().catch(() => 'went ahead without it'), new Promise(r => setTimeout(r, 2000, 'still waiting'))]);
    same(await ask(), 'went ahead without it', 'When reCAPTCHA never answers:');
    const late = answer;
    late('token');
    await settle();
    const next = ask();
    answer('token 2');
    same(await next, 'token 2', 'When reCAPTCHA answers after all:');

    w.APP_CHECK_WAIT = 60000;
    const blocked = ask();
    const script = Object.assign(page.doc.createElement('div'), { src: 'https://www.google.com/recaptcha/enterprise.js' });
    page.doc.body.append(script);
    script.dispatchEvent(new w.Event('error'));
    same(await blocked, 'went ahead without it', 'When the browser blocks reCAPTCHA:');
});

// ---- The completed lessons spreadsheet -------------------------------------------------------
test('Prices in the completed lessons spreadsheet add up to what was charged', async () => {
    putLesson({ month: 5, day: 24, time: '4:00 PM', price: 40, id: 'one' });
    putLesson({ month: 5, day: 25, time: '4:00 PM', price: 70, id: 'two', lessonType: 'group', swimmer2Name: 'Max Jones' });
    putLesson({ month: 5, day: 26, time: '4:00 PM', price: 70, id: 'unnamed', lessonType: 'group', swimmer2Name: '' });
    putLesson({ month: 5, day: 27, time: '4:00 PM', price: 40, id: 'cancelled', cancelled: true });
    world.admin = true;
    const page = await Page.open('?admin');
    let rows; // in place of the Excel library, which comes from the internet
    page.window.XLSX = { utils: { json_to_sheet: (r) => { rows = r; return {}; }, book_new: () => ({}), book_append_sheet() {} }, writeFile() {} };
    await page.click('Past Lessons');
    await until(() => lessonRows(page).some(r => r.includes('Max')), 'the past lessons');
    await page.click('Upcoming Lessons');
    await page.click('Export Completed (2027)');
    await until(() => rows, 'the spreadsheet');
    same(rows.map(r => [r.Swimmer, r.Price]), [['Zoe Jones', 40], ['Zoe Jones', 35], ['Max Jones', 35], ['Zoe Jones', 70]], 'The prices are wrong.');
});

// ---- What each family owes -------------------------------------------------------------------
// Each family in the list: who, how much, and which lessons
const balances = (page) => [...page.doc.querySelectorAll('.balance')].map(b => [b.querySelector('h4').innerText, b.querySelector('.balance-owed').innerText, b.querySelectorAll('li').length]);
const openPastLessons = async () => {
    world.admin = true;
    const page = await Page.open('?admin');
    await page.click('Past Lessons');
    await until(() => page.doc.querySelector('.balances'), 'the list of what families owe');
    return page;
};

test('Each family owes for its past, unpaid lessons and nothing else', async () => {
    putLesson({ month: 5, day: 24, time: '4:00 PM', id: 'one' });
    putLesson({ month: 5, day: 25, time: '4:00 PM', id: 'two', email: 'Jones@Example.com ', price: 70, lessonType: 'group', swimmer2Name: 'Max Jones' });
    putLesson({ month: 5, day: 26, time: '4:00 PM', id: 'paid' });
    putLesson({ month: 5, day: 27, time: '4:00 PM', id: 'cancelled', cancelled: true });
    putLesson({ month: 6, day: 1, time: '4:00 PM', id: 'today' });
    putLesson({ month: 5, day: 28, time: '4:00 PM', id: 'smith', swimmer: 'Amy', parentName: 'Pat Smith', email: 'smith@example.com' });
    world.database.put('swimLessons/paid', { data: ['paid'] });
    const page = await openPastLessons();
    same(balances(page), [['Jan Jones', '$110', 2], ['Pat Smith', '$40', 1]], 'The balances are wrong.');
    const [text, email] = [...page.doc.querySelectorAll('.balance a')].map(a => a.getAttribute('href'));
    check(text.startsWith('sms:+19195550100?') && email.startsWith('mailto:jones@example.com?'), 'The message goes to the wrong place.');
    check(decodeURIComponent(email).includes('Hi Jan') && decodeURIComponent(email).includes('$110 for 2 swim lessons from May 24 to May 25'), `The message is wrong: ${decodeURIComponent(email)}`);
    same(world.emails.length, 0, 'Nothing should be sent by itself.');
});

test('Marking a family paid clears its balance and no one else\'s', async () => {
    putLesson({ month: 5, day: 24, time: '4:00 PM', id: 'one' });
    putLesson({ month: 5, day: 25, time: '4:00 PM', id: 'two' });
    putLesson({ month: 5, day: 28, time: '4:00 PM', id: 'smith', swimmer: 'Amy', parentName: 'Pat Smith', email: 'smith@example.com' });
    world.database.put('swimLessons/paid', { data: ['older'] });
    const page = await openPastLessons();
    const paid = () => world.database.find('swimLessons/paid')[0].data.slice().sort();
    page.window.confirm = () => false;
    await page.click('Mark all paid', '.balance');
    await settle();
    same(paid(), ['older'], 'Nothing should change if Coach Conor says no.');
    page.window.confirm = () => true;
    await page.click('Mark all paid', '.balance');
    await until(() => balances(page).length === 1, 'the family to leave the list');
    same(balances(page), [['Pat Smith', '$40', 1]], 'The wrong family is left.');
    await until(() => paid().length === 3, 'the payment to be saved');
    same(paid(), ['older', 'one', 'two'], 'The wrong lessons were marked paid.');
    await page.click('Mark all paid', '.balance');
    await until(() => page.text.includes('Everyone is paid up.'), 'the list to say everyone has paid');
});

test('Parents share a balance only if Coach Conor marked them as family', async () => {
    // Two different children called Max, and a family with two parents who each booked
    putLesson({ month: 5, day: 24, time: '4:00 PM', id: 'max1', swimmer: 'Max' });
    putLesson({ month: 5, day: 25, time: '4:00 PM', id: 'max2', swimmer: 'Max', parentName: 'Lee Brown', email: 'brown@example.com' });
    putLesson({ month: 5, day: 26, time: '4:00 PM', id: 'amy', swimmer: 'Amy', parentName: 'Pat Smith', email: 'pat@example.com' });
    putLesson({ month: 5, day: 27, time: '4:00 PM', id: 'ben', swimmer: 'Ben', parentName: 'Sam Smith', email: 'sam@example.com' });
    // Two more called Leo, with no email saved
    putLesson({ month: 5, day: 21, time: '4:00 PM', id: 'leo1', swimmer: 'Leo', parentName: 'Ann Reed', email: '' });
    putLesson({ month: 5, day: 22, time: '4:00 PM', id: 'leo2', swimmer: 'Leo', parentName: 'Tom Gray', email: '' });
    // Pat also paid for a lesson that Amy shared with a friend from another family
    putLesson({ month: 5, day: 28, time: '4:00 PM', id: 'shared', swimmer: 'Kim', swimmer2Name: 'Amy', lessonType: 'group', price: 70, parentName: 'Pat Smith', email: 'pat@example.com' });
    world.database.put('swimLessons/families', { data: { amy: 'email:pat@example.com', ben: 'email:pat@example.com', kim: 'email:kim@example.com' } });
    const page = await openPastLessons();
    same(balances(page), [['Pat Smith and Sam Smith', '$150', 3], ['Ann Reed', '$40', 1], ['Jan Jones', '$40', 1], ['Lee Brown', '$40', 1], ['Tom Gray', '$40', 1]], 'The families are wrong.');
    const smiths = page.doc.querySelector('.balance');
    check(smiths.innerText.includes('Pat Smith: $110') && smiths.innerText.includes('Sam Smith: $40'), 'Each parent\'s own part is missing.');
});

test('On a phone, what families owe fits the screen', async () => {
    putLesson({ month: 5, day: 24, time: '4:00 PM', id: 'one', parentName: 'Alexandria Montgomery-Featherstonehaugh', price: 70, lessonType: 'group', swimmer2Name: 'Maximilian Montgomery-Featherstonehaugh' });
    const page = await openPastLessons();
    page.frame.style.width = '375px';
    await settle();
    page.doc.querySelector('.balance details').open = true;
    const parts = [...page.doc.querySelectorAll('.balances *')].map(el => el.getBoundingClientRect()).filter(b => b.width > 0);
    check(parts.every(b => b.left >= 0 && b.right <= 375), 'Part of the list is off the side of the screen.');
    check(page.doc.querySelector('.balances').getBoundingClientRect().top < page.doc.querySelector('.lesson-list').getBoundingClientRect().top, 'What families owe should come before the lessons.');
});

// ---- Tax years -------------------------------------------------------------------------------
// The number on a dashboard card, by its title
const card = (page, title) => { const c = [...page.doc.querySelectorAll('.stat-card')].find(c => c.querySelector('h4').textContent === title); return c && c.querySelector('.stat-value').textContent; };
const lessonsInThreeYears = () => {
    putLesson({ year: 2026, month: 12, day: 30, time: '4:00 PM', id: 'last-paid', price: 100 });
    putLesson({ year: 2026, month: 12, day: 31, time: '4:00 PM', id: 'last-owed', price: 50 });
    putLesson({ month: 5, day: 24, time: '4:00 PM', id: 'taught', price: 40 });
    putLesson({ month: 5, day: 25, time: '4:00 PM', id: 'cancelled', price: 40, cancelled: true });
    putLesson({ month: 6, day: 10, time: '4:00 PM', id: 'coming', price: 60 });
    putLesson({ year: 2028, month: 1, day: 1, time: '4:00 PM', id: 'next', price: 70 });
    world.database.put('swimLessons/paid', { data: ['last-paid'] });
    world.admin = true;
};

test('The dashboard shows only the chosen tax year, starting with this one', async () => {
    lessonsInThreeYears();
    const page = await Page.open('?admin');
    await until(() => lessonRows(page).some(r => r.includes('Jun 10')), 'the lessons on the dashboard');
    same(page.doc.querySelector('#tax-year').value, '2027', 'The dashboard should start with this year.');
    const upcoming = () => [lessonRows(page).length, card(page, 'Upcoming Lessons'), card(page, 'Earned So Far'), card(page, 'Still to Earn')];
    same(upcoming(), [1, '1', '$40', '$60'], 'This year\'s upcoming lessons are wrong.');
    check(page.text.includes('1 more upcoming in 2028.'), 'Nothing says that there is a lesson next year.');
    await page.click('Show 2028');
    same(upcoming(), [1, '1', '$0', '$70'], 'Next year\'s upcoming lessons are wrong.');

    await page.click('Revenue');
    same([card(page, 'Total Earned (2028)'), card(page, 'Upcoming Revenue')], ['$0', '$70'], 'Lessons not taught yet should not count as earned.');
    await page.fill('#tax-year', '2026');
    same(card(page, 'Total Earned (2026)'), '$150', 'A lesson on December 31 should count.');
    await page.fill('#tax-year', '2027');

    await page.click('Past Lessons');
    const past = () => [card(page, 'Past Lessons'), card(page, 'Collected'), card(page, 'Still Owed')];
    same(past(), ['1', '$0', '$40'], 'This year\'s past lessons are wrong.');
    check(page.text.includes('$50 still owed from 2026.'), 'Nothing says that money is owed from last year.');
    await page.click('Show 2026');
    same(past(), ['2', '$100', '$50'], 'Last year\'s past lessons are wrong.');
    same(balances(page), [['Jan Jones', '$50', 1]], 'Last year\'s balances are wrong.');

    await page.click('Students');
    same([card(page, 'Total Students'), card(page, 'Lessons Taught (2026)'), card(page, 'Returning Students (2026)')], ['1', '2', '0'], 'Last year\'s student counts are wrong.');
    await page.fill('#tax-year', '2027');
    same([card(page, 'Lessons Taught (2027)'), card(page, 'Active Students (2027)'), card(page, 'Returning Students (2027)')], ['1', '1', '1'], 'This year\'s student counts are wrong.');
});

test('The yearly graph has one bar per year, with what is left to earn on top of what is earned', async () => {
    lessonsInThreeYears();
    const page = await Page.open('?admin');
    await page.click('Revenue');
    const bars = await until(() => { const b = [...page.doc.querySelectorAll('.year-bar')]; return b.length === 3 && b; }, 'three years');
    same(bars.map(b => b.innerText.split('\n').filter(Boolean)), [['$150 earned', '2026', '2 lessons'], ['$60 left', '$40 earned', '2027', '2 lessons'], ['$70 left', '$0 earned', '2028', '1 lesson']], 'The bars are labeled wrongly.');
    const [left, earned] = ['.bar-left', '.bar-earned'].map(part => bars[1].querySelector(part).getBoundingClientRect());
    check(Math.abs(left.bottom - earned.top) < 1 && left.left === earned.left && left.width === earned.width, 'What is left should sit on top of what is earned.');
    check(Math.abs(left.height / earned.height - 60 / 40) < 0.05, 'The two parts are not in proportion.');
});

test('Availability shows the chosen year, starting with this one', async () => {
    lessonsInThreeYears();
    const page = await Page.open('?admin');
    await page.click('Availability');
    await page.fill('.admin-scheduling .form-select', POOL);
    const month = () => page.doc.querySelector('.admin-scheduling .calendar-header h3').textContent;
    const year = () => page.doc.querySelector('#tax-year').value;
    const replaces = () => page.text.includes('No dates are open in');
    same([year(), month(), replaces()], ['2027', 'June 2027', false], 'Availability should start with this year.');
    check(page.text.includes('1 upcoming lesson in 2027') && page.text.includes('1 lesson booked in 2027'), 'This year\'s lessons are counted wrongly.');
    await page.fill('#tax-year', '2028');
    same([month(), replaces()], ['January 2028', true], 'Next year should open in January, and say that no dates are open.');
    check(page.text.includes('1 upcoming lesson in 2028') && page.text.includes('1 lesson booked in 2028'), 'Next year\'s lessons are counted wrongly.');
    await page.click('Previous month', '.admin-scheduling');
    same([year(), month()], ['2027', 'December 2027'], 'The arrows and the year should agree.');
    await page.click('Next month', '.admin-scheduling');
    same([year(), month()], ['2028', 'January 2028'], 'The arrows and the year should agree.');
    same(world.database.saves.length, 0, 'Looking at another year should not save anything.');
});

// ---- Each year's dates and times ---------------------------------------------------------------
const poolSaved = (id = POOL) => world.database.find('swimLessons/poolSettings')[0].data[id];
const openAvailability = async (year) => {
    world.admin = true;
    const page = await Page.open('?admin');
    await page.click('Availability');
    await page.fill('.admin-scheduling .form-select', POOL);
    if (year) await page.fill('#tax-year', year);
    return page;
};
const windowShown = (page) => ['#window-start', '#window-end'].map(id => page.doc.querySelector(id).value);

test('Setting next year\'s dates and times leaves this year\'s alone, and families can book both', async () => {
    const page = await openAvailability('2028');
    same(windowShown(page), ['', ''], 'Next year should start without dates.');
    check(page.text.includes('No dates are open in 2028.') && page.doc.querySelector('#window-end').disabled, 'It should say that next year needs dates.');
    // Mondays at 9:00 only, before there are any dates
    const monday = [...page.doc.querySelectorAll('.admin-scheduling div')].filter(d => d.innerText.startsWith('Mon') && d.innerText.includes('Edit')).pop();
    monday.querySelector('button').click();
    await page.click('Clear All');
    await page.click('9:00 AM');
    await page.click('Save');
    await settle();
    same(windowShown(page), ['', ''], 'Changing times should not open any dates.');
    await page.fill('#window-start', '2028-06-05');
    await settle();
    same(windowShown(page), ['2028-06-05', '2028-09-05'], 'Next year\'s dates are wrong.');
    await page.fill('#tax-year', '2027');
    same(windowShown(page), [FIRST_DAY, LAST_DAY], 'This year\'s dates should not change.');
    const { years } = poolSaved();
    same([years[2027].weekdayTimeSettings, years[2028].weekdayTimeSettings], [{}, { 1: ['9:00 AM'] }], 'The weekly times are wrong.');
    await page.fill('#window-end', '2027-07-10');
    await settle();
    same([poolSaved().years[2027].dateWindowEnd, poolSaved().years[2028].dateWindowEnd], ['2027-07-10', '2028-09-05'], 'Only this year\'s last day should change.');
    page.close();

    world.admin = false;
    const visit = await Page.open();
    const times = () => [...visit.doc.querySelectorAll('.time-btn')].map(b => b.innerText);
    await visit.openCalendar('June');
    await visit.pickDay('June', 7);
    same(times(), ['4:00 PM', '3:30 PM'], 'The times this year are wrong.');
    await visit.click('Next month');
    check(visit.day('July', 12).disabled, 'A day after this year\'s last one can be picked.');
    for (let i = 0; i < 11; i++) await visit.click('Next month');
    check(visit.text.includes('June 2028'), 'The calendar is not at June 2028.');
    await visit.pickDay('June', 12);
    same(times(), ['9:00 AM'], 'The times next year are wrong.');
});

test('Copying a year brings every pool\'s dates and weekly times, and changes nothing else', async () => {
    twoPools({ weekdayTimeSettings: { 1: ['10:00 AM'] }, blockedDates: ['2027-5-21'], dateTimeSettings: { '2027-5-22': ['9:00 AM'] } });
    const page = await openAvailability('2028');
    let asked = '';
    page.window.confirm = (text) => { asked = text; return false; };
    await page.click('Copy to 2028');
    await settle();
    check(asked.includes('Test Pool: June 7 to July 17') && asked.includes('Second Pool: June 7 to July 17') && !asked.includes('replaces'), `The question is wrong: ${asked}`);
    check(!poolSaved().years, 'Nothing should change if Coach Conor says no.');
    page.window.confirm = (text) => { asked = text; return true; };
    await page.click('Copy to 2028');
    await settle();
    same(windowShown(page), ['2028-06-07', '2028-07-17'], 'The copied dates are wrong.');
    [POOL, 'pool-b'].forEach(id => same([poolSaved(id).years[2027].dateWindowStart, poolSaved(id).years[2028].dateWindowStart], [FIRST_DAY, '2028-06-07'], `The years saved for ${id} are wrong.`));
    same(poolSaved().years[2028].weekdayTimeSettings, { 1: ['10:00 AM'] }, 'The weekly times were not copied.');
    same([poolSaved().blockedDates, poolSaved().dateTimeSettings], [['2027-5-21'], { '2027-5-22': ['9:00 AM'] }], 'Single days should not change.');
    // Once a year has its own, copying says that it replaces them
    page.window.confirm = (text) => { asked = text; return false; };
    await page.click('Copy to 2028');
    check(asked.includes('replaces what 2028 has now for Test Pool and Second Pool'), 'It should say what is replaced.');
    // Clearing a year closes it, and only it
    await page.click('Clear Window');
    await settle();
    same(windowShown(page), ['', ''], 'The cleared dates are still showing.');
    check(page.text.includes('No dates are open in 2028.'), 'A cleared year should be closed.');
    await page.fill('#tax-year', '2027');
    same(windowShown(page), [FIRST_DAY, LAST_DAY], 'Clearing next year should not change this one.');
});

test('Settings saved before years were kept apart stay in force', async () => {
    const page = await Page.open();
    const run = (code) => page.window.eval(code);
    const old = (start, end) => `({ dateWindowStart: '${start}', dateWindowEnd: '${end}', weekdayTimeSettings: { 1: ['9:00 AM'] } })`;
    const reach = (settings) => run(`[2026, 2027, 2028, 2029].filter(y => datesReach(yearSettings(${settings}, y), y))`);
    const changed = (settings, year, changes) => `withYear(${settings}, ${year}, ${JSON.stringify(changes)})`;
    const times = { weekdayTimeSettings: {} }, dates = { dateWindowStart: '2028-06-01', dateWindowEnd: '2028-08-01' };
    same(reach(changed(old('2027-11-01', '2028-02-01'), 2027, times)), [2027, 2028], 'Dates that cross New Year');
    same(reach(changed(old('2027-06-01', ''), 2027, times)), [2027, 2028], 'Dates with no last day');
    same(reach(changed(old('', ''), 2027, times)), [2027, 2028], 'No dates, when only times change');
    same(reach(changed(old('', ''), 2028, dates)), [2028], 'No dates, when some are set');
    same(reach(changed(old('2027-06-01', '2027-08-01'), 2028, dates)), [2027, 2028], 'One year\'s dates, when the next is set');
    same(run(`yearSettings(${changed(old('2027-06-01', '2027-08-01'), 2028, dates)}, 2029).weekdayTimeSettings`), { 1: ['9:00 AM'] }, 'A new year should start with the last one\'s times.');
    same(run(`copyYear(${old('2028-02-29', '2028-08-01')}, 2028, 2029).years[2029].dateWindowStart`), '2029-02-28', 'February 29');
});

// ---- Printing ------------------------------------------------------------------------------
test('Whatever a family types is printed as text, never run as code', async () => {
    const code = (n) => `<img src="x" onerror="alert(${n})">`;
    putLesson({ month: 6, day: 10, time: '4:00 PM', swimmer: code(1), lessonType: 'group', swimmer2Name: code(2), parentName: code(3), phone: code(4) });
    putLesson({ month: 6, day: 11, time: '4:00 PM', swimmer: "Zoe O'Neil & Co", id: 'plain' });
    world.admin = true;
    const page = await Page.open('?admin');
    await until(() => lessonRows(page).length === 2, 'the lessons on the dashboard');
    let html = '';
    page.window.open = () => ({ document: { write: (text) => { html += text; }, close() {} }, print() {} });
    await page.click('Print Schedule');
    const printed = new DOMParser().parseFromString(html, 'text/html'), text = printed.body.textContent;
    check(!printed.querySelector('img'), 'Something a family typed was added to the printed page as code.');
    [1, 2, 3, 4].forEach(n => check(text.includes(code(n)), `The text a family typed (${n}) is missing from the printed page.`));
    check(text.includes("Zoe O'Neil & Co"), 'An ordinary name with an apostrophe is printed wrongly.');
});
