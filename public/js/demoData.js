// Generates realistic sample data anchored around the current month/today
// so users can immediately explore the calendar, charts, tilt guard, tags, and time insights.

export function formatDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DEMO_NOTE_PAIRS = [
  ['İlk maç çok temiz geçti.', 'Super clean opening match.'],
  ['Savunmada ekonomi kırıldı.', 'Lost economy control on defense.'],
  ['Son round clutch!', 'Final round clutch!'],
  ['Maç MVP + performans bonusu', 'Match MVP + performance bonus'],
  ['Uzatmada aldık', 'Closed it out in OT'],
  ['Tek maçta günlük hedef bitti!', 'Hit the daily goal in one game!'],
  ['Yorgunken girmemeliydim.', "Shouldn't have queued tired."],
];

export function localizeDemoNote(note, isTr) {
  const clean = String(note || '').trim();
  if (!clean) return '';
  for (const [tr, en] of DEMO_NOTE_PAIRS) {
    if (clean === tr || clean === en) return isTr ? tr : en;
  }
  return clean;
}

export function createDemoMatches() {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const todayDay = today.getDate();

  const dayKey = (daysAgo) => {
    const d = new Date(year, month, Math.max(1, todayDay - daysAgo));
    return formatDateKey(d);
  };

  const raw = [
    // Today: +16 KP so far (9 KP left to reach +25 KP daily target)
    { daysAgo: 0, time: '14:15', kp: 21,  result: 'win',  map: 'Ascent', agent: 'Jett',   score: '13-8',  kda: '23/14/5', tags: ['duo', 'hot_aim'],   note: 'İlk maç çok temiz geçti.' },
    { daysAgo: 0, time: '15:05', kp: -16, result: 'loss', map: 'Haven',  agent: 'Omen',   score: '10-13', kda: '16/18/7', tags: ['solo'],             note: 'Savunmada ekonomi kırıldı.' },
    { daysAgo: 0, time: '15:52', kp: 11,  result: 'win',  map: 'Lotus',  agent: 'Clove',  score: '13-11', kda: '18/17/9', tags: ['duo', 'focused'],   note: 'Son round clutch!' },

    // 1 day ago: +32 KP (Goal Hit!)
    { daysAgo: 1, time: '19:10', kp: 19,  result: 'win',  map: 'Bind',   agent: 'Raze',   score: '13-9',  kda: '21/15/6', tags: ['duo', 'focused'],   note: '' },
    { daysAgo: 1, time: '20:02', kp: -13, result: 'loss', map: 'Split',  agent: 'Omen',   score: '11-13', kda: '17/18/8', tags: ['solo'],             note: '' },
    { daysAgo: 1, time: '21:00', kp: 26,  result: 'win',  map: 'Ascent', agent: 'Jett',   score: '13-5',  kda: '26/10/4', tags: ['duo', 'hot_aim'],   note: 'Maç MVP + performans bonusu' },

    // 2 days ago: +28 KP (Goal Hit!)
    { daysAgo: 2, time: '21:15', kp: 17,  result: 'win',  map: 'Sunset', agent: 'Cypher', score: '13-10', kda: '19/14/5', tags: ['stack', 'focused'], note: '' },
    { daysAgo: 2, time: '22:08', kp: 11,  result: 'win',  map: 'Lotus',  agent: 'Clove',  score: '14-12', kda: '20/19/11',tags: ['stack'],            note: 'Uzatmada aldık' },

    // 3 days ago: +25 KP (Exact Goal Hit!)
    { daysAgo: 3, time: '20:30', kp: 25,  result: 'win',  map: 'Ascent', agent: 'Jett',   score: '13-6',  kda: '24/11/3', tags: ['duo', 'hot_aim'],   note: 'Tek maçta günlük hedef bitti!' },

    // 4 days ago: -34 KP (Stop-Loss / Late Night Tilt Day!)
    { daysAgo: 4, time: '00:40', kp: -18, result: 'loss', map: 'Abyss',  agent: 'Sova',   score: '7-13',  kda: '12/17/6', tags: ['solo', 'tired'],    note: '' },
    { daysAgo: 4, time: '01:28', kp: -16, result: 'loss', map: 'Haven',  agent: 'Omen',   score: '9-13',  kda: '14/18/5', tags: ['solo', 'tilted'],   note: 'Yorgunken girmemeliydim.' },

    // 6 days ago: +14 KP (Positive, under target)
    { daysAgo: 6, time: '18:45', kp: 14,  result: 'win',  map: 'Bind',   agent: 'Raze',   score: '13-11', kda: '19/17/4', tags: ['solo', 'focused'],  note: '' },

    // 7 days ago: +36 KP (Goal Hit!)
    { daysAgo: 7, time: '17:20', kp: 18,  result: 'win',  map: 'Pearl',  agent: 'Clove',  score: '13-9',  kda: '20/13/8', tags: ['duo'],              note: '' },
    { daysAgo: 7, time: '18:15', kp: 18,  result: 'win',  map: 'Ascent', agent: 'Jett',   score: '13-8',  kda: '22/13/5', tags: ['duo', 'hot_aim'],   note: '' },

    // 9 days ago: +29 KP (Goal Hit!)
    { daysAgo: 9, time: '20:05', kp: 22,  result: 'win',  map: 'Sunset', agent: 'Cypher', score: '13-7',  kda: '21/11/6', tags: ['stack', 'focused'], note: '' },
    { daysAgo: 9, time: '01:05', kp: -14, result: 'loss', map: 'Abyss',  agent: 'Sova',   score: '9-13',  kda: '13/16/7', tags: ['solo', 'tired'],    note: '' },
    { daysAgo: 9, time: '21:55', kp: 21,  result: 'win',  map: 'Bind',   agent: 'Raze',   score: '13-8',  kda: '23/14/5', tags: ['duo', 'hot_aim'],   note: '' },
  ];

  const valid = raw.filter((item) => todayDay - item.daysAgo >= 1);

  return valid.map((item, idx) => ({
    id: `demo_${idx + 1}`,
    date: dayKey(item.daysAgo),
    time: item.time,
    kp: item.kp,
    result: item.result,
    map: item.map,
    agent: item.agent,
    score: item.score,
    kda: item.kda,
    tags: item.tags || [],
    season: 'V26A6',
    note: item.note,
    source: 'demo',
    matchId: null,
  }));
}
