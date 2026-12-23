    const SwimLessonCalendar = ({ preselectedType, preselectedPool, autoBookWeekly, bookedLessons, cancelledLessons, bookLessons, familySchedule, isDateBlocked, getFirstAvailableDate, getClosestAvailableTo, dateWindowEnd, lessonTypeUpdate, weekdayTimeSettings, dateTimeSettings, pools, poolSettings, syncStudentFromLesson }) => {
        const [selectedPool, setSelectedPool] = useState('');
        const [currentDate, setCurrentDate] = useState(() => { const f = getFirstAvailableDate(); return new Date(f.getFullYear(), f.getMonth(), 1); });
        const [selectedDate, setSelectedDate] = useState(null);
        const [selectedTime, setSelectedTime] = useState('');
        const [conflictDates, setConflictDates] = useState([]);
        const [showConflictModal, setShowConflictModal] = useState(false);
        const [currentConflictIndex, setCurrentConflictIndex] = useState(0);
        const [reschedulingConflict, setReschedulingConflict] = useState(null);
        const [showBookingForm, setShowBookingForm] = useState(false);
        const [bookingType, setBookingType] = useState('weekly');
        const [showConfirmModal, setShowConfirmModal] = useState(false);
        const [formData, setFormData] = useState({ parentFirstName: '', parentLastName: '', swimmer1Name: '', swimmer1Birthday: '', swimmer2Name: '', swimmer2Birthday: '', email: '', phone: '', hasParent2: false, parent2Name: '', parent2Email: '', parent2Phone: '', familyNotes: '', lessonType: 'private' });
        const [formErrors, setFormErrors] = useState({});
        const [hasAutoSelected, setHasAutoSelected] = useState(false);
        const [lookupStatus, setLookupStatus] = useState(null); // 'found', 'select', null
        const [lookupData, setLookupData] = useState(null);
        const [lookupSwimmers, setLookupSwimmers] = useState([]); // All of this family's swimmers
        const [selectedSwimmerIndexes, setSelectedSwimmerIndexes] = useState([]); // Array of selected indexes (max 2)
        const [showSameDayWarning, setShowSameDayWarning] = useState(false);
        const [sameDayExistingTime, setSameDayExistingTime] = useState(null);
        // A weekly booking whose conflicts are being settled. Nothing in it is saved until the family
        // clicks the final Book button. { lessonInfo, start, slots }: `start` is the date they first
        // picked, and each slot is { year, month, day, time }, plus `isNew` if it replaces a conflict.
        const [pending, setPending] = useState(null);
        const [showReview, setShowReview] = useState(false);
        const [showSuccessModal, setShowSuccessModal] = useState(false);
        const [bookedDatesForCalendar, setBookedDatesForCalendar] = useState([]);
        const [isSaving, setIsSaving] = useState(false);
        const [bookingError, setBookingError] = useState('');
        const errorRef = React.useRef(null);
        const [emailFailed, setEmailFailed] = useState(false);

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

        // The first day with a free time at this pool, or null when there isn't one.
        // (getFirstAvailableDate falls back to today, which can never be booked.)
        const findOpening = (poolId) => {
            const first = getFirstAvailableDate(poolId);
            return isDateBlocked(first.getFullYear(), first.getMonth(), first.getDate(), poolId) ? null : first;
        };
        // Whether this pool has any lesson days ahead, booked or not
        const hasLessonDays = (poolId) => {
            const today = new Date();
            return [...Array(365)].some((_, i) => {
                const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i + 1);
                return !isDateBlocked(d.getFullYear(), d.getMonth(), d.getDate(), poolId);
            });
        };

        // Handle pool dropdown change: reset all selection state
        const handlePoolChange = (poolId) => {
            setSelectedPool(poolId);
            setSelectedDate(null);
            setSelectedTime('');
            setShowBookingForm(false);
            setConflictDates([]);
            setReschedulingConflict(null);
            setPending(null);
            if (poolId) {
                const firstAvail = getFirstAvailableDate(poolId);
                setCurrentDate(new Date(firstAvail.getFullYear(), firstAvail.getMonth(), 1));
            }
        };

        const getMonthData = (date) => ({ year: date.getFullYear(), month: date.getMonth(), firstDay: new Date(date.getFullYear(), date.getMonth(), 1).getDay(), daysInMonth: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() });
        const formatDateKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        const slotKey = (d) => `${d.year}-${d.month}-${d.day}`;
        // Times in the pending booking count as booked, so the same one can't be picked twice.
        const getActiveLessons = (dateKey) => {
            const active = (bookedLessons[dateKey] || []).filter(l => !cancelledLessons.has(`${dateKey}-${l.time}`));
            const picked = pending ? pending.slots.filter(d => slotKey(d) === dateKey && !active.some(l => l.time === d.time)) : [];
            return [...active, ...picked];
        };
        const validateEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
        const validatePhone = (p) => /^[\d\s\-\+\(\)]{10,}$/.test(p.replace(/\s/g, ''));
        const formatPhoneNumber = (v) => { const n = v.replace(/\D/g, ''); if (n.length <= 3) return n; if (n.length <= 6) return `(${n.slice(0, 3)}) ${n.slice(3)}`; return `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6, 10)}`; };

        // This family's lessons, known from their private link or from booking on this device.
        const hasFamily = Object.keys(familySchedule.booked).length > 0;

        // Offer to fill the form in with this family's saved details
        const lookupFamily = () => {
            const swimmersMap = {}; // key: swimmer name lowercase, value: swimmer data
            let parentInfo = { parentName: '', phone: '', email: '' };
            let mostRecentParentDate = null, parent2 = {}, parent2Date = null;
            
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
                        
                        if (lesson.parent2Name && (!parent2Date || lessonDate > parent2Date)) {
                            parent2Date = lessonDate;
                            parent2 = secondAdultOf(lesson);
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
                    parent2,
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
                    email: parentInfo.email,
                    parent2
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
                    hasParent2: !!lookupData.parent2.parent2Name,
                    parent2Name: '', parent2Email: '', parent2Phone: '',
                    ...lookupData.parent2,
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
        // Ask before leaving with a weekly booking that isn't finished, since none of it is saved.
        useEffect(() => {
            if (!pending) return;
            const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
            window.addEventListener('beforeunload', warn);
            return () => window.removeEventListener('beforeunload', warn);
        }, [!pending]);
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
                const firstAvailable = findOpening(selectedPool);
                if (!firstAvailable) return; // the notice about no open dates shows instead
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
                const existingRescheduled = pending.slots.find(d => d.isNew && slotKey(d) === dateKey);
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

        const resetForm = () => { setFormData({ parentFirstName: '', parentLastName: '', swimmer1Name: '', swimmer1Birthday: '', swimmer2Name: '', swimmer2Birthday: '', email: '', phone: '', hasParent2: false, parent2Name: '', parent2Email: '', parent2Phone: '', familyNotes: '', lessonType: preselectedType || 'private' }); setFormErrors({}); setBookingError(''); setShowBookingForm(false); setBookingType('weekly'); };

        // Save lessons for these dates ({ year, month, day, time }) and wait for the server to
        // confirm. Returns whether it worked; if not, nothing was booked and the parent is told.
        // `onTaken` is for handling times that someone else has just booked in some other way.
        const saveBookings = async (dates, lessonInfo, onTaken) => {
            if (dates.length === 0) return true;
            setIsSaving(true);
            setBookingError('');
            try {
                const booked = await bookLessons(dates.map(d => ({ dateKey: `${d.year}-${d.month}-${d.day}`, lesson: { ...lessonInfo, time: d.time } })));
                // Kept on the device until the email is sent (see changes.js).
                ChangeEmails.family.hold(booked.map(l => ({ lesson: l, from: null, to: { dateKey: l.dateKey, time: l.time } })), undefined, pools);
                return true;
            } catch (e) {
                console.error('Booking failed:', e);
                if (e instanceof SwimBookings.SlotTakenError) {
                    const when = e.slots.map(slot => {
                        const [y, m, d] = slot.dateKey.split('-').map(Number);
                        return `${new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} at ${slot.time}`;
                    }).join('; ');
                    if (onTaken) { onTaken(e.slots, when); return false; }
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
        const handleBookClick = () => { if (!selectedDate || !selectedTime) return; if (!validateEmail(formData.email)) { setFormErrors(e => ({...e, email: 'Please enter a valid email'})); return; } if (!validatePhone(formData.phone)) { setFormErrors(e => ({...e, phone: 'Please enter a valid phone number'})); return; } if (formData.hasParent2 && formData.parent2Phone && !validatePhone(formData.parent2Phone)) { setFormErrors(e => ({...e, parent2Phone: 'Please enter a valid phone number, or leave this blank'})); return; } if (formData.hasParent2 && formData.parent2Email && !validateEmail(formData.parent2Email)) { setFormErrors(e => ({...e, parent2Email: 'Please enter a valid email, or leave this blank'})); return; } setShowConfirmModal(true); };

        // Tell the family and Coach Conor what was booked
        const sendBookingEmails = async () => {
            setEmailFailed(false);
            const { failed } = await ChangeEmails.family.send();
            setEmailFailed(failed.length > 0);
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

            // Commas, semicolons and backslashes mean something in this kind of file
            const plain = (text) => text.replace(/[\\,;]/g, '\\$&').replace(/\s+/g, ' ');
            const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Swim for Life//Lessons//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
            dates.forEach((d, i) => lines.push(
                'BEGIN:VEVENT',
                `UID:swimforlife-${Date.now()}-${i}@swimforlife.com`,
                `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
                `DTSTART:${formatICSDate(d.year, d.month, d.day, d.time)}`,
                `DTEND:${formatICSEndDate(d.year, d.month, d.day, d.time)}`,
                `SUMMARY:${plain(`Swim Lesson - ${swimmerName}`)}`,
                ...(d.place ? [`LOCATION:${plain(d.place)}`] : []),
                `DESCRIPTION:${plain(`Swim lesson for ${swimmerName}. Bring a swimsuit, goggles and a towel.`)}`,
                // A reminder the day before
                'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${plain(`Swim lesson tomorrow for ${swimmerName}`)}`, 'TRIGGER:-P1D', 'END:VALARM',
                'END:VEVENT'
            ));
            lines.push('END:VCALENDAR');
            // Lines may be at most 75 bytes; a longer one continues on the next line after a space
            const fold = (line) => {
                const parts = [''];
                let size = 0;
                for (const letter of line) {
                    const bytes = new TextEncoder().encode(letter).length;
                    if (size + bytes > 74) { parts.push(''); size = 0; }
                    parts[parts.length - 1] += letter;
                    size += bytes;
                }
                return parts.join('\r\n ');
            };
            return lines.map(fold).join('\r\n') + '\r\n';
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
            const pool = (pools || []).find(p => p.id === lessonInfo.poolId);
            const place = pool ? [pool.name, pool.address].filter(Boolean).join(', ') : '';
            setBookedDatesForCalendar(dates.map(d => ({ ...d, place, swimmerName: lessonInfo.swimmer1Name + (lessonInfo.swimmer2Name ? ' & ' + lessonInfo.swimmer2Name : '') })));
            setShowSuccessModal(true);
        };

        // Nothing is emailed or shown as booked until the server has confirmed the save.
        const confirmBooking = async () => {
            if (isSaving) return;
            const lessonInfo = { time: selectedTime, parentName: parentFullName, swimmer1Name: formData.swimmer1Name, swimmer1Birthday: formData.swimmer1Birthday, email: formData.email, phone: formData.phone, lessonType: formData.lessonType, price: formData.lessonType === 'private' ? 40 : 70, poolId: selectedPool };
            if (formData.hasParent2) Object.assign(lessonInfo, secondAdultOf(formData));
            if (formData.familyNotes.trim()) lessonInfo.familyNotes = formData.familyNotes.trim();
            if (formData.lessonType === 'group') { lessonInfo.swimmer2Name = formData.swimmer2Name; lessonInfo.swimmer2Birthday = formData.swimmer2Birthday; }

            if (bookingType === 'single') {
                const singleDate = [{ year: selectedDate.year, month: selectedDate.month, day: selectedDate.day, time: selectedTime }];
                const saved = await saveBookings(singleDate, lessonInfo);
                setShowConfirmModal(false);
                if (!saved) return;
                if (syncStudentFromLesson) syncStudentFromLesson(lessonInfo);
                sendBookingEmails();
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

                if (conflicts.length > 0) {
                    // Settle these first; bookPending then books every week together
                    setShowConfirmModal(false);
                    setBookingError('');
                    setPending({ lessonInfo, start: { date: selectedDate, time: selectedTime }, slots: bookedDates });
                    setConflictDates(conflicts); setCurrentConflictIndex(0); setShowConflictModal(true);
                    return;
                }
                const saved = await saveBookings(bookedDates, lessonInfo);
                setShowConfirmModal(false);
                if (!saved) return;
                if (syncStudentFromLesson) syncStudentFromLesson(lessonInfo);
                sendBookingEmails();
                showBookingSuccess(bookedDates, lessonInfo);
                setSelectedDate(null); setSelectedTime(''); resetForm();
            }
        };

        const endPending = () => { setPending(null); setShowReview(false); setConflictDates([]); setCurrentConflictIndex(0); setReschedulingConflict(null); };
        // Opens a conflict with the closest open time already picked. After the last one, shows
        // everything that will be booked for a final OK. `slots` is what has been picked so far.
        const goToConflict = (index, slots, conflicts = conflictDates) => {
            const conflict = conflicts[index] || null;
            setShowConflictModal(false);
            setBookingError('');
            setCurrentConflictIndex(index);
            setReschedulingConflict(conflict);
            const closest = conflict && getClosestAvailableTo(conflict.date, selectedPool, slots);
            setSelectedDate(closest ? { year: closest.year, month: closest.month, day: closest.day } : null);
            setSelectedTime(closest ? closest.time : '');
            if (conflict) setCurrentDate(closest ? new Date(closest.year, closest.month, 1) : new Date(conflict.date.getFullYear(), conflict.date.getMonth(), 1));
            else if (slots.length > 0) setShowReview(true);
            else startOver();
        };
        const useNewTime = () => {
            const slots = [...pending.slots, { ...selectedDate, time: selectedTime, isNew: true }];
            setPending({ ...pending, slots });
            goToConflict(currentConflictIndex + 1, slots);
        };
        const skipConflict = () => goToConflict(currentConflictIndex + 1, pending.slots);
        // Back to the booking form, with everything still filled in
        const startOver = () => {
            const { date, time } = pending.start;
            endPending();
            setBookingError('');
            setCurrentDate(new Date(date.year, date.month, 1));
            setSelectedDate(date);
            setSelectedTime(time);
        };
        const pendingSlots = pending ? [...pending.slots].sort((a, b) => new Date(a.year, a.month, a.day) - new Date(b.year, b.month, b.day)) : [];
        // Books every week at once. If someone else has just booked one of the times, nothing is
        // saved: the other choices are kept, and those times become the conflicts to settle.
        const bookPending = async () => {
            if (isSaving) return;
            const { lessonInfo } = pending;
            const onTaken = (taken, when) => {
                const slots = pending.slots.filter(d => !taken.some(t => t.dateKey === slotKey(d) && t.time === d.time));
                const conflicts = taken.map(({ dateKey, time }) => { const [y, m, d] = dateKey.split('-').map(Number), date = new Date(y, m, d); return { date, dateString: date.toLocaleDateString(), dateKey, time }; });
                setPending({ ...pending, slots });
                setConflictDates(conflicts);
                setShowReview(false);
                goToConflict(0, [...slots, ...conflicts.map(c => ({ year: c.date.getFullYear(), month: c.date.getMonth(), day: c.date.getDate(), time: c.time }))], conflicts);
                setBookingError(`Someone else just booked ${when}. Nothing is booked yet, and your other choices are saved below. Please choose another time or skip it.`);
            };
            if (!(await saveBookings(pendingSlots, lessonInfo, onTaken))) return;
            if (syncStudentFromLesson) syncStudentFromLesson(lessonInfo);
            sendBookingEmails();
            showBookingSuccess(pendingSlots, lessonInfo);
            endPending();
            resetForm();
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

        // Shown in place of a calendar with nothing to pick. Never while a form or a conflict is
        // open, so nobody loses what they are in the middle of.
        const noOpenings = selectedPool && !pending && !showBookingForm && !findOpening(selectedPool);
        const noOpeningsNotice = () => {
            const pool = pools.find(p => p.id === selectedPool), name = pool ? pool.name : 'this pool';
            const others = pools.filter(p => p.id !== selectedPool && findOpening(p.id));
            return (
                <div className="calendar-notice" role="status">
                    {hasLessonDays(selectedPool)
                        ? <p><strong>Every lesson at {name} is booked right now.</strong> Times sometimes open up, so please check back.</p>
                        : <p><strong>No lesson dates are open at {name} right now.</strong> Lessons run in the summer, and dates appear here once the schedule is set.</p>}
                    <p>Questions? Call or text Coach Conor at <a href="tel:+19196951534">919-695-1534</a>, or send an <a href="mailto:coach.conor.mulligan@gmail.com">email</a>.</p>
                    {others.map(p => <button type="button" key={p.id} className="btn btn-primary" onClick={() => handlePoolChange(p.id)}>See dates at {p.name}</button>)}
                </div>
            );
        };

        return (
            <div className="calendar-container">
                {hasFamily && <p className="lessons-link">Already booked? <a href="?lessons">See or change your lessons</a></p>}
                {bookingError && !showReview && <div className="booking-error" role="alert" ref={errorRef}>{bookingError}</div>}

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
                {noOpenings ? noOpeningsNotice() : <>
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
                                {blocked && !isPast && !isTodayDate && !isConflictDay && <div className="unavailable-note">Unavailable</div>}
                                {lastAvailableDateKey === dateKey && !isPast && !blocked && !isTodayDate && <div className="last-day-note">Last day of lessons this year</div>}
                            </button>
                        );
                    })}
                </div>

                <div className="legend"><div className="legend-item"><div className="legend-bar" style={{background: '#cbd5e1'}}></div><span>Booked</span></div><div className="legend-item"><div className="legend-bar" style={{background: '#93c5fd'}}></div><span>Available</span></div><div className="legend-item phone-only"><span className="legend-day">15</span><span>Unavailable</span></div></div>
                </>}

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
                        {!formData.hasParent2 && <button type="button" className="add-adult" onClick={() => setFormData({...formData, hasParent2: true})}>+ Add another parent or caregiver <span className="optional">(optional)</span></button>}
                        {formData.hasParent2 && <div className="section-divider">
                            <div className="section-title">Other Parent or Caregiver</div>
                            <p className="field-hint" style={{margin: '-0.5rem 0 1rem'}}>For Coach Conor's records. Lesson emails go only to the first parent.</p>
                            <NameInputs id="book-parent2" firstRequired lastHint="(optional)" value={formData.parent2Name} onChange={(name) => setFormData({...formData, parent2Name: name})} />
                            <div className="form-group"><label htmlFor="book-parent2-phone">Phone Number <span className="optional">(optional)</span></label><input id="book-parent2-phone" autoComplete="off" aria-invalid={!!formErrors.parent2Phone} aria-describedby={formErrors.parent2Phone ? 'book-parent2-phone-error' : undefined} type="tel" value={formData.parent2Phone} onChange={(e) => { setFormData({...formData, parent2Phone: formatPhoneNumber(e.target.value)}); setFormErrors({...formErrors, parent2Phone: null}); }} className={`form-input ${formErrors.parent2Phone ? 'error' : ''}`} placeholder="(555) 123-4567" />{formErrors.parent2Phone && <div className="error-message" id="book-parent2-phone-error" role="alert">{formErrors.parent2Phone}</div>}</div>
                            <div className="form-group"><label htmlFor="book-parent2-email">Email <span className="optional">(optional)</span></label><input id="book-parent2-email" autoComplete="off" maxLength="200" aria-invalid={!!formErrors.parent2Email} aria-describedby={formErrors.parent2Email ? 'book-parent2-email-error' : undefined} type="email" value={formData.parent2Email} onChange={(e) => { setFormData({...formData, parent2Email: e.target.value}); setFormErrors({...formErrors, parent2Email: null}); }} className={`form-input ${formErrors.parent2Email ? 'error' : ''}`} placeholder="example@email.com" />{formErrors.parent2Email && <div className="error-message" id="book-parent2-email-error" role="alert">{formErrors.parent2Email}</div>}</div>
                            <button type="button" className="add-adult" onClick={() => { setFormData({...formData, hasParent2: false, parent2Name: '', parent2Email: '', parent2Phone: ''}); setFormErrors({...formErrors, parent2Phone: null, parent2Email: null}); }}>Remove this person</button>
                        </div>}
                        <div className="section-divider"><div className="section-title">Swimmer 1 Information</div><NameInputs id="book-swimmer1" label="Swimmer " firstRequired lastHint="(optional)" value={formData.swimmer1Name} onChange={(name) => setFormData({...formData, swimmer1Name: name})} /><div className="form-group"><label htmlFor="book-birthday1">Swimmer Birthday <span className="req">*</span></label><input id="book-birthday1" required type="date" value={formData.swimmer1Birthday} onChange={(e) => setFormData({...formData, swimmer1Birthday: e.target.value})} className="form-input" />{formData.swimmer1Birthday && <div style={{fontSize: '0.8rem', color: '#64748b', marginTop: '0.25rem'}}>Age: {calculateAge(formData.swimmer1Birthday)}</div>}</div></div>
                        {formData.lessonType === 'group' && <div className="section-divider"><div className="section-title">Swimmer 2 Information</div><NameInputs id="book-swimmer2" label="Swimmer " firstRequired lastHint="(optional)" value={formData.swimmer2Name} onChange={(name) => setFormData({...formData, swimmer2Name: name})} /><div className="form-group"><label htmlFor="book-birthday2">Swimmer Birthday <span className="req">*</span></label><input id="book-birthday2" required type="date" value={formData.swimmer2Birthday} onChange={(e) => setFormData({...formData, swimmer2Birthday: e.target.value})} className="form-input" />{formData.swimmer2Birthday && <div style={{fontSize: '0.8rem', color: '#64748b', marginTop: '0.25rem'}}>Age: {calculateAge(formData.swimmer2Birthday)}</div>}</div></div>}
                        <div className="section-divider"><div className="form-group">
                            <label htmlFor="book-notes">Anything Coach Conor should know? <span className="optional">(optional)</span></label>
                            <textarea id="book-notes" rows="3" maxLength="500" aria-describedby="book-notes-hint" value={formData.familyNotes} onChange={(e) => setFormData({...formData, familyNotes: e.target.value})} className="form-input" />
                            <div className="field-hint" id="book-notes-hint">Swimming experience, goals, or anything else that would help him plan the first lesson.</div>
                        </div></div>
                        <div className="btn-row"><button onClick={handleBookClick} disabled={!formData.parentFirstName.trim() || !formData.parentLastName.trim() || !formData.email || !formData.phone || !formData.swimmer1Name || !formData.swimmer1Birthday || (formData.hasParent2 && !formData.parent2Name) || (formData.lessonType === 'group' && (!formData.swimmer2Name || !formData.swimmer2Birthday))} className="btn btn-success">Book</button><button onClick={() => { resetForm(); setSelectedTime(''); setSelectedDate(null); clearLookup(); }} className="btn btn-secondary">Cancel</button></div>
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
                            {formData.hasParent2 && <div className="confirm-row"><span className="confirm-label">Other Adult</span><span className="confirm-value" style={{whiteSpace: 'pre-line'}}>{secondAdultText(formData)}</span></div>}
                            {formData.familyNotes.trim() && <div className="confirm-row"><span className="confirm-label">Note</span><span className="confirm-value" style={{whiteSpace: 'pre-line', overflowWrap: 'anywhere'}}>{formData.familyNotes.trim()}</span></div>}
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
                            <p style={{fontSize: '0.75rem', color: '#64748b', marginTop: '0.5rem'}}>Includes the pool's address and a reminder the day before. Works with Apple Calendar, Google Calendar, Outlook, and more. Google Calendar may use its own reminder settings instead.</p>
                        </div>
                        
                        <button onClick={() => { setShowSuccessModal(false); setBookedDatesForCalendar([]); }} className="btn btn-success" style={{width: '100%'}}>Done</button>
                        <p style={{marginTop: '1rem', fontSize: '0.9rem'}}><a href="?lessons" style={{color: '#1e40af', fontWeight: 600}}>See or change your lessons</a></p>
                    </Dialog>
                )}

                {reschedulingConflict && (
                    <div className="reschedule-panel">
                        <h4>Scheduling Conflict</h4>
                        <p style={{fontSize: '0.875rem', color: '#9a3412', marginBottom: '0.75rem'}}><strong>Lesson for:</strong> {pending.lessonInfo.swimmer1Name}{pending.lessonInfo.swimmer2Name && ` & ${pending.lessonInfo.swimmer2Name}`}</p>

                        <p style={{fontSize: '0.95rem', color: '#7c2d12', marginBottom: '0.5rem'}}>
                            <strong>{reschedulingConflict.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}{` at ${(reschedulingConflict.time || pending.lessonInfo.time).toLowerCase().replace(' ', '')}`} is unavailable.</strong>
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
                                            <button onClick={useNewTime} disabled={!selectedTime} className="btn btn-success">Use This Time</button>
                                            <button onClick={skipConflict} className="btn btn-secondary">Skip</button>
                                        </div>
                                    </>
                                ) : <p style={{color: '#dc2626', fontWeight: 600}}>All slots booked for this day. Select another date.</p>}
                            </>
                        )}
                        {!selectedDate && <button onClick={skipConflict} className="btn btn-secondary" style={{marginTop: '1rem'}}>Skip This Conflict</button>}
                        <p style={{fontSize: '0.75rem', color: '#9a3412', marginTop: '1rem'}}>Conflict {currentConflictIndex + 1} of {conflictDates.length}. Nothing is booked until the last step.</p>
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

                {showConflictModal && pending && (
                    <Dialog label="Scheduling conflicts"><h4 className="warning">Scheduling Conflicts Detected</h4><p><strong>Nothing is booked yet.</strong> These dates are not available at {pending.lessonInfo.time}:</p><div className="conflict-list">{conflictDates.map((c, i) => <div key={i} className="conflict-date">{c.dateString}</div>)}</div><p style={{fontSize: '0.875rem', marginBottom: '1rem'}}>Choose another time for each one, or skip them? You can check everything before booking.</p><div className="btn-row"><button onClick={() => goToConflict(0, pending.slots)} className="btn btn-primary">Reschedule Conflicts</button><button onClick={() => goToConflict(conflictDates.length, pending.slots)} className="btn btn-secondary">Skip All</button></div></Dialog>
                )}

                {showReview && pending && (
                    <Dialog label="Book these lessons">
                        <h4>Book {pendingSlots.length === 1 ? 'This Lesson' : `These ${pendingSlots.length} Lessons`}?</h4>
                        <p><strong>Nothing is booked yet.</strong> Please check the dates below, then book.</p>
                        {bookingError && <div className="booking-error" role="alert" style={{margin: '1rem 0 0'}}>{bookingError}</div>}
                        <div className="conflict-list review-list">{pendingSlots.map(d => <div key={`${slotKey(d)}-${d.time}`} className="conflict-date">{new Date(d.year, d.month, d.day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} at {d.time}{d.isNew && <strong> (new time)</strong>}</div>)}</div>
                        <div className="btn-row"><button onClick={bookPending} disabled={isSaving} className="btn btn-success">{isSaving ? 'Saving…' : pendingSlots.length === 1 ? 'Book This Lesson' : `Book These ${pendingSlots.length} Lessons`}</button><button onClick={startOver} disabled={isSaving} className="btn btn-secondary">Start Over</button></div>
                    </Dialog>
                )}

                </> /* end pool-gated calendar section */}
            </div>
        );
    };
