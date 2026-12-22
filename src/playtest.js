// Playtest from network-kit (F-066): a small panel for whoever tests the
// game, with a list of things to try and a button to report. Only a browser
// that has opened a tester link from network-kit's admin page shows it; for
// everyone else the light entry loads nothing more and sends nothing.
// Reported tests are taken out of ITEMS by the agent that reads the reports.

import { VERSION } from './config.js';
import { eveningLevel } from './daylight.js';

const ADMIN = 'https://network-kit-admin.l8p1.workers.dev';
const at = (query = '') => new URL(query ? `./?${query}` : './', document.baseURI).href;

const ITEMS = [
  {
    id: 'D-063',
    title: 'Nya personbilen',
    where: 'Mobilen, dag och kväll',
    steps: ['Starta och titta på bilarna som står parkerade.', 'Kliv in i en vanlig bil och kör en sväng.', 'Öppna länken för kvällen och gör samma sak.'],
    links: [['Dag med nya bilen', at('nybil')], ['Kväll med nya bilen', at('kvall&nybil')], ['Dagens bil', at()]],
    ask: ['Ska den nya bilen ersätta dagens?', 'Vad ser konstigt ut?'],
  },
  {
    id: 'F-061',
    title: 'Kvällsljus och glöd',
    where: 'Mobilen, grafik Medel och Hög',
    steps: ['Kör längs en gata med lyktor.', 'Kör över en bro och titta ner i ån.', 'Byt till Hög under Inställningar och titta på ån igen.'],
    links: [['Kväll', at('kvall')], ['Dag', at()]],
    ask: ['Är det lätt att se vart du kör på kvällen?', 'Är något för mörkt, för ljust eller för orange?', 'Flyter det på Medel och på Hög?'],
  },
  {
    id: 'B-058',
    title: 'Gång och fotgängare',
    where: 'Till fots',
    steps: ['Gå åt alla håll och ställ dig vid en trottoar med folk.'],
    links: [['Starta', at()]],
    ask: ['Ser gången naturlig ut i spelets vinkel?'],
  },
  {
    id: 'F-005',
    title: 'Första uppdraget: Nattmackorna',
    where: 'Hela uppdraget',
    steps: ['Vänta på SMS:et och följ pilen till Mackbaren.', 'Kör mackorna dit pilen visar innan tiden går ut.', 'Bli efterlyst och försök skaka av dig polisen.'],
    links: [['Starta', at()]],
    ask: ['Förstod du hela tiden vad du skulle göra?', 'Var tiden lagom?', 'Var polisen för lätt eller för svår?'],
  },
];

// What the game adds to each report: enough to find the place and the state.
function context({ game, play, renderer, settings }) {
  const p = game.player;
  const v = p.vehicle;
  const st = play.state;
  return {
    plats: [Math.round(p.x), Math.round(p.y)],
    fordon: v ? v.type : 'till fots',
    kmh: v ? Math.round(Math.hypot(v.vx, v.vy) * 3.6) : 0,
    uppdrag: st.mission ? st.mission.step : null,
    pengar: st.money,
    stjarnor: st.stars,
    halsa: Math.round(st.health),
    speltid: Math.round(game.time),
    kvall: Math.round(eveningLevel(game.time + (game.clockOffset || 0)) * 100) / 100,
    grafik: `${settings.quality} (${renderer.quality})`,
    styrning: settings.steer,
  };
}

export async function initPlaytest(state) {
  // Loaded apart from the game's bundle, so it never delays the start.
  const { startPlaytest } = await import(new URL('vendor/network-kit/client/playtest-entry.js', document.baseURI).href);
  return startPlaytest({ admin: ADMIN, items: ITEMS, version: VERSION, context: () => context(state), canvas: () => document.querySelector('#game canvas') });
}
