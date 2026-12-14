import { randomBytes } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { initial } from '../server/model.mjs';
import { ensureDemoWorkspace } from '../server/demo-seed.mjs';

const file = process.env.PROGRESS_DATA || '.progress-local.json';
let state;
try {
  state = JSON.parse(await readFile(file, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  state = initial();
}

const result = ensureDemoWorkspace(state);
if (!result.created) {
  console.log('The Progress Design Demo workspace already exists.');
} else {
  const existingMembers = Object.keys(state.people);
  for (const uid of existingMembers) {
    if (!state.spaces[result.spaceId].members[uid]) {
      state.spaces[result.spaceId].members[uid] = 'member';
    }
  }
  const temporary = file + '.seed-' + randomBytes(6).toString('hex');
  await writeFile(temporary, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  await rename(temporary, file);
  console.log('Created the Progress Design Demo workspace. Existing local accounts can select it.');
  console.log('Sign in as ' + result.ownerEmail + ' to see the demo’s private Focus, Lantern, and Harbor records.');
  if (result.password) console.log('Local-only demo password: ' + result.password);
  else console.log('The existing demo account password was preserved.');
}
