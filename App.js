    const App = () => {
        const [isLoading, setIsLoading] = useState(true);
        const [showCalendar, setShowCalendar] = useState(false);
        const [showAdmin, setShowAdmin] = useState(false);
        // Admin access: `adminRequested` is set by visiting ?admin, `authUser` is whoever is
        // signed in with Google (undefined until Firebase reports the auth state). The
        // dashboard only opens for ADMIN_EMAIL, and Firestore rules enforce the same check.
        const [adminRequested, setAdminRequested] = useState(false);
        const [authUser, setAuthUser] = useState(undefined);
        const [signInError, setSignInError] = useState('');
        const isAdmin = !!(authUser && authUser.email === ADMIN_EMAIL && authUser.emailVerified);
        const [showAbout, setShowAbout] = useState(false);
        const [showContact, setShowContact] = useState(false);
        const [showLocations, setShowLocations] = useState(false);
        const [preselectedType, setPreselectedType] = useState(null);
        const [preselectedPool, setPreselectedPool] = useState(null);
        const [autoBookWeekly, setAutoBookWeekly] = useState(false);
        // What is saved, and the admin's changes that aren't yet (see "The admin's changes").
        // Everything on screen uses the two together.
        const [savedSchedule, setSavedSchedule] = useState({ booked: {}, cancelled: new Set() });
        const [draft, setDraft] = useState(new Map());
        const { booked: bookedLessons, cancelled: cancelledLessons } = React.useMemo(() => SwimBookings.applyDraft(savedSchedule, draft), [savedSchedule, draft]);
        // 'loading', 'ready' or 'error'. Nothing can be booked or changed until it's 'ready'.
        const [scheduleState, setScheduleState] = useState('loading');
        // False until existing bookings have been moved to private storage (see bookings.js).
        const [bookingOpen, setBookingOpen] = useState(null);
        // This family's own lessons, on a device that booked them or opened their private link.
        const [familyIds, setFamilyIds] = useState(() => SwimBookings.rememberedFamilies());
        const [familyDocs, setFamilyDocs] = useState({});
        const [showLessonsPage, setShowLessonsPage] = useState(() => new URLSearchParams(window.location.search).has('lessons') || !!SwimBookings.familyFromLink(window.location.hash));
        const [familyLoadError, setFamilyLoadError] = useState(false);
        const [paidLessons, setPaidLessons] = useState(null); // lesson ids; null until loaded
        const [adminTab, setAdminTab] = useState('lessons');
        const [adminWeekStart, setAdminWeekStart] = useState(() => {
            const today = new Date();
            const dayOfWeek = today.getDay();
            const sunday = new Date(today);
            sunday.setDate(today.getDate() - dayOfWeek);
            sunday.setHours(0, 0, 0, 0);
            return sunday;
        });
        const [blockedDates, setBlockedDates] = useState(new Set());
        const [blockedWeekdays, setBlockedWeekdays] = useState(new Set());
        const [dateWindowStart, setDateWindowStart] = useState('');
        const [dateWindowEnd, setDateWindowEnd] = useState('');
        const [showCancelModal, setShowCancelModal] = useState(false);
        const [cancelTarget, setCancelTarget] = useState(null);
        const [lessonTypeUpdate, setLessonTypeUpdate] = useState(0);
        const [hideCancelled, setHideCancelled] = useState(true);
        const [showResetModal, setShowResetModal] = useState(false);
        const [studentNotes, setStudentNotes] = useState({});
        const [selectedStudentKey, setSelectedStudentKey] = useState(null);
        const [studentSearch, setStudentSearch] = useState('');
        const [editingNote, setEditingNote] = useState('');
        const [manualStudents, setManualStudents] = useState([]);
        const [familyMarks, setFamilyMarks] = useState(null); // see "Families on the Students tab"; null until loaded
        const [pageLinks, setPageLinks] = useState(null); // which private pages are connected (see bookings.js); null until loaded
        const [showAddStudentModal, setShowAddStudentModal] = useState(false);
        const [newStudentData, setNewStudentData] = useState({ name: '', birthday: '', parentName: '', email: '', phone: '' });
        const [showAddLessonModal, setShowAddLessonModal] = useState(false);
        const [newLessonData, setNewLessonData] = useState({ date: '', time: '4:00 PM', lessonType: 'private', poolId: '', emailConfirmation: true });
        const [savingIndicator, setSavingIndicator] = useState(false);
        // Per-weekday time settings: { 0: ['4:00 PM', '3:30 PM'], 1: [...], ... }
        const [weekdayTimeSettings, setWeekdayTimeSettings] = useState({});
        // Per-date time overrides (global): { 'Y-M-D': ['10:00 AM', ...] }. Empty array = blocked.
        const [dateTimeSettings, setDateTimeSettings] = useState({});
        // Pools and per-pool settings
        const [pools, setPools] = useState([]);
        const [poolSettings, setPoolSettings] = useState({});
        // Lesson editing state
        const [editingLesson, setEditingLesson] = useState(null);
        const [editLessonData, setEditLessonData] = useState({});
        // Student contact editing state
        const [editingStudentContact, setEditingStudentContact] = useState(null);
        const [editContactData, setEditContactData] = useState({ parentName: '', email: '', phone: '' });
        // Student profile (name/birthday) editing state
        const [editingStudentProfile, setEditingStudentProfile] = useState(false);
        const [editProfileData, setEditProfileData] = useState({ name: '', birthday: '', shownBirthday: '', onlyParent: '' });
        const [selectedRevenueYear, setSelectedRevenueYear] = useState(new Date().getFullYear());

        // Helper to get lesson times for a specific weekday (optionally pool-specific)
        const getLessonTimesForDay = (dayIndex, poolId = null) => {
            const settings = poolId && poolSettings[poolId] ? poolSettings[poolId].weekdayTimeSettings : weekdayTimeSettings;
            if (settings && settings[dayIndex] && settings[dayIndex].length > 0) {
                return settings[dayIndex];
            }
            return DEFAULT_LESSON_TIMES;
        };

        // Helper to get lesson times for a specific calendar date. Per-date override (if any) wins over weekday settings.
        const getLessonTimesForDate = (year, month, day, poolId = null) => {
            const dateKey = `${year}-${month}-${day}`;
            const overrides = poolId && poolSettings[poolId] ? (poolSettings[poolId].dateTimeSettings || {}) : dateTimeSettings;
            if (overrides && Object.prototype.hasOwnProperty.call(overrides, dateKey)) {
                return overrides[dateKey];
            }
            return getLessonTimesForDay(new Date(year, month, day).getDay(), poolId);
        };

        // Pool lookup helpers
        const getPoolName = (poolId) => {
            if (!poolId) return '—';
            const pool = pools.find(p => p.id === poolId);
            return pool ? pool.name : 'Unknown Pool';
        };
        const getPoolAddress = (poolId) => {
            if (!poolId) return '';
            const pool = pools.find(p => p.id === poolId);
            return pool ? pool.address : '';
        };

        // Helper to check if date is today
        const isToday = (year, month, day) => {
            const today = new Date();
            return year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
        };

        // ---- The admin's changes ----
        // Changes to lessons wait in `draft` (see bookings.js) until Done is clicked. Everything else
        // in the dashboard is a whole document in swimLessons, and is saved right away.
        const showSetting = (name, doc) => ({
            settings: (s) => {
                setBlockedDates(new Set(s.blockedDates || []));
                // Ensure weekday indices are numbers, not strings
                setBlockedWeekdays(new Set((s.blockedWeekdays || []).map(Number)));
                setDateWindowStart(s.dateWindowStart || '');
                setDateWindowEnd(s.dateWindowEnd || '');
                setWeekdayTimeSettings(s.weekdayTimeSettings || {});
                setDateTimeSettings(s.dateTimeSettings || {});
            },
            pools: (d) => setPools(d.data || []),
            poolSettings: (d) => setPoolSettings(d.data || {}),
            paid: (d) => setPaidLessons(new Set(d.data || [])),
            studentNotes: (d) => setStudentNotes(d.data || {}),
            students: (d) => setManualStudents(d.data || []),
            families: (d) => setFamilyMarks(d.data || {})
        })[name](doc || {});
        const watchSetting = (name) => db.collection('swimLessons').doc(name).onSnapshot(doc => {
            showSetting(name, doc.exists ? doc.data() : null);
        }, error => console.error(`Error loading ${name}:`, error));
        // If this fails, watchSetting puts what is really saved back on screen.
        const saveSetting = async (name, data) => {
            try { await db.collection('swimLessons').doc(name).set(data); }
            catch (e) { console.error(`Error saving ${name}:`, e); alert('That change could not be saved. Please check your connection and try again.'); }
        };
        const forgetChanges = () => setDraft(new Map());
        const hasChanges = draft.size > 0;

        // Load data from Firebase on mount using REAL-TIME listeners (onSnapshot).
        // This keeps the admin dashboard and public calendar in sync automatically:
        // any time a lesson is added, edited, or cancelled — by this admin, by a
        // customer booking, or from another device/tab — the change streams in and the
        // UI re-renders without a manual page refresh. (Replaces one-time .get() reads.)
        useEffect(() => {
            if (!firebaseReady || !db) {
                console.log('Firebase not ready, using local state only');
                setIsLoading(false);
                return;
            }
            const col = db.collection('swimLessons');
            const onErr = (label) => (error) => console.error('Error loading ' + label + ':', error);

            const unsubStatus = col.doc('bookingStatus').onSnapshot(doc => {
                setBookingOpen(!!(doc.exists && doc.data().open));
            }, (error) => { onErr('bookingStatus')(error); setBookingOpen(false); });

            const unsubSettings = watchSetting('settings');
            const unsubPools = watchSetting('pools');
            const unsubPoolSettings = watchSetting('poolSettings');

            // Don't leave visitors on a spinner if the schedule is slow to arrive.
            const spinnerTimeout = setTimeout(() => setIsLoading(false), 5000);

            // Detach all listeners on unmount to avoid leaks / duplicate updates.
            return () => {
                clearTimeout(spinnerTimeout);
                unsubStatus();
                unsubSettings();
                unsubPools();
                unsubPoolSettings();
            };
        }, []);

        // The schedule. Visitors only receive which times are taken; the signed-in admin
        // receives the lessons themselves.
        useEffect(() => {
            if (!firebaseReady || !db) { setScheduleState('error'); return; }
            setScheduleState('loading');
            setSavedSchedule({ booked: {}, cancelled: new Set() });
            forgetChanges();
            const watch = isAdmin ? SwimBookings.watchAllLessons : SwimBookings.watchSlots;
            return watch(db, (schedule) => {
                setSavedSchedule(schedule);
                setScheduleState('ready');
                setIsLoading(false);
            }, (error) => {
                console.error('Error loading schedule:', error);
                setScheduleState('error');
                setIsLoading(false);
            });
        }, [isAdmin]);

        // Times marked as taken with no lesson, for the notice at the top of the dashboard.
        const [takenSlots, setTakenSlots] = useState({ booked: {} });
        const [freeing, setFreeing] = useState(false);
        useEffect(() => {
            setTakenSlots({ booked: {} });
            if (isAdmin && db) return SwimBookings.watchSlots(db, setTakenSlots, error => console.error('Error loading taken times:', error));
        }, [isAdmin]);
        const emptySlots = isAdmin && scheduleState === 'ready' ? SwimBookings.slotsWithoutLessons(takenSlots, savedSchedule) : [];
        const freeEmptySlots = async () => {
            setFreeing(true);
            try { await SwimBookings.freeSlots(db, emptySlots); }
            catch (e) {
                console.error('Error freeing times:', e);
                alert('Some of those times could not be opened up again. Please check your connection and try again.');
            } finally { setFreeing(false); }
        };

        // A private link from an email (?lessons#family=..., or #family=... in older ones): remember
        // it on this device, take the private part out of the address bar, and show the lessons page.
        useEffect(() => {
            const openLink = () => {
                const id = SwimBookings.familyFromLink(window.location.hash);
                if (!id) return;
                setFamilyIds(SwimBookings.rememberFamily(id));
                window.history.replaceState({}, document.title, `${window.location.pathname}?lessons`);
                setShowLessonsPage(true);
            };
            openLink();
            window.addEventListener('hashchange', openLink);
            return () => window.removeEventListener('hashchange', openLink);
        }, []);

        // Pages Coach Conor has connected to this family's own are shown with it. They are looked up
        // each time and never remembered on the device, so disconnecting them takes effect.
        const [familyLinks, setFamilyLinks] = useState({}); // { own id: [connected ids] }
        useEffect(() => {
            if (!db) return;
            setFamilyLinks({});
            const show = (id) => (linked) => setFamilyLinks(prev => ({ ...prev, [id]: linked }));
            const stops = familyIds.map(id => SwimBookings.watchLinks(db, id, show(id),
                (error) => { console.error('Error loading connected lessons:', error); show(id)([]); }));
            return () => stops.forEach(stop => stop());
        }, [familyIds]);
        const shownKey = [...new Set([...familyIds, ...familyIds.flatMap(id => familyLinks[id] || [])])].join(' ');
        const shownFamilies = React.useMemo(() => shownKey.split(' ').filter(Boolean), [shownKey]);
        useEffect(() => {
            if (!db) return;
            setFamilyDocs(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => shownFamilies.includes(id))));
            setFamilyLoadError(false);
            const stops = shownFamilies.map(id => SwimBookings.watchFamily(db, id,
                (lessons) => setFamilyDocs(prev => ({ ...prev, [id]: lessons })),
                (error) => { console.error('Error loading your lessons:', error); setFamilyLoadError(true); }));
            return () => stops.forEach(stop => stop());
        }, [shownFamilies]);
        const scheduleOf = (ids) => SwimBookings.indexLessons(ids.flatMap(id => familyDocs[id] || []));
        const familySchedule = React.useMemo(() => scheduleOf(shownFamilies), [familyDocs, shownFamilies]);
        // Only this family's own bookings, for filling in the booking form with its details.
        const ownSchedule = React.useMemo(() => scheduleOf(familyIds), [familyDocs, familyIds]);
        const forgetFamily = () => { SwimBookings.forgetFamilies(); setFamilyIds([]); };

        // Payment status, student notes and the student list are private: only load them
        // once the admin is signed in, so visitors' browsers never request them.
        useEffect(() => {
            if (!isAdmin || !db) return;
            const unsubPaid = watchSetting('paid');
            const unsubNotes = watchSetting('studentNotes');
            const unsubStudents = watchSetting('students');
            const unsubFamilies = watchSetting('families');
            const unsubLinks = SwimBookings.watchAllLinks(db, setPageLinks, error => console.error('Error loading connected pages:', error));

            return () => {
                unsubPaid();
                unsubNotes();
                unsubStudents();
                unsubFamilies();
                unsubLinks();
            };
        }, [isAdmin]);

        // Changes lessons or cancellations. `extra` can say whether the family should be emailed
        // (`email`, true or false) and whether to update the student list (`student`). Returns
        // whether the change was possible.
        const changeSchedule = (newBooked, newCancelled = cancelledLessons, extra = {}) => {
            if (!db || !isAdmin || scheduleState !== 'ready') {
                alert('The schedule has not finished loading, so nothing was changed. Please try again in a moment.');
                return false;
            }
            try {
                const before = { booked: bookedLessons, cancelled: cancelledLessons };
                setDraft(SwimBookings.addToDraft(draft, before, { booked: SwimBookings.withIds(newBooked), cancelled: newCancelled }, extra));
                return true;
            } catch (e) {
                if (!(e instanceof SwimBookings.SlotTakenError)) throw e;
                alert(`Not changed: there is already a lesson at ${e.slots.map(s => s.time).join(', ')} that day. Please pick another time.`);
                return false;
            }
        };
        // A family can book a time that the admin has an unsaved lesson at. Both show until it's sorted out.
        const isDoubleBooked = (dateKey, time) => getActiveLessons(dateKey).filter(l => l.time === time).length > 1;
        const undoLesson = (id) => {
            const { before } = draft.get(id);
            const now = before && !before.cancelled && (bookedLessons[before.dateKey] || []).find(l => l.time === before.time && l.id !== id && !cancelledLessons.has(`${before.dateKey}-${l.time}`));
            if (now) { alert(`This can't be undone yet, because you have put ${now.swimmer1Name || 'another'}'s lesson at its old time. Undo or move that lesson first.`); return; }
            const next = new Map(draft);
            next.delete(id);
            setDraft(next);
        };
        const slotOf = (data) => (data && !data.cancelled ? { dateKey: data.dateKey, time: data.time } : null);
        const lessonName = ({ before, after }) => {
            const l = before || after, [y, m, d] = l.dateKey.split('-').map(Number);
            return `${l.swimmer1Name || 'a swimmer'}'s lesson on ${new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} at ${l.time}`;
        };
        // For edits on the Students tab, which save right away, along with any `settings` documents
        // they change. `update` takes each lesson and returns it as it should be, or null to
        // remove it. Lessons waiting for Done are updated too, so saving them later doesn't bring
        // the old details back. Resolves to whether it was saved.
        const saveStudentEdit = async (update, settings) => {
            if (!db || scheduleState !== 'ready') return false;
            const { booked, cancelled } = savedSchedule;
            const updated = Object.fromEntries(Object.entries(booked).map(([dateKey, lessons]) => [dateKey, lessons.map(update).filter(Boolean)]));
            const edits = SwimBookings.addToDraft(new Map(), savedSchedule, { booked: updated, cancelled }, {});
            setSavingIndicator(true);
            try {
                const { saved, changed } = await SwimBookings.saveDraft(db, edits, settings);
                const done = new Map(saved.map(id => [id, edits.get(id)]));
                setSavedSchedule(s => SwimBookings.applyDraft(s, done));
                Object.entries(settings).forEach(([name, data]) => showSetting(name, data));
                setDraft(d => new Map([...d].map(([id, c]) => [id, { ...c, before: c.before && update(c.before), after: c.after && update(c.after) }])
                    .filter(([, c]) => !SwimBookings.same(c.before, c.after))));
                if (changed.length) alert('A family changed one of these lessons at the same moment, so that lesson was not updated. Please make this change again.');
                return true;
            } catch (e) {
                console.error('Could not save student:', e);
                alert('That change could not be saved. Please check your connection and try again.');
                return false;
            } finally { setSavingIndicator(false); }
        };
        // The Done button: saves the lesson changes, then sends each family one email.
        const [finishing, setFinishing] = useState('');
        const finishChanges = async () => {
            const news = [], lessons = draft;
            if (hasChanges) {
                setFinishing('Saving your changes…');
                const students = withStudentsFrom(manualStudents, [...lessons.values()].filter(c => c.student && c.after).map(c => c.after));
                const settings = students !== manualStudents ? { students: { data: students } } : {};
                let result;
                try { result = await SwimBookings.saveDraft(db, lessons, settings); }
                catch (e) {
                    console.error('Could not save changes:', e);
                    alert('Your changes could not be saved. They are still here, so please check your connection and click Done again.');
                    setFinishing('');
                    return;
                }
                const { saved, taken, changed } = result;
                const savedDraft = new Map(saved.map(id => [id, lessons.get(id)]));
                setSavedSchedule(s => SwimBookings.applyDraft(s, savedDraft));
                setDraft(d => {
                    const next = new Map(d);
                    // Anything changed again while this was saving now builds on what was saved
                    saved.forEach(id => { const c = next.get(id); c && c !== lessons.get(id) ? next.set(id, { ...c, before: lessons.get(id).after }) : next.delete(id); });
                    changed.forEach(id => next.delete(id));
                    taken.forEach(id => next.set(id, { ...next.get(id), taken: true }));
                    return next;
                });
                ChangeEmails.coach.hold([...savedDraft].filter(([, c]) => c.email && (c.after || c.before).email && !(c.before && c.before.cancelled)
                    && (slotOf(c.after) || SwimBookings.isUpcoming(c.before.dateKey, c.before.time))).map(([id, c]) => ({
                    lesson: { ...(c.after || c.before), id, familyId: c.familyId }, before: c.before, from: slotOf(c.before), to: slotOf(c.after)
                })), [], pools);
                if (saved.length) news.push('Your changes are saved.');
                if (taken.length) news.push(`Not saved, because someone else has just booked the new time: ${taken.map(id => lessonName(lessons.get(id))).join('; ')}. Please choose another time, then click Done.`);
                if (changed.length) news.push(`Not saved, because the family changed it first: ${changed.map(id => lessonName(lessons.get(id))).join('; ')}. The dashboard now shows what they did.`);
            }
            if (ChangeEmails.coach.isWaiting()) {
                setFinishing('Saved. Sending emails…');
                const { told, failed } = await ChangeEmails.coach.send();
                if (told.length) news.push(`Email sent to ${told.join(', ')}.`);
                if (failed.length) news.push(`These emails could not be sent: ${failed.join(', ')}. Click Done to try them again.`);
            }
            setFinishing('');
            // After React has shown the result, since an alert freezes the page
            setTimeout(() => alert(news.join('\n\n')), 50);
        };
        // Ask before leaving the page with changes that aren't saved or emailed.
        useEffect(() => {
            if (!hasChanges && !finishing) return;
            const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
            window.addEventListener('beforeunload', warn);
            return () => window.removeEventListener('beforeunload', warn);
        }, [hasChanges, finishing]);
        const mayLeave = () => !hasChanges || confirm('Leave without saving? The lesson changes you have not clicked Done for will be lost.');

        // Book lessons from the public calendar. `entries` is [{ dateKey, lesson }]; either all
        // of them are saved or none are. Returns the saved lessons, or throws if nothing was booked.
        const bookLessons = async (entries) => {
            if (!db || scheduleState !== 'ready') throw new Error('Schedule not loaded');
            const familyId = familyIds[0] || SwimBookings.newFamilyId();
            const booked = await SwimBookings.createBookings(db, familyId, entries);
            if (familyIds[0] !== familyId) setFamilyIds(SwimBookings.rememberFamily(familyId));
            return booked;
        };
        // Saves a family's changes to its own lessons: [{ lesson, from, to }], `to` null to cancel.
        // Resolves to the same changes as { saved, conflicts, failed }: conflicts are those whose
        // new time someone else has booked. They don't stop the others.
        const saveFamilyChanges = async (changes) => {
            if (!db || scheduleState !== 'ready') throw new Error('Schedule not loaded');
            const taken = new Set(await SwimBookings.findTaken(db, changes.filter(c => c.to).map(c => c.to)));
            const outcomes = await Promise.all(changes.map(c => taken.has(c.to) ? 'conflicts' : changeLesson({ ...c.lesson, ...c.from }, c.to).then(() => 'saved', e => {
                if (e instanceof SwimBookings.SlotTakenError) return 'conflicts'; // booked since the check
                console.error('Change failed:', e);
                return 'failed';
            })));
            const those = (outcome) => changes.filter((c, i) => outcomes[i] === outcome);
            return { saved: those('saved'), conflicts: those('conflicts'), failed: those('failed') };
        };
        // A family moving (`to` = { dateKey, time }) or cancelling (`to` = null) its own lesson.
        const changeLesson = async (lesson, to) => {
            if (!db || scheduleState !== 'ready') throw new Error('Schedule not loaded');
            await SwimBookings.changeLesson(db, lesson, to);
        };
        // Times a family can choose on a day, the same ones the booking form would offer. `held`
        // is slots they have already picked for their other lessons.
        const getOpenTimes = (year, month, day, poolId, held = []) => {
            // A lesson with no pool, or one that has since been removed, has no open times
            if (pools.length > 0 && !poolSettings[poolId]) return [];
            if (isDateBlocked(year, month, day, poolId)) return [];
            const dateKey = `${year}-${month}-${day}`;
            const taken = [...getActiveLessons(dateKey), ...held.filter(s => s.dateKey === dateKey)].map(l => l.time);
            return getLessonTimesForDate(year, month, day, poolId).filter(t => !taken.includes(t)).slice(0, 2);
        };
        // How full a day is, for drawing it on a calendar.
        const getDaySlots = (year, month, day, poolId) => {
            const times = getLessonTimesForDate(year, month, day, poolId);
            return { blocked: isDateBlocked(year, month, day, poolId), total: times.length, booked: getActiveLessons(`${year}-${month}-${day}`).filter(l => times.includes(l.time)).length };
        };
        const savePaid = (paid) => saveSetting('paid', { data: Array.from(paid) });
        const isPaid = (lesson) => !!paidLessons && paidLessons.has(lesson.id);
        // Flags changes that aren't saved yet, and lessons a family moved or cancelled itself.
        const changeNote = (lesson) => {
            const change = draft.get(lesson.id);
            if (change) return (
                <div className="unsaved-note">
                    {!lesson.isCancelled && (change.taken || isDoubleBooked(lesson.dateKey, lesson.time)) ? 'This time was just booked. Choose another.' : 'Not saved yet'}
                    <button type="button" disabled={!!finishing} onClick={() => undoLesson(lesson.id)}>Undo</button>
                </div>
            );
            if (lesson.isCancelled) return lesson.cancelledBy === 'family' && <div className="family-change">By parent</div>;
            if (!lesson.movedFrom) return null;
            const [dateKey, time] = lesson.movedFrom.split('_');
            const [y, m, d] = dateKey.split('-').map(Number);
            return <div className="family-change">Moved by parent from {new Date(y, m, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, {time}</div>;
        };
        const togglePaid = (dateKey, lesson) => {
            if (!paidLessons) return;
            const newPaid = new Set(paidLessons);
            if (newPaid.has(lesson.id)) newPaid.delete(lesson.id);
            else newPaid.add(lesson.id);
            setPaidLessons(newPaid);
            savePaid(newPaid);
        };

        // Once per visit to the dashboard, bring older records up to date: payments used to be
        // stored by date and time, which broke when a lesson moved, and lessons booked before
        // families could make changes online need a record of who holds the time.
        const tidiedUp = React.useRef(false);
        useEffect(() => {
            if (!isAdmin || scheduleState !== 'ready' || !paidLessons || tidiedUp.current) return;
            tidiedUp.current = true;
            SwimBookings.addMissingOwners(db, { booked: bookedLessons, cancelled: cancelledLessons })
                .catch(e => console.error('Could not update lesson records:', e));
            const oldKeys = [...paidLessons].filter(k => /^\d{4}-\d+-\d+-/.test(k));
            if (oldKeys.length === 0) return;
            const idByTime = {}, idByOldTime = {};
            Object.entries(bookedLessons).forEach(([dateKey, lessons]) => lessons.forEach(l => {
                idByTime[`${dateKey}-${l.time}`] = l.id;
                if (l.movedFrom) idByOldTime[l.movedFrom.replace('_', '-')] = l.id;
            }));
            const newPaid = new Set(paidLessons);
            oldKeys.forEach(k => {
                const id = idByOldTime[k] || idByTime[k];
                if (id) { newPaid.delete(k); newPaid.add(id); }
            });
            db.collection('swimLessons').doc('paid').set({ data: [...newPaid] }).catch(e => console.error('Could not update payment records:', e));
        }, [isAdmin, scheduleState, paidLessons]);
        const saveSettings = (blocked, weekdays, start, end, weekdayTimes = null, dateTimes = null) => saveSetting('settings', {
            blockedDates: Array.from(blocked),
            blockedWeekdays: Array.from(weekdays),
            dateWindowStart: start,
            dateWindowEnd: end,
            weekdayTimeSettings: weekdayTimes !== null ? weekdayTimes : weekdayTimeSettings,
            dateTimeSettings: dateTimes !== null ? dateTimes : dateTimeSettings
        });
        const saveStudentNotes = (notes) => saveSetting('studentNotes', { data: notes });
        const saveManualStudents = (students) => saveSetting('students', { data: students });
        const savePools = (p) => saveSetting('pools', { data: p });
        const savePoolSettings = (ps) => saveSetting('poolSettings', { data: ps });

        // The student list with the swimmers of these lessons added or brought up to date, so it
        // stays in step with what the admin books and edits. The same list if nothing changed.
        const withStudentsFrom = (list, lessons) => {
            const students = [...list];
            let changed = false;

            const upsert = (lessonInfo, name, birthday) => {
                if (!name) return;
                const key = name.toLowerCase().trim();
                const idx = students.findIndex(s => s.name && s.name.toLowerCase().trim() === key);
                const existing = idx >= 0 ? students[idx] : null;
                const record = {
                    id: existing?.id || ('st-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)),
                    name: name,
                    birthday: birthday || existing?.birthday || '',
                    parentName: lessonInfo.parentName || existing?.parentName || '',
                    email: lessonInfo.email || existing?.email || '',
                    phone: lessonInfo.phone || existing?.phone || '',
                    ...secondAdultOf(lessonInfo.parent2Name ? lessonInfo : existing)
                };
                if (existing) {
                    if (existing.name !== record.name || existing.birthday !== record.birthday ||
                        existing.parentName !== record.parentName || existing.email !== record.email ||
                        existing.phone !== record.phone || secondAdultText(existing) !== secondAdultText(record)) {
                        students[idx] = record;
                        changed = true;
                    }
                } else {
                    students.push(record);
                    changed = true;
                }
            };

            lessons.forEach(lesson => {
                upsert(lesson, lesson.swimmer1Name, lesson.swimmer1Birthday);
                if (lesson.lessonType === 'group' && lesson.swimmer2Name) upsert(lesson, lesson.swimmer2Name, lesson.swimmer2Birthday);
            });
            return changed ? students : list;
        };
        // For lessons the admin books on the public calendar, which save right away. Skipped for
        // visitors: they can't read or write the student list.
        const syncStudentFromLesson = async (lesson) => {
            if (!isAdmin) return;
            const students = withStudentsFrom(manualStudents, [lesson]);
            if (students === manualStudents) return;
            try { await db.collection('swimLessons').doc('students').set({ data: students }); }
            catch (e) { console.error('Error saving students:', e); }
        };

        // Reset all booking data
        const resetAllData = async () => {
            try {
                if (!db) throw new Error('Firebase not connected');
                await SwimBookings.deleteAll(db);
                await db.collection('swimLessons').doc('settings').set({ blockedDates: [], blockedWeekdays: [], dateWindowStart: '', dateWindowEnd: '' });
                forgetChanges();
            } catch (e) {
                console.error('Error resetting data:', e);
                alert('The reset did not finish. Please check your connection and try again.');
            }
            setShowResetModal(false);
        };

        // Save a copy of everything to this computer. Returns whether it worked.
        const downloadBackup = async () => {
            setSavingIndicator(true);
            try {
                const backup = await SwimBookings.getBackup(db);
                const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = `swim-for-life-backup-${new Date().toLocaleDateString('en-CA')}.json`;
                a.click();
                URL.revokeObjectURL(url);
                return true;
            } catch (e) {
                console.error('Backup failed:', e);
                alert('Could not make a backup. Please check your connection and try again.');
                return false;
            } finally { setSavingIndicator(false); }
        };

        // One-time move of the old bookings into private storage; opens online booking.
        const moveOldBookings = async () => {
            if (!(await downloadBackup())) return;
            setSavingIndicator(true);
            try {
                const { lessons } = await SwimBookings.moveOldBookings(db);
                alert(`Done. ${lessons} lessons moved, and online booking is open.`);
            } catch (e) {
                console.error('Move failed:', e);
                alert(`The move did not finish: ${e.message} Your old bookings are untouched, so it is safe to try again.`);
            } finally { setSavingIndicator(false); }
        };

        useEffect(() => {
            const urlParams = new URLSearchParams(window.location.search);
            if (urlParams.has('admin')) setAdminRequested(true);
        }, []);

        useEffect(() => {
            if (!auth) { setAuthUser(null); return; }
            return auth.onAuthStateChanged(user => setAuthUser(user));
        }, []);

        useEffect(() => { setShowAdmin(adminRequested && isAdmin); }, [adminRequested, isAdmin]);

        const exitAdmin = () => { if (!mayLeave()) return; forgetChanges(); window.history.replaceState({}, document.title, window.location.pathname); setAdminRequested(false); };
        const handleAdminSignIn = async () => {
            setSignInError('');
            try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
            catch (e) { console.error('Sign-in failed:', e); setSignInError('Sign-in failed' + (e && e.code ? ' (' + e.code + ')' : '') + '. Please try again.'); }
        };
        const handleAdminSignOut = async () => {
            if (!mayLeave()) return;
            forgetChanges();
            try { await auth.signOut(); } catch (e) { console.error('Sign-out failed:', e); }
            window.history.replaceState({}, document.title, window.location.pathname);
            setAdminRequested(false);
        };

        useEffect(() => {
            if (selectedStudentKey) {
                setEditingNote(studentNotes[selectedStudentKey] || '');
            }
        }, [selectedStudentKey, studentNotes]);

        const handleBookingClick = (type) => {
            setPreselectedType(type);
            setAutoBookWeekly(type !== null);
            setLessonTypeUpdate(prev => prev + 1);
            setShowCalendar(true);
            setTimeout(() => document.getElementById('calendar')?.scrollIntoView({ behavior: 'smooth' }), 100);
        };

        const handleLocationBookingClick = (poolId) => {
            setPreselectedPool(poolId);
            setPreselectedType('private');
            setAutoBookWeekly(false);
            setLessonTypeUpdate(prev => prev + 1);
            setShowCalendar(true);
            setTimeout(() => document.getElementById('calendar')?.scrollIntoView({ behavior: 'smooth' }), 100);
        };

        const isDateBlocked = (year, month, day, poolId = null) => {
            const date = new Date(year, month, day);
            const dateKey = `${year}-${month}-${day}`;
            const dayOfWeek = date.getDay();
            // Block today - too short notice
            if (isToday(year, month, day)) return true;

            if (poolId && poolSettings[poolId]) {
                const ps = poolSettings[poolId];
                if ((ps.blockedDates || []).includes(dateKey)) return true;
                // Per-date override wins if present. Empty array = blocked, non-empty = available even if weekday has none.
                const dateOverrides = ps.dateTimeSettings || {};
                if (Object.prototype.hasOwnProperty.call(dateOverrides, dateKey)) {
                    if (dateOverrides[dateKey].length === 0) return true;
                } else {
                    const dayTimes = ps.weekdayTimeSettings && ps.weekdayTimeSettings[dayOfWeek];
                    if (dayTimes && dayTimes.length === 0) return true;
                }
                if (ps.dateWindowStart || ps.dateWindowEnd) {
                    if (ps.dateWindowStart && date < parseLocalDate(ps.dateWindowStart)) return true;
                    if (ps.dateWindowEnd && date > parseLocalDate(ps.dateWindowEnd)) return true;
                }
                // Also respect globally blocked dates set by admin
                if (blockedDates.has(dateKey)) return true;
                return false;
            }

            // Fall back to global settings (used by admin panel or legacy)
            if (blockedDates.has(dateKey)) return true;
            if (Object.prototype.hasOwnProperty.call(dateTimeSettings, dateKey)) {
                if (dateTimeSettings[dateKey].length === 0) return true;
            } else {
                const dayTimes = weekdayTimeSettings[dayOfWeek];
                if (dayTimes && dayTimes.length === 0) return true;
            }
            if (dateWindowStart || dateWindowEnd) {
                if (dateWindowStart && date < parseLocalDate(dateWindowStart)) return true;
                if (dateWindowEnd && date > parseLocalDate(dateWindowEnd)) return true;
            }
            return false;
        };

        const getFirstAvailableDate = (poolId = null) => {
            let checkDate = new Date();
            checkDate.setDate(checkDate.getDate() + 1);
            for (let i = 0; i < 365; i++) {
                const { year, month, day } = { year: checkDate.getFullYear(), month: checkDate.getMonth(), day: checkDate.getDate() };
                const dateKey = `${year}-${month}-${day}`;
                const booked = (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));
                const dayOfWeek = checkDate.getDay();
                const dayTimes = getLessonTimesForDate(year, month, day, poolId);
                const maxForDay = dayTimes.length;
                // Only count lessons in the day's regular slots against capacity — a manually
                // added lesson at an irregular time shouldn't block the last regular slot.
                const regularBooked = booked.filter(l => dayTimes.includes(l.time)).length;
                if (!isDateBlocked(year, month, day, poolId) && regularBooked < maxForDay) return checkDate;
                checkDate.setDate(checkDate.getDate() + 1);
            }
            return new Date();
        };

        const getClosestAvailableTo = (targetDate, poolId = null, additionalBooked = []) => {
            const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(0,0,0,0);
            const findSlot = (date) => {
                const year = date.getFullYear(), month = date.getMonth(), day = date.getDate();
                const dateKey = `${year}-${month}-${day}`;
                const dayTimes = getLessonTimesForDate(year, month, day, poolId);
                if (!isDateBlocked(year, month, day, poolId) && dayTimes.length > 0) {
                    const booked = (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));
                    const bookedTimes = booked.map(l => l.time);
                    const pendingTimes = additionalBooked.filter(b => `${b.year}-${b.month}-${b.day}` === dateKey).map(b => b.time);
                    const allBookedTimes = [...new Set([...bookedTimes, ...pendingTimes])];
                    let availTime = null;
                    if (!allBookedTimes.includes(dayTimes[0])) availTime = dayTimes[0];
                    else { for (let j = 1; j < dayTimes.length; j++) { if (allBookedTimes.includes(dayTimes[j-1]) && !allBookedTimes.includes(dayTimes[j])) { availTime = dayTimes[j]; break; } } }
                    if (availTime) return { year, month, day, time: availTime };
                }
                return null;
            };
            // 1. Search forward within 1 week of the target date
            let checkDate = new Date(targetDate);
            for (let i = 0; i < 7; i++) {
                const result = findSlot(checkDate);
                if (result) return result;
                checkDate.setDate(checkDate.getDate() + 1);
            }
            // 2. Search backward up to 1 week (but not into the past)
            checkDate = new Date(targetDate); checkDate.setDate(checkDate.getDate() - 1);
            for (let i = 0; i < 7; i++) {
                if (checkDate >= tomorrow) {
                    const result = findSlot(checkDate);
                    if (result) return result;
                }
                checkDate.setDate(checkDate.getDate() - 1);
            }
            // 3. Continue searching forward beyond 1 week
            checkDate = new Date(targetDate); checkDate.setDate(checkDate.getDate() + 7);
            for (let i = 0; i < 358; i++) {
                const result = findSlot(checkDate);
                if (result) return result;
                checkDate.setDate(checkDate.getDate() + 1);
            }
            return null;
        };

        const getActiveLessons = (dateKey) => (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));

        const handleStartDateChange = (value) => {
            let newEnd = dateWindowEnd;
            if (value) {
                const start = new Date(value);
                start.setMonth(start.getMonth() + 3);
                newEnd = start.toISOString().split('T')[0];
            }
            setDateWindowStart(value);
            setDateWindowEnd(newEnd);
            saveSettings(blockedDates, blockedWeekdays, value, newEnd);
        };

        const handleEndDateChange = (value) => {
            setDateWindowEnd(value);
            saveSettings(blockedDates, blockedWeekdays, dateWindowStart, value);
        };

        const toggleBlockedDate = (dateKey) => {
            const activeLessons = getActiveLessons(dateKey);
            if (activeLessons.length > 0) {
                setEmailCancellation(true);
                setCancelTarget({ type: 'date', dateKey, lessons: activeLessons });
                setShowCancelModal(true);
                return;
            }
            const newBlocked = new Set(blockedDates);
            newBlocked.has(dateKey) ? newBlocked.delete(dateKey) : newBlocked.add(dateKey);
            setBlockedDates(newBlocked);
            saveSettings(newBlocked, blockedWeekdays, dateWindowStart, dateWindowEnd);
        };

        const toggleBlockedWeekday = (dayIndex) => {
            // Get all dates within the window that fall on this weekday
            if (!dateWindowStart || !dateWindowEnd) return;
            
            const start = parseLocalDate(dateWindowStart);
            const end = parseLocalDate(dateWindowEnd);
            const datesOnWeekday = [];
            
            for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
                if (d.getDay() === dayIndex) {
                    const dateKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
                    datesOnWeekday.push(dateKey);
                }
            }
            
            // Check if any of these dates are already blocked
            const anyBlocked = datesOnWeekday.some(dk => blockedDates.has(dk));
            
            // Check for lessons on these dates if we're about to block
            if (!anyBlocked) {
                const lessonsOnWeekday = [];
                datesOnWeekday.forEach(dateKey => {
                    const lessons = bookedLessons[dateKey] || [];
                    lessons.forEach(lesson => {
                        if (!cancelledLessons.has(`${dateKey}-${lesson.time}`)) {
                            lessonsOnWeekday.push({ dateKey, lesson });
                        }
                    });
                });
                
                if (lessonsOnWeekday.length > 0) {
                    setEmailCancellation(true);
                    setCancelTarget({ type: 'weekday', dayIndex, lessons: lessonsOnWeekday, datesToBlock: datesOnWeekday });
                    setShowCancelModal(true);
                    return;
                }
            }
            
            // Toggle all dates on this weekday
            const newBlocked = new Set(blockedDates);
            if (anyBlocked) {
                // Unblock all
                datesOnWeekday.forEach(dk => newBlocked.delete(dk));
            } else {
                // Block all
                datesOnWeekday.forEach(dk => newBlocked.add(dk));
            }
            setBlockedDates(newBlocked);
            saveSettings(newBlocked, blockedWeekdays, dateWindowStart, dateWindowEnd);
        };

        const [emailCancellation, setEmailCancellation] = useState(true);
        const lessonsBeingCancelled = (target) => target.type === 'single' ? [{ dateKey: target.dateKey, lesson: target.lesson }]
            : target.type === 'date' ? target.lessons.map(lesson => ({ dateKey: target.dateKey, lesson }))
            : target.lessons;
        const canEmail = ({ lesson, dateKey }) => !!lesson.email && SwimBookings.isUpcoming(dateKey, lesson.time);
        const familiesToEmail = (items) => new Set(items.filter(canEmail).map(({ lesson }) => `${lesson.familyId} ${lesson.email}`)).size;
        const confirmCancellation = () => {
            const target = cancelTarget;
            if (lessonsBeingCancelled(target).some(({ dateKey, lesson }) => isDoubleBooked(dateKey, lesson.time))) {
                alert('A family has just booked a time where you have an unsaved lesson. Please move or undo your lesson at that time first.');
                return;
            }
            const newCancelled = new Set(cancelledLessons);
            const newBlockedDates = new Set(blockedDates);
            setShowCancelModal(false);
            setCancelTarget(null);

            if (target.type === 'date') {
                target.lessons.forEach(l => newCancelled.add(`${target.dateKey}-${l.time}`));
                newBlockedDates.add(target.dateKey);
            } else if (target.type === 'weekday') {
                target.lessons.forEach(({ dateKey, lesson }) => newCancelled.add(`${dateKey}-${lesson.time}`));
                // Block individual dates instead of weekday
                target.datesToBlock.forEach(dk => newBlockedDates.add(dk));
            } else {
                newCancelled.add(`${target.dateKey}-${target.lesson.time}`);
            }
            if (!changeSchedule(bookedLessons, newCancelled, { email: emailCancellation })) return;
            if (target.type !== 'single') {
                setBlockedDates(newBlockedDates);
                saveSettings(newBlockedDates, blockedWeekdays, dateWindowStart, dateWindowEnd);
            }
        };

        // Cancellations are held as `${dateKey}-${time}`, so putting a lesson into a slot has to
        // drop any earlier cancellation of that slot or the lesson would look cancelled too.
        const withoutCancellation = (slotKey) => { const next = new Set(cancelledLessons); next.delete(slotKey); return next; };
        const restoreLesson = (lesson) => changeSchedule(bookedLessons, withoutCancellation(`${lesson.dateKey}-${lesson.time}`));

        const cancelSingleLesson = (dateKey, lesson) => {
            setEmailCancellation(true);
            setCancelTarget({ type: 'single', dateKey, lesson });
            setShowCancelModal(true);
        };

        const startEditingLesson = (lesson) => {
            setEditingLesson(lesson);
            setEditLessonData({
                parentName: lesson.parentName || '',
                email: lesson.email || '',
                phone: lesson.phone || '',
                swimmer1Name: lesson.swimmer1Name || '',
                swimmer1Birthday: lesson.swimmer1Birthday || '',
                swimmer2Name: lesson.swimmer2Name || '',
                swimmer2Birthday: lesson.swimmer2Birthday || '',
                lessonType: lesson.lessonType || 'private',
                time: lesson.time,
                newDateKey: lesson.dateKey,
                poolId: lesson.poolId || '',
                // On by default, except for a lesson that has already happened or has no address
                emailConfirmation: !!lesson.email && !lesson.isCancelled && SwimBookings.isUpcoming(lesson.dateKey, lesson.time)
            });
        };

        const saveEditedLesson = () => {
            if (!editingLesson) return;
            
            const oldDateKey = editingLesson.dateKey;
            const oldTime = editingLesson.time;
            const newDateKey = editLessonData.newDateKey;
            const newTime = editLessonData.time;
            
            // Create updated lesson object
            const updatedLesson = {
                ...editingLesson,
                parentName: editLessonData.parentName,
                email: editLessonData.email,
                phone: editLessonData.phone,
                swimmer1Name: editLessonData.swimmer1Name,
                swimmer1Birthday: editLessonData.swimmer1Birthday,
                swimmer2Name: editLessonData.swimmer2Name,
                swimmer2Birthday: editLessonData.swimmer2Birthday,
                lessonType: editLessonData.lessonType,
                time: newTime,
                price: editLessonData.lessonType === 'group' ? 70 : 40,
                poolId: editLessonData.poolId || editingLesson.poolId || ''
            };
            delete updatedLesson.date;
            delete updatedLesson.dateKey;
            delete updatedLesson.isCancelled;
            delete updatedLesson.movedFrom; // only marks moves made by the family
            
            let newBookedLessons = { ...bookedLessons };
            
            // If date/time changed, we need to move the lesson
            if (oldDateKey !== newDateKey || oldTime !== newTime) {
                // Remove from old location
                if (newBookedLessons[oldDateKey]) {
                    newBookedLessons[oldDateKey] = newBookedLessons[oldDateKey].filter(l => l.id !== editingLesson.id);
                    if (newBookedLessons[oldDateKey].length === 0) {
                        delete newBookedLessons[oldDateKey];
                    }
                }
                // Add to new location, dropping any cancelled "ghost" already occupying the
                // destination slot so the moved lesson doesn't inherit a stale cancellation.
                if (!newBookedLessons[newDateKey]) {
                    newBookedLessons[newDateKey] = [];
                }
                newBookedLessons[newDateKey] = [
                    ...newBookedLessons[newDateKey].filter(l => !(l.time === newTime && cancelledLessons.has(`${newDateKey}-${l.time}`))),
                    updatedLesson
                ];
            } else {
                // Just update in place
                newBookedLessons[oldDateKey] = newBookedLessons[oldDateKey].map(l => 
                    l.id === editingLesson.id ? updatedLesson : l
                );
            }
            
            if (!changeSchedule(newBookedLessons, withoutCancellation(`${newDateKey}-${newTime}`), { email: !!editLessonData.emailConfirmation, student: true })) return;
            setEditingLesson(null);
            setEditLessonData({});
        };

        // Update a parent's name and contact details, given as they were before ({ name, email }).
        // A parent with an email address is updated for all of their swimmers.
        const updateStudentContact = async (studentName, oldParent, newContactData) => {
            const clean = (text) => (text || '').toLowerCase().trim();
            const matches = (lessonOrStudent, isThisStudent) => clean(lessonOrStudent.parentName) === clean(oldParent.name)
                && (isThisStudent || (!!clean(oldParent.email) && clean(lessonOrStudent.email) === clean(oldParent.email)));
            const contact = { parentName: newContactData.parentName, email: newContactData.email.trim(), phone: newContactData.phone };
            // Blank second adult details are only stored where they replace something
            const withContact = (record) => ({ ...record, ...contact, ...Object.fromEntries(SECOND_ADULT.map(f => [f, (newContactData[f] || '').trim()]).filter(([f, value]) => value || record[f])) });
            const student = clean(studentName);
            const update = (lesson) => matches(lesson, clean(lesson.swimmer1Name) === student || clean(lesson.swimmer2Name) === student) ? withContact(lesson) : lesson;

            const newManualStudents = manualStudents.map(ms => matches(ms, clean(ms.name) === student) ? withContact(ms) : ms);
            const manualChanged = JSON.stringify(newManualStudents) !== JSON.stringify(manualStudents);

            // Swimmers marked as family with this parent's swimmers stay with them under a new email
            const [oldFamily, newFamily] = [oldParent.email || '', contact.email].map(emailFamily);
            const moves = !!familyMarks && !!clean(oldParent.email) && !!contact.email && oldFamily !== newFamily && Object.values(familyMarks).includes(oldFamily);
            const marks = moves && Object.fromEntries(Object.entries(familyMarks).map(([key, family]) => [key, family === oldFamily ? newFamily : family]));

            const settings = { ...(manualChanged && { students: { data: newManualStudents } }), ...(marks && { families: { data: marks } }) };
            if (!(await saveStudentEdit(update, settings))) return;

            setEditingStudentContact(null);
            setEditContactData({ parentName: '', email: '', phone: '' });
        };

        // Rename/update a student's name and birthday everywhere they appear: lesson
        // records (as swimmer1 or swimmer2), the manual student record, and their notes
        // (which are keyed by the lowercased name, so a rename must move the note too).
        // A birthday of null leaves birthdays alone, so a rename can't change them.
        // `onlyParent` limits it to one family, for when two families' swimmers share a name.
        const updateStudentProfile = async (oldName, newName, newBirthday, onlyParent) => {
            const inFamily = (record) => !onlyParent || (record.parentName || '').toLowerCase().trim() === onlyParent.toLowerCase().trim();
            const trimmedNewName = newName.trim();
            if (!trimmedNewName) return;
            const oldKey = oldName.toLowerCase().trim();
            const newKey = trimmedNewName.toLowerCase().trim();

            const isStudent = (name) => (name || '').toLowerCase().trim() === oldKey;
            const update = (lesson) => !inFamily(lesson) ? lesson : {
                ...lesson,
                ...(isStudent(lesson.swimmer1Name) && { swimmer1Name: trimmedNewName, ...(newBirthday !== null && { swimmer1Birthday: newBirthday }) }),
                ...(isStudent(lesson.swimmer2Name) && { swimmer2Name: trimmedNewName, ...(newBirthday !== null && { swimmer2Birthday: newBirthday }) })
            };

            const newManualStudents = manualStudents.map(ms =>
                ms.name && ms.name.toLowerCase().trim() === oldKey && inFamily(ms)
                    ? { ...ms, name: trimmedNewName, ...(newBirthday !== null && { birthday: newBirthday }) }
                    : ms
            );
            const manualChanged = JSON.stringify(newManualStudents) !== JSON.stringify(manualStudents);

            let newNotes = studentNotes;
            let notesChanged = false;
            if (newKey !== oldKey && Object.prototype.hasOwnProperty.call(studentNotes, oldKey)) {
                newNotes = { ...studentNotes };
                // The other family's swimmer keeps the old name, so the note stays there too.
                if (!onlyParent) delete newNotes[oldKey];
                newNotes[newKey] = [...new Set([studentNotes[newKey], studentNotes[oldKey]].filter(Boolean))].join('\n\n');
                notesChanged = true;
            }

            // The family mark follows the new name. A swimmer others were added to stays with them.
            const marks = { ...familyMarks };
            if (familyMarks && newKey !== oldKey) {
                const student = getAllStudents().find(s => studentKeyOf(s) === oldKey);
                const mark = marks[oldKey] || (student && student.family.startsWith('solo:') && Object.values(marks).includes(student.family) ? student.family : null);
                if (!onlyParent) delete marks[oldKey];
                if (mark && !marks[newKey]) marks[newKey] = mark;
            }
            const marksChanged = !!familyMarks && !SwimBookings.same(marks, familyMarks);

            const settings = { ...(manualChanged && { students: { data: newManualStudents } }), ...(notesChanged && { studentNotes: { data: newNotes } }), ...(marksChanged && { families: { data: marks } }) };
            if (!(await saveStudentEdit(update, settings))) return;

            setSelectedStudentKey(newKey);
            setEditingStudentProfile(false);
        };

        // Permanently remove a student: their manual record, their notes, and every
        // lesson (past, upcoming, cancelled) where they appear as swimmer1 or swimmer2.
        const deleteStudent = async (studentName) => {
            const key = studentName.toLowerCase().trim();

            const isStudent = (name) => (name || '').toLowerCase().trim() === key;
            const update = (lesson) => isStudent(lesson.swimmer1Name) || isStudent(lesson.swimmer2Name) ? null : lesson;

            const newManualStudents = manualStudents.filter(ms => !(ms.name && ms.name.toLowerCase().trim() === key));
            const manualChanged = newManualStudents.length !== manualStudents.length;

            const newNotes = { ...studentNotes };
            const notesChanged = Object.prototype.hasOwnProperty.call(newNotes, key);
            if (notesChanged) delete newNotes[key];

            const { [key]: mark, ...marks } = familyMarks || {};

            const settings = { ...(manualChanged && { students: { data: newManualStudents } }), ...(notesChanged && { studentNotes: { data: newNotes } }), ...(mark && { families: { data: marks } }) };
            if (!(await saveStudentEdit(update, settings))) return;

            if (selectedStudentKey === key) setSelectedStudentKey(null);
        };

        // Add a manual student (with optional contact info)
        const addManualStudent = () => {
            if (!newStudentData.name.trim()) return;
            const student = {
                id: 'ms-' + Date.now(),
                name: newStudentData.name.trim(),
                birthday: newStudentData.birthday || '',
                parentName: newStudentData.parentName || '',
                email: newStudentData.email || '',
                phone: newStudentData.phone || ''
            };
            const updated = [...manualStudents, student];
            setManualStudents(updated);
            saveManualStudents(updated);
            setShowAddStudentModal(false);
            setNewStudentData({ name: '', birthday: '', parentName: '', email: '', phone: '' });
            setSelectedStudentKey(student.name.toLowerCase().trim());
        };

        // Schedule a lesson manually for the selected student
        const addManualLesson = () => {
            if (!selectedStudentKey || !newLessonData.date || !newLessonData.time) return;
            const studentRecord = getAllStudents().find(s => s.name && s.name.toLowerCase().trim() === selectedStudentKey);
            if (!studentRecord) return;
            const [yr, mo, dy] = newLessonData.date.split('-').map(Number);
            const dateKey = `${yr}-${mo - 1}-${dy}`;
            const parent = studentRecord.parents && studentRecord.parents[0] ? studentRecord.parents[0] : { name: '', email: '', phone: '' };
            const lesson = {
                time: newLessonData.time,
                parentName: parent.name || '',
                email: parent.email || '',
                phone: parent.phone || '',
                ...secondAdultOf(parent),
                swimmer1Name: studentRecord.name,
                swimmer1Birthday: (studentRecord.birthdays && studentRecord.birthdays[0]) || '',
                lessonType: newLessonData.lessonType,
                price: newLessonData.lessonType === 'group' ? 70 : 40,
                poolId: newLessonData.poolId || '',
                manuallyAdded: true
            };
            // Drop any cancelled ghost in this slot and clear its stale cancelled key, so a
            // manually added lesson on a previously-cancelled slot shows as active.
            const kept = (bookedLessons[dateKey] || []).filter(l => !(l.time === newLessonData.time && cancelledLessons.has(`${dateKey}-${l.time}`)));
            const newBookedLessons = { ...bookedLessons, [dateKey]: [...kept, lesson] };
            if (!changeSchedule(newBookedLessons, withoutCancellation(`${dateKey}-${newLessonData.time}`), { email: newLessonData.emailConfirmation, student: true })) return;
            setShowAddLessonModal(false);
            setNewLessonData({ date: '', time: '4:00 PM', lessonType: 'private', poolId: '', emailConfirmation: true });
        };

        // The "Email Private Link" button: sends the family its private link.
        const sendLinkEmail = async (swimmerName) => {
            const upcoming = getUpcomingLessonsForSwimmers([swimmerName], savedSchedule.booked, savedSchedule.cancelled, pools).filter(l => l.lesson.email);
            if (upcoming.length === 0) { alert('No saved upcoming lessons with an email address found for that swimmer.'); return; }
            const next = upcoming[0];
            setSavingIndicator(true);
            try {
                await LessonEmails.toFamily('link', { pools, lesson: next.lesson, familyId: next.lesson.familyId, slots: [next], total: upcoming.length });
                alert(`Email sent to ${next.lesson.email}.`);
            } catch (e) {
                console.error('Email failed:', e);
                alert(`The email to ${next.lesson.email} could not be sent.`);
            } finally { setSavingIndicator(false); }
        };

        const getAllLessons = () => {
            const allLessons = [];
            const today = new Date(); today.setHours(0, 0, 0, 0);
            Object.entries(bookedLessons).forEach(([dateKey, lessons]) => {
                const [y, m, d] = dateKey.split('-').map(Number);
                const lessonDate = new Date(y, m, d);
                if (lessonDate >= today) {
                    lessons.forEach(lesson => {
                        allLessons.push({ date: lessonDate, dateKey, isCancelled: cancelledLessons.has(`${dateKey}-${lesson.time}`), isPaid: isPaid(lesson), ...lesson });
                    });
                }
            });
            return allLessons.sort((a, b) => a.date - b.date || compareTimes(a.time, b.time));
        };

        // Lessons whose date is before today, most-recent first. Used by the Past
        // Lessons tab so you can see completed lessons and track who still owes money.
        const getPastLessons = () => {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            return getAllLessonsForRevenue()
                .filter(l => l.date < today)
                .sort((a, b) => b.date - a.date || compareTimes(a.time, b.time));
        };

        const getTotalRevenue = () => getAllLessons().filter(l => !l.isCancelled).reduce((sum, l) => sum + (l.price || 0), 0);

        // The Excel library is only needed for admin exports, so load it on first use
        // instead of making every visitor download it.
        const loadXLSX = () => {
            if (window.XLSX) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = 'https://cdn.sheetjs.com/xlsx-0.20.1/package/dist/xlsx.full.min.js';
                script.onload = resolve;
                script.onerror = () => reject(new Error('Could not load the Excel library'));
                document.head.appendChild(script);
            });
        };

        const exportToExcel = async () => {
            try { await loadXLSX(); } catch (e) { alert('Could not load the Excel export tool. Check your connection and try again.'); return; }
            const lessons = getAllLessons().filter(l => !l.isCancelled);
            const data = lessons.map(l => ({
                'Date': l.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
                'Time': l.time,
                'Pool': getPoolName(l.poolId),
                'Address': getPoolAddress(l.poolId),
                'Type': l.lessonType === 'group' ? 'Group' : 'Private',
                'Parent': l.parentName || '',
                'Swimmer 1': l.swimmer1Name || '',
                'Birthday 1': l.swimmer1Birthday ? formatBirthday(l.swimmer1Birthday) : '',
                'Age 1': l.swimmer1Birthday ? calculateAge(l.swimmer1Birthday) : '',
                'Swimmer 2': l.swimmer2Name || '',
                'Birthday 2': l.swimmer2Birthday ? formatBirthday(l.swimmer2Birthday) : '',
                'Age 2': l.swimmer2Birthday ? calculateAge(l.swimmer2Birthday) : '',
                'Email': l.email || '',
                'Phone': l.phone || '',
                'Other Adult': l.parent2Name || '',
                'Other Adult Phone': l.parent2Phone || '',
                'Other Adult Email': l.parent2Email || '',
                'Family Note': l.familyNotes || '',
                'Price': l.price || 0
            }));
            const ws = XLSX.utils.json_to_sheet(data);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Lessons');
            XLSX.writeFile(wb, `swim-lessons-${new Date().toISOString().split('T')[0]}.xlsx`);
        };

        const exportCompletedToExcel = async () => {
            try { await loadXLSX(); } catch (e) { alert('Could not load the Excel export tool. Check your connection and try again.'); return; }
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const currentYear = new Date().getFullYear();
            const yearStart = new Date(selectedRevenueYear, 0, 1);
            const yearEnd = selectedRevenueYear === currentYear ? today : new Date(selectedRevenueYear, 11, 31);
            const completedLessons = getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= yearStart && l.date < yearEnd);
            if (completedLessons.length === 0) { alert(`No completed lessons found for ${selectedRevenueYear}.`); return; }
            const rows = [];
            completedLessons.forEach(l => {
                const addRow = (swimmerName) => {
                    rows.push({
                        'Date': l.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
                        'Time': l.time,
                        'Type': l.lessonType === 'group' ? 'Group' : 'Private',
                        'Swimmer': swimmerName,
                        'Parent': l.parentName || '',
                        'Price': l.price || 0,
                        'Date of Payment': ''
                    });
                };
                if (l.swimmer1Name) addRow(l.swimmer1Name);
                if (l.swimmer2Name) addRow(l.swimmer2Name);
            });
            const ws = XLSX.utils.json_to_sheet(rows);
            // Set column widths
            ws['!cols'] = [
                { wch: 36 }, // Date
                { wch: 10 }, // Time
                { wch: 8 },  // Type
                { wch: 22 }, // Swimmer
                { wch: 22 }, // Parent
                { wch: 8 },  // Price
                { wch: 18 }  // Date of Payment
            ];
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Completed Lessons');
            XLSX.writeFile(wb, `completed-lessons-${selectedRevenueYear}.xlsx`);
        };

        const printSchedule = () => {
            const lessons = getAllLessons().filter(l => !l.isCancelled);
            // Families type these themselves, and this page is written as HTML with the dashboard's
            // access, so their text has to be printed as text and never run as code.
            const plain = (text) => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
            const printContent = `
                <html><head><title>Swim for Life Schedule</title>
                <style>
                    body { font-family: Arial, sans-serif; padding: 20px; }
                    h1 { color: #1e40af; margin-bottom: 5px; }
                    .date { color: #64748b; margin-bottom: 20px; }
                    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                    th, td { border: 1px solid #e2e8f0; padding: 8px 12px; text-align: left; }
                    th { background: #f1f5f9; font-weight: 600; }
                    tr:nth-child(even) { background: #f8fafc; }
                    .total { margin-top: 20px; font-weight: 600; }
                </style></head><body>
                <h1>Swim for Life - Lesson Schedule</h1>
                <div class="date">Printed: ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div>
                <table>
                    <thead><tr><th>Date</th><th>Time</th><th>Type</th><th>Swimmer(s)</th><th>Parent</th><th>Contact</th></tr></thead>
                    <tbody>
                        ${lessons.map(l => `<tr>
                            <td>${l.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                            <td>${plain(l.time)}</td>
                            <td>${l.lessonType === 'group' ? 'Group' : 'Private'}</td>
                            <td>${plain(l.swimmer1Name || '-')}${l.swimmer2Name ? ', ' + plain(l.swimmer2Name) : ''}</td>
                            <td>${plain(l.parentName || '-')}</td>
                            <td>${plain(l.phone || l.email || '-')}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
                <div class="total">Total Lessons: ${lessons.length} | Total Revenue: $${plain(getTotalRevenue())}</div>
                </body></html>
            `;
            const printWindow = window.open('', '_blank');
            printWindow.document.write(printContent);
            printWindow.document.close();
            printWindow.print();
        };

        const exportToCalendar = () => {
            const lessons = getAllLessons().filter(l => !l.isCancelled);
            if (lessons.length === 0) { alert('No upcoming lessons to export.'); return; }
            
            const formatICSDate = (date, timeStr) => {
                const [time, period] = timeStr.split(' ');
                let [hours, minutes] = time.split(':').map(Number);
                if (period === 'PM' && hours !== 12) hours += 12;
                if (period === 'AM' && hours === 12) hours = 0;
                const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
                return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
            };
            
            const formatICSEndDate = (date, timeStr) => {
                const [time, period] = timeStr.split(' ');
                let [hours, minutes] = time.split(':').map(Number);
                if (period === 'PM' && hours !== 12) hours += 12;
                if (period === 'AM' && hours === 12) hours = 0;
                const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes + 30);
                return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
            };

            let icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Swim for Life//Admin Schedule//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
`;
            lessons.forEach((l, i) => {
                const swimmerName = l.swimmer1Name + (l.swimmer2Name ? ' & ' + l.swimmer2Name : '');
                const lessonType = l.lessonType === 'group' ? 'Group' : 'Private';
                icsContent += `BEGIN:VEVENT
UID:swimforlife-admin-${Date.now()}-${i}@swimforlife.com
DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z
DTSTART:${formatICSDate(l.date, l.time)}
DTEND:${formatICSEndDate(l.date, l.time)}
SUMMARY:${lessonType} Lesson - ${swimmerName}
DESCRIPTION:${lessonType} lesson for ${swimmerName}\\nParent: ${l.parentName || 'N/A'}\\nPhone: ${l.phone || 'N/A'}\\nEmail: ${l.email || 'N/A'}
END:VEVENT
`;
            });
            icsContent += 'END:VCALENDAR';
            
            const blob = new Blob([icsContent], { type: 'text/calendar' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `swim-lessons-${new Date().toISOString().split('T')[0]}.ics`;
            a.click();
            URL.revokeObjectURL(url);
        };

        // Weekly calendar view helpers
        const getWeekDays = (startDate) => {
            const days = [];
            for (let i = 0; i < 7; i++) {
                const day = new Date(startDate);
                day.setDate(startDate.getDate() + i);
                days.push(day);
            }
            return days;
        };

        const getWeekLessons = (weekStart) => {
            const weekEnd = new Date(weekStart);
            weekEnd.setDate(weekStart.getDate() + 7);
            // Use getAllLessonsForRevenue (not getAllLessons) so past/completed lessons
            // also show up when navigating to earlier weeks.
            return getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= weekStart && l.date < weekEnd);
        };

        const navigateWeek = (direction) => {
            const newStart = new Date(adminWeekStart);
            newStart.setDate(adminWeekStart.getDate() + (direction * 7));
            setAdminWeekStart(newStart);
        };

        // Revenue chart helpers - get all lessons including past for revenue tracking
        const getAllLessonsForRevenue = () => {
            const allLessons = [];
            Object.entries(bookedLessons).forEach(([dateKey, lessons]) => {
                const [y, m, d] = dateKey.split('-').map(Number);
                const lessonDate = new Date(y, m, d);
                lessons.forEach(lesson => {
                    allLessons.push({ date: lessonDate, dateKey, isCancelled: cancelledLessons.has(`${dateKey}-${lesson.time}`), isPaid: isPaid(lesson), ...lesson });
                });
            });
            return allLessons.sort((a, b) => a.date - b.date);
        };

        const getRevenueByWeek = (year) => {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const currentYear = new Date().getFullYear();
            const yearStart = new Date(year, 0, 1);
            const yearEnd = year === currentYear ? today : new Date(year, 11, 31);
            const lessons = getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= yearStart && l.date < yearEnd);
            const weeklyData = {};

            lessons.forEach(l => {
                const weekStart = new Date(l.date);
                const dayOfWeek = weekStart.getDay();
                weekStart.setDate(weekStart.getDate() - dayOfWeek);
                weekStart.setHours(0, 0, 0, 0);
                const weekKey = weekStart.toISOString().split('T')[0];

                if (!weeklyData[weekKey]) {
                    weeklyData[weekKey] = { weekStart: new Date(weekStart), revenue: 0, lessons: 0 };
                }
                weeklyData[weekKey].revenue += (l.price || 0);
                weeklyData[weekKey].lessons += 1;
            });

            return Object.values(weeklyData).sort((a, b) => a.weekStart - b.weekStart);
        };

        const getRevenueByMonth = (year) => {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const currentYear = new Date().getFullYear();
            const yearStart = new Date(year, 0, 1);
            const yearEnd = year === currentYear ? today : new Date(year, 11, 31);
            const lessons = getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= yearStart && l.date < yearEnd);
            const monthlyData = {};

            lessons.forEach(l => {
                const monthKey = `${l.date.getFullYear()}-${l.date.getMonth()}`;
                const monthStart = new Date(l.date.getFullYear(), l.date.getMonth(), 1);

                if (!monthlyData[monthKey]) {
                    monthlyData[monthKey] = { monthStart, revenue: 0, lessons: 0 };
                }
                monthlyData[monthKey].revenue += (l.price || 0);
                monthlyData[monthKey].lessons += 1;
            });

            return Object.values(monthlyData).sort((a, b) => a.monthStart - b.monthStart);
        };

        const getAvailableRevenueYears = () => {
            const years = new Set(getAllLessonsForRevenue().map(l => l.date.getFullYear()));
            years.add(new Date().getFullYear());
            return Array.from(years).sort((a, b) => b - a); // Newest first
        };

        // Get all unique students from all lessons
        const getAllStudents = () => {
            const students = {};
            // Each parent, with the second adult from the latest lesson that has one
            const addParent = (student, record, birthday, date) => {
                if (!record.parentName) return;
                const key = record.parentName.toLowerCase().trim();
                const parent = student.parents[key] = student.parents[key] || { name: record.parentName, birthday: birthday || '', email: record.email || '', phone: record.phone || '' };
                const second = secondAdultOf(record);
                if (Object.keys(second).length === 0 || date < parent.secondDate) return;
                SECOND_ADULT.forEach(f => delete parent[f]);
                Object.assign(parent, second, { secondDate: date });
            };

            Object.entries(bookedLessons).forEach(([dateKey, lessons]) => {
                const [y, m, d] = dateKey.split('-').map(Number);
                const lessonDate = new Date(y, m, d);
                
                lessons.forEach(lesson => {
                    const isCancelled = cancelledLessons.has(`${dateKey}-${lesson.time}`);
                    
                    // Process swimmer 1
                    if (lesson.swimmer1Name) {
                        const key = lesson.swimmer1Name.toLowerCase().trim();
                        if (!students[key]) {
                            students[key] = {
                                name: lesson.swimmer1Name,
                                birthdays: new Set(),
                                years: new Set(),
                                parents: {},
                                lessons: [],
                                totalLessons: 0,
                                completedLessons: 0,
                                upcomingLessons: 0,
                                totalSpent: 0,
                                firstLesson: null,
                                lastLesson: null
                            };
                        }
                        if (lesson.swimmer1Birthday) students[key].birthdays.add(lesson.swimmer1Birthday);
                        
                        addParent(students[key], lesson, lesson.swimmer1Birthday, lessonDate);
                        
                        // Track lessons
                        if (!isCancelled) {
                            const today = new Date(); today.setHours(0,0,0,0);
                            students[key].totalLessons++;
                            students[key].years.add(lessonDate.getFullYear());
                            if (lessonDate < today) students[key].completedLessons++;
                            else students[key].upcomingLessons++;
                            
                            const price = lesson.lessonType === 'group' ? 35 : 40; // Split group price
                            students[key].totalSpent += price;
                            
                            if (!students[key].firstLesson || lessonDate < students[key].firstLesson) {
                                students[key].firstLesson = lessonDate;
                            }
                            if (!students[key].lastLesson || lessonDate > students[key].lastLesson) {
                                students[key].lastLesson = lessonDate;
                            }
                        }
                        
                        students[key].lessons.push({
                            date: lessonDate,
                            dateKey,
                            time: lesson.time,
                            id: lesson.id,
                            type: lesson.lessonType,
                            isCancelled,
                            parentName: lesson.parentName,
                            familyNotes: lesson.familyNotes,
                            createdAt: lesson.createdAt
                        });
                    }
                    
                    // Process swimmer 2 (group lessons)
                    if (lesson.swimmer2Name) {
                        const key = lesson.swimmer2Name.toLowerCase().trim();
                        if (!students[key]) {
                            students[key] = {
                                name: lesson.swimmer2Name,
                                birthdays: new Set(),
                                years: new Set(),
                                parents: {},
                                lessons: [],
                                totalLessons: 0,
                                completedLessons: 0,
                                upcomingLessons: 0,
                                totalSpent: 0,
                                firstLesson: null,
                                lastLesson: null
                            };
                        }
                        if (lesson.swimmer2Birthday) students[key].birthdays.add(lesson.swimmer2Birthday);
                        
                        addParent(students[key], lesson, lesson.swimmer2Birthday, lessonDate);
                        
                        if (!isCancelled) {
                            const today = new Date(); today.setHours(0,0,0,0);
                            students[key].totalLessons++;
                            students[key].years.add(lessonDate.getFullYear());
                            if (lessonDate < today) students[key].completedLessons++;
                            else students[key].upcomingLessons++;
                            students[key].totalSpent += 35; // Split group price
                            
                            if (!students[key].firstLesson || lessonDate < students[key].firstLesson) {
                                students[key].firstLesson = lessonDate;
                            }
                            if (!students[key].lastLesson || lessonDate > students[key].lastLesson) {
                                students[key].lastLesson = lessonDate;
                            }
                        }
                        
                        students[key].lessons.push({
                            date: lessonDate,
                            dateKey,
                            time: lesson.time,
                            id: lesson.id,
                            type: lesson.lessonType,
                            isCancelled,
                            parentName: lesson.parentName,
                            familyNotes: lesson.familyNotes,
                            createdAt: lesson.createdAt
                        });
                    }
                });
            });
            
            // Add manual students that don't already appear via real lessons
            manualStudents.forEach(ms => {
                const key = ms.name.toLowerCase().trim();
                if (!students[key]) {
                    students[key] = {
                        name: ms.name,
                        birthdays: new Set(),
                        years: new Set(),
                        parents: {},
                        lessons: [],
                        totalLessons: 0,
                        completedLessons: 0,
                        upcomingLessons: 0,
                        totalSpent: 0,
                        firstLesson: null,
                        lastLesson: null,
                        isManual: true
                    };
                    if (ms.birthday) students[key].birthdays.add(ms.birthday);
                    addParent(students[key], ms, ms.birthday);
                }
            });

            // Convert to array and sort lessons
            const all = Object.values(students).map(s => ({
                ...s,
                birthdays: Array.from(s.birthdays),
                years: Array.from(s.years),
                parents: Object.values(s.parents),
                lessons: s.lessons.sort((a, b) => a.date - b.date)
            }));
            // Families are listed together, under the last name most of the family has
            const lastNames = {};
            all.forEach(s => {
                s.family = familyOf(s, all);
                (lastNames[s.family] = lastNames[s.family] || []).push(getFamilyLastName(s));
            });
            const count = (names, name) => names.filter(n => n.toLowerCase() === name.toLowerCase()).length;
            all.forEach(s => {
                const names = lastNames[s.family];
                s.familyName = names.reduce((best, name) => count(names, name) > count(names, best) ? name : best);
            });
            return all.sort((a, b) => a.familyName.localeCompare(b.familyName) || a.family.localeCompare(b.family) || a.name.localeCompare(b.name));
        };

        // ---- Families on the Students tab ----
        // Swimmers booked with the same parent email are one family unless Coach Conor marks
        // otherwise. A shared last name alone never makes them family. The marks are
        // { swimmer's name in lowercase: family }, kept only for swimmers he has moved.
        // What a student's family wrote when booking, newest first. A note is saved with every lesson
        // in its booking, so each one is listed once: [{ text, written }]
        const notesFromFamily = (student) => {
            const written = {};
            student.lessons.filter(l => l.familyNotes).forEach(l => {
                const at = l.createdAt && l.createdAt.toMillis ? l.createdAt.toMillis() : 0;
                written[l.familyNotes] = Math.max(at, written[l.familyNotes] || 0);
            });
            return Object.entries(written).map(([text, at]) => ({ text, written: at })).sort((a, b) => b.written - a.written);
        };
        const studentKeyOf = (student) => student.name.toLowerCase().trim();
        const emailFamily = (email) => `email:${email.toLowerCase().trim()}`;
        const defaultFamily = (student) => {
            const [email] = student.parents.map(p => (p.email || '').toLowerCase().trim()).filter(Boolean).sort();
            return email ? emailFamily(email) : `solo:${studentKeyOf(student)}`;
        };
        // A swimmer with no mark, such as a new sibling, goes wherever the others with that parent
        // email have been marked, unless some of them were left where they were.
        const familyOf = (student, everyone) => {
            const marks = familyMarks || {}, own = marks[studentKeyOf(student)], usual = defaultFamily(student);
            if (own) return own;
            const others = everyone.filter(s => defaultFamily(s) === usual).map(s => marks[studentKeyOf(s)]).filter(f => f && f.startsWith('email:'));
            return others.length === 0 || others.includes(usual) ? usual : others[0];
        };
        // Every private page with a lesson for any of these swimmers. A page is `whole` if everyone on
        // it is one of them; other pages are never connected, as that would show other people's lessons.
        const pagesFor = (students) => {
            const keys = new Set(students.map(studentKeyOf)), pages = {};
            Object.values(savedSchedule.booked).flat().forEach(l => {
                const page = pages[l.familyId] = pages[l.familyId] || { id: l.familyId, swimmers: new Set(), parents: new Set() };
                [l.swimmer1Name, l.swimmer2Name].filter(Boolean).forEach(name => page.swimmers.add(name.trim()));
                if (l.parentName) page.parents.add(l.parentName.trim());
            });
            const isOurs = (name) => keys.has(name.toLowerCase());
            const touching = Object.values(pages).filter(p => [...p.swimmers].some(isOurs));
            const whole = touching.filter(p => [...p.swimmers].every(isOurs));
            return { touching, whole, mixed: touching.filter(p => !whole.includes(p)), outsiders: [...new Set(touching.flatMap(p => [...p.swimmers].filter(n => !isOurs(n))))] };
        };
        const isConnected = (pages) => pages.every(a => pages.every(b => a === b || (pageLinks[a.id] || []).includes(b.id)));
        const mayConnect = (pages) => pages.length < 2 || isConnected(pages) || confirm(`Everyone with one of these private links will see all of this family's lessons, and can reschedule or cancel them. The links belong to: ${[...new Set(pages.map(p => [...p.parents].join(' / ') || 'no parent name'))].join(', ')}. Connect them?`);
        const saveFamilyMarks = async (marks, links) => {
            const before = [familyMarks, pageLinks];
            setFamilyMarks(marks); setPageLinks(links);
            try { await SwimBookings.saveFamilies(db, marks, before[1], links); }
            catch (e) {
                console.error('Error saving families:', e);
                setFamilyMarks(before[0]); setPageLinks(before[1]);
                alert('That change could not be saved. Please check your connection and try again.');
            }
        };
        const marksWith = (students, family) => ({ ...familyMarks, ...Object.fromEntries(students.map(s => [studentKeyOf(s), family])) });
        const disconnect = (students, marks = familyMarks) => saveFamilyMarks(marks, SwimBookings.relink(pageLinks, pagesFor(students).touching.map(p => p.id), []));
        const connect = (students, marks = familyMarks) => {
            const { touching, whole } = pagesFor(students);
            if (mayConnect(whole)) saveFamilyMarks(marks, SwimBookings.relink(pageLinks, touching.map(p => p.id), whole.map(p => p.id)));
        };
        const leaveFamily = (allStudents, student) => {
            const staying = allStudents.filter(s => s.family === student.family && s !== student);
            disconnect([student], { ...marksWith(staying, student.family), [studentKeyOf(student)]: `own:${SwimBookings.newFamilyId()}` });
        };
        // Joins two swimmers' whole families into one, and connects their private pages.
        const joinFamilies = (allStudents, a, b) => {
            const family = a.family.startsWith('email:') || !b.family.startsWith('email:') ? a.family : b.family;
            const everyone = allStudents.filter(s => s.family === a.family || s.family === b.family);
            connect(everyone, marksWith(everyone, family));
        };

        const updateStudentNote = (studentKey, note) => {
            const newNotes = { ...studentNotes, [studentKey]: note };
            setStudentNotes(newNotes);
            saveStudentNotes(newNotes);
        };

        if (isLoading || (showAdmin && scheduleState === 'loading')) {
            return (
                <div style={{minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #0f172a 0%, #1e40af 50%, #3b82f6 100%)'}}>
                    <div style={{textAlign: 'center', color: 'white'}}>
                        <div style={{width: '50px', height: '50px', border: '4px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 1s linear infinite', margin: '0 auto 1rem'}}></div>
                        <p>Loading...</p>
                        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                    </div>
                </div>
            );
        }

        if (adminRequested && !isAdmin) {
            return (
                <div style={{minHeight: '100vh', background: 'linear-gradient(180deg, #f8fafc 0%, #e0f2fe 100%)', padding: '2rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
                    <div className="modal" style={{textAlign: 'center', maxWidth: '420px'}}>
                        <h4>Admin Sign-In</h4>
                        {authUser === undefined ? <p style={{color: '#475569'}}>Checking sign-in…</p> : authUser ? (
                            <>
                                <p style={{color: '#dc2626', marginBottom: '1.5rem'}}>{authUser.email} does not have admin access.</p>
                                <div className="btn-row">
                                    <button className="btn btn-secondary" onClick={() => auth.signOut()}>Use a different account</button>
                                    <button className="btn btn-secondary" onClick={exitAdmin}>Back to site</button>
                                </div>
                            </>
                        ) : (
                            <>
                                <p style={{color: '#475569', marginBottom: '1.5rem'}}>Sign in with the Swim for Life Google account to open the dashboard.</p>
                                {signInError && <p style={{color: '#dc2626', marginBottom: '1rem'}}>{signInError}</p>}
                                <div className="btn-row">
                                    <button className="btn btn-primary" onClick={handleAdminSignIn}>Sign in with Google</button>
                                    <button className="btn btn-secondary" onClick={exitAdmin}>Back to site</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            );
        }

        if (showAdmin) {
            const allLessons = getAllLessons();
            const displayedLessons = hideCancelled ? allLessons.filter(l => !l.isCancelled || draft.has(l.id)) : allLessons;
            const pastLessons = getPastLessons();
            const displayedPast = hideCancelled ? pastLessons.filter(l => !l.isCancelled || draft.has(l.id)) : pastLessons;
            const pastOwed = pastLessons.filter(l => !l.isCancelled && !l.isPaid).reduce((sum, l) => sum + (l.price || 0), 0);
            const firstAvailable = getFirstAvailableDate();
            return (
                <div style={{minHeight: '100vh', background: 'linear-gradient(180deg, #f8fafc 0%, #e0f2fe 100%)', padding: '2rem 1rem'}}>
                    <div className="admin-panel">
                        <div className="admin-header">
                            <h2>Admin Dashboard</h2>
                            <div className="admin-btn-group">
                                <button style={{padding: '0.75rem 1.5rem', background: '#dc2626', color: 'white', border: 'none', borderRadius: '10px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit'}} onClick={() => setShowResetModal(true)}>Reset All Data</button>
                                <button className="admin-close-btn" onClick={downloadBackup}>Download Backup</button>
                                <button className="admin-close-btn" onClick={exitAdmin}>Exit Admin</button>
                                <button className="admin-close-btn" onClick={handleAdminSignOut}>Sign Out</button>
                            </div>
                        </div>
                        {scheduleState === 'error' && (
                            <div className="admin-notice" role="alert"><strong>The lessons could not be loaded.</strong> Check your connection and refresh. If it keeps happening, check the Firestore rules in the Firebase console.</div>
                        )}
                        {scheduleState === 'ready' && bookingOpen === false && (
                            <div className="admin-notice">
                                <p><strong>Online booking is closed until your existing lessons are moved.</strong> This copies them into private storage so visitors can no longer see families' details. A backup file downloads first, and the old copy is not deleted.</p>
                                <button className="btn btn-primary" disabled={savingIndicator} onClick={moveOldBookings}>Back up and move lessons</button>
                            </div>
                        )}
                        {emptySlots.length > 0 && (
                            <div className="admin-notice">
                                <p><strong>{emptySlots.length === 1 ? 'One time is' : `${emptySlots.length} times are`} marked as taken but {emptySlots.length === 1 ? 'has' : 'have'} no lesson.</strong> Families can't book {emptySlots.length === 1 ? 'it' : 'them'}. This can happen when someone tampers with the booking page.</p>
                                <p>{emptySlots.slice(0, 8).map(({ dateKey, time }) => { const [y, m, d] = dateKey.split('-').map(Number); return `${new Date(y, m, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} at ${time}`; }).join('; ')}{emptySlots.length > 8 && `; and ${emptySlots.length - 8} more`}</p>
                                <button className="btn btn-primary" disabled={freeing} onClick={freeEmptySlots}>{freeing ? 'Opening…' : `Open ${emptySlots.length === 1 ? 'this time' : 'these times'} for booking`}</button>
                            </div>
                        )}
                        <div className="admin-tabs">
                            <button className={`admin-tab ${adminTab === 'lessons' ? 'active' : ''}`} onClick={() => setAdminTab('lessons')}>Upcoming Lessons</button>
                            <button className={`admin-tab ${adminTab === 'past' ? 'active' : ''}`} onClick={() => setAdminTab('past')}>Past Lessons</button>
                            <button className={`admin-tab ${adminTab === 'weekly' ? 'active' : ''}`} onClick={() => setAdminTab('weekly')}>Weekly View</button>
                            <button className={`admin-tab ${adminTab === 'revenue' ? 'active' : ''}`} onClick={() => setAdminTab('revenue')}>Revenue</button>
                            <button className={`admin-tab ${adminTab === 'students' ? 'active' : ''}`} onClick={() => setAdminTab('students')}>Students</button>
                            <button className={`admin-tab ${adminTab === 'scheduling' ? 'active' : ''}`} onClick={() => setAdminTab('scheduling')}>Availability</button>
                        </div>
                        {adminTab === 'lessons' && (
                            <>
                                <div className="admin-stats">
                                    <div className="stat-card"><h4>Upcoming Lessons</h4><div className="stat-value">{allLessons.filter(l => !l.isCancelled).length}</div></div>
                                    <div className="stat-card"><h4>Private Lessons</h4><div className="stat-value">{allLessons.filter(l => !l.isCancelled && l.lessonType === 'private').length}</div></div>
                                    <div className="stat-card"><h4>Group Lessons</h4><div className="stat-value">{allLessons.filter(l => !l.isCancelled && l.lessonType === 'group').length}</div></div>
                                    <div className="stat-card" style={{background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)', border: '1px solid #a7f3d0'}}><h4 style={{color: '#047857'}}>Earned So Far</h4><div className="stat-value" style={{color: '#059669'}}>${(() => {
                                        const today = new Date(); today.setHours(0, 0, 0, 0);
                                        return getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date < today).reduce((sum, l) => sum + (l.price || 0), 0);
                                    })()}</div></div>
                                    <div className="stat-card"><h4>Still to Earn</h4><div className="stat-value">${getTotalRevenue()}</div></div>
                                </div>
                                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem'}}>
                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 1rem', background: 'white', borderRadius: '10px'}}>
                                        <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.875rem', color: '#475569'}}>
                                            <input type="checkbox" checked={hideCancelled} onChange={(e) => setHideCancelled(e.target.checked)} style={{width: '18px', height: '18px', cursor: 'pointer'}} />
                                            Hide cancelled lessons
                                        </label>
                                    </div>
                                    <div style={{display: 'flex', gap: '0.5rem', flexWrap: 'wrap'}}>
                                        <button onClick={exportToExcel} style={{padding: '0.5rem 1rem', background: '#059669', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 500, cursor: 'pointer', fontSize: '0.875rem', fontFamily: 'inherit'}}>Export to Excel</button>
                                        <button onClick={exportCompletedToExcel} style={{padding: '0.5rem 1rem', background: '#7c3aed', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 500, cursor: 'pointer', fontSize: '0.875rem', fontFamily: 'inherit'}}>Export Completed Lessons ({selectedRevenueYear})</button>
                                        <button onClick={exportToCalendar} style={{padding: '0.5rem 1rem', background: '#0ea5e9', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 500, cursor: 'pointer', fontSize: '0.875rem', fontFamily: 'inherit'}}>Export to Calendar</button>
                                        <button onClick={printSchedule} style={{padding: '0.5rem 1rem', background: '#6366f1', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 500, cursor: 'pointer', fontSize: '0.875rem', fontFamily: 'inherit'}}>Print Schedule</button>
                                    </div>
                                </div>
                                <table className="lessons-table">
                                    <thead><tr><th>Date</th><th>Time</th><th>Pool</th><th>Type</th><th>Parent</th><th>Swimmer(s)</th><th>Contact</th><th>Price</th><th>Paid</th><th>Action</th></tr></thead>
                                    <tbody>
                                        {displayedLessons.length === 0 ? <tr><td colSpan="10" className="no-lessons">No upcoming lessons booked yet.</td></tr> : displayedLessons.map((lesson, i) => (
                                            <tr key={i} className={`${lesson.isCancelled ? 'cancelled' : ''} ${draft.has(lesson.id) ? 'unsaved' : ''}`}>
                                                <td>{lesson.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</td>
                                                <td>{lesson.time}</td>
                                                <td style={{fontSize: '0.8rem'}}>
                                                    <div style={{fontWeight: 500}}>{getPoolName(lesson.poolId)}</div>
                                                    {lesson.poolId && getPoolAddress(lesson.poolId) && <div style={{color: '#64748b', fontSize: '0.75rem'}}>{getPoolAddress(lesson.poolId)}</div>}
                                                </td>
                                                <td>{changeNote(lesson)}{lesson.isCancelled ? <span className="lesson-type-badge cancelled">Cancelled</span> : <span className={`lesson-type-badge ${lesson.lessonType || 'private'}`}>{lesson.lessonType === 'group' ? 'Group' : 'Private'}</span>}</td>
                                                <td>{lesson.parentName || '-'}</td>
                                                <td>{lesson.swimmer1Name ? <>{lesson.swimmer1Name}{lesson.swimmer1Birthday ? ` (${calculateAge(lesson.swimmer1Birthday)})` : ''}{lesson.swimmer2Name && <><br/>{lesson.swimmer2Name}{lesson.swimmer2Birthday ? ` (${calculateAge(lesson.swimmer2Birthday)})` : ''}</>}</> : '-'}</td>
                                                <td>{lesson.email || lesson.phone ? <>{lesson.email && <div>{lesson.email}</div>}{lesson.phone && <div>{lesson.phone}</div>}</> : '-'}</td>
                                                <td>${lesson.price || 0}</td>
                                                <td>{lesson.isCancelled ? <span style={{color: '#94a3b8'}}>—</span> : (
                                                    lesson.isPaid ? (
                                                        <button className="btn btn-small" style={{background: '#059669', color: 'white'}} title="Paid — click to mark unpaid" onClick={() => togglePaid(lesson.dateKey, lesson)}>✓ Paid</button>
                                                    ) : (
                                                        <button className="btn btn-small" style={{background: '#fff', color: '#b45309', border: '1px solid #f59e0b'}} title="Not paid — click to mark paid" onClick={() => togglePaid(lesson.dateKey, lesson)}>Mark Paid</button>
                                                    )
                                                )}</td>
                                                <td>{!lesson.isCancelled ? (
                                                    <div style={{display: 'flex', gap: '0.25rem'}}>
                                                        <button className="btn btn-small" style={{background: '#3b82f6', color: 'white'}} onClick={() => startEditingLesson(lesson)}>Edit</button>
                                                        <button className="btn btn-danger btn-small" onClick={() => cancelSingleLesson(lesson.dateKey, lesson)}>Cancel</button>
                                                    </div>
                                                ) : !draft.has(lesson.id) && (
                                                    <button className="btn btn-small" style={{background: '#059669', color: 'white'}} onClick={() => restoreLesson(lesson)}>Restore</button>
                                                )}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </>
                        )}

                        {adminTab === 'past' && (
                            <>
                                <div className="admin-stats">
                                    <div className="stat-card"><h4>Past Lessons</h4><div className="stat-value">{pastLessons.filter(l => !l.isCancelled).length}</div></div>
                                    <div className="stat-card" style={{background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)', border: '1px solid #a7f3d0'}}><h4 style={{color: '#047857'}}>Collected</h4><div className="stat-value" style={{color: '#059669'}}>${pastLessons.filter(l => !l.isCancelled && l.isPaid).reduce((sum, l) => sum + (l.price || 0), 0)}</div></div>
                                    <div className="stat-card" style={{background: 'linear-gradient(135deg, #fff7ed 0%, #fed7aa 100%)', border: '1px solid #fdba74'}}><h4 style={{color: '#b45309'}}>Still Owed</h4><div className="stat-value" style={{color: '#ea580c'}}>${pastOwed}</div></div>
                                </div>
                                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem'}}>
                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 1rem', background: 'white', borderRadius: '10px'}}>
                                        <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.875rem', color: '#475569'}}>
                                            <input type="checkbox" checked={hideCancelled} onChange={(e) => setHideCancelled(e.target.checked)} style={{width: '18px', height: '18px', cursor: 'pointer'}} />
                                            Hide cancelled lessons
                                        </label>
                                    </div>
                                </div>
                                <table className="lessons-table">
                                    <thead><tr><th>Date</th><th>Time</th><th>Pool</th><th>Type</th><th>Parent</th><th>Swimmer(s)</th><th>Contact</th><th>Price</th><th>Paid</th><th>Action</th></tr></thead>
                                    <tbody>
                                        {displayedPast.length === 0 ? <tr><td colSpan="10" className="no-lessons">No past lessons yet.</td></tr> : displayedPast.map((lesson, i) => (
                                            <tr key={i} className={`${lesson.isCancelled ? 'cancelled' : ''} ${draft.has(lesson.id) ? 'unsaved' : ''}`}>
                                                <td>{lesson.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</td>
                                                <td>{lesson.time}</td>
                                                <td style={{fontSize: '0.8rem'}}>
                                                    <div style={{fontWeight: 500}}>{getPoolName(lesson.poolId)}</div>
                                                    {lesson.poolId && getPoolAddress(lesson.poolId) && <div style={{color: '#64748b', fontSize: '0.75rem'}}>{getPoolAddress(lesson.poolId)}</div>}
                                                </td>
                                                <td>{changeNote(lesson)}{lesson.isCancelled ? <span className="lesson-type-badge cancelled">Cancelled</span> : <span className={`lesson-type-badge ${lesson.lessonType || 'private'}`}>{lesson.lessonType === 'group' ? 'Group' : 'Private'}</span>}</td>
                                                <td>{lesson.parentName || '-'}</td>
                                                <td>{lesson.swimmer1Name ? <>{lesson.swimmer1Name}{lesson.swimmer1Birthday ? ` (${calculateAge(lesson.swimmer1Birthday)})` : ''}{lesson.swimmer2Name && <><br/>{lesson.swimmer2Name}{lesson.swimmer2Birthday ? ` (${calculateAge(lesson.swimmer2Birthday)})` : ''}</>}</> : '-'}</td>
                                                <td>{lesson.email || lesson.phone ? <>{lesson.email && <div>{lesson.email}</div>}{lesson.phone && <div>{lesson.phone}</div>}</> : '-'}</td>
                                                <td>${lesson.price || 0}</td>
                                                <td>{lesson.isCancelled ? <span style={{color: '#94a3b8'}}>—</span> : (
                                                    lesson.isPaid ? (
                                                        <button className="btn btn-small" style={{background: '#059669', color: 'white'}} title="Paid — click to mark unpaid" onClick={() => togglePaid(lesson.dateKey, lesson)}>✓ Paid</button>
                                                    ) : (
                                                        <button className="btn btn-small" style={{background: '#fff', color: '#b45309', border: '1px solid #f59e0b'}} title="Not paid — click to mark paid" onClick={() => togglePaid(lesson.dateKey, lesson)}>Mark Paid</button>
                                                    )
                                                )}</td>
                                                <td>{lesson.isCancelled ? (
                                                    <button className="btn btn-small" style={{background: '#059669', color: 'white'}} onClick={() => restoreLesson(lesson)}>Restore</button>
                                                ) : (
                                                    <button className="btn btn-small" style={{background: '#3b82f6', color: 'white'}} onClick={() => startEditingLesson(lesson)}>Edit</button>
                                                )}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </>
                        )}

                        {adminTab === 'weekly' && (
                            <>
                                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem'}}>
                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem'}}>
                                        <button onClick={() => navigateWeek(-1)} style={{padding: '0.5rem 1rem', background: '#e2e8f0', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 500}}>← Previous</button>
                                        <button onClick={() => {
                                            const today = new Date();
                                            const dayOfWeek = today.getDay();
                                            const sunday = new Date(today);
                                            sunday.setDate(today.getDate() - dayOfWeek);
                                            sunday.setHours(0, 0, 0, 0);
                                            setAdminWeekStart(sunday);
                                        }} style={{padding: '0.5rem 1rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 500}}>Today</button>
                                        <button onClick={() => navigateWeek(1)} style={{padding: '0.5rem 1rem', background: '#e2e8f0', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 500}}>Next →</button>
                                    </div>
                                    <h3 style={{margin: 0, color: '#1e40af'}}>
                                        {adminWeekStart.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} - {new Date(adminWeekStart.getTime() + 6 * 24 * 60 * 60 * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                                    </h3>
                                </div>
                                
                                <div style={{background: 'white', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', borderBottom: '2px solid #e2e8f0'}}>
                                        {getWeekDays(adminWeekStart).map((day, i) => {
                                            const isToday = day.toDateString() === new Date().toDateString();
                                            return (
                                                <div key={i} style={{padding: '1rem 0.5rem', textAlign: 'center', background: isToday ? '#dbeafe' : '#f8fafc', borderRight: i < 6 ? '1px solid #e2e8f0' : 'none'}}>
                                                    <div style={{fontWeight: 600, color: isToday ? '#1e40af' : '#64748b', fontSize: '0.75rem'}}>{DAYS[i]}</div>
                                                    <div style={{fontWeight: 700, color: isToday ? '#1e40af' : '#1e293b', fontSize: '1.25rem'}}>{day.getDate()}</div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', minHeight: '300px'}}>
                                        {getWeekDays(adminWeekStart).map((day, i) => {
                                            const dateKey = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
                                            const dayLessons = getWeekLessons(adminWeekStart).filter(l => l.dateKey === dateKey);
                                            const isToday = day.toDateString() === new Date().toDateString();
                                            const todayMidnight = new Date(); todayMidnight.setHours(0, 0, 0, 0);
                                            const dayMidnight = new Date(day); dayMidnight.setHours(0, 0, 0, 0);
                                            const isPast = dayMidnight < todayMidnight;
                                            return (
                                                <div key={i} style={{padding: '0.5rem', borderRight: i < 6 ? '1px solid #e2e8f0' : 'none', background: isToday ? '#f0f9ff' : 'transparent', minHeight: '200px'}}>
                                                    {dayLessons.length === 0 ? (
                                                        <div style={{color: '#94a3b8', fontSize: '0.75rem', textAlign: 'center', marginTop: '2rem'}}>No lessons</div>
                                                    ) : (
                                                        dayLessons.sort((a, b) => compareTimes(a.time, b.time)).map((lesson, j) => (
                                                            <div key={j} style={{
                                                                background: isPast ? '#f1f5f9' : (lesson.lessonType === 'group' ? '#fef3c7' : '#dbeafe'),
                                                                border: `1px solid ${isPast ? '#cbd5e1' : (lesson.lessonType === 'group' ? '#f59e0b' : '#3b82f6')}`,
                                                                borderRadius: '6px',
                                                                padding: '0.5rem',
                                                                marginBottom: '0.5rem',
                                                                fontSize: '0.75rem',
                                                                opacity: isPast ? 0.6 : 1
                                                            }}>
                                                                <div style={{fontWeight: 600, color: isPast ? '#64748b' : (lesson.lessonType === 'group' ? '#92400e' : '#1e40af')}}>{lesson.time}</div>
                                                                <div style={{color: isPast ? '#64748b' : '#475569', marginTop: '0.25rem'}}>{lesson.swimmer1Name}{lesson.swimmer2Name && `, ${lesson.swimmer2Name}`}</div>
                                                                <div style={{color: '#64748b', fontSize: '0.675rem', marginTop: '0.25rem'}}>{lesson.lessonType === 'group' ? 'Group' : 'Private'} • ${lesson.price}</div>
                                                                {lesson.poolId && <div style={{color: isPast ? '#94a3b8' : '#3b82f6', fontSize: '0.65rem', marginTop: '0.25rem', fontWeight: 500}}>{getPoolName(lesson.poolId)}</div>}
                                                                <div style={{marginTop: '0.25rem'}}>
                                                                    <button onClick={() => togglePaid(lesson.dateKey, lesson)} title={lesson.isPaid ? 'Paid — click to mark unpaid' : 'Not paid — click to mark paid'} style={{
                                                                        cursor: 'pointer', fontSize: '0.65rem', fontWeight: 700, borderRadius: '4px', padding: '0.1rem 0.35rem', fontFamily: 'inherit',
                                                                        background: lesson.isPaid ? '#059669' : '#fff',
                                                                        color: lesson.isPaid ? '#fff' : '#b45309',
                                                                        border: `1px solid ${lesson.isPaid ? '#059669' : '#f59e0b'}`
                                                                    }}>{lesson.isPaid ? '✓ Paid' : 'Unpaid'}</button>
                                                                </div>
                                                                {isPast && <div style={{color: '#64748b', fontSize: '0.65rem', marginTop: '0.25rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em'}}>✓ Completed</div>}
                                                            </div>
                                                        ))
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                                
                                <div style={{marginTop: '1rem', display: 'flex', gap: '1rem', justifyContent: 'center'}}>
                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', color: '#64748b'}}>
                                        <div style={{width: '16px', height: '16px', background: '#dbeafe', border: '1px solid #3b82f6', borderRadius: '4px'}}></div>
                                        Private Lesson
                                    </div>
                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', color: '#64748b'}}>
                                        <div style={{width: '16px', height: '16px', background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: '4px'}}></div>
                                        Group Lesson
                                    </div>
                                </div>
                            </>
                        )}
                        
                        {adminTab === 'revenue' && (
                            <>
                                {/* Year selector */}
                                <div style={{display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem', padding: '1rem 1.25rem', background: 'white', borderRadius: '12px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                    <span style={{fontWeight: 600, color: '#475569', fontSize: '0.9rem'}}>Tax Year:</span>
                                    <select value={selectedRevenueYear} onChange={e => setSelectedRevenueYear(Number(e.target.value))} style={{padding: '0.5rem 1rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontFamily: 'inherit', fontWeight: 600, color: '#1e40af', fontSize: '1rem', cursor: 'pointer', background: '#f8fafc'}}>
                                        {getAvailableRevenueYears().map(y => <option key={y} value={y}>{y}{y === new Date().getFullYear() ? ' (Current)' : ''}</option>)}
                                    </select>
                                    <span style={{fontSize: '0.85rem', color: '#64748b'}}>
                                        {selectedRevenueYear === new Date().getFullYear() ? `Jan 1 – Today (Year-to-Date)` : `Jan 1 – Dec 31, ${selectedRevenueYear} (Full Year)`}
                                    </span>
                                </div>

                                {/* Stat cards — year-aware */}
                                {(() => {
                                    const today = new Date(); today.setHours(0, 0, 0, 0);
                                    const currentYear = new Date().getFullYear();
                                    const yearStart = new Date(selectedRevenueYear, 0, 1);
                                    const yearEnd = selectedRevenueYear === currentYear ? today : new Date(selectedRevenueYear, 11, 31);
                                    const yearLessons = getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= yearStart && l.date < yearEnd);
                                    const yearRevenue = yearLessons.reduce((sum, l) => sum + (l.price || 0), 0);
                                    const isCurrentYear = selectedRevenueYear === currentYear;
                                    const weekStart = new Date(today); weekStart.setDate(today.getDate() - today.getDay()); weekStart.setHours(0,0,0,0);
                                    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
                                    return (
                                        <div className="admin-stats">
                                            <div className="stat-card" style={{background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)', border: '1px solid #a7f3d0'}}>
                                                <h4 style={{color: '#047857'}}>{isCurrentYear ? 'Year-to-Date Earned' : `Total Earned (${selectedRevenueYear})`}</h4>
                                                <div className="stat-value" style={{color: '#059669'}}>${yearRevenue}</div>
                                            </div>
                                            <div className="stat-card"><h4>Lessons ({selectedRevenueYear})</h4><div className="stat-value">{yearLessons.length}</div></div>
                                            {isCurrentYear && (
                                                <div className="stat-card"><h4>Upcoming Revenue</h4><div className="stat-value">${getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= today && l.date.getFullYear() === currentYear).reduce((sum, l) => sum + (l.price || 0), 0)}</div></div>
                                            )}
                                            {isCurrentYear && (
                                                <div className="stat-card"><h4>This Week (Earned)</h4><div className="stat-value">${yearLessons.filter(l => l.date >= weekStart).reduce((sum, l) => sum + (l.price || 0), 0)}</div></div>
                                            )}
                                            {isCurrentYear && (
                                                <div className="stat-card"><h4>This Month (Earned)</h4><div className="stat-value">${yearLessons.filter(l => l.date >= monthStart).reduce((sum, l) => sum + (l.price || 0), 0)}</div></div>
                                            )}
                                            {!isCurrentYear && (
                                                <div className="stat-card"><h4>Private Lessons</h4><div className="stat-value">{yearLessons.filter(l => l.lessonType === 'private').length}</div></div>
                                            )}
                                            {!isCurrentYear && (
                                                <div className="stat-card"><h4>Group Lessons</h4><div className="stat-value">{yearLessons.filter(l => l.lessonType === 'group').length}</div></div>
                                            )}
                                        </div>
                                    );
                                })()}

                                <div style={{background: 'white', borderRadius: '12px', padding: '1.5rem', marginBottom: '1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                    <h4 style={{margin: '0 0 1rem 0', color: '#1e40af'}}>Weekly Revenue — {selectedRevenueYear}</h4>
                                    {getRevenueByWeek(selectedRevenueYear).length === 0 ? (
                                        <p style={{color: '#64748b', textAlign: 'center', padding: '2rem'}}>No revenue data for {selectedRevenueYear}</p>
                                    ) : (
                                        <div style={{display: 'flex', alignItems: 'flex-end', gap: '0.5rem', height: '200px', padding: '0 0.5rem', overflowX: 'auto'}}>
                                            {(() => {
                                                const data = getRevenueByWeek(selectedRevenueYear);
                                                const maxRevenue = Math.max(...data.map(d => d.revenue), 1);
                                                return data.map((week, i) => (
                                                    <div key={i} style={{flex: '0 0 auto', minWidth: '50px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem'}}>
                                                        <div style={{fontSize: '0.75rem', fontWeight: 600, color: '#059669'}}>${week.revenue}</div>
                                                        <div style={{
                                                            width: '40px',
                                                            height: `${(week.revenue / maxRevenue) * 150}px`,
                                                            background: 'linear-gradient(180deg, #3b82f6 0%, #1e40af 100%)',
                                                            borderRadius: '6px 6px 0 0',
                                                            minHeight: '4px',
                                                            transition: 'height 0.3s ease'
                                                        }}></div>
                                                        <div style={{fontSize: '0.675rem', color: '#64748b', textAlign: 'center', lineHeight: 1.2}}>
                                                            {week.weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                                        </div>
                                                    </div>
                                                ));
                                            })()}
                                        </div>
                                    )}
                                </div>

                                <div style={{background: 'white', borderRadius: '12px', padding: '1.5rem', marginBottom: '1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                    <h4 style={{margin: '0 0 1rem 0', color: '#1e40af'}}>Monthly Revenue — {selectedRevenueYear}</h4>
                                    {getRevenueByMonth(selectedRevenueYear).length === 0 ? (
                                        <p style={{color: '#64748b', textAlign: 'center', padding: '2rem'}}>No revenue data for {selectedRevenueYear}</p>
                                    ) : (
                                        <div style={{display: 'flex', alignItems: 'flex-end', gap: '1rem', height: '200px', padding: '0 0.5rem'}}>
                                            {(() => {
                                                const data = getRevenueByMonth(selectedRevenueYear);
                                                const maxRevenue = Math.max(...data.map(d => d.revenue), 1);
                                                return data.map((month, i) => (
                                                    <div key={i} style={{flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem'}}>
                                                        <div style={{fontSize: '0.875rem', fontWeight: 600, color: '#059669'}}>${month.revenue}</div>
                                                        <div style={{fontSize: '0.75rem', color: '#64748b'}}>{month.lessons} lessons</div>
                                                        <div style={{
                                                            width: '100%',
                                                            height: `${(month.revenue / maxRevenue) * 120}px`,
                                                            background: 'linear-gradient(180deg, #10b981 0%, #059669 100%)',
                                                            borderRadius: '6px 6px 0 0',
                                                            minHeight: '4px',
                                                            transition: 'height 0.3s ease'
                                                        }}></div>
                                                        <div style={{fontSize: '0.75rem', color: '#475569', fontWeight: 500}}>
                                                            {month.monthStart.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })}
                                                        </div>
                                                    </div>
                                                ));
                                            })()}
                                        </div>
                                    )}
                                </div>
                                
                                <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem'}}>
                                    <div style={{background: 'white', borderRadius: '12px', padding: '1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                        <h4 style={{margin: '0 0 1rem 0', color: '#1e40af'}}>Revenue by Type — {selectedRevenueYear}</h4>
                                        {(() => {
                                            const today = new Date(); today.setHours(0,0,0,0);
                                            const currentYear = new Date().getFullYear();
                                            const yearStart = new Date(selectedRevenueYear, 0, 1);
                                            const yearEnd = selectedRevenueYear === currentYear ? today : new Date(selectedRevenueYear, 11, 31);
                                            const lessons = getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= yearStart && l.date < yearEnd);
                                            const privateRev = lessons.filter(l => l.lessonType === 'private').reduce((sum, l) => sum + (l.price || 0), 0);
                                            const groupRev = lessons.filter(l => l.lessonType === 'group').reduce((sum, l) => sum + (l.price || 0), 0);
                                            const total = privateRev + groupRev || 1;
                                            return (
                                                <>
                                                    <div style={{marginBottom: '1rem'}}>
                                                        <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem'}}>
                                                            <span style={{fontSize: '0.875rem', color: '#475569'}}>Private Lessons</span>
                                                            <span style={{fontSize: '0.875rem', fontWeight: 600, color: '#1e40af'}}>${privateRev}</span>
                                                        </div>
                                                        <div style={{height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden'}}>
                                                            <div style={{height: '100%', width: `${(privateRev / total) * 100}%`, background: '#3b82f6', borderRadius: '4px'}}></div>
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem'}}>
                                                            <span style={{fontSize: '0.875rem', color: '#475569'}}>Group Lessons</span>
                                                            <span style={{fontSize: '0.875rem', fontWeight: 600, color: '#f59e0b'}}>${groupRev}</span>
                                                        </div>
                                                        <div style={{height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden'}}>
                                                            <div style={{height: '100%', width: `${(groupRev / total) * 100}%`, background: '#f59e0b', borderRadius: '4px'}}></div>
                                                        </div>
                                                    </div>
                                                </>
                                            );
                                        })()}
                                    </div>
                                    
                                    <div style={{background: 'white', borderRadius: '12px', padding: '1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                        <h4 style={{margin: '0 0 1rem 0', color: '#1e40af'}}>Lesson Count by Type — {selectedRevenueYear}</h4>
                                        {(() => {
                                            const today = new Date(); today.setHours(0,0,0,0);
                                            const currentYear = new Date().getFullYear();
                                            const yearStart = new Date(selectedRevenueYear, 0, 1);
                                            const yearEnd = selectedRevenueYear === currentYear ? today : new Date(selectedRevenueYear, 11, 31);
                                            const lessons = getAllLessonsForRevenue().filter(l => !l.isCancelled && l.date >= yearStart && l.date < yearEnd);
                                            const privateCount = lessons.filter(l => l.lessonType === 'private').length;
                                            const groupCount = lessons.filter(l => l.lessonType === 'group').length;
                                            const total = privateCount + groupCount || 1;
                                            return (
                                                <>
                                                    <div style={{marginBottom: '1rem'}}>
                                                        <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem'}}>
                                                            <span style={{fontSize: '0.875rem', color: '#475569'}}>Private Lessons</span>
                                                            <span style={{fontSize: '0.875rem', fontWeight: 600, color: '#1e40af'}}>{privateCount}</span>
                                                        </div>
                                                        <div style={{height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden'}}>
                                                            <div style={{height: '100%', width: `${(privateCount / total) * 100}%`, background: '#3b82f6', borderRadius: '4px'}}></div>
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem'}}>
                                                            <span style={{fontSize: '0.875rem', color: '#475569'}}>Group Lessons</span>
                                                            <span style={{fontSize: '0.875rem', fontWeight: 600, color: '#f59e0b'}}>{groupCount}</span>
                                                        </div>
                                                        <div style={{height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden'}}>
                                                            <div style={{height: '100%', width: `${(groupCount / total) * 100}%`, background: '#f59e0b', borderRadius: '4px'}}></div>
                                                        </div>
                                                    </div>
                                                </>
                                            );
                                        })()}
                                    </div>
                                </div>
                                
                                <div style={{background: 'white', borderRadius: '12px', padding: '1.5rem', marginTop: '1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                    <h4 style={{margin: '0 0 0.25rem 0', color: '#1e40af'}}>Year-over-Year Comparison</h4>
                                    <p style={{fontSize: '0.8rem', color: '#94a3b8', marginBottom: '1.25rem'}}>Past years show full year earned. Current year shows two bars: earned to date and projected full year (earned + all booked lessons).</p>
                                    {(() => {
                                        const today = new Date(); today.setHours(0, 0, 0, 0);
                                        const currentYear = today.getFullYear();
                                        const allLessons = getAllLessonsForRevenue().filter(l => !l.isCancelled);

                                        // Build per-year earned totals (completed only)
                                        const yearlyEarned = {};
                                        allLessons.forEach(l => {
                                            const yr = l.date.getFullYear();
                                            const cutoff = yr === currentYear ? today : new Date(yr, 11, 31);
                                            if (l.date >= new Date(yr, 0, 1) && l.date < cutoff) {
                                                if (!yearlyEarned[yr]) yearlyEarned[yr] = { revenue: 0, lessons: 0 };
                                                yearlyEarned[yr].revenue += (l.price || 0);
                                                yearlyEarned[yr].lessons += 1;
                                            }
                                        });

                                        // Always ensure currentYear is present even if no lessons are completed yet
                                        if (!yearlyEarned[currentYear]) yearlyEarned[currentYear] = { revenue: 0, lessons: 0 };

                                        // Projected = earned YTD + all future booked lessons this year
                                        const futureThisYear = allLessons.filter(l => l.date >= today && l.date.getFullYear() === currentYear);
                                        const projectedRevenue = yearlyEarned[currentYear].revenue + futureThisYear.reduce((sum, l) => sum + (l.price || 0), 0);
                                        const projectedLessons = yearlyEarned[currentYear].lessons + futureThisYear.length;

                                        const years = Object.keys(yearlyEarned).map(Number).sort();
                                        if (years.length === 0 && projectedRevenue === 0) {
                                            return <p style={{color: '#64748b', textAlign: 'center', padding: '2rem'}}>No yearly data yet</p>;
                                        }

                                        const maxRevenue = Math.max(...years.map(yr => yearlyEarned[yr].revenue), projectedRevenue, 1);
                                        const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];

                                        return (
                                            <>
                                                <div style={{display: 'flex', alignItems: 'flex-end', gap: '2rem', height: '240px', padding: '0 1rem', justifyContent: 'center', flexWrap: 'wrap'}}>
                                                    {years.map((year, i) => {
                                                        const isCurrent = year === currentYear;
                                                        const color = colors[i % colors.length];
                                                        const earned = yearlyEarned[year];
                                                        return (
                                                            <div key={year} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.4rem'}}>
                                                                {/* Bar(s) */}
                                                                <div style={{display: 'flex', alignItems: 'flex-end', gap: isCurrent ? '6px' : '0'}}>
                                                                    {/* Earned bar (all years) */}
                                                                    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.3rem'}}>
                                                                        <div style={{fontSize: '0.75rem', fontWeight: 700, color: '#059669'}}>${earned.revenue}</div>
                                                                        <div style={{
                                                                            width: isCurrent ? '36px' : '56px',
                                                                            height: `${(earned.revenue / maxRevenue) * 150}px`,
                                                                            background: `linear-gradient(180deg, ${color} 0%, ${color}cc 100%)`,
                                                                            borderRadius: '6px 6px 0 0',
                                                                            minHeight: '4px',
                                                                            transition: 'height 0.3s ease'
                                                                        }}></div>
                                                                        {isCurrent && <div style={{fontSize: '0.6rem', color: '#475569', fontWeight: 600}}>Earned</div>}
                                                                    </div>
                                                                    {/* Projected bar (current year only) */}
                                                                    {isCurrent && (
                                                                        <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.3rem'}}>
                                                                            <div style={{fontSize: '0.75rem', fontWeight: 700, color: '#94a3b8'}}>${projectedRevenue}</div>
                                                                            <div style={{
                                                                                width: '36px',
                                                                                height: `${(projectedRevenue / maxRevenue) * 150}px`,
                                                                                background: `linear-gradient(180deg, ${color}55 0%, ${color}33 100%)`,
                                                                                border: `2px dashed ${color}99`,
                                                                                borderRadius: '6px 6px 0 0',
                                                                                minHeight: '4px',
                                                                                transition: 'height 0.3s ease',
                                                                                boxSizing: 'border-box'
                                                                            }}></div>
                                                                            <div style={{fontSize: '0.6rem', color: '#94a3b8', fontWeight: 600}}>Projected</div>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                {/* Year label */}
                                                                <div style={{fontSize: '0.9rem', fontWeight: 700, color: isCurrent ? color : '#1e293b', marginTop: '0.1rem'}}>{year}</div>
                                                                <div style={{fontSize: '0.7rem', color: '#94a3b8'}}>{isCurrent ? `${earned.lessons} earned / ${projectedLessons} proj.` : `${earned.lessons} lessons`}</div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>

                                                {/* Legend */}
                                                <div style={{display: 'flex', gap: '1.5rem', justifyContent: 'center', marginTop: '1rem', flexWrap: 'wrap'}}>
                                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: '#475569'}}>
                                                        <div style={{width: '16px', height: '10px', background: '#3b82f6', borderRadius: '3px'}}></div>
                                                        Earned (completed lessons)
                                                    </div>
                                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: '#94a3b8'}}>
                                                        <div style={{width: '16px', height: '10px', background: '#3b82f655', border: '2px dashed #3b82f699', borderRadius: '3px', boxSizing: 'border-box'}}></div>
                                                        Projected (earned + upcoming)
                                                    </div>
                                                </div>

                                                {/* YTD comparison note */}
                                                {years.includes(currentYear - 1) && (
                                                    <div style={{marginTop: '1.25rem', padding: '1rem', background: '#f0fdf4', borderRadius: '8px', textAlign: 'center'}}>
                                                        {(() => {
                                                            const lastYear = currentYear - 1;
                                                            const sameLastYear = new Date(lastYear, today.getMonth(), today.getDate());
                                                            const lastYearYTD = allLessons.filter(l => l.date.getFullYear() === lastYear && l.date >= new Date(lastYear, 0, 1) && l.date < sameLastYear).reduce((sum, l) => sum + (l.price || 0), 0);
                                                            const currentEarned = yearlyEarned[currentYear]?.revenue || 0;
                                                            const diff = currentEarned - lastYearYTD;
                                                            const pctChange = lastYearYTD === 0 ? null : Math.round((diff / lastYearYTD) * 100);
                                                            const isUp = diff >= 0;
                                                            return pctChange !== null ? (
                                                                <span style={{fontSize: '0.875rem'}}>
                                                                    <strong style={{color: isUp ? '#059669' : '#dc2626'}}>{isUp ? '↑' : '↓'} {isUp ? '+' : ''}{pctChange}%</strong>
                                                                    <span style={{color: '#64748b'}}> vs same period last year (${Math.abs(diff)} {isUp ? 'more' : 'less'} earned through {today.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })})</span>
                                                                </span>
                                                            ) : <span style={{color: '#64748b', fontSize: '0.875rem'}}>No lessons recorded for last year's comparison period</span>;
                                                        })()}
                                                    </div>
                                                )}
                                            </>
                                        );
                                    })()}
                                </div>
                            </>
                        )}
                        
                        {adminTab === 'students' && (() => {
                            const allStudents = getAllStudents();
                            const selectedStudent = selectedStudentKey ? allStudents.find(s => s.name && s.name.toLowerCase().trim() === selectedStudentKey) : null;
                            const found = allStudents.filter(s => [s.name, ...s.parents.flatMap(p => [p.name, p.parent2Name || ''])].join(' ').toLowerCase().includes(studentSearch.toLowerCase()));
                            const familyNow = selectedStudent ? allStudents.filter(s => s.family === selectedStudent.family && s !== selectedStudent) : [];
                            const notFamily = selectedStudent ? allStudents.filter(s => s.family !== selectedStudent.family) : [];
                            const sameLastName = notFamily.filter(s => getFamilyLastName(s).toLowerCase() === getFamilyLastName(selectedStudent).toLowerCase());
                            return (
                            <>
                                <div style={{display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem'}}>
                                    <button
                                        onClick={() => setShowAddStudentModal(true)}
                                        style={{padding: '0.5rem 1rem', background: '#059669', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.875rem'}}
                                    >+ Add Student</button>
                                </div>
                                <div className="admin-stats">
                                    <div className="stat-card"><h4>Total Students</h4><div className="stat-value">{allStudents.length}</div></div>
                                    <div className="stat-card"><h4>Active Students</h4><div className="stat-value">{allStudents.filter(s => s.upcomingLessons > 0).length}</div></div>
                                    <div className="stat-card"><h4>Total Lessons Taught</h4><div className="stat-value">{allStudents.reduce((sum, s) => sum + s.completedLessons, 0)}</div></div>
                                    <div className="stat-card"><h4>Returning Students</h4><div className="stat-value">{allStudents.filter(s => s.years.length > 1).length}</div></div>
                                </div>
                                
                                <div style={{display: 'flex', gap: '1.5rem', flexWrap: 'wrap'}}>
                                    {/* Student List */}
                                    <div style={{flex: '1 1 350px', minWidth: '300px'}}>
                                        <div style={{background: 'white', borderRadius: '12px', padding: '1rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                            <div style={{marginBottom: '1rem'}}>
                                                <input 
                                                    type="text" 
                                                    placeholder="Search by swimmer or parent..."
                                                    value={studentSearch}
                                                    onChange={(e) => setStudentSearch(e.target.value)}
                                                    style={{width: '100%', padding: '0.75rem 1rem', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '0.875rem', fontFamily: 'inherit'}}
                                                />
                                            </div>
                                            <div style={{maxHeight: '500px', overflowY: 'auto'}}>
                                                {found.map((student, i) => {
                                                        const inFamily = allStudents.filter(s => s.family === student.family).length > 1;
                                                        const startsFamily = inFamily && (i === 0 || found[i - 1].family !== student.family);
                                                        const studentKey = student.name.toLowerCase().trim();
                                                        const isSelected = selectedStudentKey === studentKey;
                                                        const hasNotes = studentNotes[studentKey];
                                                        return (
                                                            <React.Fragment key={student.family + student.name}>
                                                            {startsFamily && <div className="family-heading">{student.familyName} family</div>}
                                                            <div
                                                                className={inFamily ? 'family-member' : undefined}
                                                                onClick={() => setSelectedStudentKey(studentKey)}
                                                                style={{
                                                                    padding: '0.75rem 1rem',
                                                                    borderRadius: '8px',
                                                                    marginBottom: '0.5rem',
                                                                    cursor: 'pointer',
                                                                    background: isSelected ? '#dbeafe' : '#f8fafc',
                                                                    border: isSelected ? '2px solid #3b82f6' : '1px solid #e2e8f0',
                                                                    transition: 'all 0.2s ease'
                                                                }}
                                                            >
                                                                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                                                                    <div>
                                                                        <div style={{fontWeight: 600, color: '#1e293b'}}>
                                                                            {student.name}
                                                                            {hasNotes && <span style={{marginLeft: '0.5rem', color: '#f59e0b'}}>📝</span>}
                                                                        </div>
                                                                        {student.parents.length > 0 && <div style={{fontSize: '0.8rem', color: '#475569'}}>{student.parents.some(p => p.parent2Name) ? 'Parents/caregivers' : 'Parent'}: {student.parents.flatMap(p => [p.name, p.parent2Name]).filter(Boolean).join(', ')}</div>}
                                                                        <div style={{fontSize: '0.75rem', color: '#64748b'}}>
                                                                            {student.totalLessons} lesson{student.totalLessons !== 1 ? 's' : ''} 
                                                                            {student.upcomingLessons > 0 && <span style={{color: '#059669'}}> • {student.upcomingLessons} upcoming</span>}
                                                                        </div>
                                                                    </div>
                                                                    <div style={{textAlign: 'right'}}>
                                                                        {student.birthdays.length > 0 && (
                                                                            <div style={{fontSize: '0.75rem', color: '#64748b'}}>Age: {student.birthdays.map(b => calculateAge(b)).join(', ')}</div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            </React.Fragment>
                                                        );
                                                    })}
                                                {found.length === 0 && (
                                                    <div style={{textAlign: 'center', padding: '2rem', color: '#64748b'}}>
                                                        {studentSearch ? 'No students found' : 'No students yet'}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    
                                    {/* Student Detail */}
                                    <div style={{flex: '2 1 500px', minWidth: '300px'}}>
                                        {selectedStudent ? (
                                            <div style={{background: 'white', borderRadius: '12px', padding: '1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem'}}>
                                                    {editingStudentProfile ? (
                                                        <div style={{display: 'flex', flexDirection: 'column', gap: '0.5rem', flex: 1, marginRight: '1rem'}}>
                                                            <NameInputs id="edit-student" compact value={editProfileData.name} onChange={(name) => setEditProfileData({...editProfileData, name})} />
                                                            {selectedStudent.parents.length > 1 && (
                                                                <div className="form-group" style={{margin: 0}}>
                                                                    <label htmlFor="edit-student-family" style={{fontSize: '0.75rem'}}>More than one parent has a swimmer with this name. Change it for:</label>
                                                                    <select id="edit-student-family" className="form-select" value={editProfileData.onlyParent} onChange={(e) => { const p = selectedStudent.parents.find(p => p.name === e.target.value), b = (p ? p.birthday : selectedStudent.birthdays[0]) || ''; setEditProfileData({...editProfileData, onlyParent: e.target.value, birthday: b, shownBirthday: b}); }}>
                                                                        <option value="">All of them</option>
                                                                        {selectedStudent.parents.map(p => <option key={p.name} value={p.name}>{p.name}'s swimmer only</option>)}
                                                                    </select>
                                                                </div>
                                                            )}
                                                            <input
                                                                type="date"
                                                                aria-label="Birthday"
                                                                value={editProfileData.birthday}
                                                                onChange={(e) => setEditProfileData({...editProfileData, birthday: e.target.value})}
                                                                className="form-input"
                                                                style={{margin: 0, padding: '0.5rem'}}
                                                            />
                                                            <div style={{display: 'flex', gap: '0.5rem'}}>
                                                                <button
                                                                    onClick={() => updateStudentProfile(selectedStudent.name, editProfileData.name, editProfileData.birthday === editProfileData.shownBirthday ? null : editProfileData.birthday, editProfileData.onlyParent)}
                                                                    disabled={!editProfileData.name.trim()}
                                                                    style={{padding: '0.375rem 0.75rem', background: '#059669', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                                >Save</button>
                                                                <button
                                                                    onClick={() => setEditingStudentProfile(false)}
                                                                    style={{padding: '0.375rem 0.75rem', background: '#64748b', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                                >Cancel</button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div>
                                                            <h3 style={{margin: 0, color: '#1e40af'}}>{selectedStudent.name}</h3>
                                                            {selectedStudent.birthdays.length > 0 && (
                                                                <p style={{margin: '0.25rem 0 0 0', color: '#64748b', fontSize: '0.875rem'}}>Age: {selectedStudent.birthdays.map(b => calculateAge(b)).join(', ')}</p>
                                                            )}
                                                        </div>
                                                    )}
                                                    <div style={{display: 'flex', gap: '0.5rem', alignItems: 'center'}}>
                                                        {!editingStudentProfile && <>
                                                        <button
                                                            onClick={() => {
                                                                const today = new Date();
                                                                const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                                                                setNewLessonData({ date: dateStr, time: '4:00 PM', lessonType: 'private', poolId: '', emailConfirmation: true });
                                                                setShowAddLessonModal(true);
                                                            }}
                                                            style={{padding: '0.4rem 0.8rem', background: '#059669', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600}}
                                                        >+ Add Lesson</button>
                                                        <button
                                                            onClick={() => {
                                                                const parent = selectedStudent.parents.find(p => p.email) || null;
                                                                if (!parent) { alert(`No email on file for ${selectedStudent.name}. Add contact info first.`); return; }
                                                                sendLinkEmail(selectedStudent.name);
                                                            }}
                                                            style={{padding: '0.4rem 0.8rem', background: '#0ea5e9', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600}}
                                                        >Email Private Link</button>
                                                        <button
                                                            onClick={() => { setEditingStudentProfile(true); setEditProfileData({ name: selectedStudent.name, birthday: selectedStudent.birthdays[0] || '', shownBirthday: selectedStudent.birthdays[0] || '', onlyParent: '' }); }}
                                                            style={{padding: '0.4rem 0.8rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600}}
                                                        >Edit</button>
                                                        <button
                                                            onClick={() => { if (confirm(`Remove ${selectedStudent.name}? This permanently deletes their profile and ALL of their booked lessons (past and upcoming). This cannot be undone.`)) deleteStudent(selectedStudent.name); }}
                                                            style={{padding: '0.4rem 0.8rem', background: '#dc2626', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600}}
                                                        >Delete</button>
                                                        </>}
                                                        <button
                                                            onClick={() => { setSelectedStudentKey(null); setEditingStudentProfile(false); }}
                                                            style={{background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: '#64748b'}}
                                                        >×</button>
                                                    </div>
                                                </div>
                                                
                                                {/* Stats */}
                                                <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: '1rem', marginBottom: '1.5rem'}}>
                                                    <div style={{background: '#f0fdf4', padding: '1rem', borderRadius: '8px', textAlign: 'center'}}>
                                                        <div style={{fontSize: '1.5rem', fontWeight: 700, color: '#059669'}}>{selectedStudent.completedLessons}</div>
                                                        <div style={{fontSize: '0.75rem', color: '#64748b'}}>Completed</div>
                                                    </div>
                                                    <div style={{background: '#dbeafe', padding: '1rem', borderRadius: '8px', textAlign: 'center'}}>
                                                        <div style={{fontSize: '1.5rem', fontWeight: 700, color: '#1e40af'}}>{selectedStudent.upcomingLessons}</div>
                                                        <div style={{fontSize: '0.75rem', color: '#64748b'}}>Upcoming</div>
                                                    </div>
                                                    <div style={{background: '#fef3c7', padding: '1rem', borderRadius: '8px', textAlign: 'center'}}>
                                                        <div style={{fontSize: '1.5rem', fontWeight: 700, color: '#92400e'}}>${selectedStudent.totalSpent}</div>
                                                        <div style={{fontSize: '0.75rem', color: '#64748b'}}>Total Profit</div>
                                                    </div>
                                                </div>
                                                
                                                {/* Family */}
                                                {familyMarks && pageLinks && (
                                                    <div className="family-panel">
                                                        <h4>Family</h4>
                                                        {familyNow.length > 0 ? (
                                                            <div className="family-row">
                                                                <span>With {familyNow.map((s, i) => <React.Fragment key={s.name}>{i > 0 && ', '}<button className="link-btn" onClick={() => { setSelectedStudentKey(studentKeyOf(s)); setEditingStudentProfile(false); }}>{s.name}</button></React.Fragment>)}</span>
                                                                <button className="family-btn" onClick={() => leaveFamily(allStudents, selectedStudent)}>{selectedStudent.name} is not in this family</button>
                                                            </div>
                                                        ) : <div className="family-row"><span>No other swimmers in this family.</span></div>}
                                                        {(() => {
                                                            const everyone = [selectedStudent, ...familyNow], { whole, mixed, outsiders } = pagesFor(everyone);
                                                            const connected = whole.length > 1 && isConnected(whole), mixedConnected = mixed.some(p => pageLinks[p.id]);
                                                            return <>
                                                                {whole.length > 1 && (
                                                                    <div className="family-row">
                                                                        <span>{connected ? 'Private page: everyone sees all of this family\'s lessons.' : `Private page: this family's lessons are split between ${whole.length} private links.`}</span>
                                                                        <button className="family-btn" onClick={() => connected ? disconnect(everyone) : connect(everyone)}>{connected ? 'Stop showing them together' : 'Show them together'}</button>
                                                                    </div>
                                                                )}
                                                                {mixed.length > 0 && <div className="family-row"><span>Private page: {outsiders.join(', ')} {outsiders.length === 1 ? 'is' : 'are'} on the same private link as this family but not marked as family. {mixedConnected ? 'That link is still connected, so their lessons show on the others too.' : "That link still shows both, and isn't connected to any others."}</span>{mixedConnected && <button className="family-btn" onClick={() => disconnect(everyone)}>Stop showing them together</button>}</div>}
                                                            </>;
                                                        })()}
                                                        {sameLastName.map(s => (
                                                            <div className="family-row" key={s.name}>
                                                                <span><button className="link-btn" onClick={() => { setSelectedStudentKey(studentKeyOf(s)); setEditingStudentProfile(false); }}>{s.name}</button> has the same last name but isn't marked as family</span>
                                                                <button className="family-btn" onClick={() => joinFamilies(allStudents, selectedStudent, s)}>They are family</button>
                                                            </div>
                                                        ))}
                                                        {notFamily.length > sameLastName.length && (
                                                            <select className="form-select" aria-label="Add a family member with a different last name" value="" onChange={(e) => joinFamilies(allStudents, selectedStudent, allStudents.find(s => studentKeyOf(s) === e.target.value))}>
                                                                <option value="">Add a family member with a different last name…</option>
                                                                {notFamily.filter(s => !sameLastName.includes(s)).map(s => <option key={s.name} value={studentKeyOf(s)}>{s.name}{s.parents[0] ? ` (parent: ${s.parents[0].name})` : ''}</option>)}
                                                            </select>
                                                        )}
                                                    </div>
                                                )}

                                                {/* Parent/Contact Info */}
                                                {(
                                                    <div style={{marginBottom: '1.5rem'}}>
                                                        <h4 style={{margin: '0 0 0.75rem 0', fontSize: '0.875rem', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em'}}>Contact Info</h4>
                                                        {(selectedStudent.parents.length > 0 ? selectedStudent.parents : [{ name: '', email: '', phone: '' }]).map((parent, i) => (
                                                            <div key={i} style={{background: '#f8fafc', padding: '0.75rem 1rem', borderRadius: '8px', marginBottom: '0.5rem'}}>
                                                                {editingStudentContact === `${selectedStudent.name}-${i}` ? (
                                                                    <div style={{display: 'flex', flexDirection: 'column', gap: '0.5rem'}}>
                                                                        <NameInputs id="edit-parent" label="Parent " compact value={editContactData.parentName} onChange={(parentName) => setEditContactData({...editContactData, parentName})} />
                                                                        <input 
                                                                            type="email" 
                                                                            aria-label="Email"
                                                                            value={editContactData.email}
                                                                            onChange={(e) => setEditContactData({...editContactData, email: e.target.value})}
                                                                            placeholder="Email"
                                                                            className="form-input"
                                                                            style={{margin: 0, padding: '0.5rem'}}
                                                                        />
                                                                        <input 
                                                                            type="tel" 
                                                                            aria-label="Phone"
                                                                            value={editContactData.phone}
                                                                            onChange={(e) => setEditContactData({...editContactData, phone: e.target.value})}
                                                                            placeholder="Phone"
                                                                            className="form-input"
                                                                            style={{margin: 0, padding: '0.5rem'}}
                                                                        />
                                                                        <div style={{fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginTop: '0.5rem'}}>Other parent or caregiver (optional)</div>
                                                                        <NameInputs id="edit-parent2" compact value={editContactData.parent2Name} onChange={(parent2Name) => setEditContactData({...editContactData, parent2Name})} />
                                                                        <input type="email" aria-label="Other adult's email" placeholder="Email" maxLength="200" value={editContactData.parent2Email} onChange={(e) => setEditContactData({...editContactData, parent2Email: e.target.value})} className="form-input" style={{margin: 0, padding: '0.5rem'}} />
                                                                        <input type="tel" aria-label="Other adult's phone" placeholder="Phone" maxLength="40" value={editContactData.parent2Phone} onChange={(e) => setEditContactData({...editContactData, parent2Phone: e.target.value})} className="form-input" style={{margin: 0, padding: '0.5rem'}} />
                                                                        <div style={{display: 'flex', gap: '0.5rem', marginTop: '0.25rem'}}>
                                                                            <button 
                                                                                onClick={() => updateStudentContact(selectedStudent.name, parent, editContactData)}
                                                                                style={{padding: '0.375rem 0.75rem', background: '#059669', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                                            >Save</button>
                                                                            <button 
                                                                                onClick={() => { setEditingStudentContact(null); setEditContactData({ parentName: '', email: '', phone: '' }); }}
                                                                                style={{padding: '0.375rem 0.75rem', background: '#64748b', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                                            >Cancel</button>
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start'}}>
                                                                        <div>
                                                                            <div style={{fontWeight: 500}}>{parent.name || 'No parent details yet'}</div>
                                                                            {parent.email && <div style={{fontSize: '0.875rem', color: '#3b82f6'}}>{parent.email}</div>}
                                                                            {parent.phone && <div style={{fontSize: '0.875rem', color: '#64748b'}}>{parent.phone}</div>}
                                                                            {secondAdultText(parent) && <div style={{marginTop: '0.5rem', fontSize: '0.875rem', color: '#64748b'}}>
                                                                                <div style={{fontSize: '0.75rem'}}>Other parent or caregiver</div>
                                                                                <div style={{fontWeight: 500, fontSize: '1rem', color: '#1e293b'}}>{parent.parent2Name}</div>
                                                                                {parent.parent2Email && <div style={{color: '#3b82f6'}}>{parent.parent2Email}</div>}
                                                                                {parent.parent2Phone && <div>{parent.parent2Phone}</div>}
                                                                            </div>}
                                                                        </div>
                                                                        <button 
                                                                            onClick={() => {
                                                                                setEditingStudentContact(`${selectedStudent.name}-${i}`);
                                                                                setEditContactData({
                                                                                    parentName: parent.name || '',
                                                                                    email: parent.email || '',
                                                                                    phone: parent.phone || '',
                                                                                    parent2Name: parent.parent2Name || '',
                                                                                    parent2Email: parent.parent2Email || '',
                                                                                    parent2Phone: parent.parent2Phone || ''
                                                                                });
                                                                            }}
                                                                            style={{padding: '0.25rem 0.5rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', fontSize: '0.7rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                                        >{parent.name ? 'Edit' : 'Add'}</button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                                
                                                {/* What the family wrote when booking */}
                                                {notesFromFamily(selectedStudent).length > 0 && (
                                                    <div className="family-notes">
                                                        <h4>From the Family</h4>
                                                        {notesFromFamily(selectedStudent).map(({ text, written }) => (
                                                            <div className="family-note" key={text}>
                                                                <p>{text}</p>
                                                                {written > 0 && <small>Written when booking on {new Date(written).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</small>}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}

                                                {/* Notes */}
                                                <div style={{marginBottom: '1.5rem'}}>
                                                    <h4 style={{margin: '0 0 0.75rem 0', fontSize: '0.875rem', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em'}}>Notes & Progress</h4>
                                                    <textarea
                                                        value={editingNote}
                                                        onChange={(e) => setEditingNote(e.target.value)}
                                                        placeholder="Add notes about this student's progress, skill level, goals, etc..."
                                                        style={{width: '100%', minHeight: '80px', padding: '0.75rem', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '0.875rem', fontFamily: 'inherit', resize: 'vertical'}}
                                                    />
                                                    <button 
                                                        onClick={() => updateStudentNote(selectedStudent.name.toLowerCase().trim(), editingNote)}
                                                        style={{marginTop: '0.5rem', padding: '0.5rem 1rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.875rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                    >Save Notes</button>
                                                </div>
                                                
                                                {/* Lesson History */}
                                                <div>
                                                    <h4 style={{margin: '0 0 0.75rem 0', fontSize: '0.875rem', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em'}}>Lesson History</h4>
                                                    <div style={{maxHeight: '250px', overflowY: 'auto'}}>
                                                        {selectedStudent.lessons.slice().sort((a, b) => a.date - b.date).map((lesson, i) => {
                                                            const isPast = lesson.date < new Date();
                                                            return (
                                                                <div key={i} style={{
                                                                    display: 'flex',
                                                                    justifyContent: 'space-between',
                                                                    alignItems: 'center',
                                                                    padding: '0.5rem 0.75rem',
                                                                    borderRadius: '6px',
                                                                    marginBottom: '0.25rem',
                                                                    background: lesson.isCancelled ? '#fee2e2' : isPast ? '#f8fafc' : '#f0fdf4',
                                                                    opacity: lesson.isCancelled ? 0.6 : 1
                                                                }}>
                                                                    <div>
                                                                        <span style={{fontWeight: 500, fontSize: '0.875rem'}}>
                                                                            {lesson.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                                                                        </span>
                                                                        <span style={{color: '#64748b', fontSize: '0.875rem'}}> at {lesson.time}</span>
                                                                    </div>
                                                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem'}}>
                                                                        <span style={{
                                                                            fontSize: '0.75rem',
                                                                            padding: '0.25rem 0.5rem',
                                                                            borderRadius: '4px',
                                                                            background: lesson.type === 'group' ? '#fef3c7' : '#dbeafe',
                                                                            color: lesson.type === 'group' ? '#92400e' : '#1e40af'
                                                                        }}>{lesson.type === 'group' ? 'Group' : 'Private'}</span>
                                                                        {lesson.isCancelled && <span style={{fontSize: '0.75rem', color: '#dc2626'}}>Cancelled</span>}
                                                                        {!lesson.isCancelled && !isPast && <span style={{fontSize: '0.75rem', color: '#059669'}}>Upcoming</span>}
                                                                        {!lesson.isCancelled && (
                                                                            <button 
                                                                                onClick={() => {
                                                                                    // Find the full lesson data from bookedLessons
                                                                                    const lessonsOnDay = bookedLessons[lesson.dateKey] || [];
                                                                                    const fullLesson = lessonsOnDay.find(l => l.id === lesson.id);
                                                                                    if (fullLesson) {
                                                                                        startEditingLesson({
                                                                                            ...fullLesson,
                                                                                            date: lesson.date,
                                                                                            dateKey: lesson.dateKey
                                                                                        });
                                                                                    }
                                                                                }}
                                                                                style={{padding: '0.2rem 0.5rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', fontSize: '0.65rem', cursor: 'pointer', fontFamily: 'inherit'}}
                                                                            >Edit</button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                                
                                                {/* Timeline */}
                                                {selectedStudent.firstLesson && (
                                                    <div style={{marginTop: '1rem', padding: '0.75rem', background: '#f8fafc', borderRadius: '8px', fontSize: '0.75rem', color: '#64748b'}}>
                                                        <strong>First lesson:</strong> {selectedStudent.firstLesson.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                                                        {selectedStudent.lastLesson && selectedStudent.lastLesson > selectedStudent.firstLesson && (
                                                            <> • <strong>Most recent/upcoming:</strong> {selectedStudent.lastLesson.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        ) : (
                                            <div style={{background: 'white', borderRadius: '12px', padding: '3rem', textAlign: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.08)'}}>
                                                <div style={{fontSize: '3rem', marginBottom: '1rem'}}>👈</div>
                                                <h3 style={{margin: '0 0 0.5rem 0', color: '#1e293b'}}>Select a Student</h3>
                                                <p style={{margin: 0, color: '#64748b'}}>Click on a student from the list to view their details, lesson history, and add notes.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </>
                            );
                        })()}

                        {adminTab === 'scheduling' && <AdminSchedulingPanel {...{blockedDates, setBlockedDates, blockedWeekdays, dateWindowStart, dateWindowEnd, handleStartDateChange, handleEndDateChange, setDateWindowStart, setDateWindowEnd, toggleBlockedDate, toggleBlockedWeekday, isDateBlocked, bookedLessons, cancelledLessons, firstAvailableDate: firstAvailable, saveSettings, weekdayTimeSettings, setWeekdayTimeSettings, dateTimeSettings, setDateTimeSettings, pools, setPools, poolSettings, setPoolSettings, savePools, savePoolSettings}} />}
                    </div>
                    {(hasChanges || finishing || ChangeEmails.coach.isWaiting()) && (
                        <div className="admin-changes">
                            <DoneBar message={hasChanges ? 'Your lesson changes are not saved yet.' : 'Some emails have not been sent yet.'} busy={finishing} onDone={finishChanges}
                                onUndo={hasChanges && (() => { if (confirm('Undo every lesson change since you last clicked Done?')) forgetChanges(); })} />
                        </div>
                    )}
                    {showCancelModal && cancelTarget && (
                        <div className="modal-overlay">
                            <div className="modal">
                                <h4 className="danger">Confirm Cancellation</h4>
                                {cancelTarget.type === 'single' ? <p>Are you sure you want to cancel this lesson?</p> : cancelTarget.type === 'date' ? <p>This day has <strong>{cancelTarget.lessons.length} lesson(s)</strong> booked. Blocking this day will cancel all of them.</p> : <p>There are <strong>{cancelTarget.lessons.length} lesson(s)</strong> booked on {DAYS[cancelTarget.dayIndex]}s. Blocking all {DAYS[cancelTarget.dayIndex]}s will cancel all of them.</p>}
                                {cancelTarget.type !== 'single' && <div className="conflict-list">{(cancelTarget.type === 'date' ? cancelTarget.lessons : cancelTarget.lessons.slice(0, 5)).map((item, i) => { const lesson = cancelTarget.type === 'date' ? item : item.lesson; const dk = cancelTarget.type === 'date' ? cancelTarget.dateKey : item.dateKey; const [y, m, d] = dk.split('-').map(Number); return <div key={i} className="conflict-date">{new Date(y, m, d).toLocaleDateString()} - {lesson.time} - {lesson.swimmer1Name || 'Unknown'}</div>; })}{cancelTarget.type === 'weekday' && cancelTarget.lessons.length > 5 && <div className="conflict-date">...and {cancelTarget.lessons.length - 5} more</div>}</div>}
                                {(() => { const n = familiesToEmail(lessonsBeingCancelled(cancelTarget)); return n > 0 && (
                                    <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', marginTop: '1rem', cursor: 'pointer'}}>
                                        <input type="checkbox" checked={emailCancellation} onChange={(e) => setEmailCancellation(e.target.checked)} />
                                        {n === 1 ? 'Email the family that this is cancelled' : `Email the ${n} families that this is cancelled`}
                                    </label>
                                ); })()}
                                <div className="btn-row"><button onClick={confirmCancellation} className="btn btn-danger">Yes, Cancel {cancelTarget.type === 'single' ? 'Lesson' : `${cancelTarget.lessons.length} Lesson(s)`}</button><button onClick={() => { setShowCancelModal(false); setCancelTarget(null); }} className="btn btn-secondary">Go Back</button></div>
                            </div>
                        </div>
                    )}
                    {editingLesson && (
                        <div className="modal-overlay">
                            <div className="modal" style={{maxWidth: '500px'}}>
                                <h4 style={{color: '#1e40af'}}>Edit Lesson</h4>
                                <p style={{color: '#64748b', marginBottom: '1rem', fontSize: '0.875rem'}}>
                                    Original: {editingLesson.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at {editingLesson.time}
                                </p>
                                
                                {(() => {
                                    const getAvailableTimesForEdit = (dateKey, poolId) => {
                                        const lessons = bookedLessons[dateKey] || [];
                                        const taken = lessons
                                            .filter(l => {
                                                // exclude the lesson being edited from its original slot
                                                if (dateKey === editingLesson.dateKey && l.time === editingLesson.time) return false;
                                                return true;
                                            })
                                            .map(l => l.time);
                                        return ALL_LESSON_TIMES.filter(t => !taken.includes(t));
                                    };
                                    const editAvailableTimes = getAvailableTimesForEdit(editLessonData.newDateKey, editLessonData.poolId);
                                    const handleEditDateChange = (e) => {
                                        const [yr, mo, dy] = e.target.value.split('-').map(Number);
                                        const newDateKey = `${yr}-${mo - 1}-${dy}`;
                                        const available = getAvailableTimesForEdit(newDateKey, editLessonData.poolId);
                                        const timeStillValid = available.includes(editLessonData.time);
                                        setEditLessonData({...editLessonData, newDateKey, time: timeStillValid ? editLessonData.time : (available[0] || editLessonData.time)});
                                    };
                                    const handleEditPoolChange = (e) => {
                                        const newPoolId = e.target.value;
                                        const available = getAvailableTimesForEdit(editLessonData.newDateKey, newPoolId);
                                        const timeStillValid = available.includes(editLessonData.time);
                                        setEditLessonData({...editLessonData, poolId: newPoolId, time: timeStillValid ? editLessonData.time : (available[0] || editLessonData.time)});
                                    };
                                    return (
                                <div style={{display: 'grid', gap: '0.75rem'}}>
                                    <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem'}}>
                                        <div className="form-group" style={{margin: 0}}>
                                            <label style={{fontSize: '0.75rem', fontWeight: 600}}>Date</label>
                                            <input
                                                type="date"
                                                value={(() => {
                                                    const [y, m, d] = editLessonData.newDateKey?.split('-').map(Number) || [];
                                                    if (!y) return '';
                                                    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                                                })()}
                                                onChange={handleEditDateChange}
                                                className="form-input"
                                                style={{margin: 0}}
                                            />
                                        </div>
                                        <div className="form-group" style={{margin: 0}}>
                                            <label style={{fontSize: '0.75rem', fontWeight: 600}}>Time</label>
                                            {editAvailableTimes.length > 0 ? (
                                                <select
                                                    value={editLessonData.time}
                                                    onChange={(e) => setEditLessonData({...editLessonData, time: e.target.value})}
                                                    className="form-select"
                                                    style={{margin: 0}}
                                                >
                                                    {editAvailableTimes.map(t => <option key={t} value={t}>{t}</option>)}
                                                </select>
                                            ) : (
                                                <div style={{color: '#dc2626', fontSize: '0.75rem', padding: '0.5rem 0', fontWeight: 500}}>All slots taken for this date.</div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="form-group" style={{margin: 0}}>
                                        <label style={{fontSize: '0.75rem', fontWeight: 600}}>Lesson Type</label>
                                        <select
                                            value={editLessonData.lessonType}
                                            onChange={(e) => setEditLessonData({...editLessonData, lessonType: e.target.value})}
                                            className="form-select"
                                            style={{margin: 0}}
                                        >
                                            <option value="private">Private ($40)</option>
                                            <option value="group">Group ($70)</option>
                                        </select>
                                    </div>

                                    {pools.length > 0 && (
                                        <div className="form-group" style={{margin: 0}}>
                                            <label style={{fontSize: '0.75rem', fontWeight: 600}}>Pool</label>
                                            <select
                                                value={editLessonData.poolId || ''}
                                                onChange={handleEditPoolChange}
                                                className="form-select"
                                                style={{margin: 0}}
                                            >
                                                <option value="">— No pool assigned —</option>
                                                {pools.map(p => <option key={p.id} value={p.id}>{p.name} — {p.address}</option>)}
                                            </select>
                                        </div>
                                    )}
                                    
                                    <div style={{borderTop: '1px solid #e2e8f0', paddingTop: '0.75rem', marginTop: '0.25rem'}}>
                                        <div style={{fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '0.5rem'}}>Parent/Contact</div>
                                        <div className="form-group" style={{margin: '0 0 0.5rem 0'}}>
                                            <NameInputs id="lesson-parent" label="Parent " compact value={editLessonData.parentName} onChange={(parentName) => setEditLessonData({...editLessonData, parentName})} />
                                        </div>
                                        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem'}}>
                                            <div className="form-group" style={{margin: 0}}>
                                                <label style={{fontSize: '0.75rem'}}>Email</label>
                                                <input type="email" value={editLessonData.email} onChange={(e) => setEditLessonData({...editLessonData, email: e.target.value})} className="form-input" style={{margin: 0}} />
                                            </div>
                                            <div className="form-group" style={{margin: 0}}>
                                                <label style={{fontSize: '0.75rem'}}>Phone</label>
                                                <input type="tel" value={editLessonData.phone} onChange={(e) => setEditLessonData({...editLessonData, phone: e.target.value})} className="form-input" style={{margin: 0}} />
                                            </div>
                                        </div>
                                    </div>
                                    
                                    <div style={{borderTop: '1px solid #e2e8f0', paddingTop: '0.75rem', marginTop: '0.25rem'}}>
                                        <div style={{fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '0.5rem'}}>Swimmer 1</div>
                                        <NameInputs id="lesson-swimmer1" compact value={editLessonData.swimmer1Name} onChange={(name) => setEditLessonData({...editLessonData, swimmer1Name: name})} />
                                        <div style={{marginTop: '0.5rem'}}>
                                            <div className="form-group" style={{margin: 0}}>
                                                <label style={{fontSize: '0.75rem'}}>Birthday</label>
                                                <input type="date" value={editLessonData.swimmer1Birthday} onChange={(e) => setEditLessonData({...editLessonData, swimmer1Birthday: e.target.value})} className="form-input" style={{margin: 0}} />
                                                {editLessonData.swimmer1Birthday && <div style={{fontSize: '0.7rem', color: '#64748b'}}>Age: {calculateAge(editLessonData.swimmer1Birthday)}</div>}
                                            </div>
                                        </div>
                                    </div>

                                    {editLessonData.lessonType === 'group' && (
                                        <div style={{borderTop: '1px solid #e2e8f0', paddingTop: '0.75rem', marginTop: '0.25rem'}}>
                                            <div style={{fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '0.5rem'}}>Swimmer 2</div>
                                            <NameInputs id="lesson-swimmer2" compact value={editLessonData.swimmer2Name} onChange={(name) => setEditLessonData({...editLessonData, swimmer2Name: name})} />
                                            <div style={{marginTop: '0.5rem'}}>
                                                <div className="form-group" style={{margin: 0}}>
                                                    <label style={{fontSize: '0.75rem'}}>Birthday</label>
                                                    <input type="date" value={editLessonData.swimmer2Birthday} onChange={(e) => setEditLessonData({...editLessonData, swimmer2Birthday: e.target.value})} className="form-input" style={{margin: 0}} />
                                                    {editLessonData.swimmer2Birthday && <div style={{fontSize: '0.7rem', color: '#64748b'}}>Age: {calculateAge(editLessonData.swimmer2Birthday)}</div>}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', borderTop: '1px solid #e2e8f0', paddingTop: '0.75rem', marginTop: '0.25rem', cursor: 'pointer'}}>
                                        <input type="checkbox" checked={!!editLessonData.emailConfirmation} onChange={(e) => setEditLessonData({...editLessonData, emailConfirmation: e.target.checked})} />
                                        Email an updated confirmation to the parent
                                    </label>
                                </div>
                                    );
                                })()}

                                <div className="btn-row" style={{marginTop: '1.5rem'}}>
                                    <button onClick={saveEditedLesson} className="btn btn-success">Save Changes</button>
                                    <button onClick={() => { setEditingLesson(null); setEditLessonData({}); cancelSingleLesson(editingLesson.dateKey, editingLesson); }} className="btn btn-danger">Cancel Lesson</button>
                                    <button onClick={() => { setEditingLesson(null); setEditLessonData({}); }} className="btn btn-secondary">Close</button>
                                </div>
                            </div>
                        </div>
                    )}
                    {showAddStudentModal && (
                        <div className="modal-overlay">
                            <div className="modal" style={{maxWidth: '460px'}}>
                                <h4 style={{color: '#059669'}}>Add New Student</h4>
                                <p style={{color: '#64748b', fontSize: '0.875rem', marginBottom: '1rem'}}>Enter the student's name and birthday. You can add lessons and contact info after creating the student.</p>
                                <div className="form-group" style={{margin: '0 0 0.75rem 0'}}>
                                    <NameInputs id="new-student" label="Student " firstRequired value={newStudentData.name} onChange={(name) => setNewStudentData({...newStudentData, name})} />
                                </div>
                                <div className="form-group" style={{margin: '0 0 0.75rem 0'}}>
                                    <label style={{fontSize: '0.8rem', fontWeight: 600}}>Birthday <span style={{color: '#dc2626'}}>*</span></label>
                                    <input type="date" value={newStudentData.birthday} onChange={(e) => setNewStudentData({...newStudentData, birthday: e.target.value})} className="form-input" />
                                    {newStudentData.birthday && <div style={{fontSize: '0.75rem', color: '#64748b', marginTop: '0.25rem'}}>Age: {calculateAge(newStudentData.birthday)}</div>}
                                </div>
                                <div style={{borderTop: '1px solid #e2e8f0', paddingTop: '0.75rem', marginTop: '0.5rem'}}>
                                    <div style={{fontSize: '0.75rem', fontWeight: 600, color: '#64748b', marginBottom: '0.5rem'}}>Optional contact info</div>
                                    <div className="form-group" style={{margin: '0 0 0.5rem 0'}}>
                                        <NameInputs id="new-parent" label="Parent " compact value={newStudentData.parentName} onChange={(parentName) => setNewStudentData({...newStudentData, parentName})} />
                                    </div>
                                    <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem'}}>
                                        <div className="form-group" style={{margin: 0}}>
                                            <label style={{fontSize: '0.75rem'}}>Email</label>
                                            <input type="email" value={newStudentData.email} onChange={(e) => setNewStudentData({...newStudentData, email: e.target.value})} className="form-input" />
                                        </div>
                                        <div className="form-group" style={{margin: 0}}>
                                            <label style={{fontSize: '0.75rem'}}>Phone</label>
                                            <input type="tel" value={newStudentData.phone} onChange={(e) => setNewStudentData({...newStudentData, phone: e.target.value})} className="form-input" />
                                        </div>
                                    </div>
                                </div>
                                <div className="btn-row" style={{marginTop: '1.5rem'}}>
                                    <button onClick={addManualStudent} disabled={!newStudentData.name.trim() || !newStudentData.birthday} className="btn btn-success">Save Student</button>
                                    <button onClick={() => { setShowAddStudentModal(false); setNewStudentData({ name: '', birthday: '', parentName: '', email: '', phone: '' }); }} className="btn btn-secondary">Cancel</button>
                                </div>
                            </div>
                        </div>
                    )}
                    {showAddLessonModal && selectedStudentKey && (
                        <div className="modal-overlay">
                            <div className="modal" style={{maxWidth: '460px'}}>
                                <h4 style={{color: '#1e40af'}}>Add Lesson</h4>
                                <p style={{color: '#64748b', fontSize: '0.875rem', marginBottom: '1rem'}}>Manually schedule a lesson for this student.</p>
                                {(() => {
                                    const getAvailableTimesForAdd = (date, poolId) => {
                                        if (!date) return ALL_LESSON_TIMES;
                                        const [yr, mo, dy] = date.split('-').map(Number);
                                        const dateKey = `${yr}-${mo - 1}-${dy}`;
                                        const lessons = (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));
                                        const taken = lessons.map(l => l.time);
                                        return ALL_LESSON_TIMES.filter(t => !taken.includes(t));
                                    };
                                    const availableTimes = getAvailableTimesForAdd(newLessonData.date, newLessonData.poolId);
                                    const handleDateChange = (e) => {
                                        const newDate = e.target.value;
                                        const available = getAvailableTimesForAdd(newDate, newLessonData.poolId);
                                        const timeStillValid = available.includes(newLessonData.time);
                                        setNewLessonData({...newLessonData, date: newDate, time: timeStillValid ? newLessonData.time : (available[0] || '')});
                                    };
                                    const handlePoolChange = (e) => {
                                        const newPoolId = e.target.value;
                                        const available = getAvailableTimesForAdd(newLessonData.date, newPoolId);
                                        const timeStillValid = available.includes(newLessonData.time);
                                        setNewLessonData({...newLessonData, poolId: newPoolId, time: timeStillValid ? newLessonData.time : (available[0] || '')});
                                    };
                                    return (
                                        <>
                                        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem'}}>
                                            <div className="form-group" style={{margin: 0}}>
                                                <label style={{fontSize: '0.8rem', fontWeight: 600}}>Date <span style={{color: '#dc2626'}}>*</span></label>
                                                <input type="date" value={newLessonData.date} onChange={handleDateChange} className="form-input" />
                                            </div>
                                            <div className="form-group" style={{margin: 0}}>
                                                <label style={{fontSize: '0.8rem', fontWeight: 600}}>Time <span style={{color: '#dc2626'}}>*</span></label>
                                                {availableTimes.length > 0 ? (
                                                    <select value={newLessonData.time} onChange={(e) => setNewLessonData({...newLessonData, time: e.target.value})} className="form-select">
                                                        {availableTimes.map(t => <option key={t} value={t}>{t}</option>)}
                                                    </select>
                                                ) : (
                                                    <div style={{color: '#dc2626', fontSize: '0.8rem', padding: '0.5rem 0', fontWeight: 500}}>All slots taken for this date.</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="form-group" style={{margin: '0.75rem 0 0 0'}}>
                                            <label style={{fontSize: '0.8rem', fontWeight: 600}}>Lesson Type</label>
                                            <select value={newLessonData.lessonType} onChange={(e) => setNewLessonData({...newLessonData, lessonType: e.target.value})} className="form-select">
                                                <option value="private">Private ($40)</option>
                                                <option value="group">Group ($70)</option>
                                            </select>
                                        </div>
                                        {pools.length > 0 && (
                                            <div className="form-group" style={{margin: '0.75rem 0 0 0'}}>
                                                <label style={{fontSize: '0.8rem', fontWeight: 600}}>Pool <span style={{color: '#dc2626'}}>*</span></label>
                                                <select value={newLessonData.poolId} onChange={handlePoolChange} className="form-select">
                                                    <option value="" disabled>— Select a pool —</option>
                                                    {pools.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                                </select>
                                            </div>
                                        )}
                                        <label style={{display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', marginTop: '0.75rem', cursor: 'pointer'}}>
                                            <input type="checkbox" checked={newLessonData.emailConfirmation} onChange={(e) => setNewLessonData({...newLessonData, emailConfirmation: e.target.checked})} />
                                            Email a booking confirmation to the parent
                                        </label>
                                        </>
                                    );
                                })()}
                                <div className="btn-row" style={{marginTop: '1.5rem'}}>
                                    <button onClick={addManualLesson} disabled={!newLessonData.date || !newLessonData.time || (pools.length > 0 && !newLessonData.poolId)} className="btn btn-success">Save Lesson</button>
                                    <button onClick={() => setShowAddLessonModal(false)} className="btn btn-secondary">Cancel</button>
                                </div>
                            </div>
                        </div>
                    )}
                    {savingIndicator && (
                        <div style={{position: 'fixed', top: '1rem', right: '1rem', background: '#1e40af', color: 'white', padding: '0.5rem 1rem', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.2)', zIndex: 2000, fontSize: '0.875rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.5rem'}}>
                            <div style={{width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite'}}></div>
                            Saving…
                        </div>
                    )}
                    {showResetModal && (
                        <div className="modal-overlay">
                            <div className="modal">
                                <h4 className="danger">⚠️ Reset All Data</h4>
                                <p style={{marginBottom: '1rem'}}>This will permanently delete:</p>
                                <ul style={{marginLeft: '1.5rem', marginBottom: '1rem', color: '#64748b'}}>
                                    <li>All booked lessons</li>
                                    <li>All cancelled lessons</li>
                                    <li>All blocked dates and weekdays</li>
                                    <li>Date window settings</li>
                                </ul>
                                <p style={{fontWeight: 600, color: '#dc2626'}}>This action cannot be undone! Use Download Backup first if you might need any of it.</p>
                                <div className="btn-row">
                                    <button onClick={resetAllData} className="btn btn-danger">Yes, Reset Everything</button>
                                    <button onClick={() => setShowResetModal(false)} className="btn btn-secondary">Cancel</button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        if (showLessonsPage) {
            const state = familyIds.length === 0 ? 'none' : familyLoadError ? 'error'
                : familyIds.some(id => !familyLinks[id]) || shownFamilies.some(id => !familyDocs[id]) || scheduleState === 'loading' || (scheduleState === 'ready' && bookingOpen === null) ? 'loading' : 'ready';
            return <LessonsPage {...{familySchedule, state, pools, saveFamilyChanges, getOpenTimes, getDaySlots, forgetFamily}} canChange={scheduleState === 'ready' && bookingOpen === true} />;
        }

        return (
            <>
                <section className="hero"><div className="hero-content"><h1>Swim for Life</h1><p className="tagline">Private Swim Lessons · Ages 3 &amp; Up</p><p className="hero-subtagline">Swimming · Diving · Stroke Work</p><button className="hero-button" onClick={() => handleBookingClick(null)}>Book a private lesson</button><button className="hero-button hero-button-secondary" aria-expanded={showAbout} aria-controls="about" onClick={() => { setShowAbout(a => !a); setTimeout(() => { if (!showAbout) document.getElementById('about').scrollIntoView({ behavior: 'smooth' }); }, 50); }}>About Coach Conor</button><button className="hero-button hero-button-secondary" aria-expanded={showLocations} aria-controls="locations" onClick={() => { setShowLocations(l => !l); setTimeout(() => { if (!showLocations) document.getElementById('locations').scrollIntoView({ behavior: 'smooth' }); }, 50); }}>Available Locations</button><button className="hero-button hero-button-secondary" aria-expanded={showContact} aria-controls="contact" onClick={() => { setShowContact(c => !c); setTimeout(() => { if (!showContact) document.getElementById('contact').scrollIntoView({ behavior: 'smooth' }); }, 50); }}>Contact Info</button></div></section>
                <section className={`about-section ${showAbout ? 'visible' : ''}`} id="about"><div className="about-content"><h2>About Coach Conor</h2><div className="about-photo-wrapper"><img src="coach-conor.jpg" alt="Coach Conor Mulligan" className="about-photo" width="200" height="200" loading="lazy" /></div><p>Coach Conor is a Raleigh native with a deep love of swimming and a life of experience in the sport. He currently serves as the head coach of the Wood Valley Otters, returning this year for his fifth year. He has over ten years of coaching experience working with swimmers of all ages on technique and stroke work.</p><p>When Coach Conor is not coaching in the summer, he works as a humanities teacher for middle and high schoolers at St. Thomas More Academy. He is the head coach of the school's swim team, which he started in 2015 while he was a student.</p><p>Coach Conor graduated from Hillsdale College and now lives in Knightdale with his lovely wife and daughter. During his free time, he enjoys reading, writing, and playing board games.</p><p className="about-certified">Coach Conor is lifeguard certified.</p></div></section>
                <section className={`locations-section ${showLocations ? 'visible' : ''}`} id="locations"><div className="locations-content"><h2>Available Locations</h2>{pools.length === 0 ? <p className="locations-empty">No locations are currently listed. Check back soon!</p> : pools.map(pool => (<div key={pool.id} className="location-card"><div className="location-name">{pool.name}</div>{pool.address && <div className="location-address">{pool.address}</div>}<div className="location-card-actions"><button className="location-book-btn" onClick={() => handleLocationBookingClick(pool.id)}>Book a lesson here</button>{pool.address && <a className="location-directions-btn" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pool.address)}`} target="_blank" rel="noopener noreferrer">Get directions</a>}</div></div>))}</div></section>
                <section className="pricing"><h2>Pricing</h2><div className="price-grid"><button type="button" className="price-card" onClick={() => handleBookingClick('private')}><div className="swimmers">1 Swimmer</div><div className="amount">$40</div><div className="duration">30 minutes</div><div className="click-hint">Click to book</div></button><button type="button" className="price-card" onClick={() => handleBookingClick('group')}><div className="swimmers">2 Swimmers</div><div className="amount">$70</div><div className="duration">30 minutes</div><div className="click-hint">Click to book</div></button></div><div className="info-grid"><div className="info-card"><h3>What to Bring</h3><p>Swimsuit, goggles and a towel.</p></div><div className="info-card"><h3>Payment</h3><p>Cash, check or Zelle.</p></div><div className="info-card"><h3>Cancellations</h3><p>Please try to give at least 24 hours notice if you need to cancel or reschedule.</p></div></div></section>
                <section className={`calendar-section ${showCalendar ? 'visible' : ''}`} id="calendar"><h2>Book Your Lesson</h2>{scheduleState === 'loading' || (scheduleState === 'ready' && bookingOpen === null) ? <p className="calendar-notice">Loading the schedule…</p> : scheduleState === 'error' || !bookingOpen ? <p className="calendar-notice" role="alert">Online booking isn't available right now. Please try again shortly, or contact Coach Conor at <a href="tel:+19196951534">919-695-1534</a>.</p> : <SwimLessonCalendar {...{preselectedType, preselectedPool, autoBookWeekly, bookedLessons, cancelledLessons, bookLessons, familySchedule: ownSchedule, isDateBlocked, getFirstAvailableDate, getClosestAvailableTo, dateWindowEnd, lessonTypeUpdate, weekdayTimeSettings, dateTimeSettings, pools, poolSettings, syncStudentFromLesson}} />}</section>
                <section className={`contact-section ${showContact ? 'visible' : ''}`} id="contact"><div className="contact-content"><h2>Contact</h2><p className="contact-intro">Questions about lessons? Reach out anytime — I'm happy to help.</p><div className="contact-grid"><a className="contact-card" href="tel:+19196951534"><div className="contact-label">Phone</div><div className="contact-value">919-695-1534</div></a><a className="contact-card" href="mailto:coach.conor.mulligan@gmail.com"><div className="contact-label">Email</div><div className="contact-value">coach.conor.mulligan@<wbr />gmail.com</div></a></div></div></section><footer><p>&copy; {new Date().getFullYear()} Swim for Life, LLC</p></footer>
            </>
        );
    };
