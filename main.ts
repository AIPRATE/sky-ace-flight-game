// SKY ACE — entry point for the make.fun "Make the best flight game" bounty.
// Copies game/ and screenshots/ to /output and writes /output/dossier.json
// with buildDossier from vendor/makefun-game.ts, as the starter does.
// The game itself is game/index.html: a self-contained Canvas flight shooter
// with knockback / hit-shake / hitstop impact effects and a periodic Boss.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
}));
console.log('Sky Ace handed in: game/, screenshots/ and dossier.json written to', out);
// Playtest tuning: ace hitstop .025, brighter hitstop flash, Boss phase-2 cadence.
