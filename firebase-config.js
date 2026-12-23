// Initialize Firebase - wait for scripts to load
var db = null;
var auth = null;
// The only Google account allowed into the admin dashboard. The Firestore rules check
// the same address, so changing it here alone does not grant access.
var ADMIN_EMAIL = 'coach.conor.mulligan@gmail.com';
var firebaseReady = false;

// App Check tells Google that a request came from this site and not from someone's script. It is
// watch-only: nothing is refused unless Enforce is turned on in the Firebase console, so a failure
// here must never keep a family from booking. The key is public by design. Empty means off.
var RECAPTCHA_KEY = '6LfUMk8uAAAAANh9FGphghR8kcGZcu2ivma5Ewj7';
// The key only works on the live site, so App Check stays off in the local preview and the tests.
var APP_CHECK_SITES = ['swimforlifellc.com', 'www.swimforlifellc.com'];
var APP_CHECK_WAIT = 4000; // milliseconds

function startAppCheck() {
    var provider = new firebase.appCheck.ReCaptchaEnterpriseProvider(RECAPTCHA_KEY);
    // The database waits for App Check's answer before loading anything, and Google's code waits
    // forever if the visitor's browser blocks reCAPTCHA. So stop waiting when it is blocked or slow.
    // The database then goes ahead without it.
    var ask = provider.getToken.bind(provider);
    var asking = null, gaveUp = false, giveUp = function () { gaveUp = true; };
    window.addEventListener('error', function (e) {
        if (/\/recaptcha\//.test(e.target.src)) giveUp();
    }, true);
    provider.getToken = function () {
        // Keep one question going, so a slow answer still counts for the next request.
        asking = asking || ask().then(
            function (token) { asking = null; gaveUp = false; return token; },
            function (error) { asking = null; throw error; }
        );
        return new Promise(function (resolve, reject) {
            giveUp = function () { gaveUp = true; reject(new Error('reCAPTCHA is blocked or slow.')); };
            var timer = setTimeout(giveUp, gaveUp ? 0 : APP_CHECK_WAIT);
            asking.then(resolve, reject).then(function () { clearTimeout(timer); });
        });
    };
    firebase.appCheck().activate(provider, true); // true: renew it while the page stays open
}

try {
    var firebaseConfig = {
        apiKey: "AIzaSyD36qFfdJfnZ-xxCW2KnKTDNifYphF5FCc",
        authDomain: "swim-team-data-f8300.firebaseapp.com",
        projectId: "swim-team-data-f8300",
        storageBucket: "swim-team-data-f8300.firebasestorage.app",
        messagingSenderId: "181650404201",
        appId: "1:181650404201:web:f58a39ac7d8fc3ae8543f8",
        measurementId: "G-BTMZ5S8WYH"
    };
    firebase.initializeApp(firebaseConfig);
    if (RECAPTCHA_KEY && APP_CHECK_SITES.includes(location.hostname)) {
        try { startAppCheck(); } catch (e) { console.error('App Check error:', e); }
    }
    db = firebase.firestore();
    auth = firebase.auth();
    firebaseReady = true;
} catch (e) {
    console.error('Firebase init error:', e);
}

// Initialize EmailJS
var EMAILJS_PUBLIC_KEY = 'm13Tjtg2maUWTyjPA'; // public by design
emailjs.init(EMAILJS_PUBLIC_KEY);
