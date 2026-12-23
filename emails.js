// Every email the site sends is composed here: wording, header, colors, and which sections
// appear. EmailJS holds a single flexible design (email-template.html), saved in both of its
// templates because each one is addressed differently: one to the family, one to Coach Conor.
//
// To change an email, edit `write` below. An email has these parts, all optional except
// subject, heading and message:
//   look      one of LOOKS: the header's colors and icon
//   sections  a list built with box(), rows() or lessonRows(); they appear in order
//   button    [text, page on swimforlifellc.com]; always the same blue
//   closing   the sign-off above Coach Conor's name
// The design only needs changing in EmailJS to support something these parts can't do.
// Values are shown as plain text and buttons only lead to swimforlifellc.com. Keep it that
// way: the EmailJS key is public, so a design accepting HTML or any link could be abused.
var LessonEmails = (function () {
    const SERVICE = 'service_m2kd61t';
    const TO_FAMILY = 'template_8urgsqv'; // goes to {{parent_email}}
    const TO_COACH = 'template_bj30128';  // goes to Coach Conor

    const LOOKS = {
        booked: { icon: '✓', color: '#1e40af', color_light: '#0284c7' },
        moved: { icon: '⇄', color: '#5b21b6', color_light: '#7c3aed' },
        cancelled: { icon: '✕', color: '#991b1b', color_light: '#dc2626' },
        info: { icon: 'i', color: '#115e59', color_light: '#0f766e' }
    };
    const BOXES = {
        plain: { background: '#f8fafc', border: '#cbd5e1' },
        good: { background: '#f0fdf4', border: '#16a34a' },
        note: { background: '#fffbeb', border: '#f59e0b' }
    };

    // ---- Building blocks. Every field is always filled in, so none is left to EmailJS.
    // A section titled '' starts with just a dividing line.
    const section = (title, parts) => ({ has_title: title !== null, title: title || '', title_color: '#0369a1', has_text: false, text: '', text_line: 'none', ...BOXES.plain, rows: [], ...parts });
    const box = (title, text, kind = 'plain') => section(title, { has_text: true, text, ...BOXES[kind] });
    const row = (label, value, style) => value && { label, value: String(value), value_color: { good: '#15803d', old: '#64748b', cancelled: '#b91c1c' }[style] || '#1e293b', value_line: style === 'old' ? 'line-through' : 'none' };
    const rows = (title, ...items) => section(title, { rows: items.filter(Boolean) });

    const day = (slot, withYear) => {
        const [y, m, d] = slot.dateKey.split('-').map(Number);
        return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(withYear && { year: 'numeric' }) });
    };
    const shortDay = (slot) => {
        const [y, m, d] = slot.dateKey.split('-').map(Number);
        return new Date(y, m, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    };
    const when = (slot, withYear) => `${day(slot, withYear)} at ${slot.time}`;
    const list = (slots) => slots.map((s, i) => `${slots.length > 1 ? `${i + 1}. ` : ''}${when(s, true)}`).join('\n');
    const count = (n) => `${n} lesson${n === 1 ? '' : 's'}`;
    const isGroup = (l) => l.lessonType === 'group';
    const swimmersOf = (l) => [[l.swimmer1Name, l.swimmer1Birthday], isGroup(l) && [l.swimmer2Name, l.swimmer2Birthday]].filter(s => s && s[0]);

    // Coach Conor sees full names. Parents see just the first name when the child shares their last name.
    const names = (lessons, reader) => {
        const all = lessons.flatMap(l => swimmersOf(l).map(([name]) => {
            const { first, last } = splitName(name);
            return reader === 'parent' && last && last.toLowerCase() === splitName(l.parentName).last.toLowerCase() ? first : name.trim();
        }));
        return [...new Set(all)].join(', ').replace(/, ([^,]*)$/, ' & $1') || (reader === 'parent' ? 'Your swimmer' : 'A swimmer');
    };

    const poolText = (lesson, pools) => {
        const pool = (pools || []).find(p => p.id === lesson.poolId);
        return pool ? [pool.name, pool.address].filter(Boolean).join('\n') : '';
    };
    const swimmerText = (lesson) => swimmersOf(lesson).map(([name, birthday]) => birthday ? `${name} (age ${calculateAge(birthday)})` : name).join('\n');
    const typeText = (lesson) => isGroup(lesson) ? 'Group (2 swimmers), 30 minutes' : 'Private (1 swimmer), 30 minutes';
    // Where the lesson is comes first in every email, before the other sections.
    const poolSection = (text) => text && rows('Location', row('Pool', text));
    const location = ({ lesson, pools }) => poolSection(poolText(lesson, pools));
    const swimmerRow = ({ lesson }) => row(isGroup(lesson) ? 'Swimmers' : 'Swimmer', swimmerText(lesson));

    // Each detail that differs from `before`, the lesson as it was: the old one crossed out,
    // then the new one.
    const changeRows = ({ before, lesson, pools }) => !before ? [] : [
        ['swimmer', swimmerText], ['pool', l => poolText(l, pools)], ['lesson type', typeText], ['price', l => `$${l.price || (isGroup(l) ? 70 : 40)}`],
        ['parent', l => l.parentName], ['phone', l => l.phone], ['email', l => l.email]
    ].flatMap(([label, text]) => {
        const was = text(before) || '', now = text(lesson) || '';
        // A phone number that is only formatted differently hasn't changed.
        const plain = (value) => label === 'phone' ? value.replace(/\D/g, '') : value.trim();
        return plain(was) === plain(now) ? [] : [row(`Old ${label}`, was, 'old'), row(`New ${label}`, now || 'None')];
    });
    const timeRows = ({ from, to }) => [row('Old time', when(from, true), 'old'), row('New time', when(to, true))];
    // A move starts with the pool unless it is already there as one of the changes.
    const moveSections = (info) => [(!info.before || info.before.poolId === info.lesson.poolId) && location(info),
        rows('What changed', ...timeRows(info), ...changeRows(info))];
    const cancelledSections = (info) => [location(info), rows('Cancelled lesson', row('Time', when(info.slots[0], true), 'cancelled'))];
    const lessonRows = (title, info, lessons) => rows(title, swimmerRow(info), row('Lesson type', typeText(info.lesson)),
        row(lessons > 1 ? 'Price per lesson' : 'Price', `$${info.lesson.price}`, 'good'),
        lessons > 1 && row('Total', `$${info.lesson.price * lessons} for ${count(lessons)}`, 'good'));
    // Several changes at once. Each is { lesson, from, to, before }, as in changes.js.
    const kindOf = ({ from, to }) => !from ? 'booked' : !to ? 'cancelled' : from.dateKey === to.dateKey && from.time === to.time ? 'modified' : 'rescheduled';
    const sentenceList = (parts) => parts.join(', ').replace(/, ([^,]*)$/, ' and $1');
    const summary = ({ changes, pools, who }, reader) => {
        const start = ({ from, to }) => { const { dateKey, time } = from || to; return SwimBookings.lessonStart(dateKey, time); };
        const all = [...changes].sort((a, b) => start(a) - start(b));
        const groups = ['rescheduled', 'modified', 'cancelled', 'booked'].map(kind => ({ kind, list: all.filter(c => kindOf(c) === kind) })).filter(g => g.list.length);
        const severalSwimmers = new Set(all.map(c => names([c.lesson], reader))).size > 1;
        const poolNames = [...new Set(all.map(c => poolText(c.lesson, pools)))], onePool = poolNames.length === 1;
        const swimmer = (c) => severalSwimmers && row('Swimmer', names([c.lesson], reader));
        const pool = (c) => !onePool && row('Pool', poolText(c.lesson, pools));
        const title = (kind, list) => `${{ booked: 'New', modified: 'Modified', cancelled: 'Cancelled', rescheduled: 'Rescheduled' }[kind]} lesson${list.length > 1 ? 's' : ''}`;
        const details = (c) => changeRows({ ...c, pools });
        const sections = groups.flatMap(({ kind, list }) => kind === 'rescheduled' || kind === 'modified'
            // Each of these gets its own section so the old and new details stay together
            ? list.map((c, i) => rows(i ? '' : title(kind, list), swimmer(c), pool(c), ...(kind === 'modified' ? [row('Time', when(c.to, true))] : timeRows(c)), ...details(c)))
            : [rows(title(kind, list), ...list.flatMap(c => [pool(c), row(severalSwimmers ? names([c.lesson], reader) : 'Time', when(c.to || c.from, true), kind === 'cancelled' && 'cancelled')]))]);
        if (onePool) sections.unshift(poolSection(poolNames[0]));
        const only = groups.length === 1 ? groups[0].kind : null, n = changes.length;
        const past = { booked: 'scheduled', rescheduled: 'rescheduled', modified: 'modified', cancelled: 'cancelled' };
        return {
            sections, only, n,
            look: { booked: 'booked', cancelled: 'cancelled', modified: 'info' }[only] || 'moved',
            // "2 moved, 1 cancelled"
            tally: groups.map(({ kind, list }) => `${list.length} ${kind === 'rescheduled' ? 'moved' : kind}`).join(', '),
            // "rescheduled 2 and cancelled 1 of Amy's lessons"
            did: only === 'booked' ? `scheduled ${count(n)} for ${who}` : `${sentenceList(groups.map(({ kind, list }) => `${past[kind]} ${list.length}`))} of ${who}'s lessons`,
            // "2 of Amy's lessons have been rescheduled, and 1 has been cancelled"
            done: groups.map(({ kind, list }, i) => `${i && i === groups.length - 1 ? 'and ' : ''}${list.length}${i ? '' : ` of ${who}'s lessons`} ${list.length === 1 ? 'has' : 'have'} been ${kind}`).join(', ')
        };
    };
    const contactRows = (info) => rows('Family', swimmerRow(info), row('Parent', info.lesson.parentName), row('Phone', info.lesson.phone), row('Email', info.lesson.email), row('Other adult', secondAdultText(info.lesson)));

    const BRING = box('What to bring', 'Swimsuit, goggles, and a towel.\nPayment is by cash, check, or Zelle.', 'good');
    const CHANGES = box('Need to change a lesson?', 'You can reschedule or cancel online up to 24 hours before it starts. After that, please call or text 919-695-1534.', 'note');
    const SEE_YOU = 'If you have any questions, just reply to this email or call or text.\nSee you at the pool!';

    // ---- The emails. `by` is who made the change: 'family' or 'coach'.
    const write = {
        parent: {
            booked: (info) => {
                const { by, slots, who } = info, one = slots.length === 1;
                return {
                    look: 'booked',
                    subject: one ? `${who}'s lesson has been booked for ${shortDay(slots[0])}` : `${who}'s ${count(slots.length)} have been booked, starting ${shortDay(slots[0])}`,
                    heading: one ? 'Your lesson is booked' : 'Your lessons are booked',
                    message: by === 'coach'
                        ? `Coach Conor scheduled ${one ? 'a lesson' : count(slots.length)} for ${who}${one ? ' on' : ', starting'} ${when(slots[0])}.`
                        : one ? `${who}'s lesson is scheduled for ${when(slots[0])}.` : `${who}'s ${count(slots.length)} are scheduled, starting ${when(slots[0])}.`,
                    sections: [location(info), box(one ? 'Your new lesson' : 'Your new lessons', list(slots)), lessonRows('Lesson details', info, slots.length), BRING, CHANGES],
                    closing: SEE_YOU
                };
            },
            rescheduled: (info) => ({
                look: 'moved',
                subject: `${info.who}'s lesson has been moved to ${info.from.dateKey === info.to.dateKey ? `${info.to.time} on ` : ''}${shortDay(info.to)}`,
                heading: 'Your lesson has been rescheduled',
                message: info.by === 'coach'
                    ? `Coach Conor rescheduled ${info.who}'s lesson on ${when(info.from)}. It is now on ${when(info.to)}.`
                    : `${info.who}'s lesson on ${when(info.from)} has been moved to ${when(info.to)}.`,
                sections: [...moveSections(info), CHANGES],
                closing: SEE_YOU
            }),
            updated: (info) => ({
                look: 'info',
                subject: `${info.who}'s ${shortDay(info.slots[0])} lesson has been modified`,
                heading: 'Your lesson has been modified',
                message: `Coach Conor modified the details of ${info.who}'s lesson on ${when(info.slots[0])}.`,
                sections: [location(info), rows('What changed', ...changeRows(info)), lessonRows('Lesson details now', info, 1)],
                closing: SEE_YOU
            }),
            cancelled: (info) => ({
                look: 'cancelled',
                subject: `${info.who}'s ${shortDay(info.slots[0])} lesson has been cancelled`,
                heading: 'Your lesson has been cancelled',
                message: `${info.by === 'coach' ? `Coach Conor cancelled ${info.who}'s lesson on ${when(info.slots[0])}` : `${info.who}'s lesson on ${when(info.slots[0])} has been cancelled`}.`,
                sections: [...cancelledSections(info), info.by !== 'coach' && box('Cancelled by mistake?', 'You can book again online, or call or text 919-695-1534.', 'note')],
                button: ['See your other lessons', info.familyPage],
                closing: info.by === 'coach' ? 'If you have any questions, just reply to this email or call or text.' : 'I hope to see you at the pool another time!'
            }),
            // Several changes made in one visit
            changed: (info) => {
                const { sections, only, n, look, tally, did, done } = summary(info, 'parent'), { who } = info;
                return {
                    look,
                    subject: only ? `${n} of ${who}'s lessons have been ${only === 'rescheduled' ? 'moved' : only}` : `${who}'s lessons have been changed: ${tally}`,
                    heading: only === 'booked' ? 'Your lessons are booked' : `Your lessons have been ${only || 'changed'}`,
                    message: `${info.by === 'coach' ? `Coach Conor ${did}` : done}.`,
                    sections: [...sections, CHANGES],
                    closing: SEE_YOU
                };
            },
            // They asked for new times, but someone else had just booked every one of them
            missed: ({ who, missed }) => {
                const [{ from, to }] = missed, one = missed.length === 1;
                return {
                    look: 'info',
                    subject: one ? `${who}'s ${shortDay(from)} lesson has not been moved` : `${missed.length} of ${who}'s lessons have not been moved`,
                    heading: one ? 'Your lesson has not been moved' : 'Your lessons have not been moved',
                    message: one ? `Someone else booked ${when(to)} just before you, so ${who}'s lesson is still on ${when(from)}.` : `Someone else booked the new times just before you, so these lessons are still at their original times.`,
                    sections: missed.map((c, i) => rows(i ? '' : one ? 'Your lesson' : 'Your lessons', row('Still booked', when(c.from, true)), row('Not available', when(c.to, true), 'old'))).concat(CHANGES),
                    closing: SEE_YOU
                };
            },
            link: (info) => ({
                look: 'info',
                subject: `Your private link for ${info.who}'s lessons`,
                heading: 'Your lessons page',
                message: `Here is your private link to see ${info.who}'s lessons. You can also use it to reschedule or cancel.`,
                sections: [location(info), rows('Coming up', row('Next lesson', when(info.slots[0], true)), row('Scheduled', count(info.total))), CHANGES],
                closing: SEE_YOU
            })
        },
        coach: {
            booked: (info) => {
                const { slots, who, parent } = info, one = slots.length === 1;
                return {
                    look: 'booked',
                    subject: `New booking: ${who}, ${one ? `${shortDay(slots[0])} at ${slots[0].time}` : `${count(slots.length)} from ${shortDay(slots[0])}`}`,
                    heading: 'New booking',
                    message: one ? `${parent} scheduled a lesson for ${who} on ${when(slots[0])}.` : `${parent} scheduled ${count(slots.length)} for ${who}, starting ${when(slots[0])}.`,
                    sections: [location(info), box(one ? 'New lesson' : 'New lessons', list(slots)), contactRows(info), info.lesson.familyNotes && box(`Note from ${parent}`, info.lesson.familyNotes, 'note'), lessonRows('Lesson details', info, slots.length)]
                };
            },
            rescheduled: (info) => ({
                look: 'moved',
                subject: `Moved: ${info.who}, ${info.from.dateKey === info.to.dateKey ? `${shortDay(info.from)}, ${info.from.time} to ${info.to.time}` : `${shortDay(info.from)} to ${shortDay(info.to)}`}`,
                heading: 'Lesson rescheduled',
                message: `${info.parent} rescheduled ${info.who}'s lesson on ${when(info.from)}. It has been moved to ${when(info.to)}.`,
                sections: [...moveSections(info), contactRows(info)]
            }),
            cancelled: (info) => ({
                look: 'cancelled',
                subject: `Cancelled: ${info.who}, ${shortDay(info.slots[0])} at ${info.slots[0].time}`,
                heading: 'Lesson cancelled',
                message: `${info.parent} cancelled ${info.who}'s lesson on ${when(info.slots[0])}. That time is open for booking again.`,
                sections: [...cancelledSections(info), contactRows(info)]
            }),
            changed: (info) => {
                const { sections, only, n, look, tally, did } = summary(info, 'coach'), { who, parent } = info;
                return {
                    look,
                    subject: only ? `${only === 'rescheduled' ? 'Moved' : 'Cancelled'}: ${who}, ${count(n)}` : `Changed: ${who}, ${tally}`,
                    heading: `Lessons ${only || 'changed'}`,
                    message: `${parent} ${did}. The old times are open for booking again.`,
                    sections: [...sections, contactRows(info)]
                };
            }
        }
    };

    // For a family whose other changes went through: the ones that did not.
    const missedBox = (missed) => box(missed.length === 1 ? 'One change did not go through' : `${missed.length} changes did not go through`,
        missed.map(c => `Your lesson on ${when(c.from)} has not been moved, because someone else booked ${when(c.to)} just before you. It is still at its original time.`).join('\n\n')
        + '\n\nTo choose another time, use the button below.', 'note');

    // Turns an email into the fields the EmailJS design expects.
    const compose = (reader, kind, info) => {
        const familyPage = SwimBookings.familyPath(info.familyId);
        const { look, sections, button, closing, ...text } = write[reader][kind]({ ...info, who: names((info.changes || (kind === 'missed' && info.missed) || [info]).map(c => c.lesson), reader), parent: info.lesson.parentName || 'A parent', familyPage });
        const [buttonText, page] = button || (reader === 'parent' ? ['See, reschedule, or cancel lessons', familyPage] : ['Open the dashboard', '?admin']);
        const greeting = reader === 'parent' ? `Hi ${splitName(info.lesson.parentName).first || 'there'},` : '';
        return {
            ...text, ...LOOKS[look],
            has_greeting: !!greeting, greeting,
            sections: [reader === 'parent' && kind !== 'missed' && info.missed && info.missed.length > 0 && missedBox(info.missed), ...sections].filter(Boolean),
            has_button: true, button_text: buttonText, link_path: page,
            has_closing: !!closing, closing: closing || '',
            footer: reader === 'parent' ? "The button in this email is private to you, so please don't forward it." : 'Sent automatically by swimforlifellc.com.',
            parent_email: info.lesson.email || ''
        };
    };

    // Sent with `keepalive`, so the browser finishes sending even if the page is closed meanwhile.
    // EmailJS's own send() can't do that; it is only for browsers without keepalive.
    const deliver = async (template, fields) => {
        if (!('keepalive' in Request.prototype)) return emailjs.send(SERVICE, template, fields);
        const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST', keepalive: true, headers: { 'Content-type': 'application/json' },
            body: JSON.stringify({ user_id: EMAILJS_PUBLIC_KEY, service_id: SERVICE, template_id: template, template_params: fields })
        });
        if (!response.ok) throw new Error(await response.text());
    };
    const toFamily = async (kind, info) => {
        if (!info.lesson.email) throw new Error('No email address for this family');
        return deliver(TO_FAMILY, compose('parent', kind, info));
    };
    const toCoach = async (kind, info) => deliver(TO_COACH, compose('coach', kind, info));

    // For what a family does: tells them and Coach Conor. Resolves to who was told; whatever
    // they did is already saved either way.
    const tellBoth = async (kind, info) => {
        const attempt = (send, who) => send(kind, { ...info, by: 'family' }).then(() => true, e => { console.error(`Email to ${who} failed:`, e); return false; });
        const [coach, family] = await Promise.all([attempt(toCoach, 'coach'), attempt(toFamily, 'family')]);
        return { coach, family };
    };
    // One email for all of the changes to a family's lessons (see changes.js). `by` is who made
    // them: a family's changes are also sent to Coach Conor. `missed` is changes that a family
    // could not make because the time was taken; only the family hears about those. Resolves
    // like tellBoth.
    const tellChanges = (changes, pools, by, missed = []) => {
        const [{ lesson, from, to, before }] = [...changes, ...missed];
        const info = { lesson, familyId: lesson.familyId, pools, by, missed, from, to, before, slots: [to || from] };
        const tell = (kind, extra) => by === 'family' && kind !== 'missed' ? tellBoth(kind, { ...info, ...extra })
            : toFamily(kind, { ...info, ...extra }).then(() => ({ family: true }), e => { console.error('Email to family failed:', e); return { family: false }; });
        if (changes.length === 0) return tell('missed');
        if (changes.length === 1) return tell({ modified: 'updated' }[kindOf(changes[0])] || kindOf(changes[0]));
        // New lessons that differ only in their time get the full booking confirmation.
        const alike = changes.every(c => kindOf(c) === 'booked' && !changeRows({ before: lesson, lesson: c.lesson, pools }).length);
        const byTime = (a, b) => SwimBookings.lessonStart(a.dateKey, a.time) - SwimBookings.lessonStart(b.dateKey, b.time);
        return alike ? tell('booked', { slots: changes.map(c => c.to).sort(byTime) }) : tell('changed', { changes });
    };

    // Whether an edit changed any detail that an email would show.
    const detailsChanged = (before, lesson, pools) => changeRows({ before, lesson, pools }).length > 0;

    return { toFamily, tellChanges, detailsChanged };
})();
