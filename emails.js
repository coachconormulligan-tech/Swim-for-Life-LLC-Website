// Every email the site sends is written here. EmailJS holds two designs, one for parents
// (email-template-parent.html) and one for Coach Conor (email-template-coach.html). The
// site fills in their fields:
//
//   both     {{subject}} {{heading}} {{message}} {{details_title}} {{details}} {{pool_name}}
//            {{pool_address}} {{swimmer_info}} {{lesson_type}} {{price_per_lesson}} {{parent_email}}
//   parents  {{greeting}} {{button_text}} {{link_path}} {{note_title}} {{note}}
//   coach    {{parent_name}} {{parent_phone}}
//
// To change what an email says, edit this file. The designs only need changing in EmailJS if
// you want them to look different. Buttons always go to swimforlifellc.com.
var LessonEmails = (function () {
    const SERVICE = 'service_m2kd61t';
    const TO_FAMILY = 'template_8urgsqv'; // goes to {{parent_email}}
    const TO_COACH = 'template_bj30128';  // goes to Coach Conor

    const BRING = {
        note_title: 'What to Bring',
        note: '— Swimsuit\n— Goggles\n— Towel\n\nPayment is by cash, check or Zelle.'
    };

    const swimmers = (l) => [l.swimmer1Name, l.lessonType === 'group' && l.swimmer2Name].filter(Boolean).join(' & ') || 'Your swimmer';
    const day = (slot, withYear) => {
        const [y, m, d] = slot.dateKey.split('-').map(Number);
        return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(withYear && { year: 'numeric' }) });
    };
    const when = (slot, withYear) => `${day(slot, withYear)} at ${slot.time}`;
    const numbered = (slots) => slots.map((s, i) => `${slots.length > 1 ? `${i + 1}. ` : ''}${when(s, true)}`).join('\n');
    const lines = (...parts) => parts.filter(Boolean).join('\n');
    const count = (n) => `${n} lesson${n === 1 ? '' : 's'}`;

    // What each kind of email says. `by` is who made the change: 'family' or 'coach'.
    // `reader` is who the email is for: parents are told about their swimmer's lesson, and
    // Coach Conor is told who did what.
    const write = {
        booked: ({ by, reader, lesson, slots }) => {
            const who = swimmers(lesson), one = slots.length === 1;
            return {
                subject: `${one ? 'Lesson' : 'Lessons'} scheduled: ${who}`,
                heading: one ? 'Lesson scheduled' : 'Lessons scheduled',
                message: by === 'coach'
                    ? `Coach Conor scheduled ${one ? 'a lesson' : count(slots.length)} for ${who}${one ? ' on' : ', starting'} ${when(slots[0])}.`
                    : reader === 'parent' ? (one ? `${who}'s lesson is scheduled for ${when(slots[0])}.` : `${who}'s ${count(slots.length)} are scheduled, starting ${when(slots[0])}.`)
                    : one ? `${who} scheduled a lesson for ${when(slots[0])}.` : `${who} scheduled ${count(slots.length)}, starting ${when(slots[0])}.`,
                details_title: one ? 'Newly Booked Lesson' : 'Newly Booked Lessons',
                details: lines(numbered(slots), !one && `Total: $${lesson.price * slots.length} for ${count(slots.length)}`),
                ...BRING
            };
        },
        rescheduled: ({ by, reader, lesson, from, to }) => {
            const who = swimmers(lesson);
            return {
                subject: `Lesson rescheduled: ${who}`,
                heading: 'Lesson rescheduled',
                message: by === 'coach'
                    ? `Coach Conor rescheduled ${who}'s lesson on ${when(from)}. It is now on ${when(to)}.`
                    : reader === 'parent' ? `${who}'s lesson on ${when(from)} has been moved to ${when(to)}.`
                    : `${who} rescheduled their lesson on ${when(from)}. They moved it to ${when(to)}.`,
                details_title: 'Updated Lesson Time',
                details: lines(`Old time: ${when(from, true)}`, `New time: ${when(to, true)}`),
                ...BRING
            };
        },
        updated: ({ lesson, slots }) => ({
            subject: `Lesson updated: ${swimmers(lesson)}`,
            heading: 'Lesson updated',
            message: `Coach Conor updated the details of ${swimmers(lesson)}'s lesson on ${when(slots[0])}.`,
            details_title: 'Lesson',
            details: when(slots[0], true),
            ...BRING
        }),
        cancelled: ({ by, reader, lesson, slots }) => {
            const who = swimmers(lesson), one = slots.length === 1;
            const what = one ? `lesson on ${when(slots[0])}` : `${count(slots.length)} listed below`;
            return {
                subject: `${one ? 'Lesson' : 'Lessons'} cancelled: ${who}`,
                heading: one ? 'Lesson cancelled' : 'Lessons cancelled',
                message: by === 'coach' ? `Coach Conor cancelled ${who}'s ${what}.`
                    : reader === 'parent' ? `${who}'s ${what} ${one ? 'has' : 'have'} been cancelled.`
                    : `${who} cancelled their ${what}.`,
                details_title: one ? 'Cancelled Lesson' : 'Cancelled Lessons',
                details: numbered(slots),
                note_title: by === 'coach' ? 'Questions?' : 'Cancelled by Mistake?',
                note: by === 'coach' ? 'Please call or text 919-695-1534.' : 'You can book again online, or call or text 919-695-1534.'
            };
        },
        link: ({ lesson, slots, total }) => ({
            subject: `Your lessons: ${swimmers(lesson)}`,
            heading: 'Your lessons',
            message: `Here is your private link to see ${swimmers(lesson)}'s lessons. You can also use it to reschedule or cancel.`,
            details_title: 'Next Lesson',
            details: lines(when(slots[0], true), `${count(total)} coming up`),
            ...BRING
        })
    };

    const compose = (kind, info) => {
        const { lesson, pools } = info;
        const pool = (pools || []).find(p => p.id === lesson.poolId) || {};
        const isGroup = lesson.lessonType === 'group';
        return {
            ...write[kind](info),
            pool_name: pool.name || 'Coach Conor will confirm the pool',
            pool_address: pool.address || '',
            swimmer_info: [[lesson.swimmer1Name, lesson.swimmer1Birthday], isGroup && [lesson.swimmer2Name, lesson.swimmer2Birthday]]
                .filter(s => s && s[0]).map(([name, birthday]) => birthday ? `${name} (age ${calculateAge(birthday)})` : name).join('\n') || 'Not given',
            lesson_type: isGroup ? 'Group (2 swimmers), 30 minutes' : 'Private (1 swimmer), 30 minutes',
            price_per_lesson: `$${lesson.price}`,
            parent_email: lesson.email || 'Not given'
        };
    };

    const toFamily = async (kind, info) => {
        const { lesson, familyId } = info;
        if (!lesson.email) throw new Error('No email address for this family');
        return emailjs.send(SERVICE, TO_FAMILY, {
            ...compose(kind, { ...info, reader: 'parent' }),
            greeting: lesson.parentName ? `Hi ${splitName(lesson.parentName).first},` : 'Hi,',
            button_text: 'See, reschedule or cancel lessons',
            link_path: SwimBookings.familyPath(familyId)
        });
    };

    const toCoach = async (kind, info) => {
        const { lesson } = info;
        return emailjs.send(SERVICE, TO_COACH, {
            ...compose(kind, { ...info, reader: 'coach' }),
            parent_name: lesson.parentName || 'Not given',
            parent_phone: lesson.phone || 'Not given'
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
