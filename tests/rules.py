#!/usr/bin/env python3
"""Tests firestore.rules on Google's practice database (the Firestore emulator).

    python3 tests/rules.py                      test firestore.rules
    RULES=other.rules python3 tests/rules.py    test another copy of the rules

Needs Python and Java 25. The first run downloads the emulator (140 MB) from Google.
Exits with an error if any test fails.

Nothing here can reach the live database. Every request goes to 127.0.0.1, to an emulator started
just for this run, under a made-up project. Names starting with "demo-" never belong to a real one.
"""
import base64
import hashlib
import itertools
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

TESTS = Path(__file__).resolve().parent
RULES = Path(os.environ.get('RULES', TESTS.parent / 'firestore.rules')).read_text('utf-8')
VERSION = 'cloud-firestore-emulator-v1.23.0.jar'
JAR = Path.home() / '.cache/swim-for-life' / VERSION
DOWNLOAD = f'https://storage.googleapis.com/firebase-preview-drop/emulator/{VERSION}'
SHA256 = '05fc86a1b77fd2c2cb145b54a23755a48fdd990699aff2916b8d560bff55867a'
DOCS = 'projects/demo-swim-for-life/databases/(default)/documents'
ON_GITHUB = os.environ.get('GITHUB_ACTIONS') == 'true'

NOW = object()  # the time the save reaches the database
DELETE = object()
# The emulator uses today's real date, so lessons are far ahead. 2083 has the same weekdays as 2027.
YEAR = 2083
FAMILY, OTHER_FAMILY = 'a' * 48, 'b' * 48
POOL, POOL_B = 'pool-a', 'pool-b'
OPEN = {'weekdayTimeSettings': {}, 'dateWindowStart': f'{YEAR}-06-07', 'dateWindowEnd': f'{YEAR}-08-28', 'blockedDates': [], 'blockedWeekdays': []}
SITE = {'blockedDates': [], 'blockedWeekdays': [], 'dateWindowStart': '', 'dateWindowEnd': ''}


# ---- The practice database ----------------------------------------------------------------
def get_emulator():
    if not JAR.exists():
        print('Downloading the Firestore emulator...', flush=True)
        JAR.parent.mkdir(parents=True, exist_ok=True)
        partial = JAR.with_suffix('.part')
        urllib.request.urlretrieve(DOWNLOAD, partial)
        partial.rename(JAR)
    if hashlib.sha256(JAR.read_bytes()).hexdigest() != SHA256:
        JAR.unlink()
        sys.exit('The emulator download was damaged, so it was deleted. Please run this again.')


def request(method, path, body=None, user=None):
    """Sends a request to the emulator. Returns (status, reply)."""
    headers = {'Content-Type': 'application/json', **({'Authorization': f'Bearer {user}'} if user else {})}
    data = None if body is None else json.dumps(body).encode()
    try:
        with LOCAL.open(urllib.request.Request(f'http://127.0.0.1:{PORT}/{path}', data, headers, method=method), timeout=30) as reply:
            return reply.status, json.loads(reply.read() or '{}')
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or '{}')


def sign_in(email, verified=True):
    part = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')
    return f"{part({'alg': 'none', 'typ': 'JWT'})}.{part({'sub': 'someone', 'user_id': 'someone', 'aud': 'demo-swim-for-life', 'iat': 0, 'email': email, 'email_verified': verified})}."


VISITOR = None
ADMIN = sign_in('coach.conor.mulligan@gmail.com')
SETUP = 'owner'  # skips the rules, for setting up a test


def encode(v):
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, str): return {'stringValue': v}
    if isinstance(v, datetime): return {'timestampValue': v.isoformat().replace('+00:00', 'Z')}
    if isinstance(v, list): return {'arrayValue': {'values': [encode(x) for x in v]}}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: encode(x) for k, x in v.items()}}}
    raise TypeError(v)


def write(path, data, update=False):
    """One write, as the site would send it: a set, an update of some fields, or a delete."""
    if data is DELETE:
        return {'delete': f'{DOCS}/{path}'}
    fields = {k: encode(v) for k, v in data.items() if v is not NOW}
    w = {'update': {'name': f'{DOCS}/{path}', 'fields': fields},
         'updateTransforms': [{'fieldPath': k, 'setToServerValue': 'REQUEST_TIME'} for k, v in data.items() if v is NOW]}
    if update:
        w |= {'updateMask': {'fieldPaths': list(fields)}, 'currentDocument': {'exists': True}}
    return w


def save(user, *writes):
    return request('POST', f'v1/{DOCS}:commit', {'writes': writes}, user)


def answer(result):
    status, reply = result
    if status == 200:
        return True
    if status == 403:
        return False
    raise AssertionError(f'The database could not answer: {status} {reply}')


def allowed(result, what):
    if not answer(result):
        raise AssertionError(f'Should be allowed, but was refused: {what}\n{result[1]["error"]["message"].strip()[-300:]}')


def refused(result, what):
    if answer(result):
        raise AssertionError(f'Should be refused, but was allowed: {what}')


def read(user, path):
    return request('GET', f'v1/{DOCS}/{path}', user=user)


def list_all(user, collection, everywhere=False):
    return request('POST', f'v1/{DOCS}:runQuery', {'structuredQuery': {'from': [{'collectionId': collection, 'allDescendants': everywhere}]}}, user)


# ---- Lessons ------------------------------------------------------------------------------
def key(day):  # the site's own dateKey, with months counted from 0
    return f'{day.year}-{day.month - 1}-{day.day}'


def slot(on, time='4:00 PM', pool=POOL, **changes):
    data = {'dateKey': key(on), 'time': time, 'day': on.isoformat(), 'poolId': pool, 'createdAt': NOW, **changes}
    return write(f"swimSlots/{data['dateKey']}_{data['time']}", {k: v for k, v in data.items() if v is not None})


def owner(day, time='4:00 PM', family=FAMILY, lesson='lesson-1'):
    return write(f'swimSlotOwners/{key(day)}_{time}', {'familyId': family, 'bookingId': lesson})


def details(day, time='4:00 PM', pool=POOL, **changes):
    return {'dateKey': key(day), 'time': time, 'cancelled': False, 'createdAt': NOW, 'parentName': 'Pat Smith', 'email': 'smith@example.com',
            'phone': '(919) 555-0123', 'swimmer1Name': 'Amy Smith', 'swimmer1Birthday': '2019-03-04', 'lessonType': 'private', 'price': 40, 'poolId': pool, **changes}


def booking(day, time='4:00 PM', pool=POOL, family=FAMILY, lesson=None, **changes):
    """Everything the site saves for one new lesson. Each gets its own id unless one is given."""
    lesson = lesson or f'new-{next(numbers)}'
    return [slot(day, time, pool), owner(day, time, family, lesson),
            write(f'swimFamilies/{family}/swimBookings/{lesson}', details(day, time, pool, **changes))]


def update(changes, family=FAMILY, lesson='lesson-1'):
    return write(f'swimFamilies/{family}/swimBookings/{lesson}', {'changedAt': NOW, **changes}, update=True)


def free(day, time='4:00 PM'):
    return [write(f'swimSlots/{key(day)}_{time}', DELETE), write(f'swimSlotOwners/{key(day)}_{time}', DELETE)]


def cancel(day, time='4:00 PM', family=FAMILY):
    return [*free(day, time), update({'cancelled': True, 'cancelledBy': 'family'}, family)]


def move(old, new, time='4:00 PM', pool=POOL, old_time='4:00 PM'):
    return [*free(old, old_time), slot(new, time, pool), owner(new, time), update({'dateKey': key(new), 'time': time, 'movedFrom': f'{key(old)}_{old_time}'})]


def settings(pools=None, site=SITE, is_open=True):
    result = save(SETUP, write('swimLessons/bookingStatus', {'open': is_open}), write('swimLessons/settings', site),
                  write('swimLessons/poolSettings', {'data': {POOL: OPEN, POOL_B: {**OPEN, 'weekdayTimeSettings': {str(i): ['9:00 AM'] for i in range(7)}}} if pools is None else pools}))
    assert result[0] == 200, result


def put_lesson(day, time='4:00 PM', **more):
    result = save(SETUP, *booking(day, time, lesson='lesson-1', **more))
    assert result[0] == 200, result


MONDAY, TUESDAY = date(YEAR, 6, 7), date(YEAR, 6, 8)
tests = []
numbers = itertools.count(1)


def test(name):
    return lambda run: tests.append((name, run))


# ---- The tests ----------------------------------------------------------------------------
@test('A family can book an offered time, and nobody can take it from them')
def _():
    allowed(save(VISITOR, *booking(MONDAY)), 'an offered time')
    refused(save(VISITOR, *booking(MONDAY, family=OTHER_FAMILY)), 'a time that is already taken')
    allowed(save(VISITOR, *booking(MONDAY, '3:30 PM', lessonType='group', price=70, swimmer2Name='Ben Smith', swimmer2Birthday='2020-01-02')), 'a group lesson')


@test('The rules offer exactly the times that the calendar does')
def _():
    table = json.loads((TESTS / 'offered.json').read_text('utf-8').replace('2027', str(YEAR)))
    settings({POOL: table['pool']}, table['site'])
    every_time = sorted({t for times in table['offered'].values() for t in times} | {'8:00 AM'})
    day = date(YEAR, 6, 1)
    while day <= date(YEAR, 7, 5):
        for t in every_time:
            check = allowed if t in table['offered'].get(day.isoformat(), []) else refused
            check(save(VISITOR, *booking(day, t)), f'{day:%A, %B} {day.day} at {t}')
        day += timedelta(1)


@test('Each year has its own dates and weekly times, and a year without any uses the general ones')
def _():
    next_monday = date(YEAR + 1, 6, 5)
    year = lambda y, *times: {'dateWindowStart': f'{y}-06-01', 'dateWindowEnd': f'{y}-08-28', 'weekdayTimeSettings': {'1': list(times)}}
    settings({POOL: {**OPEN, **year(YEAR + 1, '9:00 AM'), 'years': {str(YEAR): year(YEAR, '10:00 AM'), str(YEAR + 1): year(YEAR + 1, '9:00 AM')}}})
    allowed(save(VISITOR, *booking(MONDAY, '10:00 AM')), "this year's time")
    refused(save(VISITOR, *booking(MONDAY, '9:00 AM')), "next year's time, this year")
    allowed(save(VISITOR, *booking(next_monday, '9:00 AM')), "next year's time")
    refused(save(VISITOR, *booking(next_monday, '10:00 AM')), "this year's time, next year")
    refused(save(VISITOR, *booking(date(YEAR + 2, 6, 11), '9:00 AM')), 'a year with no dates yet')
    settings({POOL: {**OPEN, 'years': {str(YEAR + 1): {'dateWindowStart': '1900-01-01', 'dateWindowEnd': '1900-01-01', 'weekdayTimeSettings': {}}}}})
    allowed(save(VISITOR, *booking(MONDAY + timedelta(7))), 'a year that uses the general dates')
    refused(save(VISITOR, *booking(next_monday)), 'a year that was closed')


@test('Twelve weekly lessons with everything filled in can be booked at once, all or nothing')
def _():
    # As much as a booking can hold, with a full summer of settings to check it against
    pool = {**OPEN, 'weekdayTimeSettings': {str(i): ['9:00 AM', '9:30 AM', '10:00 AM', '10:30 AM', '11:00 AM', '4:00 PM'] for i in range(7)},
            'dateTimeSettings': {f'{YEAR}-4-{d}': ['4:00 PM'] for d in range(1, 31)}, 'blockedDates': [f'{YEAR}-3-{d}' for d in range(1, 31)]}
    pool['years'] = {str(YEAR): {k: pool[k] for k in ('weekdayTimeSettings', 'dateWindowStart', 'dateWindowEnd')}}
    settings({POOL: pool})
    full = {'lessonType': 'group', 'price': 70, 'swimmer2Name': 'Ben Smith', 'swimmer2Birthday': '2020-01-02', 'parent2Name': 'Sam Smith',
            'parent2Email': 'sam@example.com', 'parent2Phone': '(919) 555-0124', 'familyNotes': 'x' * 500}
    weeks = lambda first: [w for i in range(12) for w in booking(first + timedelta(7 * i), **full)]
    refused(save(VISITOR, *weeks(MONDAY + timedelta(7))), 'twelve weeks when the last is after the pool closes')
    assert read(SETUP, f'swimSlots/{key(MONDAY + timedelta(7))}_4:00%20PM')[0] == 404, 'Part of a refused booking was saved.'
    allowed(save(VISITOR, *weeks(MONDAY)), 'twelve weeks')


@test('A time must be for a real pool, and the same one as the lesson')
def _():
    refused(save(VISITOR, *booking(MONDAY, pool='made-up')), 'a pool that does not exist')
    refused(save(VISITOR, *booking(MONDAY, pool='')), 'no pool')
    allowed(save(VISITOR, *booking(MONDAY, '9:00 AM', pool=POOL_B)), "a time at the pool that offers it")
    refused(save(VISITOR, *booking(TUESDAY, '9:00 AM', pool=POOL)), "another pool's time")
    slot_b = [slot(TUESDAY, '9:00 AM', POOL_B), *booking(TUESDAY, '9:00 AM', pool=POOL)[1:]]
    refused(save(VISITOR, *slot_b), 'a time held for one pool with a lesson at another')


@test('A date has to be written the way the site writes it, and be in the future')
def _():
    settings({POOL: {**OPEN, 'dateWindowStart': '', 'dateWindowEnd': ''}})
    allowed(save(VISITOR, slot(MONDAY)), 'a date written normally')
    refused(save(VISITOR, slot(TUESDAY, dateKey=f'{YEAR}-05-08')), 'the same date written another way')
    refused(save(VISITOR, slot(TUESDAY, day=f'{YEAR}-06-09')), 'a date that does not match its other half')
    today = datetime.now(timezone.utc).date()
    refused(save(VISITOR, *booking(today - timedelta(7))), 'last week')
    allowed(save(VISITOR, *booking(today + timedelta(7))), 'next week')


@test('Without any pools, the general settings apply')
def _():
    settings({}, {**SITE, 'dateWindowStart': f'{YEAR}-06-07', 'dateWindowEnd': f'{YEAR}-06-07'})
    allowed(save(VISITOR, *booking(MONDAY, pool='')), 'a day inside the dates')
    refused(save(VISITOR, *booking(TUESDAY, pool='')), 'a day after them')


@test('A lesson needs its time, honest details, and booking to be open')
def _():
    time, holder, lesson = booking(MONDAY)
    refused(save(VISITOR, lesson), 'a lesson without its time')
    refused(save(VISITOR, *booking(MONDAY, price=1)), 'a made-up price')
    refused(save(VISITOR, *booking(MONDAY, extra='x')), 'an unknown field')
    refused(save(VISITOR, *booking(MONDAY, familyNotes='x' * 501)), 'a very long note')
    refused(save(VISITOR, *booking(MONDAY, family='short')), 'a family id that is easy to guess')
    allowed(save(VISITOR, *booking(MONDAY, familyNotes='Nervous about deep water')), 'a lesson with a note')
    settings(is_open=False)
    refused(save(VISITOR, *booking(TUESDAY)), 'a lesson while booking is closed')
    refused(save(VISITOR, slot(TUESDAY)), 'holding a time while booking is closed')


@test('A family can cancel its own lesson, and the time opens up again')
def _():
    put_lesson(MONDAY)
    refused(save(VISITOR, *free(MONDAY)), 'opening up a time without cancelling its lesson')
    refused(save(VISITOR, free(MONDAY)[0]), 'the same, leaving its private half')
    refused(save(VISITOR, cancel(MONDAY)[2]), 'cancelling without opening up the time')
    allowed(save(VISITOR, *cancel(MONDAY)), 'cancelling')
    allowed(save(VISITOR, *booking(MONDAY, family=OTHER_FAMILY)), 'booking the time again')


@test('A family can move its lesson, but only to an offered time')
def _():
    put_lesson(MONDAY)
    refused(save(VISITOR, *move(MONDAY, date(YEAR, 9, 6))), 'moving to a day after the pool closes')
    refused(save(VISITOR, *move(MONDAY, TUESDAY, '9:00 AM')), 'moving to a time that is not offered')
    refused(save(VISITOR, *move(MONDAY, TUESDAY, '9:00 AM', POOL_B)), "moving to another pool's time")
    allowed(save(VISITOR, *move(MONDAY, TUESDAY)), 'moving to an offered time')
    allowed(save(VISITOR, *move(TUESDAY, MONDAY, '3:30 PM')), 'moving it again')


@test("A family can't touch another family's lesson")
def _():
    put_lesson(MONDAY)
    put_lesson(TUESDAY, family=OTHER_FAMILY)
    refused(save(VISITOR, *free(TUESDAY), update({'cancelled': True, 'cancelledBy': 'family'})), "opening up someone else's time")
    refused(save(VISITOR, *free(MONDAY), slot(TUESDAY), owner(TUESDAY), update({'dateKey': key(TUESDAY), 'movedFrom': f'{key(MONDAY)}_4:00 PM'})), "moving onto someone else's time")
    refused(save(VISITOR, owner(TUESDAY)), "claiming someone else's time")
    refused(save(VISITOR, update({'price': 1})), 'changing a price')


@test('Changes stop 24 hours before the lesson')
def _():
    settings({POOL: {**OPEN, 'dateWindowStart': '', 'dateWindowEnd': ''}})
    eastern = datetime.now(timezone.utc) - timedelta(hours=4)  # as lessonStart in firestore.rules reads it
    for hours, check in ((22, refused), (26, allowed)):
        start = eastern + timedelta(hours=hours)
        time = f'{start.hour % 12 or 12}:{start:%M} {start:%p}'
        put_lesson(start.date(), time)
        check(save(VISITOR, *cancel(start.date(), time)), f'cancelling {hours} hours before')


@test('Coach Conor can add, move and remove lessons at any time')
def _():
    sunday = date(YEAR, 1, 3)
    allowed(save(ADMIN, *booking(sunday, '6:45 AM', pool='', price=0)), 'an irregular time on a closed day')
    allowed(save(ADMIN, *free(sunday, '6:45 AM'), *booking(sunday, '7:10 PM', pool='')), 'moving it to another irregular time')
    allowed(save(ADMIN, *free(sunday, '7:10 PM')), 'opening up a held time')
    allowed(save(ADMIN, write('swimLessons/settings', SITE)), 'changing the settings')
    put_lesson(MONDAY)
    allowed(save(VISITOR, *move(MONDAY, TUESDAY)), 'a family moving a lesson afterwards')


@test('Nobody else has those powers')
def _():
    saturday = date(YEAR, 1, 2)
    for who, user in (('a visitor', VISITOR), ('another Google account', sign_in('someone@example.com')), ('an unverified address', sign_in('coach.conor.mulligan@gmail.com', False))):
        refused(save(user, *booking(saturday, '6:45 AM')), f'an irregular time, by {who}')
        refused(save(user, write('swimLessons/settings', SITE)), f'changing the settings, by {who}')
        refused(save(user, write(f'swimFamilies/{FAMILY}', {'linked': [OTHER_FAMILY]})), f'connecting private pages, by {who}')
        refused(list_all(user, 'swimBookings', everywhere=True), f"reading every family's lessons, by {who}")


@test('Visitors see which times are taken, and only the family sees the lesson')
def _():
    put_lesson(MONDAY)
    save(SETUP, write('swimLessons/paid', {'data': []}))
    allowed(list_all(VISITOR, 'swimSlots'), 'reading which times are taken')
    for name in ('settings', 'poolSettings', 'bookingStatus'):
        allowed(read(VISITOR, f'swimLessons/{name}'), f'reading {name}')
    allowed(read(VISITOR, f'swimFamilies/{FAMILY}/swimBookings/lesson-1'), 'a family reading its own lesson')
    refused(read(VISITOR, 'swimLessons/paid'), 'reading payments')
    refused(read(VISITOR, f'swimSlotOwners/{key(MONDAY)}_4:00%20PM'), 'reading who has a time')
    refused(list_all(VISITOR, 'swimSlotOwners'), 'listing who has each time')
    refused(list_all(VISITOR, 'swimFamilies'), 'listing families')
    allowed(list_all(ADMIN, 'swimBookings', everywhere=True), "Coach Conor reading every family's lessons")


@test('An older copy of the site, still open in a tab, can book until poolIsRequired is true')
def _():
    older = [slot(MONDAY, pool=None), *booking(MONDAY)[1:]]
    refused(save(VISITOR, *older), 'a time without its pool, once the pool is required')
    use_rules(pool_required=False)
    allowed(save(VISITOR, *older), 'a time without its pool, until then')
    refused(save(VISITOR, *booking(TUESDAY, '9:00 AM')), 'a time that is not offered, from the new site')


# ---- Running ------------------------------------------------------------------------------
def use_rules(pool_required=True):
    """Loads firestore.rules. Tests use the final version, whichever step the file is at."""
    before, after = RULES.split('function poolIsRequired() { return ')
    text = f"{before}function poolIsRequired() {{ return {'true' if pool_required else 'false'}; {after.split('; ', 1)[1]}"
    status, reply = request('PUT', 'emulator/v1/projects/demo-swim-for-life:securityRules', {'rules': {'files': [{'name': 'firestore.rules', 'content': text}]}})
    if status != 200 or reply:
        sys.exit(f"firestore.rules has a mistake in it:\n{reply.get('error', {}).get('message', reply)}")


def main():
    global PORT, LOCAL
    get_emulator()
    LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        PORT = s.getsockname()[1]
    failed = 0
    with tempfile.TemporaryDirectory() as folder, open(Path(folder) / 'log', 'w+') as log:
        emulator = subprocess.Popen(['java', '-jar', str(JAR), '--host', '127.0.0.1', '--port', str(PORT)], cwd=folder, stdout=log, stderr=log)
        try:
            for _ in range(600):
                try:
                    LOCAL.open(f'http://127.0.0.1:{PORT}/', timeout=5)
                    break
                except OSError:
                    if emulator.poll() is not None:
                        break
                    time.sleep(0.1)
            if emulator.poll() is not None:
                log.seek(0)
                sys.exit(f'The emulator did not start. It needs Java 25.\n{log.read()[-2000:]}')
            for name, run in tests:
                request('DELETE', f'emulator/v1/{DOCS}')
                use_rules()
                settings()
                try:
                    run()
                    print(f'PASS  {name}', flush=True)
                except Exception as e:
                    failed += 1
                    text = str(e) if isinstance(e, AssertionError) else traceback.format_exc()
                    print(f'FAIL  {name}\n      ' + text.replace('\n', '\n      '), flush=True)
                    if ON_GITHUB:
                        print(f'::error title=Not published::{name}: {text.splitlines()[0]}', flush=True)
        finally:
            emulator.terminate()
            emulator.wait()
    print(f'\n{len(tests) - failed} passed, {failed} failed (firestore.rules)')
    sys.exit(1 if failed else 0)


main()
