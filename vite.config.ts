import { defineConfig } from 'vite';
import { resolve } from 'node:path';
const pages = ['index','home','workspace','brainstorm','confetti','junctions','sprint','ship','lantern','harbor','teams','settings'];
export default defineConfig({plugins:[{name:'mask-sample-data-until-ready',transformIndexHtml:{order:'pre',handler(html){
  if(html.includes('data-screen="confetti"'))html=html.replace('</head>','<link rel="stylesheet" href="/src/progress.css"><script type="module" src="/src/progress.ts"></script></head>');
  return html.replace('<html lang="en">','<html lang="en" class="p-loading">');
}}}],build:{rollupOptions:{input:Object.fromEntries(pages.map(name=>[name,resolve(name+'.html')]))}}});
