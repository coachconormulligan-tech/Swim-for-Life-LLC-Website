================================================================
BACKUPS - Swim for Life
================================================================
Every night between 3 and 4 AM, a script in Coach Conor's Google account saves a copy of every
booking to the folder "Swim for Life backups" in his Google Drive. It costs nothing.

  Kept          the newest 30, and the first of each month for a year. Older ones go to the
                Google Drive trash, which empties itself after 30 days.
  Working?      once a month an email says how many lessons are backed up. If it stops coming,
                the backups have stopped. Google also emails when a night's backup fails.
  Private       the backups hold children's names and birthdays and parents' contact details.
                Never share the folder, and never put a backup in this repository, which is public.

Backup.gs        the script. This is a reference copy: the one that runs is at script.google.com.
appsscript.json  the script's settings, including the permissions it asks for
test.js          tests, with a pretend database. How to run them is at the top of the file.

================================================================
SETTING IT UP (once)
================================================================
 1. In a browser signed in ONLY as coach.conor.mulligan@gmail.com, open script.google.com and
    click New project. Name it "Swim for Life backups".
 2. Delete what is in Code.gs, paste in all of Backup.gs, and save.
 3. Click the gear (Project Settings) and tick "Show appsscript.json manifest file in editor".
 4. Go back to the editor (< >), open appsscript.json, replace all of it with the appsscript.json
    from this folder, and save.
 5. Open Code.gs. At the top, choose setUp in the list of functions and click Run.
 6. Google asks for permission. It may warn that it hasn't verified the app: this is your own
    script, so click Advanced, then "Go to Swim for Life backups", then allow everything.
 7. The log at the bottom should end with "Done. Saved ... lessons".
 8. Choose checkBackup and click Run. It should say "The backup matches the site exactly."

If setUp says "The database refused (403)", the Google account needs access to the database. In
the Firebase console, open the project swim-team-data-f8300 and look at Project settings > Users
and permissions: coach.conor.mulligan@gmail.com should be an Owner.

================================================================
RESTORING LESSONS
================================================================
A restore only adds back what is missing. It never overwrites or deletes anything and sends no
emails. Lessons whose time someone else has booked since are left out and listed.

 1. Close the dashboard, so nothing is changed while you do this.
 2. In Google Drive, open "Swim for Life backups" and choose the newest backup from BEFORE the
    problem. The number of lessons is in each file's name.
 3. At script.google.com, open "Swim for Life backups". Near the top of Code.gs, put that
    backup's date between the quotes, for example:
        const RESTORE_FROM = '2026-12-22';
    and save.
 4. Choose previewRestore and click Run. Nothing changes yet. Open the link in the log and read
    the list. Lessons you removed on purpose will be on it too.
 5. If the list is right, choose restoreMissing and click Run. It adds what was listed, after
    saving a backup of how things were. If anything was booked in between, it stops and asks for
    a new preview.
 6. Open the dashboard and check the lessons. Fix by hand anything the preview listed as
    different or left out.
 7. Set RESTORE_FROM back to '' and save.

If you don't want everything on the list, don't run restoreMissing. Add the few lessons you want
in the dashboard instead, using the preview as the guide.

Not restored, only listed: changes to lessons and settings that still exist, and families'
connected pages (connecting pages shows one family another's lessons, so do that in the dashboard).
Files from the dashboard's Download Backup button can't be used here.

================================================================
WHEN THE SITE CHANGES
================================================================
If the site starts storing something in a new Firestore collection, add it to COLLECTIONS in
Backup.gs, both here and at script.google.com, or it won't be backed up.
