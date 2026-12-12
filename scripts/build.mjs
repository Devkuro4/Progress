import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';

const source = await readFile('design/Progress___Screens.html', 'utf8');
const names = ['signin','home','workspace','brainstorm','confetti','junctions','sprint','ship','lantern','harbor','teams','settings'];
const frames = [...source.matchAll(/<iframe srcdoc="([^"]*)" title="([^"]*)"/g)];
if (frames.length !== names.length) throw new Error('Unexpected design export layout');
await mkdir('dist', { recursive: true });
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
for (const [index, frame] of frames.entries()) {
  const name = names[index];
  let html = frame[1].replace(/&(amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, (_, value) =>
    value.startsWith('#') ? String.fromCodePoint(value[1] === 'x' ? parseInt(value.slice(2), 16) : Number(value.slice(1))) : entities[value]);
  if (name === 'confetti') {
    const palette = {
      '#1B1B2F':'#141413', '#FFF8EC':'#FAF7F0', '#E5D9C3':'#E5E0D5', '#4A4A63':'#52524E',
      '#FF3B6B':'#FCE7F3', '#6B4DF0':'#EDE9FE', '#FF6B9D':'#FCE7F3',
      '#4ECDC4':'#CCFBF1', '#FFD23F':'#FEF3C7', '#FF9F45':'#FFEDD5'
    };
    html = html.replace(/#[0-9a-f]{6}\b/gi,color => palette[color.toUpperCase()] || color);
  }
  const controls = '<link rel="stylesheet" href="/progress.css"><link rel="stylesheet" href="/design-system.css">' +
    (name === 'confetti' ? '' : '<script type="module" src="/progress.js"></script>');
  await writeFile('dist/' + (name === 'signin' ? 'index' : name) + '.html',
    html.replace('</head>', controls + '</head>').replace('<body>', '<body data-screen="' + name + '">'));
}
for (const name of ['progress.js', 'progress.css', 'design-system.css', 'screen-layout.js', 'mind-map.js']) await copyFile('web/' + name, 'dist/' + name);


