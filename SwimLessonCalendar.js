    const dayLabel = (dateKey) => { const [y, m, d] = dateKey.split('-').map(Number); return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

    // Lets a family move one of its lessons to an open time, or confirm cancelling it.
    const ChangeLessonDialog = ({ changing, getOpenTimes, finishChange, onClose }) => {
        const { action, item } = changing;
        const isMove = action === 'move';
        const [dateKey, setDateKey] = useState('');
        const [time, setTime] = useState('');
        const [isSaving, setIsSaving] = useState(false);
        const [error, setError] = useState('');
        const openTimes = (key) => { const [y, m, d] = key.split('-').map(Number); return getOpenTimes(y, m, d, item.poolId || null); };
        const openDays = [];
        if (isMove) {
            const day = new Date();
            for (let i = 0; i < 300; i++) {
                day.setDate(day.getDate() + 1);
                const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
                if (openTimes(key).length > 0) openDays.push(key);
            }
        }
        const times = dateKey ? openTimes(dateKey) : [];
        const chosenTime = times.includes(time) ? time : '';

        const save = async () => {
            if (isSaving) return;
            setIsSaving(true);
            setError('');
            try { await finishChange(isMove ? { dateKey, time: chosenTime } : null); }
            catch (e) {
                console.error('Change failed:', e);
                setIsSaving(false);
                setError(e instanceof SwimBookings.SlotTakenError
                    ? 'Someone else just took that time. Your lesson has not moved. Please choose another.'
                    : 'We could not make this change, so your lesson is still as it was. Please try again, or call 919-695-1534.');
            }
        };

        return (
            <Dialog label={isMove ? 'Reschedule lesson' : 'Cancel lesson'} onEscape={() => { if (!isSaving) onClose(); }}>
                <h4 className={isMove ? '' : 'danger'}>{isMove ? 'Reschedule lesson' : 'Cancel this lesson?'}</h4>
                <p style={{marginBottom: '1rem', lineHeight: 1.5}}><strong>{item.swimmerNames}</strong><br/>{dayLabel(item.dateKey)} at {item.time}{item.poolName && <><br/>{item.poolName}</>}</p>
                {isMove && openDays.length === 0 && <p>There are no other open times right now. Please call or text 919-695-1534.</p>}
                {isMove && openDays.length > 0 && (
                    <>
                        <div className="form-group"><label htmlFor="move-day">New day</label><select id="move-day" className="form-select" value={dateKey} disabled={isSaving} onChange={(e) => { setDateKey(e.target.value); setTime(e.target.value ? openTimes(e.target.value)[0] : ''); }}><option value="">Choose a day</option>{openDays.map(k => <option key={k} value={k}>{dayLabel(k)}</option>)}</select></div>
                        <div className="form-group"><label htmlFor="move-time">New time</label><select id="move-time" className="form-select" value={chosenTime} disabled={!dateKey || isSaving} onChange={(e) => setTime(e.target.value)}>{!chosenTime && <option value="">{dateKey ? 'Choose a time' : 'Choose a day first'}</option>}{times.map(t => <option key={t} value={t}>{t}</option>)}</select></div>
                    </>
                )}
                {error && <p className="booking-error" role="alert" style={{marginBottom: 0}}>{error}</p>}
                <div className="btn-row">
                    {(!isMove || openDays.length > 0) && <button type="button" onClick={save} disabled={isSaving || (isMove && !chosenTime)} className={`btn ${isMove ? 'btn-success' : 'btn-danger'}`}>{isSaving ? 'Saving…' : isMove ? 'Move lesson' : 'Yes, cancel it'}</button>}
                    <button type="button" onClick={onClose} disabled={isSaving} className="btn btn-secondary">Keep it as it is</button>
                </div>
            </Dialog>
        );
    };

    const SwimLessonCalendar = ({ preselectedType, preselectedPool, autoBookWeekly, bookedLessons, cancelledLessons, bookLessons, changeLesson, getOpenTimes, familySchedule, openedFamilyLink, forgetFamily, isDateBlocked, getFirstAvailableDate, getClosestAvailableTo, dateWindowEnd, lessonTypeUpdate, weekdayTimeSettings, dateTimeSettings, pools, poolSettings, syncStudentFromLesson }) => {
        const [selectedPool, setSelectedPool] = useState('');
        const [currentDate, setCurrentDate] = useState(() => { const f = getFirstAvailableDate(); return new Date(f.getFullYear(), f.getMonth(), 1); });
        const [selectedDate, setSelectedDate] = useState(null);
        const [selectedTime, setSelectedTime] = useState('');
        const [conflictDates, setConflictDates] = useState([]);
        const [showConflictModal, setShowConflictModal] = useState(false);
        const [currentConflictIndex, setCurrentConflictIndex] = useState(0);
        const [reschedulingConflict, setReschedulingConflict] = useState(null);
        const [reschedulingLessonInfo, setReschedulingLessonInfo] = useState(null);
        const [showBookingForm, setShowBookingForm] = useState(false);
        const [bookingType, setBookingType] = useState('weekly');
        const [showConfirmModal, setShowConfirmModal] = useState(false);
        const [formData, setFormData] = useState({ parentFirstName: '', parentLastName: '', swimmer1Name: '', swimmer1Birthday: '', swimmer2Name: '', swimmer2Birthday: '', email: '', phone: '', lessonType: 'private' });
        const [formErrors, setFormErrors] = useState({});
        const [hasAutoSelected, setHasAutoSelected] = useState(false);
        const [lookupStatus, setLookupStatus] = useState(null); // 'found', 'select', null
        const [lookupData, setLookupData] = useState(null);
        const [lookupSwimmers, setLookupSwimmers] = useState([]); // All of this family's swimmers
        const [selectedSwimmerIndexes, setSelectedSwimmerIndexes] = useState([]); // Array of selected indexes (max 2)
        const [rescheduledLessons, setRescheduledLessons] = useState([]); // Track lessons rescheduled in this session
        const [showSameDayWarning, setShowSameDayWarning] = useState(false);
        const [sameDayExistingTime, setSameDayExistingTime] = useState(null);
        const [pendingLessonInfo, setPendingLessonInfo] = useState(null); // Store lesson info for delayed email
        const pendingEmailDatesRef = React.useRef([]); // Track dates synchronously for email
        const [showSuccessModal, setShowSuccessModal] = useState(false);
        const [bookedDatesForCalendar, setBookedDatesForCalendar] = useState([]);
        const [showMyLessons, setShowMyLessons] = useState(!!openedFamilyLink);
        const [isSaving, setIsSaving] = useState(false);
        const [bookingError, setBookingError] = useState('');
        const errorRef = React.useRef(null);
        const [emailFailed, setEmailFailed] = useState(false);
        const familyIdRef = React.useRef(null); // family the lessons in this booking were saved under

        // Helper to get lesson times for a specific weekday (uses selected pool if set)
        const getLessonTimesForDay = (dayIndex) => {
            const settings = selectedPool && poolSettings && poolSettings[selectedPool]
                ? poolSettings[selectedPool].weekdayTimeSettings
                : weekdayTimeSettings;
            if (settings && settings[dayIndex] && settings[dayIndex].length > 0) {
                return settings[dayIndex];
            }
            return DEFAULT_LESSON_TIMES;
        };

        // Per-date override wins over weekday setting. Empty array = blocked.
        const getLessonTimesForDate = (year, month, day) => {
            const dateKey = `${year}-${month}-${day}`;
            const overrides = selectedPool && poolSettings && poolSettings[selectedPool]
                ? (poolSettings[selectedPool].dateTimeSettings || {})
                : (dateTimeSettings || {});
            if (Object.prototype.hasOwnProperty.call(overrides, dateKey)) return overrides[dateKey];
            return getLessonTimesForDay(new Date(year, month, day).getDay());
        };

        // Effective date window end: use pool-specific if available, else global
        const effectiveDateWindowEnd = (selectedPool && poolSettings && poolSettings[selectedPool] && poolSettings[selectedPool].dateWindowEnd)
            ? poolSettings[selectedPool].dateWindowEnd
            : dateWindowEnd;

        // Handle pool dropdown change: reset all selection state
        const handlePoolChange = (poolId) => {
            setSelectedPool(poolId);
            setSelectedDate(null);
            setSelectedTime('');
            setShowBookingForm(false);
            setConflictDates([]);
            setReschedulingConflict(null);
            setReschedulingLessonInfo(null);
            setRescheduledLessons([]);
            if (poolId) {
                const firstAvail = getFirstAvailableDate(poolId);
                setCurrentDate(new Date(firstAvail.getFullYear(), firstAvail.getMonth(), 1));
            }
        };

        const getMonthData = (date) => ({ year: date.getFullYear(), month: date.getMonth(), firstDay: new Date(date.getFullYear(), date.getMonth(), 1).getDay(), daysInMonth: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() });
        const formatDateKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        const getActiveLessons = (dateKey) => (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));
        const validateEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
        const validatePhone = (p) => /^[\d\s\-\+\(\)]{10,}$/.test(p.replace(/\s/g, ''));
        const formatPhoneNumber = (v) => { const n = v.replace(/\D/g, ''); if (n.length <= 3) return n; if (n.length <= 6) return `(${n.slice(0, 3)}) ${n.slice(3)}`; return `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6, 10)}`; };

        // This family's lessons, known from their private link or from booking on this device.
        const hasFamily = Object.keys(familySchedule.booked).length > 0;
        const myLessons = getUpcomingLessons(familySchedule.booked, familySchedule.cancelled, pools);
        useEffect(() => { if (openedFamilyLink) setShowMyLessons(true); }, [openedFamilyLink]);

        // Rescheduling and cancelling from the family's own list
        const [changing, setChanging] = useState(null); // { action: 'move' or 'cancel', item }
        const [changeResult, setChangeResult] = useState('');
        const finishChange = async (to) => {
            const { action, item } = changing;
            const from = { dateKey: item.dateKey, time: item.time };
            await changeLesson({ ...item.lesson, ...from }, to);
            setChanging(null);
            const done = action === 'move'
                ? `Moved to ${dayLabel(to.dateKey)} at ${to.time}.`
                : `The lesson on ${dayLabel(from.dateKey)} at ${from.time} is cancelled.`;
            setChangeResult(done);
            const sent = await LessonEmails.tellBoth(action === 'move' ? 'rescheduled' : 'cancelled', { lesson: item.lesson, familyId: item.lesson.familyId, from, to, slots: [from], pools });
            setChangeResult(`${done} ${sent ? "We've emailed you a confirmation." : 'The change is saved, but the confirmation email could not be sent.'}`);
        };

        // Offer to fill the form in with this family's saved details
        const lookupFamily = () => {
            const swimmersMap = {}; // key: swimmer name lowercase, value: swimmer data
            let parentInfo = { parentName: '', phone: '', email: '' };
            let mostRecentParentDate = null;
            
            Object.entries(familySchedule.booked).forEach(([dateKey, lessons]) => {
                const [y, m, d] = dateKey.split('-').map(Number);
                const lessonDate = new Date(y, m, d);
                
                lessons.forEach(lesson => {
                    if (lesson.email) {
                        // Track most recent parent info
                        if (!mostRecentParentDate || lessonDate > mostRecentParentDate) {
                            mostRecentParentDate = lessonDate;
                            parentInfo = {
                                parentName: lesson.parentName || '',
                                phone: lesson.phone || '',
                                email: lesson.email
                            };
                        }
                        
                        // Track swimmer 1
                        if (lesson.swimmer1Name) {
                            const key = lesson.swimmer1Name.toLowerCase().trim();
                            if (!swimmersMap[key] || lessonDate > swimmersMap[key].lastSeen) {
                                swimmersMap[key] = {
                                    name: lesson.swimmer1Name,
                                    birthday: lesson.swimmer1Birthday || '',
                                    lastSeen: lessonDate
                                };
                            }
                        }

                        // Track swimmer 2 (from group lessons)
                        if (lesson.swimmer2Name) {
                            const key = lesson.swimmer2Name.toLowerCase().trim();
                            if (!swimmersMap[key] || lessonDate > swimmersMap[key].lastSeen) {
                                swimmersMap[key] = {
                                    name: lesson.swimmer2Name,
                                    birthday: lesson.swimmer2Birthday || '',
                                    lastSeen: lessonDate
                                };
                            }
                        }
                    }
                });
            });
            
            const swimmers = Object.values(swimmersMap).sort((a, b) => b.lastSeen - a.lastSeen);
            
            if (swimmers.length === 0) return;
            if (swimmers.length === 1) {
                // Single swimmer - auto-select
                setLookupStatus('found');
                setLookupData({
                    parentName: parentInfo.parentName,
                    phone: parentInfo.phone,
                    email: parentInfo.email,
                    swimmer1Name: swimmers[0].name,
                    swimmer1Birthday: swimmers[0].birthday,
                    swimmer2Name: '',
                    swimmer2Birthday: '',
                    lessonType: 'private'
                });
                setLookupSwimmers(swimmers);
            } else {
                // Multiple swimmers - let user choose
                setLookupStatus('select');
                setLookupData({
                    parentName: parentInfo.parentName,
                    phone: parentInfo.phone,
                    email: parentInfo.email
                });
                setLookupSwimmers(swimmers);
                setSelectedSwimmerIndexes([]);
            }
        };
        
        const toggleSwimmerSelection = (index) => {
            setSelectedSwimmerIndexes(prev => {
                if (prev.includes(index)) {
                    // Remove if already selected
                    return prev.filter(i => i !== index);
                } else if (prev.length < 2) {
                    // Add if under limit
                    return [...prev, index];
                }
                // At limit, don't add
                return prev;
            });
        };
        
        const confirmSwimmerSelection = () => {
            if (selectedSwimmerIndexes.length === 0) return;
            
            const swimmer1 = lookupSwimmers[selectedSwimmerIndexes[0]];
            const swimmer2 = selectedSwimmerIndexes.length > 1 ? lookupSwimmers[selectedSwimmerIndexes[1]] : null;
            
            setLookupStatus('found');
            setLookupData({
                ...lookupData,
                swimmer1Name: swimmer1.name,
                swimmer1Birthday: swimmer1.birthday,
                swimmer2Name: swimmer2 ? swimmer2.name : '',
                swimmer2Birthday: swimmer2 ? swimmer2.birthday : '',
                lessonType: swimmer2 ? 'group' : 'private'
            });
        };
        
        const applyLookupData = () => {
            if (lookupData) {
                setFormData({
                    ...formData,
                    email: lookupData.email,
                    parentFirstName: splitName(lookupData.parentName).first,
                    parentLastName: splitName(lookupData.parentName).last,
                    phone: lookupData.phone,
                    swimmer1Name: lookupData.swimmer1Name,
                    swimmer1Birthday: lookupData.swimmer1Birthday,
                    swimmer2Name: lookupData.swimmer2Name,
                    swimmer2Birthday: lookupData.swimmer2Birthday,
                    lessonType: lookupData.lessonType
                });
                setLookupStatus(null);
            }
        };
        
        const clearLookup = () => {
            setLookupStatus(null);
            setLookupData(null);
            setLookupSwimmers([]);
            setSelectedSwimmerIndexes([]);
        };

        // Update lesson type when price card is clicked
        useEffect(() => {
            if (preselectedType && lessonTypeUpdate > 0) {
                setFormData(prev => ({ ...prev, lessonType: preselectedType }));
            }
        }, [preselectedType, lessonTypeUpdate]);

        const getAvailableTimes = (selDate) => {
            if (!selDate) return [];
            const dateKey = `${selDate.year}-${selDate.month}-${selDate.day}`;
            const bookedTimes = getActiveLessons(dateKey).map(l => l.time);
            const dayTimes = getLessonTimesForDate(selDate.year, selDate.month, selDate.day);
            return dayTimes.filter(t => !bookedTimes.includes(t)).slice(0, 2);
        };

        // If someone else takes the selected time while the form is open, move to one that's free.
        useEffect(() => {
            if (!selectedDate || !selectedTime || isSaving || showConfirmModal) return;
            const free = getAvailableTimes(selectedDate);
            if (!free.includes(selectedTime)) setSelectedTime(free[0] || '');
        }, [bookedLessons, isSaving, showConfirmModal]);
        useEffect(() => { if (bookingError && errorRef.current) errorRef.current.scrollIntoView({ block: 'center' }); }, [bookingError]);

        const countWeeklyLessons = (startDate, time) => {
            let count = 0;
            const endDate = effectiveDateWindowEnd ? parseLocalDate(effectiveDateWindowEnd) : null;
            for (let i = 0; i < 12; i++) {
                const lessonDate = new Date(startDate.year, startDate.month, startDate.day);
                lessonDate.setDate(lessonDate.getDate() + i * 7);
                if (endDate && lessonDate > endDate) break;
                // Count ALL days in the window - blocked/conflict days will be rescheduled
                count++;
            }
            return count;
        };

        const getLastLessonDate = (startDate, time) => {
            let lastDate = new Date(startDate.year, startDate.month, startDate.day);
            const endDate = effectiveDateWindowEnd ? parseLocalDate(effectiveDateWindowEnd) : null;
            for (let i = 0; i < 12; i++) {
                const lessonDate = new Date(startDate.year, startDate.month, startDate.day);
                lessonDate.setDate(lessonDate.getDate() + i * 7);
                if (endDate && lessonDate > endDate) break;
                lastDate = lessonDate;
            }
            return lastDate;
        };

        useEffect(() => {
            if (preselectedType && selectedPool && !hasAutoSelected) {
                setFormData(prev => ({ ...prev, lessonType: preselectedType }));
                if (autoBookWeekly) setBookingType('weekly');
                const firstAvailable = getFirstAvailableDate(selectedPool);
                setCurrentDate(new Date(firstAvailable.getFullYear(), firstAvailable.getMonth(), 1));
                const selDate = { year: firstAvailable.getFullYear(), month: firstAvailable.getMonth(), day: firstAvailable.getDate() };
                const availTime = getAvailableTimes(selDate)[0] || '';
                setSelectedDate(selDate);
                setSelectedTime(availTime);
                setShowBookingForm(true);
                setHasAutoSelected(true);
            }
        }, [preselectedType, autoBookWeekly, hasAutoSelected, selectedPool]);

        useEffect(() => {
            if (preselectedPool) {
                setHasAutoSelected(false);
                handlePoolChange(preselectedPool);
            }
        }, [preselectedPool]);

        const handleDateSelect = (year, month, day) => {
            const selDate = { year, month, day };
            const availTime = getAvailableTimes(selDate)[0] || '';
            
            // During rescheduling, check if there's already a rescheduled lesson on this day
            if (reschedulingConflict) {
                const dateKey = `${year}-${month}-${day}`;
                const existingRescheduled = rescheduledLessons.find(r => r.dateKey === dateKey);
                if (existingRescheduled) {
                    setSameDayExistingTime(existingRescheduled.time);
                    setShowSameDayWarning(true);
                    setSelectedDate(selDate);
                    setSelectedTime(availTime);
                    return;
                }
            }
            
            setSelectedDate(selDate);
            setSelectedTime(availTime);
            if (availTime && !showBookingForm && !reschedulingConflict) setShowBookingForm(true);
        };

        const resetForm = () => { setFormData({ parentFirstName: '', parentLastName: '', swimmer1Name: '', swimmer1Birthday: '', swimmer2Name: '', swimmer2Birthday: '', email: '', phone: '', lessonType: preselectedType || 'private' }); setFormErrors({}); setBookingError(''); setShowBookingForm(false); setBookingType('weekly'); };

        // Save lessons for these dates ({ year, month, day, time }) and wait for the server to
        // confirm. Returns whether it worked; if not, nothing was booked and the parent is told.
        const saveBookings = async (dates, lessonInfo) => {
            if (dates.length === 0) return true;
            setIsSaving(true);
            setBookingError('');
            try {
                familyIdRef.current = await bookLessons(dates.map(d => ({ dateKey: `${d.year}-${d.month}-${d.day}`, lesson: { ...lessonInfo, time: d.time } })));
                return true;
            } catch (e) {
                console.error('Booking failed:', e);
                if (e instanceof SwimBookings.SlotTakenError) {
                    const when = e.slots.map(slot => {
                        const [y, m, d] = slot.dateKey.split('-').map(Number);
                        return `${new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} at ${slot.time}`;
                    }).join('; ');
                    setBookingError(`Someone else just booked ${when}. The calendar is now up to date, so please choose again. Your details are still filled in below.`);
                } else {
                    setBookingError('We could not save your booking, so nothing was booked. Please check your connection and try again, or call Coach Conor at 919-695-1534.');
                }
                return false;
            } finally { setIsSaving(false); }
        };

        // Capacity counts only lessons in the day's regular slots: one the admin added at an
        // irregular time shouldn't use up a regular slot and block the last regular time.
        const isSlotOpen = (year, month, day, time) => {
            const current = getActiveLessons(`${year}-${month}-${day}`);
            const dayTimes = getLessonTimesForDate(year, month, day);
            return current.filter(l => dayTimes.includes(l.time)).length < dayTimes.length && !current.some(l => l.time === time);
        };

        const checkWeeklyConflicts = (year, month, day, time) => {
            const conflicts = [], startDate = new Date(year, month, day);
            const endDate = effectiveDateWindowEnd ? parseLocalDate(effectiveDateWindowEnd) : null;
            for (let i = 0; i < 12; i++) {
                const lessonDate = new Date(startDate); lessonDate.setDate(lessonDate.getDate() + i * 7);
                if (endDate && lessonDate > endDate) break;
                const dateKey = formatDateKey(lessonDate), booked = getActiveLessons(dateKey), blocked = isDateBlocked(lessonDate.getFullYear(), lessonDate.getMonth(), lessonDate.getDate(), selectedPool);
                const dayTimes = getLessonTimesForDate(lessonDate.getFullYear(), lessonDate.getMonth(), lessonDate.getDate());
                const maxForDay = dayTimes.length;
                // A slot that isn't offered on this date is treated as unavailable (i.e. a conflict),
                // exactly like a slot that's already booked. This prevents booking a time (e.g. 4:00 PM
                // from a custom day) onto later weeks that don't offer that time.
                const timeOffered = dayTimes.includes(time);
                // Only count lessons in the day's regular slots against capacity (see isSlotOpen).
                const regularBooked = booked.filter(l => dayTimes.includes(l.time)).length;
                if (blocked || !timeOffered || booked.some(l => l.time === time) || regularBooked >= maxForDay) conflicts.push({ date: lessonDate, dateString: lessonDate.toLocaleDateString(), dateKey });
            }
            return conflicts;
        };

        const parentFullName = [formData.parentFirstName, formData.parentLastName].map(n => n.trim()).filter(Boolean).join(' ');
        const handleBookClick = () => { if (!selectedDate || !selectedTime) return; if (!validateEmail(formData.email)) { setFormErrors(e => ({...e, email: 'Please enter a valid email'})); return; } if (!validatePhone(formData.phone)) { setFormErrors(e => ({...e, phone: 'Please enter a valid phone number'})); return; } setShowConfirmModal(true); };

        // Tell the family and Coach Conor what was booked (see emails.js)
        const sendBookingEmails = async (lessonInfo, bookedDates) => {
            setEmailFailed(false);
            const slots = bookedDates.map(d => ({ dateKey: `${d.year}-${d.month}-${d.day}`, time: d.time }));
            setEmailFailed(!(await LessonEmails.tellBoth('booked', { lesson: lessonInfo, familyId: familyIdRef.current, slots, pools })));
        };

        // Generate ICS content string
        const generateICSContent = (dates, swimmerName) => {
            const formatICSDate = (year, month, day, timeStr) => {
                const [time, period] = timeStr.split(' ');
                let [hours, minutes] = time.split(':').map(Number);
                if (period === 'PM' && hours !== 12) hours += 12;
                if (period === 'AM' && hours === 12) hours = 0;
                const date = new Date(year, month, day, hours, minutes);
                return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
            };
            
            const formatICSEndDate = (year, month, day, timeStr) => {
                const [time, period] = timeStr.split(' ');
                let [hours, minutes] = time.split(':').map(Number);
                if (period === 'PM' && hours !== 12) hours += 12;
                if (period === 'AM' && hours === 12) hours = 0;
                const date = new Date(year, month, day, hours, minutes + 30); // 30 min lesson
                return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
            };

            let icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Swim for Life//Lessons//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
`;
            dates.forEach((d, i) => {
                icsContent += `BEGIN:VEVENT
UID:swimforlife-${Date.now()}-${i}@swimforlife.com
DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z
DTSTART:${formatICSDate(d.year, d.month, d.day, d.time)}
DTEND:${formatICSEndDate(d.year, d.month, d.day, d.time)}
SUMMARY:Swim Lesson - ${swimmerName}
DESCRIPTION:Swim lesson for ${swimmerName}
END:VEVENT
`;
            });
            icsContent += 'END:VCALENDAR';
            return icsContent;
        };

        // Download ICS file
        const downloadICSFile = (dates, swimmerName, filename = 'swim-lessons.ics') => {
            const icsContent = generateICSContent(dates, swimmerName);
            const blob = new Blob([icsContent], { type: 'text/calendar' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
        };

        const showBookingSuccess = (dates, lessonInfo) => {
            setBookedDatesForCalendar(dates.map(d => ({ ...d, swimmerName: lessonInfo.swimmer1Name + (lessonInfo.swimmer2Name ? ' & ' + lessonInfo.swimmer2Name : '') })));
            setShowSuccessModal(true);
        };

        // Nothing is emailed or shown as booked until the server has confirmed the save.
        const confirmBooking = async () => {
            if (isSaving) return;
            const lessonInfo = { time: selectedTime, parentName: parentFullName, swimmer1Name: formData.swimmer1Name, swimmer1Birthday: formData.swimmer1Birthday, email: formData.email, phone: formData.phone, lessonType: formData.lessonType, price: formData.lessonType === 'private' ? 40 : 70, poolId: selectedPool };
            if (formData.lessonType === 'group') { lessonInfo.swimmer2Name = formData.swimmer2Name; lessonInfo.swimmer2Birthday = formData.swimmer2Birthday; }

            if (bookingType === 'single') {
                const singleDate = [{ year: selectedDate.year, month: selectedDate.month, day: selectedDate.day, time: selectedTime }];
                const saved = await saveBookings(singleDate, lessonInfo);
                setShowConfirmModal(false);
                if (!saved) return;
                if (syncStudentFromLesson) syncStudentFromLesson(lessonInfo);
                sendBookingEmails(lessonInfo, singleDate);
                showBookingSuccess(singleDate, lessonInfo);
                setSelectedDate(null); setSelectedTime(''); resetForm();
            } else {
                // Calculate which dates will be booked for weekly (non-conflict dates)
                const bookedDates = [];
                const conflicts = checkWeeklyConflicts(selectedDate.year, selectedDate.month, selectedDate.day, selectedTime);
                const conflictKeys = new Set(conflicts.map(c => c.dateKey));
                const endDate = effectiveDateWindowEnd ? parseLocalDate(effectiveDateWindowEnd) : null;
                
                for (let i = 0; i < 12; i++) {
                    const lessonDate = new Date(selectedDate.year, selectedDate.month, selectedDate.day);
                    lessonDate.setDate(lessonDate.getDate() + i * 7);
                    if (endDate && lessonDate > endDate) break;
                    const dateKey = `${lessonDate.getFullYear()}-${lessonDate.getMonth()}-${lessonDate.getDate()}`;
                    if (!conflictKeys.has(dateKey)) {
                        if (isSlotOpen(lessonDate.getFullYear(), lessonDate.getMonth(), lessonDate.getDate(), selectedTime)) {
                            bookedDates.push({ year: lessonDate.getFullYear(), month: lessonDate.getMonth(), day: lessonDate.getDate(), time: selectedTime });
                        }
                    }
                }

                const saved = await saveBookings(bookedDates, lessonInfo);
                setShowConfirmModal(false);
                if (!saved) return;
                if (syncStudentFromLesson) syncStudentFromLesson(lessonInfo);

                if (conflicts.length > 0) {
                    // Store dates and info for later email after conflicts resolved
                    pendingEmailDatesRef.current = bookedDates;
                    setPendingLessonInfo(lessonInfo);
                    setReschedulingLessonInfo(lessonInfo);
                    setConflictDates(conflicts); setCurrentConflictIndex(0); setShowConflictModal(true);
                } else {
                    // No conflicts, send email and show success immediately
                    sendBookingEmails(lessonInfo, bookedDates);
                    showBookingSuccess(bookedDates, lessonInfo);
                    setSelectedDate(null); setSelectedTime(''); setReschedulingLessonInfo(null); resetForm();
                }
            }
        };

        const handleConflictResolution = (skip) => {
            if (skip) { 
                // User chose to skip all conflicts - send email with just the non-conflict dates
                if (pendingLessonInfo && pendingEmailDatesRef.current.length > 0) {
                    const sortedDates = [...pendingEmailDatesRef.current].sort((a, b) => new Date(a.year, a.month, a.day) - new Date(b.year, b.month, b.day));
                    sendBookingEmails(pendingLessonInfo, sortedDates);
                    showBookingSuccess(sortedDates, pendingLessonInfo);
                }
                pendingEmailDatesRef.current = [];
                setShowConflictModal(false); setConflictDates([]); setCurrentConflictIndex(0); setSelectedDate(null); setSelectedTime(''); setReschedulingLessonInfo(null); setPendingLessonInfo(null); resetForm(); return; 
            }
            const conflict = conflictDates[currentConflictIndex];
            setReschedulingConflict(conflict);
            setShowConflictModal(false);
            const closest = getClosestAvailableTo ? getClosestAvailableTo(conflict.date, selectedPool) : null;
            if (closest) {
                setCurrentDate(new Date(closest.year, closest.month, 1));
                setSelectedDate({ year: closest.year, month: closest.month, day: closest.day });
                setSelectedTime(closest.time);
            } else {
                setCurrentDate(new Date(conflict.date.getFullYear(), conflict.date.getMonth(), 1));
                setSelectedDate(null);
                setSelectedTime('');
            }
        };

        const handleRescheduleComplete = async (newTime) => {
            if (isSaving) return;
            if (reschedulingLessonInfo && selectedDate) {
                const saved = await saveBookings([{ year: selectedDate.year, month: selectedDate.month, day: selectedDate.day, time: newTime }], reschedulingLessonInfo);
                if (!saved) { setSelectedDate(null); setSelectedTime(''); return; }
                // Track this rescheduled lesson
                const dateKey = `${selectedDate.year}-${selectedDate.month}-${selectedDate.day}`;
                setRescheduledLessons(prev => [...prev, { dateKey, time: newTime }]);
                // Add rescheduled date to pending email dates (synchronous)
                pendingEmailDatesRef.current.push({ year: selectedDate.year, month: selectedDate.month, day: selectedDate.day, time: newTime });
            }
            const nextIndex = currentConflictIndex + 1;
            if (nextIndex < conflictDates.length) {
                setCurrentConflictIndex(nextIndex);
                const nextConflict = conflictDates[nextIndex];
                setReschedulingConflict(nextConflict);
                const nextClosest = getClosestAvailableTo ? getClosestAvailableTo(nextConflict.date, selectedPool, pendingEmailDatesRef.current) : null;
                if (nextClosest) {
                    setCurrentDate(new Date(nextClosest.year, nextClosest.month, 1));
                    setSelectedDate({ year: nextClosest.year, month: nextClosest.month, day: nextClosest.day });
                    setSelectedTime(nextClosest.time);
                } else {
                    setCurrentDate(new Date(nextConflict.date.getFullYear(), nextConflict.date.getMonth(), 1));
                    setSelectedDate(null);
                    setSelectedTime('');
                }
            }
            else {
                // All conflicts resolved - send email now with all dates
                if (pendingLessonInfo && pendingEmailDatesRef.current.length > 0) {
                    // Sort dates chronologically
                    const sortedDates = [...pendingEmailDatesRef.current].sort((a, b) => new Date(a.year, a.month, a.day) - new Date(b.year, b.month, b.day));
                    sendBookingEmails(pendingLessonInfo, sortedDates);
                    showBookingSuccess(sortedDates, pendingLessonInfo);
                }
                pendingEmailDatesRef.current = [];
                setConflictDates([]); 
                setCurrentConflictIndex(0); 
                setReschedulingConflict(null); 
                setReschedulingLessonInfo(null); 
                setSelectedDate(null); 
                setSelectedTime(''); 
                setRescheduledLessons([]);
                setPendingLessonInfo(null);
                resetForm(); 
            }
        };

        const handleSkipReschedule = () => {
            // Skipping this conflict - don't add anything to pendingEmailDatesRef
            const nextIndex = currentConflictIndex + 1;
            if (nextIndex < conflictDates.length) {
                setCurrentConflictIndex(nextIndex);
                const nextConflict = conflictDates[nextIndex];
                setReschedulingConflict(nextConflict);
                const nextClosest = getClosestAvailableTo ? getClosestAvailableTo(nextConflict.date, selectedPool, pendingEmailDatesRef.current) : null;
                if (nextClosest) {
                    setCurrentDate(new Date(nextClosest.year, nextClosest.month, 1));
                    setSelectedDate({ year: nextClosest.year, month: nextClosest.month, day: nextClosest.day });
                    setSelectedTime(nextClosest.time);
                } else {
                    setCurrentDate(new Date(nextConflict.date.getFullYear(), nextConflict.date.getMonth(), 1));
                    setSelectedDate(null);
                    setSelectedTime('');
                }
            }
            else {
                // All conflicts done (this one skipped) - send email with current dates
                if (pendingLessonInfo && pendingEmailDatesRef.current.length > 0) {
                    const sortedDates = [...pendingEmailDatesRef.current].sort((a, b) => new Date(a.year, a.month, a.day) - new Date(b.year, b.month, b.day));
                    sendBookingEmails(pendingLessonInfo, sortedDates);
                    showBookingSuccess(sortedDates, pendingLessonInfo);
                }
                pendingEmailDatesRef.current = [];
                setConflictDates([]); 
                setCurrentConflictIndex(0); 
                setReschedulingConflict(null); 
                setReschedulingLessonInfo(null); 
                setSelectedDate(null); 
                setSelectedTime(''); 
                setRescheduledLessons([]);
                setPendingLessonInfo(null);
                resetForm(); 
            }
        };

        const { year, month, firstDay, daysInMonth } = getMonthData(currentDate);
        const monthName = currentDate.toLocaleString('default', { month: 'long' });

        // Find the last available (non-blocked) date within the booking window for the selected pool
        const lastAvailableDateKey = (() => {
            if (!effectiveDateWindowEnd) return null;
            const end = parseLocalDate(effectiveDateWindowEnd);
            const d = new Date(end.getFullYear(), end.getMonth(), end.getDate());
            for (let i = 0; i < 400; i++) {
                if (!isDateBlocked(d.getFullYear(), d.getMonth(), d.getDate(), selectedPool)) {
                    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
                }
                d.setDate(d.getDate() - 1);
            }
            return null;
        })();
        const weeklyCount = selectedDate && selectedTime ? countWeeklyLessons(selectedDate, selectedTime) : 0;
        const lastLessonDate = selectedDate && selectedTime ? getLastLessonDate(selectedDate, selectedTime) : null;
        const startDateStr = selectedDate ? new Date(selectedDate.year, selectedDate.month, selectedDate.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
        const endDateStr = lastLessonDate ? lastLessonDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

        return (
            <div className="calendar-container">
                {/* Self-service "look up my upcoming lessons" — no booking flow needed */}
                <div style={{background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '1rem', marginBottom: '1.5rem'}}>
                    <button
                        type="button"
                        aria-expanded={showMyLessons}
                        onClick={() => setShowMyLessons(s => !s)}
                        style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 600, color: '#1e40af', fontSize: '0.9rem', width: '100%', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontFamily: 'inherit'}}
                    >
                        <span>Already booked? See or change your lessons</span>
                        <span style={{fontSize: '0.8rem', color: '#64748b'}}>{showMyLessons ? '▲ Hide' : '▼ Show'}</span>
                    </button>
                    {showMyLessons && (
                        <div style={{marginTop: '0.75rem'}}>
                            {!hasFamily && (
                                <p style={{color: '#475569', fontSize: '0.875rem', lineHeight: 1.5}}>Open the private link in your latest confirmation email to see your lessons here. No link? Ask <a href="mailto:coach.conor.mulligan@gmail.com" style={{color: '#1e40af', fontWeight: 600}}>Coach Conor</a> to send you a new confirmation.</p>
                            )}
                            {hasFamily && myLessons.length === 0 && (
                                <p style={{color: '#475569', fontSize: '0.875rem'}}>You have no upcoming lessons.</p>
                            )}
                            <div role="status">{changeResult && <p className="my-lesson-result">{changeResult}</p>}</div>
                            {myLessons.length > 0 && (
                                <div style={{marginTop: '0.75rem', background: 'white', borderRadius: '8px', padding: '0.75rem 1rem', border: '1px solid #e2e8f0'}}>
                                    {myLessons.map((l, i) => (
                                        <div key={l.lesson.id} className="my-lesson">
                                            <div>
                                                <div className="my-lesson-when">{dayLabel(l.dateKey)} at {l.time}</div>
                                                <div className="my-lesson-who">{l.swimmerNames}{l.poolName ? `, ${l.poolName}` : ''}</div>
                                            </div>
                                            {SwimBookings.canChangeOnline(l.dateKey, l.time) ? (
                                                <div className="my-lesson-actions">
                                                    <button type="button" aria-label={`Reschedule ${dayLabel(l.dateKey)} at ${l.time}`} onClick={() => { setChangeResult(''); setChanging({ action: 'move', item: l }); }}>Reschedule</button>
                                                    <button type="button" className="cancel" aria-label={`Cancel ${dayLabel(l.dateKey)} at ${l.time}`} onClick={() => { setChangeResult(''); setChanging({ action: 'cancel', item: l }); }}>Cancel</button>
                                                </div>
                                            ) : <div className="my-lesson-late">Less than 24 hours away. To change it, call <a href="tel:+19196951534">919-695-1534</a>.</div>}
                                        </div>
                                    ))}
                                </div>
                            )}
                            {hasFamily && (
                                <button onClick={() => { forgetFamily(); clearLookup(); }} style={{marginTop: '0.75rem', padding: 0, background: 'none', border: 'none', color: '#475569', textDecoration: 'underline', cursor: 'pointer', fontSize: '0.8rem', fontFamily: 'inherit'}}>Shared computer? Remove my details from this device</button>
                            )}
                        </div>
                    )}
                </div>
                {changing && <ChangeLessonDialog {...{changing, getOpenTimes, finishChange}} onClose={() => setChanging(null)} />}
                {bookingError && <div className="booking-error" role="alert" ref={errorRef}>{bookingError}</div>}

                {/* Pool selector — must be chosen before date/time */}
                {pools && pools.length > 0 && (
                    <div className="form-group" style={{marginBottom: '1.5rem'}}>
                        <label htmlFor="book-pool" style={{fontWeight: 600, color: '#1e40af', marginBottom: '0.5rem', display: 'block'}}>Select a Pool <span className="req">*</span></label>
                        <select
                            id="book-pool"
                            value={selectedPool}
                            onChange={(e) => handlePoolChange(e.target.value)}
                            className="form-select"
                        >
                            <option value="">— Choose a pool to see availability —</option>
                            {pools.map(p => (
                                <option key={p.id} value={p.id}>{p.name}{p.address ? ` — ${p.address}` : ''}</option>
                            ))}
                        </select>
                        {!selectedPool && (
                            <p style={{fontSize: '0.875rem', color: '#64748b', marginTop: '0.5rem'}}>Please select a pool above to view available dates and times.</p>
                        )}
                    </div>
                )}

                {/* Calendar (only shown once a pool is selected, or if no pools configured yet) */}
                {(selectedPool || !pools || pools.length === 0) && <>
                <div className="calendar-header"><button onClick={() => setCurrentDate(new Date(year, month - 1, 1))} className="nav-btn" aria-label="Previous month"><ChevronLeft /></button><h3 aria-live="polite">{monthName} {year}</h3><button onClick={() => setCurrentDate(new Date(year, month + 1, 1))} className="nav-btn" aria-label="Next month"><ChevronRight /></button></div>
                <div className="weekdays">{DAYS.map((d, i) => <div key={d} className={`weekday${getLessonTimesForDay(i).length === 0 ? ' blocked' : ''}`}>{d}</div>)}</div>
                <div className="days-grid">
                    {[...Array(firstDay)].map((_, i) => <div key={`e-${i}`} className="day-cell empty" />)}
                    {[...Array(daysInMonth)].map((_, i) => {
                        const day = i + 1, dateKey = `${year}-${month}-${day}`, date = new Date(year, month, day);
                        const todayDate = new Date(); todayDate.setHours(0,0,0,0);
                        const isPast = date < todayDate;
                        const isTodayDate = date.getFullYear() === todayDate.getFullYear() && date.getMonth() === todayDate.getMonth() && date.getDate() === todayDate.getDate();
                        const blocked = isDateBlocked(year, month, day, selectedPool);
                        const isConflictDay = reschedulingConflict && reschedulingConflict.date.getFullYear() === year && reschedulingConflict.date.getMonth() === month && reschedulingConflict.date.getDate() === day;
                        const isSelected = selectedDate && selectedDate.year === year && selectedDate.month === month && selectedDate.day === day;
                        
                        // Check if this day is in the same week as the conflict (for green highlighting)
                        let isInConflictWeek = false;
                        if (reschedulingConflict && !isConflictDay) {
                            const conflictDate = reschedulingConflict.date;
                            const conflictDayOfWeek = conflictDate.getDay();
                            const weekStart = new Date(conflictDate);
                            weekStart.setDate(conflictDate.getDate() - conflictDayOfWeek);
                            const weekEnd = new Date(weekStart);
                            weekEnd.setDate(weekStart.getDate() + 6);
                            isInConflictWeek = date >= weekStart && date <= weekEnd;
                        }
                        
                        // Active lessons within the day's listed times. A time booked at any pool counts, since
                        // the coach can only be in one place.
                        const dayTimesForCount = getLessonTimesForDate(year, month, day);
                        const bookedCount = getActiveLessons(dateKey).filter(l => dayTimesForCount.includes(l.time)).length;
                        const maxForDay = dayTimesForCount.length;
                        const totalBars = Math.min(bookedCount + 1, maxForDay);
                        
                        let cn = 'day-cell';
                        if (isPast) cn += ' past';
                        else if (isTodayDate) cn += ' today';
                        else if (blocked) cn += ' blocked';
                        if (isConflictDay && !isPast) cn += ' conflict-highlight';
                        else if (isInConflictWeek && !isPast && !blocked && !isTodayDate) cn += ' conflict-week';
                        if (isSelected && !isConflictDay) cn += ' selected';
                        
                        const canClick = !isPast && !isTodayDate && !blocked;
                        
                        const freeCount = maxForDay - bookedCount;
                        const status = isPast ? 'past' : isTodayDate ? 'today, unavailable' : blocked ? 'unavailable' : freeCount > 0 ? 'times available' : 'fully booked';
                        const label = `${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, ${status}${isConflictDay ? ', scheduling conflict' : ''}`;

                        return (
                            <button type="button" key={day} disabled={!canClick} aria-label={label} aria-pressed={!!isSelected} onClick={() => handleDateSelect(year, month, day)} className={cn}>
                                <div className="day-number">{day}</div>
                                {!isPast && !blocked && !isTodayDate && (
                                    <div className="slots-container" style={totalBars > 4 ? {gap: `${Math.max(1, Math.floor(9 / totalBars))}px`} : undefined}>
                                        {[...Array(totalBars)].map((_, j) => (
                                            <div key={j} className={`slot-bar ${j < bookedCount ? 'booked' : 'available'}`} style={totalBars > 4 ? {height: `${Math.max(2, Math.floor(24 / totalBars))}px`} : undefined} />
                                        ))}
                                    </div>
                                )}
                                {isConflictDay && !isPast && <div style={{fontSize: '0.65rem', color: '#dc2626', marginTop: '4px', fontWeight: 600}}>Conflict</div>}
                                {isTodayDate && <div style={{fontSize: '0.65rem', color: '#92400e', marginTop: '4px'}}>Today</div>}
                                {blocked && !isPast && !isTodayDate && !isConflictDay && <div style={{fontSize: '0.65rem', color: '#94a3b8', marginTop: '4px'}}>Unavailable</div>}
                                {lastAvailableDateKey === dateKey && !isPast && !blocked && !isTodayDate && <div className="last-day-note">Last day of lessons this year</div>}
                            </button>
                        );
                    })}
                </div>

                <div className="legend"><div className="legend-item"><div className="legend-bar" style={{background: '#cbd5e1'}}></div><span>Booked</span></div><div className="legend-item"><div className="legend-bar" style={{background: '#93c5fd'}}></div><span>Available</span></div></div>

                {showBookingForm && !reschedulingConflict && selectedDate && (() => {
                    const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(selectedDate.year, selectedDate.month, selectedDate.day).getDay()];
                    return (
                    <div className="booking-panel">
                        <h4>{bookingType === 'weekly' ? 'Weekly Lesson' : 'Single Lesson'} — {selectedTime} on {monthName} {selectedDate.day}, {selectedDate.year}</h4>
                        <div className="booking-dates">
                            <strong>Start Date:</strong> {startDateStr}
                            {bookingType === 'weekly' && lastLessonDate && <> &nbsp;|&nbsp; <strong>End Date:</strong> {endDateStr} &nbsp;|&nbsp; <strong>{weeklyCount} lesson(s)</strong></>}
                        </div>
                        <div className="booking-type-toggle"><button className={`booking-type-btn ${bookingType === 'weekly' ? 'active' : ''}`} aria-pressed={bookingType === 'weekly'} onClick={() => setBookingType('weekly')} style={{display: 'flex', flexDirection: 'column', alignItems: 'center'}}><span>Weekly ({weeklyCount})</span><span style={{fontSize: '0.75rem', fontWeight: 400, marginTop: '0.25rem'}}>{dayName}s, {new Date(selectedDate.year, selectedDate.month, selectedDate.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).replace(/(\w{3})/, '$1.')} - {lastLessonDate ? lastLessonDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).replace(/(\w{3})/, '$1.') : ''}</span></button><button className={`booking-type-btn ${bookingType === 'single' ? 'active' : ''}`} aria-pressed={bookingType === 'single'} onClick={() => setBookingType('single')} style={{display: 'flex', flexDirection: 'column', alignItems: 'center'}}><span>Single</span><span style={{fontSize: '0.75rem', fontWeight: 400, marginTop: '0.25rem'}}>{dayName}, {new Date(selectedDate.year, selectedDate.month, selectedDate.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).replace(/(\w{3})/, '$1.')}</span></button></div>
                        
                        {/* Returning User Lookup */}
                        <div style={{background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', padding: '1rem', marginBottom: '1rem'}}>
                            {!hasFamily && <div style={{fontSize: '0.875rem', color: '#0369a1'}}>🔄 <strong>Returning swimmer?</strong> Open the private link in your last confirmation email to fill this form in automatically.</div>}
                            {hasFamily && !lookupStatus && (
                                <div style={{display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between'}}>
                                    <span style={{fontSize: '0.875rem', fontWeight: 600, color: '#0369a1'}}>🔄 Welcome back!</span>
                                    <button onClick={lookupFamily} style={{padding: '0.625rem 1rem', background: '#0369a1', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 500, fontSize: '0.875rem', fontFamily: 'inherit'}}>Fill in my saved details</button>
                                </div>
                            )}
                            {lookupStatus === 'select' && lookupSwimmers.length > 1 && (
                                <div style={{marginTop: '0.75rem', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '8px', padding: '0.75rem'}}>
                                    <div style={{fontSize: '0.875rem', fontWeight: 600, color: '#92400e', marginBottom: '0.25rem'}}>Multiple swimmers found!</div>
                                    <div style={{fontSize: '0.75rem', color: '#92400e', marginBottom: '0.5rem'}}>Select 1 for private lesson, or 2 for group lesson</div>
                                    <div style={{fontSize: '0.8rem', color: '#475569', marginBottom: '0.75rem'}}>
                                        <strong>{lookupData.parentName}</strong>
                                    </div>
                                    <div style={{display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.75rem'}}>
                                        {lookupSwimmers.map((swimmer, idx) => {
                                            const isSelected = selectedSwimmerIndexes.includes(idx);
                                            const isDisabled = !isSelected && selectedSwimmerIndexes.length >= 2;
                                            return (
                                            <label key={idx} style={{
                                                display: 'flex', 
                                                alignItems: 'center', 
                                                gap: '0.5rem', 
                                                padding: '0.5rem 0.75rem',
                                                background: isSelected ? '#dbeafe' : 'white',
                                                border: `2px solid ${isSelected ? '#3b82f6' : '#e2e8f0'}`,
                                                borderRadius: '6px',
                                                cursor: isDisabled ? 'not-allowed' : 'pointer',
                                                opacity: isDisabled ? 0.5 : 1
                                            }}>
                                                <input 
                                                    type="checkbox" 
                                                    checked={isSelected}
                                                    disabled={isDisabled}
                                                    onChange={() => toggleSwimmerSelection(idx)}
                                                    style={{cursor: isDisabled ? 'not-allowed' : 'pointer'}}
                                                />
                                                <span style={{fontWeight: 500}}>{swimmer.name}</span>
                                                {swimmer.birthday && <span style={{color: '#64748b'}}>(age {calculateAge(swimmer.birthday)})</span>}
                                            </label>
                                            );
                                        })}
                                    </div>
                                    <div style={{display: 'flex', gap: '0.5rem', alignItems: 'center'}}>
                                        <button 
                                            onClick={confirmSwimmerSelection} 
                                            disabled={selectedSwimmerIndexes.length === 0}
                                            style={{padding: '0.375rem 0.75rem', background: selectedSwimmerIndexes.length > 0 ? '#059669' : '#94a3b8', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: selectedSwimmerIndexes.length > 0 ? 'pointer' : 'not-allowed', fontFamily: 'inherit'}}
                                        >{selectedSwimmerIndexes.length === 2 ? 'Use Both (Group)' : selectedSwimmerIndexes.length === 1 ? 'Use Selected (Private)' : 'Select Swimmer(s)'}</button>
                                        <button onClick={clearLookup} style={{padding: '0.375rem 0.75rem', background: '#64748b', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}>Cancel</button>
                                    </div>
                                </div>
                            )}
                            
                            {lookupStatus === 'found' && lookupData && (
                                <div style={{marginTop: '0.75rem', background: '#d1fae5', border: '1px solid #6ee7b7', borderRadius: '8px', padding: '0.75rem'}}>
                                    <div style={{fontSize: '0.875rem', fontWeight: 600, color: '#059669', marginBottom: '0.5rem'}}>✓ Found your info!</div>
                                    <div style={{fontSize: '0.8rem', color: '#475569', marginBottom: '0.5rem'}}>
                                        <strong>{lookupData.parentName}</strong> • {lookupData.swimmer1Name}{lookupData.swimmer2Name && `, ${lookupData.swimmer2Name}`}
                                    </div>
                                    <div style={{display: 'flex', gap: '0.5rem'}}>
                                        <button onClick={applyLookupData} style={{padding: '0.375rem 0.75rem', background: '#059669', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}>Use This Info</button>
                                        <button onClick={clearLookup} style={{padding: '0.375rem 0.75rem', background: '#64748b', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit'}}>Cancel</button>
                                    </div>
                                </div>
                            )}
                        </div>
                        
                        <div className="required-legend">Fields marked with a red <span className="req">*</span> are required.</div>
                        <div className="form-group"><label htmlFor="book-time">Time Slot <span className="req">*</span></label><select id="book-time" value={selectedTime} onChange={(e) => setSelectedTime(e.target.value)} className="form-select">{getAvailableTimes(selectedDate).length === 0 && <option value="">No times available on this day</option>}{getAvailableTimes(selectedDate).map(t => <option key={t} value={t}>{t}</option>)}</select><div className="field-hint">Lesson times become available as lessons are booked. If you'd like a time that isn't listed, please email <a href="mailto:coach.conor.mulligan@gmail.com" style={{color: '#1e40af'}}>Coach Conor</a>.</div></div>
                        <div className="form-group"><label htmlFor="book-type">Lesson Type <span className="req">*</span></label><select id="book-type" value={formData.lessonType} onChange={(e) => setFormData({...formData, lessonType: e.target.value})} className="form-select"><option value="private">Private (1 swimmer) - $40</option><option value="group">Group (2 swimmers) - $70</option></select></div>
                        <div className="name-row">
                            <div className="form-group"><label htmlFor="book-parent-first">Parent First Name <span className="req">*</span></label><input id="book-parent-first" autoComplete="given-name" required type="text" maxLength="80" value={formData.parentFirstName} onChange={(e) => setFormData({...formData, parentFirstName: e.target.value})} className="form-input" placeholder="First name" /></div>
                            <div className="form-group"><label htmlFor="book-parent-last">Parent Last Name <span className="req">*</span></label><input id="book-parent-last" autoComplete="family-name" required type="text" maxLength="80" value={formData.parentLastName} onChange={(e) => setFormData({...formData, parentLastName: e.target.value})} className="form-input" placeholder="Last name" /></div>
                        </div>
                        <div className="form-group"><label htmlFor="book-email">Email <span className="req">*</span></label><input id="book-email" autoComplete="email" required aria-invalid={!!formErrors.email} aria-describedby={formErrors.email ? 'book-email-error' : undefined} type="email" value={formData.email} onChange={(e) => { setFormData({...formData, email: e.target.value}); if (formErrors.email && validateEmail(e.target.value)) setFormErrors({...formErrors, email: null}); }} className={`form-input ${formErrors.email ? 'error' : ''}`} placeholder="example@email.com" />{formErrors.email && <div className="error-message" id="book-email-error" role="alert">{formErrors.email}</div>}</div>
                        <div className="form-group"><label htmlFor="book-phone">Phone Number <span className="req">*</span></label><input id="book-phone" autoComplete="tel" required aria-invalid={!!formErrors.phone} aria-describedby={formErrors.phone ? 'book-phone-error' : undefined} type="tel" value={formData.phone} onChange={(e) => { const f = formatPhoneNumber(e.target.value); setFormData({...formData, phone: f}); if (formErrors.phone && validatePhone(f)) setFormErrors({...formErrors, phone: null}); }} className={`form-input ${formErrors.phone ? 'error' : ''}`} placeholder="(555) 123-4567" />{formErrors.phone && <div className="error-message" id="book-phone-error" role="alert">{formErrors.phone}</div>}</div>
                        <div className="section-divider"><div className="section-title">Swimmer 1 Information</div><div className="form-group"><label htmlFor="book-swimmer1">Swimmer Name <span className="req">*</span></label><input id="book-swimmer1" required type="text" value={formData.swimmer1Name} onChange={(e) => setFormData({...formData, swimmer1Name: e.target.value})} className="form-input" placeholder="Enter swimmer name" /></div><div className="form-group"><label htmlFor="book-birthday1">Swimmer Birthday <span className="req">*</span></label><input id="book-birthday1" required type="date" value={formData.swimmer1Birthday} onChange={(e) => setFormData({...formData, swimmer1Birthday: e.target.value})} className="form-input" />{formData.swimmer1Birthday && <div style={{fontSize: '0.8rem', color: '#64748b', marginTop: '0.25rem'}}>Age: {calculateAge(formData.swimmer1Birthday)}</div>}</div></div>
                        {formData.lessonType === 'group' && <div className="section-divider"><div className="section-title">Swimmer 2 Information</div><div className="form-group"><label htmlFor="book-swimmer2">Swimmer Name <span className="req">*</span></label><input id="book-swimmer2" required type="text" value={formData.swimmer2Name} onChange={(e) => setFormData({...formData, swimmer2Name: e.target.value})} className="form-input" placeholder="Enter swimmer name" /></div><div className="form-group"><label htmlFor="book-birthday2">Swimmer Birthday <span className="req">*</span></label><input id="book-birthday2" required type="date" value={formData.swimmer2Birthday} onChange={(e) => setFormData({...formData, swimmer2Birthday: e.target.value})} className="form-input" />{formData.swimmer2Birthday && <div style={{fontSize: '0.8rem', color: '#64748b', marginTop: '0.25rem'}}>Age: {calculateAge(formData.swimmer2Birthday)}</div>}</div></div>}
                        <div className="btn-row"><button onClick={handleBookClick} disabled={!formData.parentFirstName.trim() || !formData.parentLastName.trim() || !formData.email || !formData.phone || !formData.swimmer1Name || !formData.swimmer1Birthday || (formData.lessonType === 'group' && (!formData.swimmer2Name || !formData.swimmer2Birthday))} className="btn btn-success">Book</button><button onClick={() => { resetForm(); setSelectedTime(''); setSelectedDate(null); clearLookup(); }} className="btn btn-secondary">Cancel</button></div>
                    </div>
                    );
                })()}

                {showConfirmModal && (
                    <Dialog label="Confirm booking" onEscape={() => { if (!isSaving) setShowConfirmModal(false); }}><h4>Confirm Booking</h4><p style={{marginBottom: '1rem', color: '#64748b'}}>Please review the information below before confirming.</p>
                        <div className="confirm-details">
                            {selectedPool && pools && pools.find(p => p.id === selectedPool) && (() => { const pool = pools.find(p => p.id === selectedPool); return <div className="confirm-row"><span className="confirm-label">Pool</span><span className="confirm-value">{pool.name}{pool.address && <><br/><span style={{fontSize: '0.8em', color: '#64748b'}}>{pool.address}</span></>}</span></div>; })()}
                            <div className="confirm-row"><span className="confirm-label">Booking Type</span><span className="confirm-value">{bookingType === 'weekly' ? `Weekly (${weeklyCount} lessons)` : 'Single Lesson'}</span></div>
                            <div className="confirm-row"><span className="confirm-label">Start Date</span><span className="confirm-value">{startDateStr}</span></div>
                            {bookingType === 'weekly' && lastLessonDate && <div className="confirm-row"><span className="confirm-label">End Date</span><span className="confirm-value">{endDateStr}</span></div>}
                            <div className="confirm-row"><span className="confirm-label">Time</span><span className="confirm-value">{selectedTime}</span></div>
                            <div className="confirm-row"><span className="confirm-label">Lesson Type</span><span className="confirm-value">{formData.lessonType === 'private' ? 'Private ($40)' : 'Group ($70)'}</span></div>
                            <div className="confirm-row"><span className="confirm-label">Parent</span><span className="confirm-value">{parentFullName}</span></div>
                            <div className="confirm-row"><span className="confirm-label">Swimmer(s)</span><span className="confirm-value">{formData.swimmer1Name} (Age: {calculateAge(formData.swimmer1Birthday)}){formData.swimmer2Name && <><br/>{formData.swimmer2Name} (Age: {calculateAge(formData.swimmer2Birthday)})</>}</span></div>
                            <div className="confirm-row"><span className="confirm-label">Contact</span><span className="confirm-value">{formData.email}<br/>{formData.phone}</span></div>
                        </div>
                        <div className="btn-row"><button onClick={confirmBooking} disabled={isSaving} className="btn btn-success">{isSaving ? 'Saving…' : 'Confirm Booking'}</button><button onClick={() => setShowConfirmModal(false)} disabled={isSaving} className="btn btn-secondary">Go Back</button></div>
                    </Dialog>
                )}

                {showSuccessModal && bookedDatesForCalendar.length > 0 && (
                    <Dialog label="Your lessons are booked" style={{textAlign: 'center'}} onEscape={() => { setShowSuccessModal(false); setBookedDatesForCalendar([]); }}>
                        <div style={{width: '60px', height: '60px', background: '#d1fae5', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem'}}>
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="3"><path d="M20 6L9 17l-5-5"/></svg>
                        </div>
                        <h4 style={{color: '#059669'}}>Your lessons are booked!</h4>
                        <p style={{color: '#475569', marginBottom: '1.5rem', lineHeight: 1.5, textAlign: 'left'}}>{emailFailed ? 'Your lessons are saved, but we could not send the confirmation email. Please save the dates below, or reach out to ' : 'An email has been sent confirming all the details of your upcoming lessons. If you do not see it, check your spam folder. Otherwise, reach out to '}<a href="mailto:coach.conor.mulligan@gmail.com" style={{color: '#1e40af', fontWeight: 600}}>Coach Conor</a>{emailFailed ? ' for a new confirmation.' : ' to confirm your lessons have been scheduled, or if any changes need to be made.'}</p>
                        
                        <div style={{background: '#f1f5f9', padding: '1rem', borderRadius: '10px', marginBottom: '1.5rem'}}>
                            <p style={{fontWeight: 600, marginBottom: '0.5rem', fontSize: '0.875rem'}}>Add to Calendar</p>
                            <button onClick={() => downloadICSFile(bookedDatesForCalendar, bookedDatesForCalendar[0].swimmerName)} style={{padding: '0.5rem 1.5rem', background: '#6366f1', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '0.875rem', fontFamily: 'inherit'}}>Download Calendar File (.ics)</button>
                            <p style={{fontSize: '0.75rem', color: '#64748b', marginTop: '0.5rem'}}>Works with Apple Calendar, Google Calendar, Outlook, and more</p>
                        </div>
                        
                        <button onClick={() => { setShowSuccessModal(false); setBookedDatesForCalendar([]); }} className="btn btn-success" style={{width: '100%'}}>Done</button>
                    </Dialog>
                )}

                {reschedulingConflict && (
                    <div className="reschedule-panel">
                        <h4>Scheduling Conflict</h4>
                        {reschedulingLessonInfo && <p style={{fontSize: '0.875rem', color: '#9a3412', marginBottom: '0.75rem'}}><strong>Lesson for:</strong> {reschedulingLessonInfo.swimmer1Name}{reschedulingLessonInfo.swimmer2Name && ` & ${reschedulingLessonInfo.swimmer2Name}`}</p>}

                        <p style={{fontSize: '0.95rem', color: '#7c2d12', marginBottom: '0.5rem'}}>
                            <strong>{reschedulingConflict.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}{reschedulingLessonInfo?.time ? ` at ${reschedulingLessonInfo.time.toLowerCase().replace(' ', '')}` : ''} is unavailable.</strong>
                        </p>
                        <p style={{fontSize: '0.875rem', color: '#64748b', marginBottom: '0.25rem'}}>The next available day and time has been preselected for you. You may keep this time, select a different date/time above, or skip this conflict.</p>
                        <p style={{fontSize: '0.875rem', color: '#64748b'}}>Green highlighted days are in the same week as the conflict.</p>
                        
                        {selectedDate && (
                            <>
                                <p style={{fontWeight: 600, marginTop: '1rem'}}>Selected: {new Date(selectedDate.year, selectedDate.month, selectedDate.day).toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}</p>
                                {getAvailableTimes(selectedDate).length > 0 ? (
                                    <>
                                        <div className="form-group" style={{marginTop: '1rem'}}>
                                            <label htmlFor="reschedule-time">Time:</label>
                                            <select id="reschedule-time" value={selectedTime} onChange={(e) => setSelectedTime(e.target.value)} className="form-select">
                                                {getAvailableTimes(selectedDate).map(t => <option key={t} value={t}>{t}</option>)}
                                            </select>
                                        </div>
                                        <div className="btn-row">
                                            <button onClick={() => selectedTime && handleRescheduleComplete(selectedTime)} disabled={!selectedTime || isSaving} className="btn btn-success">{isSaving ? 'Saving…' : 'Confirm Reschedule'}</button>
                                            <button onClick={handleSkipReschedule} disabled={isSaving} className="btn btn-secondary">Skip</button>
                                        </div>
                                    </>
                                ) : <p style={{color: '#dc2626', fontWeight: 600}}>All slots booked for this day. Select another date.</p>}
                            </>
                        )}
                        {!selectedDate && <button onClick={handleSkipReschedule} className="btn btn-secondary" style={{marginTop: '1rem'}}>Skip This Conflict</button>}
                        <p style={{fontSize: '0.75rem', color: '#9a3412', marginTop: '1rem'}}>Conflict {currentConflictIndex + 1} of {conflictDates.length}</p>
                    </div>
                )}

                {showSameDayWarning && (
                    <Dialog label="Multiple lessons on the same day">
                            <h4 className="warning">Multiple Lessons on Same Day</h4>
                            <p>You already have a lesson rescheduled for this day at <strong>{sameDayExistingTime}</strong>.</p>
                            <p style={{marginTop: '1rem', color: '#64748b'}}>Are you sure you want to schedule another lesson on the same day?</p>
                            <div className="btn-row">
                                <button onClick={() => { setShowSameDayWarning(false); }} className="btn btn-primary">Yes, Continue</button>
                                <button onClick={() => { setShowSameDayWarning(false); setSelectedDate(null); setSelectedTime(''); }} className="btn btn-secondary">Choose Different Day</button>
                            </div>
                    </Dialog>
                )}

                {showConflictModal && (
                    <Dialog label="Scheduling conflicts"><h4 className="warning">Scheduling Conflicts Detected</h4><p>Weekly lesson booked for non-conflicting dates. The following have conflicts:</p><div className="conflict-list">{conflictDates.map((c, i) => <div key={i} className="conflict-date">{c.dateString}</div>)}</div><p style={{fontSize: '0.875rem', marginBottom: '1rem'}}>Reschedule each conflicting date individually?</p><div className="btn-row"><button onClick={() => handleConflictResolution(false)} className="btn btn-primary">Reschedule Conflicts</button><button onClick={() => handleConflictResolution(true)} className="btn btn-secondary">Skip All</button></div></Dialog>
                )}

                </> /* end pool-gated calendar section */}
            </div>
        );
    };
