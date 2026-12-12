import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';

const source = await readFile('design/Progress___Screens.html', 'utf8');
const names = ['signin','home','workspace','brainstorm','confetti','junctions','sprint','ship','lantern','harbor','teams','settings'];
const frames = [...source.matchAll(/<iframe srcdoc="([^"]*)" title="([^"]*)"/g)];
if (frames.length !== names.length) throw new Error('Unexpected design export layout');
await mkdir('dist', { recursive: true });
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
for (const [index, frame] of frames.entries()) {
  const name = names[index];
  const html = frame[1].replace(/&(amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, (_, value) =>
    value.startsWith('#') ? String.fromCodePoint(value[1] === 'x' ? parseInt(value.slice(2), 16) : Number(value.slice(1))) : entities[value]);
  const controls = '<link rel="stylesheet" href="/progress.css"><link rel="stylesheet" href="/design-system.css">' +
    (name === 'confetti' ? '' : '<script type="module" src="/progress.js"></script>');
  await writeFile('dist/' + (name === 'signin' ? 'index' : name) + '.html',
    html.replace('</head>', controls + '</head>').replace('<body>', '<body data-screen="' + name + '">'));
}
for (const name of ['progress.js', 'progress.css', 'design-system.css', 'screen-layout.js', 'mind-map.js']) await copyFile('web/' + name, 'dist/' + name);


