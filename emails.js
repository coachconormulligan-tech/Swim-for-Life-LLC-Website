// Every email the site sends is written here. EmailJS holds two designs, one for parents
// (email-template-parent.html) and one for Coach Conor (email-template-coach.html). The
// site fills in their fields:
//
//   both     {{subject}} {{heading}} {{message}} {{details}} {{parent_email}}
//   parents  {{greeting}} {{button_text}} {{link_path}} {{note}}
//   coach    {{swimmer_info}} {{parent_name}} {{parent_phone}}
//
// To change what an email says, edit this file. The designs only need changing in EmailJS if
// you want them to look different. Buttons always go to swimforlifellc.com.
var LessonEmails = (function () {
    const SERVICE = 'service_m2kd61t';
    const TO_FAMILY = 'template_8urgsqv'; // goes to {{parent_email}}
    const TO_COACH = 'template_bj30128';  // goes to Coach Conor

    const CHANGE_NOTE = 'You can reschedule or cancel online up to 24 hours before a lesson. After that, please call or text 919-695-1534.';
    const BRING_NOTE = `Please bring a swimsuit, goggles and a towel. Payment is by cash, check or Zelle.\n\n${CHANGE_NOTE}`;

    const swimmers = (l) => [l.swimmer1Name, l.lessonType === 'group' && l.swimmer2Name].filter(Boolean).join(' & ') || 'Your swimmer';
    const day = (slot, withYear) => {
        const [y, m, d] = slot.dateKey.split('-').map(Number);
        return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(withYear && { year: 'numeric' }) });
    };
    const when = (slot, withYear) => `${day(slot, withYear)} at ${slot.time}`;
    const numbered = (slots) => slots.map((s, i) => `${slots.length > 1 ? `${i + 1}. ` : ''}${when(s, true)}`).join('\n');
    const place = (l, pools) => {
        const pool = (pools || []).find(p => p.id === l.poolId);
        return pool ? `Pool: ${pool.name}${pool.address ? `, ${pool.address}` : ''}` : '';
    };
    const lines = (...parts) => parts.filter(Boolean).join('\n');
    const count = (n) => `${n} lesson${n === 1 ? '' : 's'}`;

    // What each kind of email says. `by` is who made the change: 'family' or 'coach'.
    // `reader` is who the email is for: parents are told about their swimmer's lesson, and
    // Coach Conor is told who did what.
    const write = {
        booked: ({ by, reader, lesson, slots, pools }) => {
            const who = swimmers(lesson), one = slots.length === 1;
            return {
                subject: `${one ? 'Lesson' : 'Lessons'} scheduled: ${who}`,
                heading: one ? 'Lesson scheduled' : 'Lessons scheduled',
                message: by === 'coach'
                    ? `Coach Conor scheduled ${one ? 'a lesson' : count(slots.length)} for ${who}${one ? ' on' : ', starting'} ${when(slots[0])}.`
                    : reader === 'parent' ? (one ? `${who}'s lesson is scheduled for ${when(slots[0])}.` : `${who}'s ${count(slots.length)} are scheduled, starting ${when(slots[0])}.`)
                    : one ? `${who} scheduled a lesson for ${when(slots[0])}.` : `${who} scheduled ${count(slots.length)}, starting ${when(slots[0])}.`,
                details: lines(numbered(slots), '\u00a0', place(lesson, pools),
                    `${lesson.lessonType === 'group' ? 'Group (2 swimmers)' : 'Private (1 swimmer)'}, 30 minutes`,
                    one ? `Price: $${lesson.price}` : `Price: $${lesson.price} per lesson, $${lesson.price * slots.length} total`),
                note: BRING_NOTE
            };
        },
        rescheduled: ({ by, reader, lesson, from, to, pools }) => {
            const who = swimmers(lesson);
            return {
                subject: `Lesson rescheduled: ${who}`,
                heading: 'Lesson rescheduled',
                message: by === 'coach'
                    ? `Coach Conor rescheduled ${who}'s lesson on ${when(from)}. It is now on ${when(to)}.`
                    : reader === 'parent' ? `${who}'s lesson on ${when(from)} has been moved to ${when(to)}.`
                    : `${who} rescheduled their lesson on ${when(from)}. They moved it to ${when(to)}.`,
                details: lines(`Old time: ${when(from, true)}`, `New time: ${when(to, true)}`, place(lesson, pools)),
                note: CHANGE_NOTE
            };
        },
        updated: ({ lesson, slots, pools }) => ({
            subject: `Lesson updated: ${swimmers(lesson)}`,
            heading: 'Lesson updated',
            message: `Coach Conor updated the details of ${swimmers(lesson)}'s lesson on ${when(slots[0])}.`,
            details: lines(when(slots[0], true), place(lesson, pools), `${lesson.lessonType === 'group' ? 'Group (2 swimmers)' : 'Private (1 swimmer)'}, 30 minutes`, `Price: $${lesson.price}`),
            note: CHANGE_NOTE
        }),
        cancelled: ({ by, reader, lesson, slots, pools }) => {
            const who = swimmers(lesson), one = slots.length === 1;
            const what = one ? `lesson on ${when(slots[0])}` : `${count(slots.length)} listed below`;
            return {
                subject: `${one ? 'Lesson' : 'Lessons'} cancelled: ${who}`,
                heading: one ? 'Lesson cancelled' : 'Lessons cancelled',
                message: by === 'coach' ? `Coach Conor cancelled ${who}'s ${what}.`
                    : reader === 'parent' ? `${who}'s ${what} ${one ? 'has' : 'have'} been cancelled.`
                    : `${who} cancelled their ${what}.`,
                details: lines(one ? `Cancelled: ${when(slots[0], true)}` : numbered(slots), place(lesson, pools)),
                note: by === 'coach' ? 'If you have any questions, please call or text 919-695-1534.' : 'If this was a mistake, you can book again online, or call or text 919-695-1534.'
            };
        },
        link: ({ lesson, slots, total, pools }) => ({
            subject: `Your lessons: ${swimmers(lesson)}`,
            heading: 'Your lessons',
            message: `Here is your private link to see ${swimmers(lesson)}'s lessons. You can also use it to reschedule or cancel.`,
            details: lines(`Next lesson: ${when(slots[0], true)}`, place(lesson, pools), `${count(total)} coming up`),
            note: CHANGE_NOTE
        })
    };

    const compose = (kind, info) => write[kind](info);

    const toFamily = async (kind, info) => {
        const { lesson, familyId } = info;
        if (!lesson.email) throw new Error('No email address for this family');
        return emailjs.send(SERVICE, TO_FAMILY, {
            ...compose(kind, { ...info, reader: 'parent' }),
            parent_email: lesson.email,
            greeting: lesson.parentName ? `Hi ${lesson.parentName},` : 'Hi,',
            button_text: 'See, reschedule or cancel lessons',
            link_path: SwimBookings.familyPath(familyId)
        });
    };

    const toCoach = async (kind, info) => {
        const { lesson } = info;
        const { subject, heading, message, details } = compose(kind, { ...info, reader: 'coach' });
        const swimmerInfo = [[lesson.swimmer1Name, lesson.swimmer1Birthday], lesson.lessonType === 'group' && [lesson.swimmer2Name, lesson.swimmer2Birthday]]
            .filter(s => s && s[0]).map(([name, birthday]) => birthday ? `${name} (age ${calculateAge(birthday)})` : name).join('\n');
        return emailjs.send(SERVICE, TO_COACH, {
            subject, heading, message, details,
            swimmer_info: swimmerInfo || 'Not given',
            parent_name: lesson.parentName || 'Not given',
            parent_phone: lesson.phone || 'Not given',
            parent_email: lesson.email || 'Not given'
        });
    };

    // For changes a family makes: tells them and Coach Conor. Resolves to whether the
    // family's copy was sent; the change itself is already saved either way.
    const tellBoth = async (kind, info) => {
        const coach = toCoach(kind, { ...info, by: 'family' }).catch(e => console.error('Coach email failed:', e));
        const sent = await toFamily(kind, { ...info, by: 'family' }).then(() => true, e => { console.error('Family email failed:', e); return false; });
        await coach;
        return sent;
    };

    return { toFamily, tellBoth };
})();
