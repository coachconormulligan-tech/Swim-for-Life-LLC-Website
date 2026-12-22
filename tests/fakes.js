// Loaded by the site in place of Firebase and EmailJS while testing (see run.py). Everything goes
// to `world`, which harness.js makes fresh for each test.
(function () {
    const world = window.parent.world;

    // The site thinks it is world.now(), so the tests don't depend on the day they run.
    const RealDate = Date;
    window.Date = class extends RealDate {
        constructor(...args) { args.length ? super(...args) : super(world.now()); }
        static now() { return world.now(); }
    };

    window.firebase = world.makeFirebase(window);

    // Emails are recorded. Any other request is refused, and fails the test.
    window.fetch = async (url, options = {}) => {
        if (String(url) !== 'https://api.emailjs.com/api/v1.0/email/send') {
            world.problems.push(`The site tried to contact ${url}`);
            throw new TypeError('Blocked by the tests');
        }
        const { template_id, template_params } = JSON.parse(options.body);
        await world.sendEmail(template_id, template_params);
        return new Response('OK');
    };
    window.emailjs = { init() {}, send: (service, template, fields) => world.sendEmail(template, fields) };

    window.alert = (text) => { world.alerts.push(text); };
    window.confirm = () => true;
    window.addEventListener('error', (e) => {
        if (e.message) world.problems.push(`Error on the page: ${e.message}`);
        else if (e.target.tagName === 'SCRIPT') world.problems.push(`Could not load ${e.target.src}`);
    }, true);
    window.addEventListener('unhandledrejection', (e) => world.problems.push(`Error on the page: ${e.reason && e.reason.message || e.reason}`));
})();
