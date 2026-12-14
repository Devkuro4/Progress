import { defineConfig } from 'vite';
import { resolve } from 'node:path';
const pages = ['index','home','workspace','brainstorm','confetti','junctions','sprint','ship','lantern','harbor','teams','settings'];
export default defineConfig({build:{rollupOptions:{input:Object.fromEntries(pages.map(name=>[name,resolve(name+'.html')]))}}});
