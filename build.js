// Makes the published copy of the site. GitHub runs this after every push to main (see
// .github/workflows/publish.yml); nobody needs to run it by hand.
//
// It copies the site into _site and compiles the JSX there, so visitors' browsers don't have to.
// index.html is the only list of what to compile: every <script type="text/babel"> in it. If any
// of that code has a mistake that stops it compiling, this stops too and the live site stays as it was.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

const OUT = '_site';
const NOT_PUBLISHED = ['build.js', 'tests', 'backup', OUT]; // and anything starting with a dot
// The Babel file index.html asks for. If you change its version there, change this to match.
const BABEL_SHA256 = '558a1f7f5ffe218499dcfe5e4fe28d8c890553131b2f718fd4c547be2e09c484';
// What Babel does to a <script type="text/babel"> in the browser.
const OPTIONS = {
    presets: ['react', 'env'],
    plugins: ['transform-class-properties', 'transform-object-rest-spread', 'transform-flow-strip-types'],
    compact: true,
    comments: false
};

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const BABEL_TAG = /[ \t]*<script src="([^"]*babel-standalone[^"]*)"><\/script>\n/;
const JSX_TAG = /<script type="text\/babel"(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g;
const LOCAL_FILE = /(src|href)="([\w.-]+\.(?:js|css))"/g;

const build = async () => {
    let html = fs.readFileSync('index.html', 'utf8');
    const babelTag = BABEL_TAG.exec(html);
    if (!babelTag) throw new Error('index.html no longer loads Babel the way build.js expects.');
    const babel = await (await fetch(babelTag[1])).text();
    if (sha256(babel) !== BABEL_SHA256) throw new Error(`${babelTag[1]} is not the file build.js expects.`);
    vm.runInThisContext(babel); // defines Babel
    const compile = (code, filename) => Babel.transform(code, { ...OPTIONS, filename }).code;

    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT);
    fs.readdirSync('.').filter(f => !f.startsWith('.') && !NOT_PUBLISHED.includes(f))
        .forEach(f => fs.cpSync(f, `${OUT}/${f}`, { recursive: true }));

    html = html.replace(BABEL_TAG, '').replace(JSX_TAG, (tag, src, code) => {
        if (!src) return `<script>${compile(code, 'index.html')}</script>`;
        fs.writeFileSync(`${OUT}/${src}`, compile(fs.readFileSync(src, 'utf8'), src));
        return `<script src="${src}"></script>`;
    });
    if (html.includes('text/babel')) throw new Error('index.html has a text/babel script that build.js did not recognize.');
    // Name each file by its contents, so a browser never mixes an old saved copy with new ones.
    html = html.replace(LOCAL_FILE, (_, attr, file) => `${attr}="${file}?v=${sha256(fs.readFileSync(`${OUT}/${file}`, 'utf8')).slice(0, 10)}"`);
    fs.writeFileSync(`${OUT}/index.html`, html);
    console.log('Built the site into ' + OUT);
};

build().catch(e => { console.error(e); process.exit(1); });
