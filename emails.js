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
    const section = (title, parts) => ({ has_title: !!title, title: title || '', title_color: '#0369a1', has_text: false, text: '', text_line: 'none', ...BOXES.plain, rows: [], ...parts });
    const box = (title, text, kind = 'plain', crossedOut) => section(title, { has_text: true, text, text_line: crossedOut ? 'line-through' : 'none', ...BOXES[kind] });
    const row = (label, value, style) => value && { label, value: String(value), value_color: { good: '#15803d', old: '#64748b' }[style] || '#1e293b', value_line: style === 'old' ? 'line-through' : 'none' };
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
    const poolRow = ({ lesson, pools }, style) => row('Pool', poolText(lesson, pools), style);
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
    // The pool is listed after a move unless it is already there as one of the changes.
    const moveRows = (info) => [...timeRows(info), ...changeRows(info),
        (!info.before || info.before.poolId === info.lesson.poolId) && poolRow(info)];
    const cancelledRows = (info) => rows('Cancelled lesson', row('Time', when(info.slots[0], true), 'old'), poolRow(info, 'old'));
    const lessonRows = (title, info, lessons) => rows(title, poolRow(info), swimmerRow(info), row('Lesson type', typeText(info.lesson)),
        row(lessons > 1 ? 'Price per lesson' : 'Price', `$${info.lesson.price}`, 'good'),
        lessons > 1 && row('Total', `$${info.lesson.price * lessons} for ${count(lessons)}`, 'good'));
    // Several changes at once: what happened to each lesson, moved ones first.
    const summary = ({ changes, pools }, reader) => {
        const byDate = (list) => list.sort((a, b) => SwimBookings.lessonStart(a.from.dateKey, a.from.time) - SwimBookings.lessonStart(b.from.dateKey, b.from.time));
        const moved = byDate(changes.filter(c => c.to)), cancelled = byDate(changes.filter(c => !c.to));
        const several = new Set(changes.map(c => names([c.lesson], reader))).size > 1;
        const swimmer = (c) => several && row('Swimmer', names([c.lesson], reader));
        const poolsOf = (list, style) => [...new Set(list.map(c => poolText(c.lesson, pools)))].map(p => row('Pool', p, style));
        const sections = [
            moved.length > 0 && rows(moved.length > 1 ? 'Rescheduled lessons' : 'Rescheduled lesson', ...moved.flatMap(c => [swimmer(c), ...timeRows(c)]), ...poolsOf(moved)),
            cancelled.length > 0 && rows(cancelled.length > 1 ? 'Cancelled lessons' : 'Cancelled lesson', ...cancelled.flatMap(c => [swimmer(c), row('Time', when(c.from, true), 'old')]), ...poolsOf(cancelled, 'old'))
        ];
        return { moved: moved.length, cancelled: cancelled.length, sections, look: moved.length ? 'moved' : 'cancelled' };
    };
    const contactRows = (info) => rows('Family', swimmerRow(info), row('Parent', info.lesson.parentName), row('Phone', info.lesson.phone), row('Email', info.lesson.email));

    const BRING = box('What to bring', 'Swimsuit, goggles and a towel.\nPayment is by cash, check or Zelle.', 'good');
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
                    sections: [box(one ? 'Your new lesson' : 'Your new lessons', list(slots)), lessonRows('Lesson details', info, slots.length), BRING, CHANGES],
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
                sections: [rows('What changed', ...moveRows(info)), CHANGES],
                closing: SEE_YOU
            }),
            updated: (info) => ({
                look: 'info',
                subject: `${info.who}'s ${shortDay(info.slots[0])} lesson has been modified`,
                heading: 'Your lesson has been modified',
                message: `Coach Conor modified the details of ${info.who}'s lesson on ${when(info.slots[0])}.`,
                sections: [rows('What changed', ...changeRows(info)), lessonRows('Lesson details now', info, 1)],
                closing: SEE_YOU
            }),
            cancelled: (info) => {
                const { by, slots, who } = info, one = slots.length === 1;
                const what = one ? `lesson on ${when(slots[0])}` : `${count(slots.length)} listed below`;
                return {
                    look: 'cancelled',
                    subject: one ? `${who}'s ${shortDay(slots[0])} lesson has been cancelled` : `${who}'s ${count(slots.length)} have been cancelled`,
                    heading: `Your ${one ? 'lesson has' : 'lessons have'} been cancelled`,
                    message: by === 'coach' ? `Coach Conor cancelled ${who}'s ${what}.` : `${who}'s ${what} ${one ? 'has' : 'have'} been cancelled.`,
                    sections: [
                        one ? cancelledRows(info) : box('Cancelled lessons', list(slots), 'plain', true),
                        by !== 'coach' && box('Cancelled by mistake?', 'You can book again online, or call or text 919-695-1534.', 'note')
                    ],
                    button: ['See your other lessons', info.familyPage],
                    closing: by === 'coach' ? 'If you have any questions, just reply to this email or call or text.' : 'I hope to see you at the pool another time!'
                };
            },
            // Several changes the family made in one visit
            changed: (info) => {
                const { moved, cancelled, sections, look } = summary(info, 'parent'), { who } = info;
                const have = (n) => n === 1 ? 'has' : 'have';
                const what = !cancelled ? 'rescheduled' : !moved ? 'cancelled' : 'changed';
                return {
                    look,
                    subject: moved && cancelled ? `${who}'s lessons have been changed: ${moved} moved, ${cancelled} cancelled` : `${moved || cancelled} of ${who}'s lessons have been ${moved ? 'moved' : 'cancelled'}`,
                    heading: `Your lessons have been ${what}`,
                    message: moved && cancelled
                        ? `${moved} of ${who}'s lessons ${have(moved)} been rescheduled, and ${cancelled} ${have(cancelled)} been cancelled.`
                        : `${moved || cancelled} of ${who}'s lessons have been ${what}.`,
                    sections: [...sections, CHANGES],
                    closing: SEE_YOU
                };
            },
            link: (info) => ({
                look: 'info',
                subject: `Your private link for ${info.who}'s lessons`,
                heading: 'Your lessons page',
                message: `Here is your private link to see ${info.who}'s lessons. You can also use it to reschedule or cancel.`,
                sections: [rows('Coming up', row('Next lesson', when(info.slots[0], true)), row('Scheduled', count(info.total)), poolRow(info)), CHANGES],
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
                    sections: [box(one ? 'New lesson' : 'New lessons', list(slots)), contactRows(info), lessonRows('Lesson details', info, slots.length)]
                };
            },
            rescheduled: (info) => ({
                look: 'moved',
                subject: `Moved: ${info.who}, ${info.from.dateKey === info.to.dateKey ? `${shortDay(info.from)}, ${info.from.time} to ${info.to.time}` : `${shortDay(info.from)} to ${shortDay(info.to)}`}`,
                heading: 'Lesson rescheduled',
                message: `${info.parent} rescheduled ${info.who}'s lesson on ${when(info.from)}. It has been moved to ${when(info.to)}.`,
                sections: [rows('What changed', ...moveRows(info)), contactRows(info)]
            }),
            cancelled: (info) => ({
                look: 'cancelled',
                subject: `Cancelled: ${info.who}, ${shortDay(info.slots[0])} at ${info.slots[0].time}`,
                heading: 'Lesson cancelled',
                message: `${info.parent} cancelled ${info.who}'s lesson on ${when(info.slots[0])}. That time is open for booking again.`,
                sections: [cancelledRows(info), contactRows(info)]
            }),
            changed: (info) => {
                const { moved, cancelled, sections, look } = summary(info, 'coach'), { who, parent } = info;
                return {
                    look,
                    subject: moved && cancelled ? `Changed: ${who}, ${moved} moved, ${cancelled} cancelled` : `${moved ? 'Moved' : 'Cancelled'}: ${who}, ${count(moved || cancelled)}`,
                    heading: `Lessons ${!cancelled ? 'rescheduled' : !moved ? 'cancelled' : 'changed'}`,
                    message: `${parent} ${moved && cancelled ? `rescheduled ${moved} of ${who}'s lessons and cancelled ${cancelled}` : `${moved ? 'rescheduled' : 'cancelled'} ${moved || cancelled} of ${who}'s lessons`}. The old times are open for booking again.`,
                    sections: [...sections, contactRows(info)]
                };
            }
        }
    };

    // Turns an email into the fields the EmailJS design expects.
    const compose = (reader, kind, info) => {
        const familyPage = SwimBookings.familyPath(info.familyId);
        const { look, sections, button, closing, ...text } = write[reader][kind]({ ...info, who: names(info.changes ? info.changes.map(c => c.lesson) : [info.lesson], reader), parent: info.lesson.parentName || 'A parent', familyPage });
        const [buttonText, page] = button || (reader === 'parent' ? ['See, reschedule or cancel lessons', familyPage] : ['Open the dashboard', '?admin']);
        const greeting = reader === 'parent' ? `Hi ${splitName(info.lesson.parentName).first || 'there'},` : '';
        return {
            ...text, ...LOOKS[look],
            has_greeting: !!greeting, greeting,
            sections: sections.filter(Boolean),
            has_button: true, button_text: buttonText, link_path: page,
            has_closing: !!closing, closing: closing || '',
            footer: reader === 'parent' ? "The button in this email is private to you, so please don't forward it." : 'Sent automatically by swimforlifellc.com.',
            parent_email: info.lesson.email || ''
        };
    };

    // `leaving` is for a page that is closing: the browser finishes sending after it is gone.
    const deliver = async (template, fields, leaving) => {
        if (!leaving) return emailjs.send(SERVICE, template, fields);
        const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST', keepalive: true, headers: { 'Content-type': 'application/json' },
            body: JSON.stringify({ user_id: EMAILJS_PUBLIC_KEY, service_id: SERVICE, template_id: template, template_params: fields })
        });
        if (!response.ok) throw new Error(await response.text());
    };
    const toFamily = async (kind, info) => {
        if (!info.lesson.email) throw new Error('No email address for this family');
        return deliver(TO_FAMILY, compose('parent', kind, info), info.leaving);
    };
    const toCoach = async (kind, info) => deliver(TO_COACH, compose('coach', kind, info), info.leaving);

    // For what a family does: tells them and Coach Conor. Resolves to who was told; whatever
    // they did is already saved either way.
    const tellBoth = async (kind, info) => {
        const attempt = (send, who) => send(kind, { ...info, by: 'family' }).then(() => true, e => { console.error(`Email to ${who} failed:`, e); return false; });
        const [coach, family] = await Promise.all([attempt(toCoach, 'coach'), attempt(toFamily, 'family')]);
        return { coach, family };
    };
    // One email for everything a family changed: [{ lesson, from, to }], `to` null if cancelled.
    const tellChanges = (changes, pools, leaving) => {
        const [{ lesson, from, to }] = changes;
        const info = { lesson, familyId: lesson.familyId, pools, leaving };
        if (changes.length > 1) return tellBoth('changed', { ...info, changes });
        return to ? tellBoth('rescheduled', { ...info, from, to }) : tellBoth('cancelled', { ...info, slots: [from] });
    };

    // Whether an edit changed any detail that an email would show.
    const detailsChanged = (before, lesson, pools) => changeRows({ before, lesson, pools }).length > 0;

    return { toFamily, tellBoth, tellChanges, detailsChanged };
})();
