// Flappy leaderboard server: serves the game and stores scores in scores.json.
// No packages needed, just Node.js. Run with:  node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const https = require('https');

const PORT = Number(process.env.PORT) || 8080;
const DIR = __dirname;
const DB = path.join(DIR, 'scores.json');
const MAX_PLAYERS = 5000;
const MAX_SCORE = 100000;
const PERIODS = ['day', 'week', 'month'];
const COUNTRIES = new Set('ad ae af ag ai al am ao ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gb-eng gb-sct gb-wls gd ge gf gg gh gi gl gm gn gp gq gr gt gu gw gy hk hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug us uy uz va vc ve vg vi vn vu wf ws xk ye yt za zm zw'.split(' '));
const NAME_COOLDOWN = 10 * 60 * 1000;
const COUNTRY_COOLDOWN = 10 * 60 * 1000;
const ACC_OK = { head: ['party', 'cap', 'tophat', 'crown'], face: ['shades', 'nerd', 'stache'], neck: ['bowtie', 'scarf', 'chain'] };
function cleanAcc(a) {
  const o = { head: '', face: '', neck: '' };
  if (a && typeof a === 'object') Object.keys(ACC_OK).forEach((k) => { if (ACC_OK[k].indexOf(a[k]) > -1) o[k] = a[k]; });
  return o;
}
const SKINS = ['classic', 'purple', 'black', 'green', 'cow', 'chicken', 'cat', 'turtle', 'panda', 'shades', 'horse', 'alphacat', 'f22','shadowcat', 'godcat', 'titan'];

let players = {}, googleMap = {}, saves = {}, listings = {};
try { const j = JSON.parse(fs.readFileSync(DB, 'utf8')); players = j.players || {}; googleMap = j.google || {}; saves = j.saves || {}; listings = j.listings || {}; } catch (e) {}
let CONF = {};
try { CONF = JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8')) || {}; } catch (e) {}
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || CONF.googleClientId || '').trim();
const SAVE_KEYS = ['coins', 'owned', 'skin', 'acc', 'ownedA', 'ownedB', 'biome', 'best', 'bestDate', 'name', 'sound', 'theme', 'coinFrac', 'country', 'countryAt'];
function cleanSave(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  SAVE_KEYS.forEach((k) => { if (o[k] !== undefined) out[k] = o[k]; });
  const t = JSON.stringify(out);
  return t.length > 6000 ? {} : out;
}
function verifyGoogleGame(cred, cb) {
  if (process.env.FLAPPY_TEST_GOOGLE && /^test:/.test(cred)) { const p = cred.split(':'); return cb({ sub: p[1], email: p[2] || '', name: p[3] || '' }); }
  if (!GOOGLE_CLIENT_ID) return cb(null, 'server has no Google client ID configured');
  if (typeof cred !== 'string' || cred.length > 4000) return cb(null, 'bad credential');
  let fin = false, dl = null;
  const done0 = cb; cb = (g, why) => { if (fin) return; fin = true; clearTimeout(dl); done0(g, why); };
  dl = setTimeout(() => { console.log('google tokeninfo deadline'); try { rq.destroy(); } catch (e) {} cb(null, 'Google did not answer in time (server network)'); }, 6000);
  const rq = https.get('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred), { timeout: 5000, family: 4 }, (r) => {
    let d = ''; r.on('data', (c) => { d += c; if (d.length > 8000) r.destroy(); });
    r.on('end', () => {
      try {
        const j = JSON.parse(d);
        if (r.statusCode !== 200) { console.log('google tokeninfo status', r.statusCode, d.slice(0, 200)); return cb(null, 'Google rejected the token (' + r.statusCode + ')'); }
        if (j.aud !== GOOGLE_CLIENT_ID) { console.log('google aud mismatch', j.aud, GOOGLE_CLIENT_ID); return cb(null, 'client ID mismatch: token is for ' + String(j.aud).slice(0, 14) + '..., server expects ' + GOOGLE_CLIENT_ID.slice(0, 14) + '...'); }
        if (!/^(https:\/\/)?accounts\.google\.com$/.test(j.iss || '')) return cb(null, 'bad issuer');
        if (!(Number(j.exp) * 1000 > Date.now())) return cb(null, 'token expired, check the device clock');
        if (!j.sub) return cb(null, 'no account id');
        cb({ sub: String(j.sub), email: String(j.email || ''), name: String(j.name || '') });
      } catch (e) { cb(null, 'unreadable reply from Google'); }
    });
  });
  rq.on('timeout', () => rq.destroy());
  rq.on('error', (e) => { console.log('google tokeninfo error', e && e.message); cb(null, 'server could not reach Google (' + (e && e.code || 'network') + ')'); });
}

// Daily copies of the data files, kept next to (not inside) the game folder so a re-clone or git clean can't delete them.
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(DIR, '..', 'flappy-backups');
let lastBackupDay = '';
function dailyBackup() {
  const day = new Date().toISOString().slice(0, 10);
  if (day === lastBackupDay) return;
  lastBackupDay = day;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    for (const f of ['scores.json', 'trades.json', 'visitors.json']) {
      const src = path.join(DIR, f);
      if (!fs.existsSync(src)) continue;
      fs.copyFileSync(src, path.join(BACKUP_DIR, f.replace('.json', '') + '-' + day + '.json'));
    }
    const files = fs.readdirSync(BACKUP_DIR).filter((n) => /^(scores|trades|visitors)-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
    for (const pre of ['scores', 'trades', 'visitors']) {
      const mine = files.filter((n) => n.indexOf(pre + '-') === 0);
      while (mine.length > 30) { try { fs.unlinkSync(path.join(BACKUP_DIR, mine.shift())); } catch (e) {} }
    }
  } catch (e) { console.error('backup failed:', e.message); }
}
setTimeout(dailyBackup, 5000);
setInterval(dailyBackup, 3600 * 1000);

let saveTimer = null;
function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = DB + '.tmp';
    fs.writeFile(tmp, JSON.stringify({ players, google: googleMap, saves, listings }), (err) => {
      if (!err) fs.rename(tmp, DB, () => {});
    });
  }, 300);
}

const pad2 = (n) => ('0' + n).slice(-2);
function keysFor(d) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), dd = d.getUTCDate();
  const wd = (d.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(y, m, dd - wd));
  return {
    day: y + '-' + pad2(m + 1) + '-' + pad2(dd),
    week: mon.getUTCFullYear() + '-' + pad2(mon.getUTCMonth() + 1) + '-' + pad2(mon.getUTCDate()),
    month: y + '-' + pad2(m + 1),
  };
}

var BAD_WORDS=["fuck","fuk","fck","shit","bitch","biatch","cunt","dick","cock","pussy","penis","vagina","whore","slut","bastard","asshole","arsehole","dumbass","jackass","fag","faggot","nigg","nigr","retard","chink","gook","kike","wetback","coon","tranny","rapist","nazi","hitler","kkk","molest","pedo","paedo","incest","porn","blowjob","handjob","cumshot","jizz","wank","twat","dildo","boob","tits","titty","anus","nude","naked","orgasm","masturbat","hentai","bollock","prick","douche","horny","suckmy","sucka","motherf","bullshit","sex","suicide","terrorist","jihad"];
var BAD_TOKENS=["rape","anal","kill","isis","spic","coon","ass","tit","cum","gay","fat","hoe","fu","wtf","stfu","gtfo","kys","sob","nig","pimp","homo","thot","dyke","paki"];
var SAFE=["scunthorpe","therapist","therapy","grape","drape","analyst","analysis","skillet","peacock","cockpit","cocktail","hancock","cockatoo","raccoon","swank","essex","sussex","middlesex","wessex","crisis","torpedo","assassin","classic","class","glass","grass","pass","mass","bass","brass","assist","assume","assess","asset","massive","passion","cassette","title","titan","titanic","constitution","cumber","document","circumstance","dickens","moby"];
var LEET={"0":"o","1":"i","3":"e","4":"a","5":"s","6":"g","7":"t","8":"b","9":"g","@":"a","$":"s","!":"i","+":"t","|":"i","€":"e","£":"l","¡":"i","(":"c","<":"c","#":"h","%":"x","&":"a"};
function badName(v){
  v=String(v||"").toLowerCase();
  try{v=v.normalize("NFKD").replace(/[̀-ͯ]/g,"");}catch(e){}
  var variants=[0,1],i,j;
  for(i=0;i<variants.length;i++){
    var t=v.replace(/[^a-z0-9@$!+|€£¡(<#%&\s_.\-]/g,"").replace(/[\s_.\-]+/g," ");
    var s="";
    for(j=0;j<t.length;j++){var ch=t.charAt(j);
      if(ch==="1"&&variants[i]===1)s+="l";
      else if(ch==="!"&&variants[i]===1)s+="l";
      else s+=(LEET[ch]||ch);}
    var words=s.split(" "),joined=s.replace(/ /g,"");
    var q;for(q=0;q<SAFE.length;q++)joined=joined.split(SAFE[q]).join("-");
    var forms=[joined,joined.replace(/(.)\1+/g,"$1"),joined.replace(/(.)\1+/g,"$1$1")];
    var k,w;
    for(k=0;k<forms.length;k++)for(w=0;w<BAD_WORDS.length;w++){
      if(forms[k].indexOf(BAD_WORDS[w])>-1)return true;
    }
    var ws=words.concat([words.join("")]);
    for(k=0;k<ws.length;k++){var tok=ws[k].replace(/(.)\1+/g,"$1");for(w=0;w<BAD_TOKENS.length;w++)if(tok===BAD_TOKENS[w]||ws[k]===BAD_TOKENS[w])return true;}
  }
  return false;
}
function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f\u007f<>&"']/g, '').trim().slice(0, 15);
}
const nameKey = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function nameTaken(nm, selfId) {
  const k = nameKey(nm);
  return Object.keys(players).some((id) => id !== selfId && nameKey(players[id].name) === k);
}

// ---- Online presence and duels (memory only) ----
const ONLINE_TTL = 30 * 1000;
const DUEL_TTL = 30 * 1000;
const DUEL_KEEP = 24 * 3600 * 1000;
const MAX_WAGER = 100000;
const AI_TIERS = { common: { max: 20, win: 49, mult: 1 }, rare: { max: 50, win: 34, mult: 1.15 }, legendary: { max: 100, win: 24, mult: 1.3 }, godlike: { max: 500, win: 20, mult: 1.45 } };
const aiGain = (tier, w) => Math.round(w * tier.mult);
const CHAT_WINDOW = 15 * 60 * 1000;
function cleanMsg(t) {
  const raw = String(t || '').replace(/[\u0000-\u001f\u007f<>&"']/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!raw) return '';
  return raw.split(' ').map((w) => (badName(w) ? '***' : w)).join(' ');
}
const REGION_SETS = {
  NA: 'us ca mx gt bz sv hn ni cr pa cu do ht jm bs bb tt ag dm gd kn lc vc ai aw bm bl bq cw gl gp ky mf mq ms pm pr sx tc vg vi',
  SA: 'ar bo br cl co ec fk gf gy py pe sr uy ve',
  EU: 'ad al am at ax az ba be bg by ch cy cz de dk ee es fi fo fr gb gb-eng gb-sct gb-wls gg ge gi gr hr hu ie im is it je li lt lu lv mc md me mk mt nl no pl pt ro rs ru se si sj sk sm tr ua va xk',
  MEA: 'ae bh dz eg eh er et ir iq il jo kw lb ly ma om ps qa sa sd sy tn ye ao bf bi bj bw cd cf cg ci cm cv dj ga gh gm gn gq gw ke km lr ls mg ml mr mu mw mz na ne ng re rw sc sh sl sn so ss st sz td tg tz ug yt za zm zw',
  SEA: 'bn id kh la mm my ph sg th tl vn',
  ASIA: 'af bd bt cn hk in io jp kg kp kr kz lk mn mo mv np pk tj tm tw uz',
  OCE: 'as au cc ck cx fj fm gu ki mh mp nc nf nr nu nz pf pg pn pw sb tk to tv vu wf ws',
};
const REGION_OF = {};
Object.keys(REGION_SETS).forEach((r) => REGION_SETS[r].split(' ').forEach((c) => { REGION_OF[c] = r; }));
const regionOf = (c) => (c ? REGION_OF[c] || 'OTHER' : 'NONE');
const lastSeen = {};   // id -> { t, coins, skin }
const pubToId = {};
const duels = {};
const ACC_IDS = ['party', 'cap', 'tophat', 'crown', 'shades', 'nerd', 'stache', 'bowtie', 'scarf', 'chain'];
const TAX_PCT = 5, MAX_PRICE = 1e9, MAX_ACTIVE = 10;
const taxOf = (p) => Math.ceil(p * TAX_PCT / 100);
const pubOf = (id) => crypto.createHash('sha256').update('flappy-pub:' + id).digest('hex').slice(0, 12);
Object.keys(players).forEach((id) => { pubToId[pubOf(id)] = id; });
function isOnline(id) { const l = lastSeen[id]; return !!l && Date.now() - l.t < ONLINE_TTL; }
function pcoins(id) { const p = players[id]; return p && p.coins > 0 ? p.coins : 0; }
function recordHist(d) {
  if (d.hr || !d.winner && d.mode !== 'versus' && !d.scores) return;
  d.hr = true;
  [[d.from, d.to], [d.to, d.from]].forEach((p) => {
    const me = players[p[0]], op = players[p[1]];
    if (!me) return;
    if (!me.hist) me.hist = [];
    me.hist.unshift({ t: Date.now(), mode: d.mode === 'versus' ? 'versus' : 'coinflip', wager: d.wager || 0,
      opp: { pub: pubOf(p[1]), name: (op && op.name) || 'Player', country: (op && op.country) || '', skin: (lastSeen[p[1]] && lastSeen[p[1]].skin) || (op && op.skin) || 'classic' },
      me: d.scores ? (d.scores[p[0]] || 0) : null, them: d.scores ? (d.scores[p[1]] || 0) : null,
      res: !d.winner ? 'draw' : d.winner === p[0] ? 'win' : 'loss' });
    if (me.hist.length > 40) me.hist.length = 40;
  });
  persist();
}
function settleDuel(d) {
  recordHist(d);
  if (d.settled || !(d.wager > 0) || !d.winner) return;
  d.settled = true;
  const loser = d.winner === d.from ? d.to : d.from;
  const lp = players[loser], wp = players[d.winner];
  if (!lp || !wp) return;
  const paid = Math.min(d.wager, pcoins(loser));
  lp.coins = pcoins(loser) - paid; wp.coins = pcoins(d.winner) + paid;
  persist();
}
function vsResolve(d) {
  if (d.status !== 'live') return;
  const now = Date.now();
  const rp = (id) => (d.reports[id] = d.reports[id] || { score: 0, dead: false, t: d.startAt });
  const a = rp(d.from), b = rp(d.to);
  [a, b].forEach((r) => { if (!r.dead && now > d.startAt + 20000 && now - r.t > 20000) r.dead = true; });
  const timeout = now - d.startAt > 10 * 60 * 1000;
  const end = (a.dead && b.dead) || (a.dead && b.score > a.score) || (b.dead && a.score > b.score) || timeout;
  if (!end) return;
  d.status = 'done'; d.doneAt = now;
  d.scores = { [d.from]: a.score, [d.to]: b.score };
  d.winner = a.score === b.score ? null : (a.score > b.score ? d.from : d.to);
  settleDuel(d);
}
function expireDuels() {
  const now = Date.now();
  Object.keys(duels).forEach((k) => {
    const d = duels[k];
    if (d.status === 'pending' && now - d.at > DUEL_TTL) { d.status = 'expired'; d.doneAt = now; }
    if (d.status === 'live') vsResolve(d);
    if (now - (d.doneAt || d.at) > DUEL_KEEP) delete duels[k];
  });
}
function publicPlayer(id) {
  const pl = players[id] || {};
  return { pub: pubOf(id), name: pl.name || 'Player', country: pl.country || '', region: regionOf(pl.country), skin: (lastSeen[id] && lastSeen[id].skin) || 'classic', acc: (lastSeen[id] && lastSeen[id].acc) || cleanAcc(null) };
}
function adoptName(pl, id, name) {
  const nm = cleanName(name);
  if (pl.name !== 'Player' || !nm || badName(nm)) return;
  if (!nameTaken(nm, id)) { pl.name = nm; return; }
  for (let i = 0; i < 50; i++) {
    const c = nm.slice(0, 11) + (100 + Math.floor(Math.random() * 900));
    if (!nameTaken(c, id)) { pl.name = c; return; }
  }
}
function frInit(pl) { if (!Array.isArray(pl.friends)) pl.friends = []; if (!Array.isArray(pl.reqIn)) pl.reqIn = []; }
function relOf(a, bid) { const p = players[a]; if (!p) return ''; frInit(p); if (p.friends.indexOf(bid) > -1) return 'friend'; if (p.reqIn.indexOf(bid) > -1) return 'incoming'; const q = players[bid]; if (q) { frInit(q); if (q.reqIn.indexOf(a) > -1) return 'sent'; } return ''; }

// ---- 3-player races ----
const races = {};
const RACE_KEEP = 10 * 60 * 1000;
function inRace(id) { return Object.keys(races).some((k) => { const r = races[k]; return (r.status === 'pending' || r.status === 'live') && r.ids.indexOf(id) > -1; }); }
const BOT_PACE = 1.64, BOT_LEAD = 1.8;
const BOT_DEFS = [{ id: 'common', name: 'Common AI Bot', skin: 'classic', mean: 8, sd: 4 }, { id: 'rare', name: 'Rare AI', skin: 'panda', mean: 14, sd: 5 }, { id: 'legendary', name: 'Legendary AI', skin: 'f22', mean: 22, sd: 6 }, { id: 'godlike', name: 'Godlike AI', skin: 'godcat', mean: 34, sd: 7 }];
function makeBot(d) {
  const g = (crypto.randomInt(1000) + crypto.randomInt(1000) + crypto.randomInt(1000)) / 1000 - 1.5;
  return { name: d.name, skin: d.skin, final: Math.max(2, Math.round(d.mean + g * 2 * d.sd)) };
}
function botKeys(r) { return (r.bots || []).map((b, i) => 'bot:' + i); }
function raceMembers(r) { return r.ids.concat(botKeys(r)); }
function raceCount(r) { return r.ids.length + (r.bots || []).length; }
function raceMaybeStart(r) {
  if (r.status === 'pending' && raceCount(r) === 3 && r.ids.every((i) => r.acc[i])) { r.status = 'live'; r.seed = crypto.randomInt(1, 2147483646); r.startAt = Date.now() + 7000; r.reports = {}; }
}
function botState(r, i, now) {
  const b = r.bots[i], el = (now - r.startAt) / 1000;
  if (el <= 0) return { score: 0, dead: false, y: 320, d: 0 };
  const deadAt = BOT_LEAD + b.final * BOT_PACE, dead = el >= deadAt;
  const score = dead ? b.final : Math.min(b.final, Math.max(0, Math.floor((el - BOT_LEAD) / BOT_PACE) + 1));
  return { score, dead, y: Math.round(320 + Math.sin(el * 2.6 + i) * 90), d: Math.round(el * 125) };
}
function raceResolve(r) {
  if (r.status !== 'live') return;
  const now = Date.now();
  r.ids.forEach((id) => { r.reports[id] = r.reports[id] || { score: 0, dead: false, t: r.startAt }; });
  (r.bots || []).forEach((b, i) => { const st = botState(r, i, now); r.reports['bot:' + i] = Object.assign({ t: now }, st); });
  r.ids.forEach((id) => { const p = r.reports[id]; if (!p.dead && now > r.startAt + 20000 && now - p.t > 20000) p.dead = true; });
  const mem = raceMembers(r);
  const alive = mem.filter((id) => !r.reports[id].dead), dead = mem.filter((id) => r.reports[id].dead);
  const maxDead = dead.reduce((m, id) => Math.max(m, r.reports[id].score), -1);
  const timeout = now - r.startAt > 10 * 60 * 1000;
  if (!(alive.length === 0 || timeout || (alive.length === 1 && r.reports[alive[0]].score > maxDead))) return;
  r.status = 'done'; r.doneAt = now;
  const order = mem.slice().sort((a, b) => r.reports[b].score - r.reports[a].score);
  let rank = 0, prev = null;
  r.ranking = order.map((id, i) => { if (r.reports[id].score !== prev) { rank = i + 1; prev = r.reports[id].score; } return { id, rank, score: r.reports[id].score }; });
  r.ids.forEach((id) => {
    const me = players[id]; if (!me) return;
    if (!me.hist) me.hist = [];
    const mine = r.ranking.find((x) => x.id === id);
    const tiedTop = mine.rank === 1 && r.ranking.filter((x) => x.rank === 1).length > 1;
    me.hist.unshift({ t: now, mode: 'versus3', wager: 0, rank: mine.rank, me: mine.score, res: tiedTop ? 'draw' : mine.rank === 1 ? 'win' : 'loss',
      opps: mem.filter((o) => o !== id).map((o) => o.indexOf('bot:') === 0 ? { pub: '', name: r.bots[+o.slice(4)].name, country: '', skin: r.bots[+o.slice(4)].skin, score: r.reports[o].score } : { pub: pubOf(o), name: (players[o] && players[o].name) || 'Player', country: (players[o] && players[o].country) || '', skin: (lastSeen[o] && lastSeen[o].skin) || 'classic', score: r.reports[o].score }) });
    if (me.hist.length > 40) me.hist.length = 40;
  });
  persist();
}
function raceExpire() {
  const now = Date.now();
  Object.keys(races).forEach((k) => {
    const r = races[k];
    if (r.status === 'pending' && now - r.at > (r.open ? 120000 : DUEL_TTL)) { r.status = 'expired'; r.doneAt = now; }
    if (r.status === 'live') raceResolve(r);
    if (now - (r.doneAt || r.at) > RACE_KEEP) delete races[k];
  });
}
function raceView(id) {
  raceExpire();
  const ks = Object.keys(races).filter((k) => races[k].ids.indexOf(id) > -1 && !(races[k].status !== 'pending' && races[k].status !== 'live' && races[k].seen[id])).sort((a, b) => races[b].at - races[a].at);
  if (!ks.length) return null;
  const r = races[ks[0]];
  return { rid: r.rid, status: r.status, isHost: r.host === id, hostName: (players[r.host] && players[r.host].name) || 'A player', by: r.by || '',
    open: !!r.open, players: r.ids.map((p) => Object.assign(publicPlayer(p), { accepted: !!r.acc[p], me: p === id })).concat((r.bots || []).map((b, i) => ({ pub: 'bot:' + i, name: b.name, skin: b.skin, acc: {}, country: '', accepted: true, me: false, bot: true }))),
    seed: r.seed || 0, startIn: r.startAt ? r.startAt - Date.now() : 0,
    ranking: r.ranking ? r.ranking.map((x) => ({ pub: x.id.indexOf('bot:') === 0 ? x.id : pubOf(x.id), name: x.id.indexOf('bot:') === 0 ? r.bots[+x.id.slice(4)].name : (players[x.id] && players[x.id].name) || 'Player', rank: x.rank, score: x.score, me: x.id === id })) : null };
}
function syncFor(id) {
  expireDuels();
  const me = pubOf(id), out = [];
  Object.keys(duels).forEach((k) => {
    const d = duels[k];
    if (d.from !== id && d.to !== id) return;
    const mine = d.from === id ? 'from' : 'to';
    if (d.status !== 'pending' && d.seen[mine]) return;
    out.push({
      did: d.did, status: d.status, ttl: Math.max(0, Math.ceil((DUEL_TTL - (Date.now() - d.at)) / 1000)), wager: d.wager, dir: mine === 'from' ? 'out' : 'in',
      other: publicPlayer(mine === 'from' ? d.to : d.from),
      won: d.status === 'done' ? (d.winner === null ? null : d.winner === id) : null, at: d.at,
      mode: d.mode || 'coinflip', seed: d.seed || 0, startAt: d.startAt || 0, now: Date.now(),
      scores: d.status === 'done' && d.scores ? { me: d.scores[id], opp: d.scores[d.from === id ? d.to : d.from] } : null,
    });
  });
  const mk = { sales: [], buys: [] };
  Object.keys(listings).forEach((k) => {
    const l = listings[k];
    if (l.status !== 'sold') return;
    if (l.seller === id && !l.sellerClaimed) mk.sales.push({ lid: l.lid, price: l.price, item: l.item, buyer: (players[l.buyer] && players[l.buyer].name) || 'A player' });
    if (l.buyer === id && !l.buyerClaimed) mk.buys.push({ lid: l.lid, item: l.item, price: l.price, tax: taxOf(l.price) });
  });
  return { me, duels: out, market: mk };
}
const validId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s);

function getPlayer(id) {
  if (players[id]) return players[id];
  if (Object.keys(players).length >= MAX_PLAYERS) return null;
  return (players[id] = {
    name: 'Player', best: 0, date: '',
    dayKey: '', dayBest: 0, dayDate: '',
    weekKey: '', weekBest: 0, weekDate: '',
    monthKey: '', monthBest: 0, monthDate: '',
    country: '', countryAt: 0, nameAt: 0,
  });
}

const BIOME_IDS = ['meadow', 'desert', 'snow', 'lava', 'jungle', 'nuclear'];
function recordScore(id, name, score, skin, acc, biome, rev) {
  const pl = getPlayer(id);
  if (!pl) return false;
  const now = new Date(), iso = now.toISOString(), K = keysFor(now);
  const nm = cleanName(name);
  if (pl.name !== 'Player') { /* names change only through /api/name */ }
  else if (nm && !badName(nm) && !nameTaken(nm, id)) pl.name = nm;
  else if (nm && !badName(nm)) {
    for (let i = 0; i < 50; i++) {
      const c = nm.slice(0, 11) + (100 + Math.floor(Math.random() * 900));
      if (!nameTaken(c, id)) { pl.name = c; break; }
    }
  }
  const sk = SKINS.indexOf(skin) > -1 ? skin : 'classic';
  const rv = rev > 0 ? Math.min(rev, 999) : 0;
  const bio = BIOME_IDS.indexOf(biome) > -1 ? biome : '';
  if (score > pl.best) { pl.best = score; pl.date = iso; pl.skin = sk; pl.acc = cleanAcc(acc); pl.rev = rv; pl.bio = bio; }
  PERIODS.forEach((p) => {
    if (pl[p + 'Key'] !== K[p]) { pl[p + 'Key'] = K[p]; pl[p + 'Best'] = 0; pl[p + 'Date'] = ''; }
    if (score > pl[p + 'Best']) { pl[p + 'Best'] = score; pl[p + 'Date'] = iso; pl[p + 'Skin'] = sk; pl[p + 'Acc'] = cleanAcc(acc); pl[p + 'Rev'] = rv; pl[p + 'Bio'] = bio; }
  });
  if (BIOME_IDS.indexOf(biome) > -1) {
    pl.bb = pl.bb || {}; pl.bb[biome] = pl.bb[biome] || {};
    const kind = rev > 0 ? 'rv' : 'nr', cur = pl.bb[biome][kind];
    if (!cur || score > cur.score) pl.bb[biome][kind] = { score, date: iso, skin: sk, acc: cleanAcc(acc), rev: rev > 0 ? Math.min(rev, 999) : 0 };
  }
  persist();
  return true;
}

const LB_LABEL = { all: 'all-time', day: 'daily', week: 'weekly', month: 'monthly' };
function boardIds() {
  const K = keysFor(new Date()), out = {};
  ['day', 'week', 'month', 'all'].forEach((p) => {
    const bf = p === 'all' ? 'best' : p + 'Best', df = p === 'all' ? 'date' : p + 'Date', rows = [];
    Object.keys(players).forEach((id) => { const pl = players[id]; if (p !== 'all' && pl[p + 'Key'] !== K[p]) return; if (pl[bf] > 0) rows.push({ id, s: pl[bf], d: pl[df] }); });
    rows.sort((a, b) => b.s - a.s || (a.d < b.d ? -1 : 1));
    out[p] = rows.slice(0, 10).map((r) => r.id);
  });
  BIOME_IDS.forEach((bid) => ['nr', 'rv'].forEach((kind) => {
    const rows = [];
    Object.keys(players).forEach((id) => { const e = players[id].bb && players[id].bb[bid] && players[id].bb[bid][kind]; if (e && e.score > 0) rows.push({ id, s: e.score, d: e.date }); });
    rows.sort((a, b) => b.s - a.s || (a.d < b.d ? -1 : 1));
    out[bid + ':' + kind] = rows.slice(0, 10).map((r) => r.id);
  }));
  return out;
}
function pushNote(id, txt) {
  const pl = players[id]; if (!pl) return;
  pl.notes = Array.isArray(pl.notes) ? pl.notes : [];
  pl.notes.push({ id: crypto.randomBytes(5).toString('hex'), t: Date.now(), txt });
  if (pl.notes.length > 30) pl.notes.splice(0, pl.notes.length - 30);
}
function notifyDisplaced(before, after, sid) {
  const sname = (players[sid] && !badName(players[sid].name) ? players[sid].name : 'Someone');
  const hit = {};
  Object.keys(after).forEach((k) => {
    const a = after[k], b = before[k] || [], i = a.indexOf(sid);
    if (i < 0) return;
    const was = b.indexOf(sid);
    if (was > -1 && was <= i) return;
    const v = b[i];
    if (!v || v === sid) return;
    const parts = k.split(':'), label = parts.length === 2 ? parts[0].charAt(0).toUpperCase() + parts[0].slice(1) + (parts[1] === 'rv' ? ' (with revives)' : ' (no revives)') : LB_LABEL[k];
    (hit[v] = hit[v] || []).push(label + ' #' + (i + 1) + (a.indexOf(v) < 0 ? ' (out of the top 10)' : ''));
  });
  Object.keys(hit).forEach((v) => pushNote(v, sname + ' took your leaderboard spot: ' + hit[v].join(', ') + '.'));
}
function board(qid) {
  const K = keysFor(new Date());
  const out = {};
  ['day', 'week', 'month', 'all'].forEach((p) => {
    const bf = p === 'all' ? 'best' : p + 'Best';
    const df = p === 'all' ? 'date' : p + 'Date';
    const sf = p === 'all' ? 'skin' : p + 'Skin';
    const af = p === 'all' ? 'acc' : p + 'Acc';
    const rows = [];
    Object.keys(players).forEach((id) => {
      const pl = players[id];
      if (p !== 'all' && pl[p + 'Key'] !== K[p]) return;
      if (!(pl[bf] > 0)) return;
      rows.push({ id, country: pl.country || '', name: badName(pl.name) ? 'Player' : pl.name, best: pl[bf], date: pl[df], skin: pl[sf] || 'classic', acc: pl[af] || cleanAcc(null), rev: typeof pl[p === 'all' ? 'rev' : p + 'Rev'] === 'number' ? pl[p === 'all' ? 'rev' : p + 'Rev'] : null, bio: pl[p === 'all' ? 'bio' : p + 'Bio'] || '' });
    });
    rows.sort((a, b) => b.best - a.best || (a.date < b.date ? -1 : 1));
    out[p] = rows.slice(0, 10).map((r) => ({ country: r.country, name: r.name, best: r.best, date: r.date, skin: r.skin, acc: r.acc, rev: r.rev, bio: r.bio, mine: r.id === qid }));
  });
  out.biomes = {};
  BIOME_IDS.forEach((bid) => {
    out.biomes[bid] = {};
    ['nr', 'rv'].forEach((kind) => {
      const rows = [];
      Object.keys(players).forEach((id) => {
        const e = players[id].bb && players[id].bb[bid] && players[id].bb[bid][kind];
        if (e && e.score > 0) rows.push({ id, e });
      });
      rows.sort((a, b) => b.e.score - a.e.score || (a.e.date < b.e.date ? -1 : 1));
      out.biomes[bid][kind] = rows.slice(0, 10).map((r) => ({ country: players[r.id].country || '', name: badName(players[r.id].name) ? 'Player' : players[r.id].name, best: r.e.score, date: r.e.date, skin: r.e.skin || 'classic', acc: r.e.acc || cleanAcc(null), rev: r.e.rev || 0, mine: r.id === qid }));
    });
  });
  const cr = [];
  Object.keys(players).forEach((id) => {
    const pl = players[id];
    cr.push({ id, country: pl.country || '', name: badName(pl.name) ? 'Player' : pl.name, best: pl.coins > 0 ? pl.coins : 0, skin: pl.skin || 'classic', acc: pl.accWorn || cleanAcc(null) });
  });
  cr.sort((a, b) => b.best - a.best || (a.name < b.name ? -1 : 1));
  out.coins = cr.map((r) => ({ country: r.country, name: r.name, best: r.best, date: '', skin: r.skin, acc: r.acc, mine: r.id === qid }));
  out.at = new Date().toISOString();
  return out;
}

const GAME_VERSION = '1.0.122';
// aleiapps.com front page: version badge and update log are rebuilt from the game's PATCH list, and only advance on every 10th version (1.0.70, 1.0.80, ...).
let sitePatchCache = { m: 0, list: [] };
function gamePatches() {
  try {
    const f = path.join(DIR, 'index.html'), m = fs.statSync(f).mtimeMs;
    if (sitePatchCache.m === m) return sitePatchCache.list;
    const t = fs.readFileSync(f, 'utf8'), a = t.indexOf('var PATCH=['), b = t.indexOf('\n];', a);
    const list = Function('return ' + t.slice(a + 10, b + 2))();
    sitePatchCache = { m, list };
    return list;
  } catch (e) { return sitePatchCache.list; }
}
function escH(v) { return String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function renderSite(html) {
  const list = gamePatches();
  const num = (v) => parseInt(String(v).split('.').pop(), 10) || 0;
  const latest = list.reduce((mx, p) => Math.max(mx, num(p[0])), 0);
  const M = Math.floor(latest / 10) * 10;
  if (M < 70) return html;
  html = html.replace(/BETA 1\.0\.\d+/g, 'BETA 1.0.' + M);
  let rows = '';
  const block = (lo, hi) => {
    const notes = [];
    list.forEach((p) => { const n = num(p[0]); if (n >= lo && n <= hi) (p[1] || []).forEach((x) => notes.push(x)); });
    if (!notes.length) return;
    const shown = notes.slice(0, 8).map((x) => String(x).replace(/\.$/, ''));
    rows += '<li><time>Beta 1.0.' + lo + ' to 1.0.' + hi + '</time><span>' + escH(shown.join('. ') + (notes.length > 8 ? '. And more.' : '.')) + '</span></li>\n        ';
  };
  for (let e = M; e >= 70; e -= 10) block(e - 9, e);
  block(56, 60);
  return html.replace('<ol class="log" reversed>', '<ol class="log" reversed>\n        ' + rows);
}
function send(res, code, body, type) {
  res.writeHead(code, { 'X-Game-Version': GAME_VERSION, 'Access-Control-Expose-Headers': 'X-Game-Version', 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req, cb, max) {
  let size = 0; const chunks = []; let dead = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > (max || 2048)) { dead = true; req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (dead) return;
    try { cb(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { cb(null); }
  });
}

// Live FX prices for trading.aleiapps.com via Twelve Data. The key stays on the server (env TWELVEDATA_API_KEY).
// Free tier: 800 credits/day, 8/minute. We cache per pair and keep our own budget well under both limits.
const FX_PAIRS = ['EURUSD','GBPUSD','USDJPY','USDCHF','AUDUSD','USDCAD','NZDUSD','EURGBP','EURJPY','EURCHF','EURAUD','EURCAD','EURNZD','GBPJPY','GBPCHF','GBPAUD','GBPCAD','GBPNZD','AUDJPY','AUDCHF','AUDCAD','AUDNZD','CADJPY','CADCHF','CHFJPY','NZDJPY','NZDCHF','NZDCAD'];
const FX_PRICE_TTL = 60 * 1000, FX_PER_MIN = 7, FX_PER_DAY = 750;
const fxCalls = [], fxDay = { d: '', n: 0 }, fxLast = { ok: 0, err: 0, why: '' };
function fxBudget() {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (fxDay.d !== d) { fxDay.d = d; fxDay.n = 0; }
  while (fxCalls.length && now - fxCalls[0] > 60000) fxCalls.shift();
  if (fxCalls.length >= FX_PER_MIN || fxDay.n >= FX_PER_DAY) return false;
  fxCalls.push(now); fxDay.n++; return true;
}
function tdGet(endpoint, params) {
  return new Promise((resolve, reject) => {
    const key = process.env.TWELVEDATA_API_KEY;
    if (!key) return reject(new Error('no key'));
    if (!fxBudget()) return reject(new Error('budget'));
    const q = new URLSearchParams(Object.assign({}, params, { apikey: key })).toString();
    const req = https.get('https://api.twelvedata.com/' + endpoint + '?' + q, { timeout: 10000 }, (r) => {
      const chunks = []; let size = 0;
      r.on('data', (c) => { size += c.length; if (size > 2e6) req.destroy(); else chunks.push(c); });
      r.on('end', () => {
        let j = null; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
        if (!j || j.status === 'error' || j.code) { fxLast.err = Date.now(); fxLast.why = j && j.code === 429 ? 'rate limited' : (j && (j.code === 401 || j.code === 403)) ? 'key rejected' : 'upstream error'; return reject(new Error((j && j.message) || 'bad response')); }
        fxLast.ok = Date.now(); resolve(j);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
function fxMonday(dateStr) { const t = new Date(dateStr.slice(0, 10) + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); }
// ---- Stored candle history: shared by every user and pair, kept on disk so restarts don't refetch ----
// Closed candles never change, so after the first pull only candles since the last stored one are fetched.
const FX_STORE_FILE = process.env.FX_CACHE_FILE || path.join(DIR, 'fx-cache.json');
const SERIES_TTL = { '1min': 60000, '5min': 5 * 60000, '15min': 15 * 60000, '1h': 60 * 60000, '4h': 2 * 3600000, '1day': 12 * 3600000, '1week': 12 * 3600000 };
const SERIES_MAX = { '1min': 5000, '5min': 5000, '15min': 5000, '1h': 5000, '4h': 2400, '1day': 600, '1week': 600 };
// depth of series stored before PR 19; a deeper SERIES_MAX triggers one full refetch to backfill
const SERIES_OLD_MAX = { '15min': 800, '1h': 900, '4h': 1300, '1day': 400, '1week': 600 };
let fxStore = { series: {}, at: {}, price: {}, depth: {} };
try { const j = JSON.parse(fs.readFileSync(FX_STORE_FILE, 'utf8')); if (j && j.series) fxStore = Object.assign(fxStore, j); } catch (e) {}
if (!fxStore.depth) fxStore.depth = {};
const fxStats = { day: '', hits: 0, full: 0, incremental: 0, stale: 0, priceHits: 0, priceFetches: 0 };
function fxStat(k) { const d = new Date().toISOString().slice(0, 10); if (fxStats.day !== d) { Object.keys(fxStats).forEach((x) => { fxStats[x] = 0; }); fxStats.day = d; } fxStats[k]++; }
let fxSaveTimer = null;
function saveFxStore() {
  if (fxSaveTimer) return;
  fxSaveTimer = setTimeout(() => {
    fxSaveTimer = null;
    try { fs.writeFileSync(FX_STORE_FILE + '.tmp', JSON.stringify(fxStore)); fs.renameSync(FX_STORE_FILE + '.tmp', FX_STORE_FILE); } catch (e) { console.error('could not save fx cache:', e.message); }
  }, 2000);
}
function tdCandles(values) {
  return (values || []).map((v) => ({
    t: Math.floor(Date.parse(v.datetime.replace(' ', 'T') + (v.datetime.length > 10 ? 'Z' : 'T00:00:00Z')) / 1000),
    o: Number(v.open), h: Number(v.high), l: Number(v.low), c: Number(v.close),
  })).filter((k) => k.t > 0 && k.o > 0 && k.h > 0 && k.l > 0 && k.c > 0);
}
const fxInflight = {};
function getSeries(pair, interval) {
  const key = pair + ':' + interval, now = Date.now();
  const depth = fxStore.depth[key] || SERIES_OLD_MAX[interval] || 0, shallow = depth < SERIES_MAX[interval];
  const have = shallow ? null : fxStore.series[key], old = fxStore.series[key];
  if (have && have.length && now - (fxStore.at[key] || 0) < SERIES_TTL[interval]) { fxStat('hits'); return Promise.resolve(have); }
  if (fxInflight[key]) { fxStat('hits'); return fxInflight[key]; }
  fxInflight[key] = (async () => {
    const params = { symbol: pair.slice(0, 3) + '/' + pair.slice(3), interval, order: 'asc', timezone: 'UTC' };
    const incr = !!(have && have.length > 20);
    if (incr) { params.start_date = new Date(have[have.length - 1].t * 1000).toISOString().slice(0, 19).replace('T', ' '); params.outputsize = '5000'; }
    else params.outputsize = String(SERIES_MAX[interval]);
    try {
      const fresh = tdCandles((await tdGet('time_series', params)).values);
      let merged = fresh;
      if (incr) { const cut = fresh.length ? fresh[0].t : Infinity; merged = have.filter((k) => k.t < cut).concat(fresh); }
      merged = merged.slice(-SERIES_MAX[interval]);
      fxStat(incr ? 'incremental' : 'full');
      if (merged.length > 20) { fxStore.series[key] = merged; fxStore.at[key] = now; fxStore.depth[key] = SERIES_MAX[interval]; saveFxStore(); return merged; }
      if (have && have.length) return have;
      if (old && old.length) return old;
      throw new Error('upstream');
    } catch (e) {
      if (have && have.length) { fxStat('stale'); if (e.message !== 'budget') { fxStore.at[key] = now; saveFxStore(); } return have; }
      if (old && old.length) { fxStat('stale'); return old; }
      throw e;
    }
  })();
  fxInflight[key].then(() => { delete fxInflight[key]; }, () => { delete fxInflight[key]; });
  return fxInflight[key];
}
async function getPrice(pair) {
  const p = fxStore.price[pair], now = Date.now();
  if (p && now - p.at < FX_PRICE_TTL) { fxStat('priceHits'); return p; }
  try {
    const j = await tdGet('price', { symbol: pair.slice(0, 3) + '/' + pair.slice(3) });
    const v = Number(j.price); fxStat('priceFetches');
    if (v > 0) { fxStore.price[pair] = { v, at: now }; saveFxStore(); return fxStore.price[pair]; }
  } catch (e) { /* fall back to the last price */ }
  return p || null;
}
async function fxData(pair) {
  const candles = await getSeries(pair, '1week');
  const weeks = candles.map((k) => { const d = new Date(k.t * 1000).toISOString().slice(0, 10); return { k: fxMonday(d), d, c: k.c }; });
  const pr = await getPrice(pair), today = new Date().toISOString().slice(0, 10), k = fxMonday(today);
  if (pr) {
    const pd = new Date(pr.at).toISOString().slice(0, 10), last = weeks[weeks.length - 1];
    if (last.k === fxMonday(pd)) weeks[weeks.length - 1] = { k: last.k, d: pd, c: pr.v };
    else if (last.k < fxMonday(pd)) weeks.push({ k: fxMonday(pd), d: pd, c: pr.v });
  }
  return { source: 'twelvedata', pair, weeks, price: weeks[weeks.length - 1].c, priceAt: pr ? pr.at : fxStore.at[pair + ':1week'], week: k };
}

// Candle history for the replay simulator. period -> candle size, how far back the replay starts, and cache time.
// intervals: chart timeframes the user can switch to for that period (1min and 5min only cover the last days/weeks)
const SIM_ALL_TF = ['1min', '5min', '15min', '1h', '4h', '1day', '1week'];
// every timeframe is allowed; the page greys out the ones whose history doesn't reach the replay date and says why
const SIM_PERIODS = {
  '1w': { interval: '15min', days: 7, intervals: SIM_ALL_TF },
  '1m': { interval: '1h', days: 30, intervals: SIM_ALL_TF },
  '3m': { interval: '4h', days: 91, intervals: SIM_ALL_TF },
  '6m': { interval: '4h', days: 182, intervals: SIM_ALL_TF },
  '1y': { interval: '1day', days: 365, intervals: SIM_ALL_TF },
  live: { interval: '5min', days: 2, intervals: SIM_ALL_TF },
};
async function simCandles(pair, period, interval) {
  const cfg = SIM_PERIODS[period], now = Date.now(), iv = interval || cfg.interval;
  const candles = await getSeries(pair, iv), from = Math.floor(now / 1000) - cfg.days * 86400;
  let start = candles.findIndex((k) => k.t >= from);
  if (start < 0) start = Math.max(1, candles.length - 50); else if (start < 1) start = 1;
  return { source: 'twelvedata', pair, period, interval: iv, start, candles, intervals: cfg.intervals };
}

// ---- Futures for Lucid Trading accounts (ES, NQ, CL, GC; micros use the same prices) ----
// Twelve Data's Basic plan has no futures or commodities, so prices come from Yahoo Finance's public chart data
// (continuous front-month contracts ES=F, NQ=F, CL=F, GC=F, delayed). If Yahoo is unreachable, US ETFs on
// Twelve Data (SPY, QQQ, USO, GLD) are scaled to an approximate futures price and labelled as such.
const FUT_ROOTS = {
  ES: { y: 'ES=F', etf: 'SPY', ratio: 10.05 },
  NQ: { y: 'NQ=F', etf: 'QQQ', ratio: 41.2 },
  CL: { y: 'CL=F', etf: 'USO', ratio: 0.87 },
  GC: { y: 'GC=F', etf: 'GLD', ratio: 10.9 },
};
const Y_IV = { '1min': ['1m', '7d'], '5min': ['5m', '60d'], '15min': ['15m', '60d'], '1h': ['60m', '730d'], '4h': ['60m', '730d'], '1day': ['1d', '10y'], '1week': ['1wk', '10y'] };
const yLast = { ok: 0, err: 0 };
function yGet(sym, interval, range) {
  return new Promise((resolve, reject) => {
    const u = (process.env.YAHOO_BASE || 'https://query1.finance.yahoo.com') + '/v8/finance/chart/' + encodeURIComponent(sym) + '?interval=' + interval + '&range=' + range + '&includePrePost=false';
    const req = https.get(u, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; trading-page/1.0)', Accept: 'application/json' } }, (r) => {
      const chunks = []; let size = 0;
      r.on('data', (c) => { size += c.length; if (size > 8e6) req.destroy(); else chunks.push(c); });
      r.on('end', () => {
        let j = null; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
        const res0 = j && j.chart && j.chart.result && j.chart.result[0];
        if (r.statusCode !== 200 || !res0 || !Array.isArray(res0.timestamp)) { yLast.err = Date.now(); return reject(new Error('upstream')); }
        yLast.ok = Date.now(); resolve(res0);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
function yCandles(r, interval) {
  const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {}, off = Number((r.meta || {}).gmtoffset) || 0, out = [];
  r.timestamp.forEach((t, i) => {
    const o = q.open && q.open[i], h = q.high && q.high[i], l = q.low && q.low[i], c = q.close && q.close[i];
    if (!(o > 0 && h > 0 && l > 0 && c > 0)) return;
    // daily and weekly bars are keyed by the exchange's trading date
    if (interval === '1day' || interval === '1week') t = Math.floor(Date.parse(new Date((t + off) * 1000).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000);
    if (out.length && out[out.length - 1].t === t) out[out.length - 1] = { t, o, h, l, c }; else out.push({ t, o, h, l, c });
  });
  return out;
}
function to4h(c1h) {
  const out = [];
  c1h.forEach((k) => { const t = Math.floor(k.t / 14400) * 14400, last = out[out.length - 1];
    if (last && last.t === t) { last.h = Math.max(last.h, k.h); last.l = Math.min(last.l, k.l); last.c = k.c; } else out.push({ t, o: k.o, h: k.h, l: k.l, c: k.c }); });
  return out;
}
const futInflight = {};
function getFutSeries(root, interval) {
  const key = 'F:' + root + ':' + interval, now = Date.now(), have = fxStore.series[key];
  if (have && have.length && now - (fxStore.at[key] || 0) < SERIES_TTL[interval]) { fxStat('hits'); return Promise.resolve({ candles: have, source: fxStore.price['F:src:' + key] || 'yahoo' }); }
  if (futInflight[key]) return futInflight[key];
  futInflight[key] = (async () => {
    const f = FUT_ROOTS[root], yi = Y_IV[interval];
    let fresh = null, source = 'yahoo';
    try {
      const r = await yGet(f.y, yi[0], yi[1]);
      fresh = yCandles(r, interval);
      if (interval === '4h') fresh = to4h(fresh);
      const mp = Number((r.meta || {}).regularMarketPrice);
      if (mp > 0) fxStore.price['F:' + root] = { v: mp, at: (Number(r.meta.regularMarketTime) * 1000) || now };
    } catch (e) {
      // fallback: ETF on Twelve Data, scaled by the ETF/futures ratio (approximate)
      try {
        if (have && have.length && fxStore.price['F:src:' + key] !== 'etf') throw e; // keep real futures history rather than mixing in ETF data
        const j = await tdGet('time_series', { symbol: f.etf, interval, outputsize: String(SERIES_MAX[interval]), order: 'asc', timezone: 'UTC' });
        fresh = tdCandles(j.values).map((k) => ({ t: k.t, o: k.o * f.ratio, h: k.h * f.ratio, l: k.l * f.ratio, c: k.c * f.ratio }));
        source = 'etf';
      } catch (e2) {
        if (have && have.length) { fxStat('stale'); fxStore.at[key] = now; return { candles: have, source: fxStore.price['F:src:' + key] || 'yahoo' }; }
        throw e2.message === 'no key' || e2.message === 'budget' ? e : e2;
      }
    }
    let merged = fresh;
    if (source === 'yahoo' && have && have.length && fxStore.price['F:src:' + key] !== 'etf' && fresh.length) { const cut = fresh[0].t; merged = have.filter((k) => k.t < cut).concat(fresh); }
    merged = merged.slice(-Math.max(SERIES_MAX[interval], interval === '1day' ? 2600 : 0));
    if (merged.length < 20) { if (have && have.length) return { candles: have, source: 'yahoo' }; throw new Error('upstream'); }
    fxStore.series[key] = merged; fxStore.at[key] = now; fxStore.price['F:src:' + key] = source; saveFxStore();
    return { candles: merged, source };
  })();
  futInflight[key].then(() => { delete futInflight[key]; }, () => { delete futInflight[key]; });
  return futInflight[key];
}
async function futData(root) {
  const [wk, dy] = await Promise.all([getFutSeries(root, '1week'), getFutSeries(root, '1day')]);
  const weeks = wk.candles.map((k) => { const d = new Date(k.t * 1000).toISOString().slice(0, 10); return { k: fxMonday(d), d, c: k.c }; });
  const days = dy.candles.map((k) => ({ date: new Date(k.t * 1000).toISOString().slice(0, 10), rate: k.c }));
  let price = days.length ? days[days.length - 1].rate : weeks[weeks.length - 1].c, priceAt = fxStore.at['F:' + root + ':1day'];
  const p = fxStore.price['F:' + root];
  if (dy.source === 'yahoo' && p && p.v > 0) { price = p.v; priceAt = p.at; }
  const pd = new Date(priceAt || Date.now()).toISOString().slice(0, 10), last = weeks[weeks.length - 1];
  if (last && last.k === fxMonday(pd)) weeks[weeks.length - 1] = { k: last.k, d: pd, c: price };
  else if (last && last.k < fxMonday(pd)) weeks.push({ k: fxMonday(pd), d: pd, c: price });
  return { source: dy.source, sym: root, weeks, days, price, priceAt };
}
async function futSimCandles(root, period, interval) {
  const cfg = SIM_PERIODS[period], iv = interval || cfg.interval;
  const s = await getFutSeries(root, iv), candles = s.candles, from = Math.floor(Date.now() / 1000) - cfg.days * 86400;
  let start = candles.findIndex((k) => k.t >= from);
  if (start < 0) start = Math.max(1, candles.length - 50); else if (start < 1) start = 1;
  return { source: s.source === 'etf' ? 'etf' : 'yahoo', sym: root, period, interval: iv, start, candles, intervals: cfg.intervals };
}

// ---- High-impact news for the trading page ----
// History and replays: a built-in list of events that are scheduled ahead of time (FOMC and ECB decision dates from the
// central banks' published calendars, US jobs report dates estimated with the BLS rule), so nothing from the future leaks in.
// Current week: Forex Factory's free weekly calendar feed (all currencies, high impact only), cached for an hour.
const NEWS_SCHED = '2021-01-21EURE 2021-01-27USDF 2021-02-05USDN 2021-03-05USDN 2021-03-11EURE 2021-03-17USDF 2021-04-02USDN 2021-04-22EURE 2021-04-28USDF 2021-05-07USDN 2021-06-04USDN 2021-06-10EURE 2021-06-16USDF 2021-07-02USDN 2021-07-22EURE 2021-07-28USDF 2021-08-06USDN 2021-09-03USDN 2021-09-09EURE 2021-09-22USDF 2021-10-08USDN 2021-10-28EURE 2021-11-03USDF 2021-11-05USDN 2021-12-03USDN 2021-12-15USDF 2021-12-16EURE 2022-01-07USDN 2022-01-26USDF 2022-02-03EURE 2022-02-04USDN 2022-03-04USDN 2022-03-10EURE 2022-03-16USDF 2022-04-01USDN 2022-04-14EURE 2022-05-04USDF 2022-05-06USDN 2022-06-03USDN 2022-06-09EURE 2022-06-15USDF 2022-07-08USDN 2022-07-21EURE 2022-07-27USDF 2022-08-05USDN 2022-09-02USDN 2022-09-08EURE 2022-09-21USDF 2022-10-07USDN 2022-10-27EURE 2022-11-02USDF 2022-11-04USDN 2022-12-02USDN 2022-12-14USDF 2022-12-15EURE 2023-01-06USDN 2023-02-01USDF 2023-02-02EURE 2023-02-03USDN 2023-03-10USDN 2023-03-16EURE 2023-03-22USDF 2023-04-07USDN 2023-05-03USDF 2023-05-04EURE 2023-05-05USDN 2023-06-02USDN 2023-06-14USDF 2023-06-15EURE 2023-07-07USDN 2023-07-26USDF 2023-07-27EURE 2023-08-04USDN 2023-09-01USDN 2023-09-14EURE 2023-09-20USDF 2023-10-06USDN 2023-10-26EURE 2023-11-01USDF 2023-11-03USDN 2023-12-08USDN 2023-12-13USDF 2023-12-14EURE 2024-01-05USDN 2024-01-25EURE 2024-01-31USDF 2024-02-02USDN 2024-03-07EURE 2024-03-08USDN 2024-03-20USDF 2024-04-05USDN 2024-04-11EURE 2024-05-01USDF 2024-05-03USDN 2024-06-06EURE 2024-06-07USDN 2024-06-12USDF 2024-07-05USDN 2024-07-18EURE 2024-07-31USDF 2024-08-02USDN 2024-09-06USDN 2024-09-12EURE 2024-09-18USDF 2024-10-04USDN 2024-10-17EURE 2024-11-01USDN 2024-11-07USDF 2024-12-06USDN 2024-12-12EURE 2024-12-18USDF 2025-01-03USDN 2025-01-29USDF 2025-01-30EURE 2025-02-07USDN 2025-03-06EURE 2025-03-07USDN 2025-03-19USDF 2025-04-04USDN 2025-04-17EURE 2025-05-02USDN 2025-05-07USDF 2025-06-05EURE 2025-06-06USDN 2025-06-18USDF 2025-07-03USDN 2025-07-24EURE 2025-07-30USDF 2025-08-01USDN 2025-09-05USDN 2025-09-11EURE 2025-09-17USDF 2025-10-03USDN 2025-10-29USDF 2025-10-30EURE 2025-11-07USDN 2025-12-05USDN 2025-12-10USDF 2025-12-18EURE 2026-01-02USDN 2026-01-28USDF 2026-02-05EURE 2026-02-06USDN 2026-03-06USDN 2026-03-18USDF 2026-03-19EURE 2026-04-03USDN 2026-04-29USDF 2026-04-30EURE 2026-05-08USDN 2026-06-05USDN 2026-06-11EURE 2026-06-17USDF 2026-07-03USDN 2026-07-23EURE 2026-07-29USDF 2026-08-07USDN 2026-09-04USDN 2026-09-10EURE 2026-09-16USDF 2026-10-02USDN 2026-10-28USDF 2026-10-29EURE 2026-11-06USDN 2026-12-04USDN 2026-12-09USDF 2026-12-17EURE 2027-01-02USDN 2027-01-27USDF 2027-02-04EURE 2027-02-05USDN 2027-03-05USDN 2027-03-17USDF 2027-03-18EURE 2027-04-02USDN 2027-04-28USDF 2027-04-29EURE 2027-05-07USDN 2027-06-04USDN 2027-06-09USDF 2027-06-10EURE 2027-07-02USDN 2027-07-22EURE 2027-07-28USDF 2027-08-06USDN 2027-09-03USDN 2027-09-09EURE 2027-09-15USDF 2027-10-08USDN 2027-10-27USDF 2027-10-28EURE 2027-11-05USDN 2027-11-17USDF 2027-12-03USDN 2027-12-16EURE 2028-01-07USDN'.split(' ').map((x) => ({ date: x.slice(0, 10), ccy: x.slice(10, 13), title: { F: 'FOMC rate decision', E: 'ECB rate decision', N: 'US jobs report (NFP, date estimated)' }[x[13]], time: null, src: 'scheduled' }));
let ffCache = { at: 0, events: null };
function ffWeek() {
  if (ffCache.events && Date.now() - ffCache.at < 3600000) return Promise.resolve(ffCache.events);
  return new Promise((resolve) => {
    const req = https.get(process.env.FF_URL || 'https://nfs.faireconomy.media/ff_calendar_thisweek.json', { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; trading-page/1.0)' } }, (r) => {
      const chunks = []; let size = 0;
      r.on('data', (c) => { size += c.length; if (size > 2e6) req.destroy(); else chunks.push(c); });
      r.on('end', () => {
        let j = null; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
        if (r.statusCode !== 200 || !Array.isArray(j)) return resolve(ffCache.events);
        const ev = j.filter((x) => x && x.impact === 'High' && /^[A-Z]{3}$/.test(x.country || '') && x.date).map((x) => {
          const t = Date.parse(x.date), o = { date: new Date(t).toISOString().slice(0, 10), time: isFinite(t) ? new Date(t).toISOString() : null, ccy: x.country, title: String(x.title || '').slice(0, 80), src: 'forexfactory' };
          ['forecast', 'previous', 'actual'].forEach((k) => { const v = String(x[k] == null ? '' : x[k]).trim().slice(0, 20); if (v) o[k] = v; });
          return o;
        });
        ffCache = { at: Date.now(), events: ev }; keepNews(ev); resolve(ev);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve(ffCache.events));
  });
}
// Forex Factory only serves the current week, so each week's events are kept in fx-cache.json (fxStore.news) for later
// "Why it failed/worked" checks. Same event (currency + time + title) is updated in place; about 2 years are kept.
function keepNews(ev) {
  if (!Array.isArray(ev) || !ev.length) return;
  const all = Array.isArray(fxStore.news) ? fxStore.news : [], idx = {};
  all.forEach((x, i) => { idx[x.ccy + '|' + (x.time || x.date) + '|' + x.title] = i; });
  ev.forEach((x) => { const k = x.ccy + '|' + (x.time || x.date) + '|' + x.title; if (idx[k] != null) all[idx[k]] = x; else { idx[k] = all.length; all.push(x); } });
  const cut = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10);
  fxStore.news = all.filter((x) => x.date >= cut).slice(-6000); saveFxStore();
}
async function newsBetween(from, to, ccys) {
  let ff = null; const today = new Date().toISOString().slice(0, 10);
  if (to >= fxMonday(today) && from <= today) ff = await ffWeek(); // the live feed only covers the current week
  const ffDays = new Set((ff || []).map((x) => x.date)), out = [];
  NEWS_SCHED.forEach((x) => { if (x.date >= from && x.date <= to && ccys.indexOf(x.ccy) > -1 && !(ff && ffDays.size && x.date >= fxMonday(today) && x.date < fxMonday(new Date(Date.parse(today) + 7 * 86400000).toISOString()))) out.push(x); });
  (ff || []).forEach((x) => { if (x.date >= from && x.date <= to && ccys.indexOf(x.ccy) > -1) out.push(x); });
  // earlier weeks saved from the feed: they replace the built-in list on the days they cover (same events, with times)
  const thisWk = fxMonday(today), kept = (fxStore.news || []).filter((x) => x.date >= from && x.date <= to && x.date < thisWk && ccys.indexOf(x.ccy) > -1);
  if (kept.length) {
    const keptWks = new Set((fxStore.news || []).map((x) => fxMonday(x.date)));
    for (let i = out.length - 1; i >= 0; i--) if (out[i].src === 'scheduled' && keptWks.has(fxMonday(out[i].date))) out.splice(i, 1);
    kept.forEach((x) => out.push(x));
  }
  return out.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}

// Google sign-in and per-user trade history for trading.aleiapps.com.
// GOOGLE_CLIENT_ID comes from the environment. Trades live in trades.json next to this file (git-ignored, like scores.json).
const TRADES_DB = process.env.TRADING_DATA_FILE || path.join(DIR, 'trades.json');
const SESSION_DAYS = 30, MAX_USERS = 2000, MAX_TRADES = 2000;
let tradesDb = { secret: '', users: {} };
try { tradesDb = JSON.parse(fs.readFileSync(TRADES_DB, 'utf8')); } catch (e) {}
if (!tradesDb.users) tradesDb.users = {};
if (!tradesDb.secret) { tradesDb.secret = crypto.randomBytes(32).toString('hex'); saveTrades(); }
function saveTrades() {
  try { fs.writeFileSync(TRADES_DB + '.tmp', JSON.stringify(tradesDb)); fs.renameSync(TRADES_DB + '.tmp', TRADES_DB); } catch (e) { console.error('could not save trades:', e.message); }
}
// ---- Inbox: per-user messages, e.g. "your live trade won/lost". Live trading later only needs to call inboxTradeClosed(). ----
const INBOX_KEEP = 100;
function inboxAdd(u, msg) {
  if (!u) return null;
  if (!Array.isArray(u.inbox)) u.inbox = [];
  const m = Object.assign({ id: crypto.randomBytes(6).toString('hex'), at: Date.now(), read: false }, msg);
  u.inbox.unshift(m); if (u.inbox.length > INBOX_KEEP) u.inbox.length = INBOX_KEEP;
  return m;
}
// t: a journal trade whose result just became win/loss/breakeven; how: where we learned it (e.g. "Closed on cTrader").
function inboxTradeClosed(u, t, how) {
  if (!u || !t || t.mode === 'sim' || ['win', 'loss', 'breakeven'].indexOf(t.result) < 0) return null;
  if (!Array.isArray(u.inbox)) u.inbox = [];
  if (u.inbox.some((m) => m.tradeId === t.id && m.kind === t.result)) return null;
  const word = t.result === 'win' ? 'won' : t.result === 'loss' ? 'lost' : 'broke even';
  const pnl = typeof t.pnl === 'number' ? (t.pnl < 0 ? '-$' : '+$') + Math.abs(t.pnl).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '';
  return inboxAdd(u, { kind: t.result, tradeId: t.id, pair: t.pair, title: t.pair + ' ' + (t.dir === 'long' ? 'buy' : 'sell') + ' ' + word + (pnl ? ' ' + pnl : ''),
    text: (how || 'Trade closed') + '. Entry ' + t.entry + (t.exit ? ', exit ' + t.exit : '') + '.' });
}
// ---- 1.0.118 Alerts (inbox only): watched Trade prospects hitting stop/target, and high-impact news ahead for open trades ----
// The page sends this week's top prospects (POST /api/alerts/watch); a sweep checks them against the live price feed.
const ALERT_WATCH_MAX = 6, NEWS_AHEAD_MS = 75 * 60000;
function alertsWatch(u, b) {
  const wk = fxMonday(new Date().toISOString()), items = (Array.isArray(b.items) ? b.items : []).slice(0, ALERT_WATCH_MAX).map((x) => {
    const pair = String(x.pair || '').toUpperCase(), dir = x.dir === 'short' ? 'short' : 'long', entry = Number(x.entry), stop = Number(x.stop), target = Number(x.target);
    if (FX_PAIRS.indexOf(pair) < 0 || !(entry > 0) || !(stop > 0) || !(target > 0)) return null;
    if (dir === 'long' ? !(stop < entry && target > entry) : !(stop > entry && target < entry)) return null;
    return { pair, dir, entry, stop, target, name: String(x.name || '').slice(0, 60), from: String(x.from || '').slice(0, 10) };
  }).filter(Boolean);
  const old = u.watch && u.watch.week === wk ? u.watch.items : [];
  // keep what was already alerted, so re-sending the list never repeats a message
  items.forEach((it) => { const o = old.find((q) => q.pair === it.pair && q.dir === it.dir && Math.abs(q.entry - it.entry) < 1e-9); if (o && o.done) it.done = o.done; });
  u.watch = { week: wk, items, at: Date.now() };
  return items.length;
}
function fmtPx(pair, v) { return (+v).toFixed(/JPY/.test(pair) ? 3 : 5); }
async function alertsProspects() {
  if (fxWeekend()) return;
  const wk = fxMonday(new Date().toISOString()), users = Object.keys(tradesDb.users).map((k) => tradesDb.users[k]).filter((u) => u.watch && u.watch.week === wk && u.watch.items.some((it) => !it.done));
  if (!users.length) return;
  const pairs = [...new Set([].concat(...users.map((u) => u.watch.items.filter((it) => !it.done).map((it) => it.pair))))].slice(0, 12), px = {};
  // Twelve Data's free tier is small (7/min, 750/day, shared with every page view): reuse prices under 30 min old and fetch
  // at most 2 more per sweep, only while the minute budget has room, so pairs are checked in turn.
  let fetched = 0;
  for (const p of pairs) {
    let r = fxStore.price[p];
    if ((!r || Date.now() - r.at > 30 * 60000) && fetched < 2 && fxCalls.length <= 3 && fxDay.n < 600) { fetched++; try { r = await getPrice(p); } catch (e) {} }
    if (r && r.v > 0 && Date.now() - r.at < 3 * 3600000) px[p] = r;
  }
  let dirty = false;
  users.forEach((u) => u.watch.items.forEach((it) => {
    const r = px[it.pair]; if (it.done || !r) return;
    const sg = it.dir === 'long' ? 1 : -1, won = (r.v - it.target) * sg >= 0, lost = (r.v - it.stop) * sg <= 0;
    if (!won && !lost) return;
    it.done = won ? 'win' : 'loss'; dirty = true;
    inboxAdd(u, { kind: it.done, src: 'prospect', pair: it.pair, title: 'Prospect ' + it.pair + ' ' + (sg > 0 ? 'buy' : 'sell') + ' hit its ' + (won ? 'target' : 'stop'),
      text: 'Trade prospects idea' + (it.name ? ' (' + it.name + ')' : '') + ': entry ' + fmtPx(it.pair, it.entry) + ', ' + (won ? 'target ' + fmtPx(it.pair, it.target) : 'stop ' + fmtPx(it.pair, it.stop)) + '. Live price ' + fmtPx(it.pair, r.v) + '. At 1% risk that is ' + (won ? '+1%' : '-1%') + ' of the account.' });
  }));
  if (dirty) saveTrades();
}
// Pairs a user has open for real: journal trades that aren't simulator ones (live-account copies included) plus extension positions.
function openPairs(u) {
  const s = new Set();
  (u.trades || []).forEach((t) => { if (t.mode !== 'sim' && t.result === 'open' && t.pair) s.add(String(t.pair).toUpperCase()); });
  const L = u.live; if (L && Array.isArray(L.positions) && Date.now() - (L.at || 0) < 6 * 3600000) L.positions.forEach((p) => { const sym = String(p.pair || p.symbol || '').toUpperCase().replace(/[^A-Z]/g, ''), fp = FX_PAIRS.find((x) => sym.indexOf(x) > -1); if (fp) s.add(fp); });
  return [...s].filter((p) => FX_PAIRS.indexOf(p) > -1);
}
async function alertsNews() {
  const users = Object.keys(tradesDb.users).map((k) => tradesDb.users[k]).map((u) => [u, openPairs(u)]).filter((x) => x[1].length);
  if (!users.length) return;
  const ev = await ffWeek(); if (!Array.isArray(ev) || !ev.length) return;
  const now = Date.now(), soon = ev.filter((e) => { const t = Date.parse(e.time || ''); return isFinite(t) && t > now && t - now <= NEWS_AHEAD_MS; });
  if (!soon.length) return;
  let dirty = false;
  users.forEach(([u, pairs]) => {
    if (!u.newsSent || typeof u.newsSent !== 'object') u.newsSent = {};
    Object.keys(u.newsSent).forEach((k) => { if (now - u.newsSent[k] > 3 * 86400000) delete u.newsSent[k]; });
    soon.forEach((e) => {
      const hit = pairs.filter((p) => p.slice(0, 3) === e.ccy || p.slice(3) === e.ccy), key = e.ccy + '|' + e.time + '|' + e.title;
      if (!hit.length || u.newsSent[key]) return;
      u.newsSent[key] = now; dirty = true;
      const mins = Math.max(1, Math.round((Date.parse(e.time) - now) / 60000));
      inboxAdd(u, { kind: 'news', src: 'news', pair: hit[0], title: 'High-impact news in about ' + mins + ' min: ' + e.ccy + ' ' + e.title,
        text: 'You have ' + hit.join(', ') + ' open. Big news can move price fast, past a stop. Check your firm\'s news rule.' + (e.forecast ? ' Forecast ' + e.forecast + (e.previous ? ', previous ' + e.previous : '') + '.' : '') });
    });
  });
  if (dirty) saveTrades();
}
setInterval(() => { alertsNews().catch(() => {}); }, 15 * 60000).unref();
setInterval(() => { alertsProspects().catch(() => {}); }, 30 * 60000).unref();
setTimeout(() => { alertsNews().catch(() => {}); alertsProspects().catch(() => {}); }, 90000).unref();
function httpsJson(u) {
  return new Promise((resolve, reject) => {
    const req = https.get(u, { timeout: 10000 }, (r) => {
      const chunks = []; r.on('data', (c) => chunks.push(c));
      r.on('end', () => { try { resolve({ json: JSON.parse(Buffer.concat(chunks).toString('utf8')), headers: r.headers }); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject);
  });
}
const gKeys = { at: 0, ttl: 3600000, keys: {} };
async function googleKey(kid) {
  if (!gKeys.keys[kid] || Date.now() - gKeys.at > gKeys.ttl) {
    const r = await httpsJson('https://www.googleapis.com/oauth2/v3/certs');
    const keys = {}; (r.json.keys || []).forEach((k) => { keys[k.kid] = k; });
    const m = /max-age=(\d+)/.exec(String(r.headers['cache-control'] || ''));
    gKeys.keys = keys; gKeys.at = Date.now(); gKeys.ttl = m ? Math.min(86400000, Number(m[1]) * 1000) : 3600000;
  }
  const jwk = gKeys.keys[kid]; if (!jwk) throw new Error('unknown key');
  return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}
function b64u(str) { return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
async function verifyGoogle(token) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('no client id');
  const parts = String(token || '').split('.'); if (parts.length !== 3) throw new Error('bad token');
  const head = JSON.parse(b64u(parts[0]).toString('utf8')), body = JSON.parse(b64u(parts[1]).toString('utf8'));
  if (head.alg !== 'RS256') throw new Error('bad alg');
  const key = await googleKey(head.kid);
  if (!crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, b64u(parts[2]))) throw new Error('bad signature');
  const now = Date.now() / 1000;
  if (body.iss !== 'accounts.google.com' && body.iss !== 'https://accounts.google.com') throw new Error('bad issuer');
  if (body.aud !== clientId) throw new Error('bad audience');
  if (!(body.exp > now) || (body.iat && body.iat > now + 300)) throw new Error('expired');
  if (!body.sub) throw new Error('no subject');
  return body;
}
function pageWithKey(hex) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, 'site', 'trading', 'data.json'), 'utf8'));
    const ct = Buffer.from(d.ct, 'base64'), dc = crypto.createDecipheriv('aes-256-gcm', Buffer.from(hex, 'hex'), Buffer.from(d.iv, 'base64'));
    dc.setAuthTag(ct.subarray(ct.length - 16)); dc.update(ct.subarray(0, ct.length - 16)); dc.final();
    return { iv: d.iv, ct: d.ct };
  } catch (e) { return null; }
}
function sessionSign(sub, exp) { return crypto.createHmac('sha256', tradesDb.secret).update(sub + '.' + exp).digest('base64url'); }
function sessionUser(req) {
  const m = /(?:^|;\s*)tsess=([^;]+)/.exec(String(req.headers.cookie || '')); if (!m) return null;
  const [sub, exp, sig] = decodeURIComponent(m[1]).split('.');
  if (!sub || !(Number(exp) > Date.now() / 1000) || !sig) return null;
  const want = Buffer.from(sessionSign(sub, exp)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  return tradesDb.users[sub] ? sub : null;
}
function setSession(res, sub) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  // Shared with aleiapps.com only when served from it (local test servers on localhost would reject the Domain).
  const host = String((res.req && res.req.headers.host) || '').split(':')[0].toLowerCase();
  const dom = /(^|\.)aleiapps\.com$/.test(host) ? ' Domain=.aleiapps.com;' : '';
  res.setHeader('Set-Cookie', 'tsess=' + encodeURIComponent(sub + '.' + exp + '.' + sessionSign(sub, exp)) + '; Path=/;' + dom + ' HttpOnly; Secure; SameSite=Lax; Max-Age=' + SESSION_DAYS * 86400);
}
const T_RESULTS = ['open', 'win', 'loss', 'breakeven'];
function num(v) { const n = Number(v); return isFinite(n) ? n : null; }
function cleanTrade(b) {
  const pair = String(b.pair || '').toUpperCase();
  if (FX_PAIRS.indexOf(pair) < 0) return null;
  const dir = b.dir === 'short' ? 'short' : b.dir === 'long' ? 'long' : null; if (!dir) return null;
  const entry = num(b.entry); if (!(entry > 0)) return null;
  return {
    pair, dir, entry, stop: num(b.stop), target: num(b.target), lots: num(b.lots), account: num(b.account),
    setup: String(b.setup || '').slice(0, 120), mode: b.mode === 'sim' ? 'sim' : 'live', week: String(b.week || '').slice(0, 10),
    result: T_RESULTS.indexOf(b.result) > -1 ? b.result : 'open', exit: num(b.exit), pnl: num(b.pnl), note: String(b.note || '').slice(0, 300),
  };
}
// ---- TradeLocker (Alpha Capital) connection for trading.aleiapps.com ----
// Credentials live only in the droplet environment (setup-tradelocker.sh writes them to root-only /etc/flappy/tradelocker.env):
//   TL_ENV (https://demo.tradelocker.com or https://live.tradelocker.com), TL_EMAIL_B64, TL_PASSWORD_B64, TL_SERVER_B64,
//   TL_ACCOUNT_ID (optional, picks the account), TL_ALLOW (comma-separated Google emails allowed to use it).
// Orders are only placed when the allowed user confirms each one on the page. Nothing trades on its own.
const B64 = (v) => { try { return Buffer.from(String(v || ''), 'base64').toString('utf8'); } catch (e) { return ''; } };
function tlConf() {
  const env = String(process.env.TL_ENV || '').trim().replace(/\/+$/, '');
  const c = { env, email: B64(process.env.TL_EMAIL_B64), password: B64(process.env.TL_PASSWORD_B64), server: B64(process.env.TL_SERVER_B64),
    accountId: String(process.env.TL_ACCOUNT_ID || '').trim(), allow: String(process.env.TL_ALLOW || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean) };
  c.ready = /^https:\/\/[a-z0-9.-]+$/i.test(env) && !!c.email && !!c.password && !!c.server && c.allow.length > 0;
  c.demo = /demo/i.test(env);
  return c;
}
const tl = { access: '', refresh: '', exp: 0, account: null, config: null, configAt: 0, instr: null, instrAt: 0, statusAt: 0, status: null, lastErr: '' };
class TLError extends Error { constructor(msg, code) { super(msg); this.code = code || 0; } }
function tlHttp(method, pathq, body, auth) {
  const c = tlConf();
  return new Promise((resolve, reject) => {
    const u = new URL(c.env + '/backend-api' + pathq);
    const data = body ? JSON.stringify(body) : null;
    const headers = { Accept: 'application/json' };
    if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
    if (auth) { headers.Authorization = 'Bearer ' + tl.access; if (tl.account) headers.accNum = String(tl.account.accNum); }
    const rq = https.request(u, { method, headers, timeout: 15000 }, (r) => {
      let d = ''; r.on('data', (ch) => { d += ch; if (d.length > 4e6) r.destroy(); });
      r.on('end', () => {
        let j = null; try { j = JSON.parse(d); } catch (e) {}
        if (r.statusCode === 401 || r.statusCode === 403) return reject(new TLError('auth', r.statusCode));
        if (r.statusCode === 429) return reject(new TLError('rate limited', 429));
        if (r.statusCode >= 400 || !j) return reject(new TLError('broker error ' + r.statusCode + (j && (j.errmsg || j.message) ? ': ' + String(j.errmsg || j.message).slice(0, 160) : ''), r.statusCode));
        if (j.s && j.s !== 'ok') return reject(new TLError('broker rejected: ' + String(j.errmsg || j.message || j.s).slice(0, 160), 400));
        resolve(j);
      });
    });
    rq.on('timeout', () => rq.destroy(new Error('timeout')));
    rq.on('error', (e) => reject(new TLError(e.message === 'timeout' ? 'broker timeout' : 'cannot reach broker')));
    if (data) rq.write(data);
    rq.end();
  });
}
function jwtExp(tok) { try { return JSON.parse(b64u(tok.split('.')[1]).toString('utf8')).exp * 1000 || 0; } catch (e) { return 0; } }
let tlLoginP = null;
async function tlLogin(force) {
  if (!force && tl.access && tl.exp - Date.now() > 60000) return;
  if (tlLoginP) return tlLoginP;
  tlLoginP = (async () => {
    const c = tlConf(); if (!c.ready) throw new TLError('not set up');
    let j = null;
    if (!force && tl.refresh) { try { j = await tlHttp('POST', '/auth/jwt/refresh', { refreshToken: tl.refresh }); } catch (e) { j = null; } }
    if (!j) j = await tlHttp('POST', '/auth/jwt/token', { email: c.email, password: c.password, server: c.server }).catch((e) => { throw e.message === 'auth' ? new TLError('TradeLocker login failed: check email, password and server') : e; });
    if (!j.accessToken) throw new TLError('TradeLocker login failed');
    tl.access = j.accessToken; tl.refresh = j.refreshToken || ''; tl.exp = jwtExp(j.accessToken) || Date.now() + 10 * 60000;
    if (!tl.account) {
      const a = await tlHttp('GET', '/auth/jwt/all-accounts', null, true);
      const list = (a.accounts || []);
      const pick = c.accountId ? list.find((x) => String(x.id) === c.accountId || String(x.accNum) === c.accountId) : list[0];
      if (!pick) throw new TLError(c.accountId ? 'account ' + c.accountId + ' not found on this login' : 'no accounts on this login');
      tl.account = { id: String(pick.id), accNum: String(pick.accNum), name: String(pick.name || ''), currency: String(pick.currency || 'USD') };
    }
  })().finally(() => { tlLoginP = null; });
  return tlLoginP;
}
async function tlApi(method, pathq, body) {
  await tlLogin();
  try { return await tlHttp(method, pathq, body, true); }
  catch (e) { if (e.message !== 'auth') throw e; await tlLogin(true); return tlHttp(method, pathq, body, true); }
}
async function tlConfig() {
  if (tl.config && Date.now() - tl.configAt < 86400000) return tl.config;
  const j = await tlApi('GET', '/trade/config'); tl.config = j.d || {}; tl.configAt = Date.now(); return tl.config;
}
function tlCols(cfg, name) { return ((cfg[name] || {}).columns || []).map((x) => x.id); }
function tlZip(cols, row) { const o = {}; cols.forEach((k, i) => { o[k] = row[i]; }); return o; }
async function tlInstruments() {
  if (tl.instr && Date.now() - tl.instrAt < 86400000) return tl.instr;
  const j = await tlApi('GET', '/trade/accounts/' + tl.account.id + '/instruments');
  const byPair = {}, byId = {};
  ((j.d || {}).instruments || []).forEach((x) => {
    const nm = String(x.name || '').toUpperCase(), key = nm.replace(/[^A-Z]/g, '').slice(0, 6);
    if (FX_PAIRS.indexOf(key) < 0) return;
    const routes = x.routes || [], tr = routes.find((r) => r.type === 'TRADE'), ir = routes.find((r) => r.type === 'INFO');
    const it = { id: String(x.tradableInstrumentId), name: nm, pair: key, trade: tr ? String(tr.id) : null, info: ir ? String(ir.id) : null };
    byId[it.id] = it;
    if (!byPair[key] || nm === key) byPair[key] = it; // prefer the plain name over suffixed ones
  });
  tl.instr = { byPair, byId }; tl.instrAt = Date.now(); return tl.instr;
}
async function tlQuote(pair) {
  const ins = (await tlInstruments()).byPair[pair]; if (!ins || !ins.info) throw new TLError(pair + ' is not tradable on this account');
  const j = await tlApi('GET', '/trade/quotes?tradableInstrumentId=' + ins.id + '&routeId=' + ins.info);
  const ap = Number((j.d || {}).ap), bp = Number((j.d || {}).bp);
  if (!(ap > 0) || !(bp > 0)) throw new TLError('no price for ' + pair);
  return { ap, bp, mid: (ap + bp) / 2 };
}
// USD value of 1 unit of the quote currency, from broker prices
async function tlQuoteToUsd(pair, px) {
  const q = pair.slice(3); if (q === 'USD') return 1;
  if (pair.slice(0, 3) === 'USD') return 1 / px;
  if (FX_PAIRS.indexOf(q + 'USD') > -1) return (await tlQuote(q + 'USD')).mid;
  return 1 / (await tlQuote('USD' + q)).mid;
}
// The5ers forex programs (checked against third-party summaries of the5ers.com plan pages, Sep to Nov 2026).
// daily: fraction of the account size (null = no daily limit), max: static max loss. Must match the The5ers entries of PROGRAMS on the page (Lucid futures programs are page-only: no broker orders).
const T_PROGRAMS = {
  hs: { sizes: [2500, 5000, 10000, 25000, 50000, 100000], daily: (z) => (z >= 50000 ? 0.04 : 0.05), max: (z) => (z >= 50000 ? 0.08 : 0.10) },
  pg: { sizes: [5000, 10000, 20000, 50000], daily: () => 0.03, max: () => 0.06 },
  hg: { sizes: [5000, 10000, 20000], daily: () => 0.03, max: () => 0.06 },
  bc: { sizes: [20000, 100000, 250000], daily: () => null, max: () => 0.05 },
  bcf: { sizes: [20000, 100000, 250000], daily: () => 0.03, max: () => 0.04 },
  // Alpha Capital Group (third-party summaries, Oct 2026): static daily and max loss. Must match the ACG entries of PROGRAMS on the page.
  ap: { sizes: [5000, 10000, 25000, 50000, 100000, 200000], daily: () => 0.05, max: () => 0.10 },
  as: { sizes: [5000, 10000, 25000, 50000, 100000, 200000], daily: () => 0.04, max: () => 0.10 },
  ao: { sizes: [5000, 10000, 25000, 50000, 100000, 200000], daily: () => 0.03, max: () => 0.06 },
  // MT5 (demo) on the page: no firm; the size is the live MT5 balance (checked against the EA's account below). Must match md/mdp in PROGRAMS.
  md: { mt5: true, sizes: [], daily: () => null, max: () => 1 },
  mdp: { mt5: true, sizes: [], daily: () => 0.05, max: () => 0.10 },
};
const T_RISK = 0.01, LOT = 100000;
// 1.0.130 (Al): the page's Aggressive risk model uncaps one order to 1.5% of the account; everything else stays at 1%.
const T_RISK_AGGR = 0.015;
function riskCap(b) { return b && b.riskModel === 'aggr' ? T_RISK_AGGR : T_RISK; }
function capPct(c) { return Math.round(c * 1000) / 10 + '%'; }

// ---- TradeLocker adapter (kept for accounts on TradeLocker) ----
async function tlSnapshot(fresh) {
  if (!fresh && tl.status && Date.now() - tl.statusAt < 5000) return tl.status;
  const cfg = await tlConfig(), instr = await tlInstruments();
  const [st, ps] = await Promise.all([tlApi('GET', '/trade/accounts/' + tl.account.id + '/state'), tlApi('GET', '/trade/accounts/' + tl.account.id + '/positions')]);
  const acct = tlZip(tlCols(cfg, 'accountDetailsConfig'), (st.d || {}).accountDetailsData || []);
  const pcols = tlCols(cfg, 'positionsConfig');
  const positions = ((ps.d || {}).positions || []).map((row) => {
    const p = tlZip(pcols, row), ins = instr.byId[String(p.tradableInstrumentId)];
    return { id: String(p.id), pair: ins ? ins.pair : null, symbol: ins ? ins.name : String(p.tradableInstrumentId), side: p.side, lots: Number(p.qty), entry: Number(p.avgPrice),
      pnl: Number(p.unrealizedPl), stopId: p.stopLossId ? String(p.stopLossId) : null, targetId: p.takeProfitId ? String(p.takeProfitId) : null, opened: Number(p.openDate) || null };
  });
  const n = (k) => (isFinite(Number(acct[k])) ? Number(acct[k]) : null);
  tl.status = { account: { name: tl.account.name, id: tl.account.id, currency: tl.account.currency, balance: n('balance'), equity: n('projectedBalance'),
    todayNet: n('todayNet'), openPnl: n('openNetPnL'), todayTrades: n('todayTradesCount') }, positions };
  tl.statusAt = Date.now();
  return tl.status;
}
async function tlStopsFor(positions) {
  const cfg = await tlConfig();
  const j = await tlApi('GET', '/trade/accounts/' + tl.account.id + '/orders');
  const cols = tlCols(cfg, 'ordersConfig'), byId = {};
  ((j.d || {}).orders || []).forEach((row) => { const o = tlZip(cols, row); byId[String(o.id)] = o; });
  positions.forEach((p) => {
    const s = p.stopId && byId[p.stopId], t = p.targetId && byId[p.targetId];
    p.stop = s ? Number(s.stopPrice || s.price) || null : null; p.target = t ? Number(t.price || t.stopPrice) || null : null;
  });
}
const TL = {
  name: 'TradeLocker',
  conf: tlConf,
  async snapshot(fresh) { const s = await tlSnapshot(fresh); const positions = s.positions.map((x) => Object.assign({}, x)); await tlStopsFor(positions).catch(() => {}); return { account: s.account, positions }; },
  quote: tlQuote,
  quoteToUsd: tlQuoteToUsd,
  async place(o) {
    const ins = (await tlInstruments()).byPair[o.pair];
    if (!ins || !ins.trade) throw new TLError(o.pair + ' is not tradable on this account');
    const r = await tlApi('POST', '/trade/accounts/' + tl.account.id + '/orders', {
      tradableInstrumentId: ins.id, routeId: ins.trade, qty: String(o.lots), side: o.side, type: 'market', validity: 'IOC', price: 0,
      stopLoss: o.stop, stopLossType: 'absolute', takeProfit: o.target, takeProfitType: 'absolute',
    });
    const orderId = String(((r.d || {}).orderId) || '');
    if (!orderId) throw new TLError('The broker did not confirm the order. Check TradeLocker before trying again.');
    let pos = null;
    for (let i = 0; i < 4 && !pos; i++) {
      await new Promise((ok) => setTimeout(ok, i ? 800 : 300));
      const s2 = await tlSnapshot(true).catch(() => null);
      pos = s2 && s2.positions.find((x) => x.pair === o.pair && x.side === o.side);
    }
    return { orderId, positionId: pos ? pos.id : null, entry: pos ? pos.entry : null };
  },
  async closed(waiting) {
    const cfg = await tlConfig();
    const from = Math.min.apply(null, waiting.map((t) => Date.parse(t.created))) - 60000;
    const j = await tlApi('GET', '/trade/accounts/' + tl.account.id + '/ordersHistory?from=' + from + '&to=' + (Date.now() + 60000));
    const cols = tlCols(cfg, 'ordersHistoryConfig'), hist = ((j.d || {}).ordersHistory || []).map((row) => tlZip(cols, row)), out = {};
    for (const t of waiting) {
      const fills = hist.filter((o) => String(o.positionId) === t.broker.positionId && /fill/i.test(String(o.status)) && String(o.id) !== t.broker.orderId && Number(o.avgPrice) > 0)
        .sort((a, b) => Number(b.lastModified || b.createdDate) - Number(a.lastModified || a.createdDate));
      if (!fills.length) continue;
      const exit = Number(fills[0].avgPrice), sgn = t.dir === 'long' ? 1 : -1;
      let usd = 1; try { usd = await tlQuoteToUsd(t.pair, exit); } catch (e) {}
      out[t.id] = { exit, pnl: Math.round((exit - t.entry) * sgn * (t.lots || 0) * LOT * usd * 100) / 100, estimated: true };
    }
    return out;
  },
};

// ---- cTrader Open API adapter (The5ers on cTrader) ----
// JSON over WebSocket to demo/live.ctraderapi.com:5036. Credentials come from the droplet environment
// (setup-ctrader.sh writes them to root-only /etc/flappy/ctrader.env): CT_ENV (demo|live), CT_CLIENT_ID_B64, CT_CLIENT_SECRET_B64,
// CT_ACCESS_TOKEN_B64, CT_REFRESH_TOKEN_B64, CT_ACCOUNT (the account number shown in cTrader), CT_ALLOW (Google emails).
// Refreshed tokens are kept in ctrader-tokens.json next to server.js (git-ignored, mode 600).
const tls = require('tls'), net = require('net');
const CT_TOKENS_FILE = process.env.CT_TOKEN_FILE || path.join(DIR, 'ctrader-tokens.json');
function ctConf() {
  const env = String(process.env.CT_ENV || '').trim().toLowerCase();
  const c = { env, demo: env !== 'live', clientId: B64(process.env.CT_CLIENT_ID_B64), secret: B64(process.env.CT_CLIENT_SECRET_B64),
    access: B64(process.env.CT_ACCESS_TOKEN_B64), refresh: B64(process.env.CT_REFRESH_TOKEN_B64), account: String(process.env.CT_ACCOUNT || '').replace(/\D/g, ''),
    allow: String(process.env.CT_ALLOW || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean), url: process.env.CT_WS_URL || '' };
  c.ready = (env === 'demo' || env === 'live') && !!c.clientId && !!c.secret && !!c.access && c.allow.length > 0;
  return c;
}
// Minimal WebSocket client (RFC 6455, text frames) so the server keeps working on any Node version without packages.
function wsConnect(url, onText, onClose) {
  const u = new URL(url), secure = u.protocol === 'wss:', port = Number(u.port) || (secure ? 443 : 80);
  return new Promise((resolve, reject) => {
    const sock = secure ? tls.connect({ host: u.hostname, port, servername: u.hostname }) : net.connect({ host: u.hostname, port });
    const key = crypto.randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0), open = false, frags = [], done = false;
    const fail = (e) => { if (!open) { done = true; reject(e); } };
    sock.setTimeout(30000, () => sock.destroy(new Error('socket timeout')));
    sock.on('error', (e) => fail(new TLError('cannot reach cTrader')));
    sock.on('close', () => { if (open) onClose(); else if (!done) fail(new TLError('cannot reach cTrader')); });
    sock.on(secure ? 'secureConnect' : 'connect', () => {
      sock.write('GET ' + (u.pathname || '/') + ' HTTP/1.1\r\nHost: ' + u.host + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n');
    });
    const send = (op, data) => {
      const len = data.length, mask = crypto.randomBytes(4);
      const head = len < 126 ? Buffer.from([0x80 | op, 0x80 | len]) : len < 65536 ? Buffer.from([0x80 | op, 0x80 | 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x80 | op, 0x80 | 127, 0, 0, 0, 0]), (() => { const b = Buffer.alloc(4); b.writeUInt32BE(len); return b; })()]);
      const body = Buffer.alloc(len); for (let i = 0; i < len; i++) body[i] = data[i] ^ mask[i & 3];
      sock.write(Buffer.concat([head, mask, body]));
    };
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!open) {
        const end = buf.indexOf('\r\n\r\n'); if (end < 0) return;
        const head = buf.subarray(0, end).toString('latin1'); buf = buf.subarray(end + 4);
        const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        if (!/^HTTP\/1\.1 101/.test(head) || head.toLowerCase().indexOf(acc.toLowerCase()) < 0) { sock.destroy(); return fail(new TLError('cTrader refused the connection')); }
        open = true; sock.setTimeout(0);
        resolve({ send: (text) => send(1, Buffer.from(text, 'utf8')), close: () => { try { send(8, Buffer.alloc(0)); } catch (e) {} sock.end(); setTimeout(() => sock.destroy(), 1000).unref(); } });
      }
      while (buf.length >= 2) {
        const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80; let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = buf.readUInt32BE(6); off = 10; }
        if (masked) off += 4;
        if (buf.length < off + len) return;
        let data = buf.subarray(off, off + len);
        if (masked) { const m = buf.subarray(off - 4, off); data = Buffer.from(data.map((b, i) => b ^ m[i & 3])); }
        buf = buf.subarray(off + len);
        if (op === 9) send(10, data);
        else if (op === 8) { sock.end(); }
        else if (op === 1 || op === 0 || op === 2) { frags.push(data); if (fin) { const text = Buffer.concat(frags).toString('utf8'); frags = []; try { onText(text); } catch (e) {} } }
      }
    });
  });
}
const PT = { HEARTBEAT: 51, ERROR: 50, APP_AUTH: 2100, ACC_AUTH: 2102, NEW_ORDER: 2106, SYMBOLS: 2114, SYMBOL_BY_ID: 2116, TRADER: 2121, RECONCILE: 2124, EXEC: 2126,
  SUB_SPOTS: 2127, SPOT: 2131, ORDER_ERROR: 2132, DEALS: 2133, OA_ERROR: 2142, TOKEN_INVALID: 2147, DISCONNECT: 2148, ACCOUNTS: 2149, REFRESH: 2173, PNL: 2187, DEALS_BY_POS: 2179 };
const ct = { conn: null, connecting: null, pend: {}, seq: 0, spots: {}, syms: null, symAt: 0, info: {}, acctId: null, waiters: new Set(), hb: null, tokens: null, status: null, statusAt: 0 };
function ctTokens() {
  if (ct.tokens) return ct.tokens;
  const c = ctConf(); let t = { access: c.access, refresh: c.refresh, at: 0, envAccess: c.access };
  try { const f = JSON.parse(fs.readFileSync(CT_TOKENS_FILE, 'utf8')); if (f.envAccess === c.access && f.access) t = f; } catch (e) {} // a new token from setup wins over a saved one
  ct.tokens = t; return t;
}
function ctSaveTokens() { try { fs.writeFileSync(CT_TOKENS_FILE, JSON.stringify(ct.tokens), { mode: 0o600 }); } catch (e) { console.error('could not save cTrader tokens:', e.message); } }
function ctDrop() { if (ct.conn) { try { ct.conn.close(); } catch (e) {} } ct.conn = null; clearInterval(ct.hb); Object.values(ct.pend).forEach((p) => p.no(new TLError('cTrader connection closed'))); ct.pend = {}; ct.spots = {}; }
function ctOnText(text) {
  let m; try { m = JSON.parse(text); } catch (e) { return; }
  const type = Number(m.payloadType), pl = m.payload || {};
  if (type === PT.SPOT) { const k = String(pl.symbolId), s = ct.spots[k] || (ct.spots[k] = {}); if (pl.bid) s.bid = Number(pl.bid) / 1e5; if (pl.ask) s.ask = Number(pl.ask) / 1e5; s.at = Date.now(); }
  if (type === PT.EXEC || type === PT.ORDER_ERROR) ct.waiters.forEach((w) => w(type, pl, m.clientMsgId));
  if (type === PT.TOKEN_INVALID || type === PT.DISCONNECT) { ctDrop(); return; }
  const p = m.clientMsgId && ct.pend[m.clientMsgId];
  if (p && type !== PT.SPOT) {
    delete ct.pend[m.clientMsgId]; clearTimeout(p.timer);
    if (type === PT.OA_ERROR || type === PT.ERROR || type === PT.ORDER_ERROR) { const e = new TLError(String(pl.description || pl.errorCode || 'cTrader error').slice(0, 160), 400); e.ctCode = String(pl.errorCode || ''); p.no(e); }
    else p.ok({ type, pl });
  }
}
function ctSend(type, payload, ms) {
  if (!ct.conn) return Promise.reject(new TLError('cTrader connection closed'));
  const id = 'm' + (++ct.seq);
  return new Promise((ok, no) => {
    const timer = setTimeout(() => { delete ct.pend[id]; no(new TLError('cTrader timeout')); }, ms || 15000);
    ct.pend[id] = { ok, no, timer };
    ct.conn.send(JSON.stringify({ clientMsgId: id, payloadType: type, payload: payload || {} }));
  });
}
async function ctRefreshToken() {
  const t = ctTokens(); if (!t.refresh) throw new TLError('cTrader token expired: run the setup again with a new token');
  const r = await ctSend(PT.REFRESH, { refreshToken: t.refresh });
  t.access = r.pl.accessToken; t.refresh = r.pl.refreshToken || t.refresh; t.at = Date.now(); ctSaveTokens();
}
async function ctConnect() {
  if (ct.conn) return;
  if (ct.connecting) return ct.connecting;
  ct.connecting = (async () => {
    const c = ctConf(); if (!c.ready) throw new TLError('not set up');
    const url = c.url || ('wss://' + (c.demo ? 'demo' : 'live') + '.ctraderapi.com:5036');
    ct.conn = await wsConnect(url, ctOnText, () => { ct.conn = null; clearInterval(ct.hb); Object.values(ct.pend).forEach((p) => p.no(new TLError('cTrader connection closed'))); ct.pend = {}; ct.spots = {}; });
    ct.hb = setInterval(() => { try { ct.conn && ct.conn.send(JSON.stringify({ payloadType: PT.HEARTBEAT, payload: {} })); } catch (e) {} }, 10000); ct.hb.unref();
    try {
      await ctSend(PT.APP_AUTH, { clientId: c.clientId, clientSecret: c.secret }).catch((e) => { throw new TLError('cTrader app login failed: check the client ID and secret, and that the app is Active'); });
      const t = ctTokens();
      if (t.at && Date.now() - t.at > 20 * 86400000) await ctRefreshToken().catch(() => {});
      const auth = async () => {
        if (!ct.acctId) {
          const r = await ctSend(PT.ACCOUNTS, { accessToken: t.access });
          const list = (r.pl.ctidTraderAccount || []).filter((a) => !!a.isLive === !c.demo);
          const pick = c.account ? list.find((a) => String(a.traderLogin) === c.account || String(a.ctidTraderAccountId) === c.account) : list[0];
          if (!pick) throw new TLError(c.account ? 'account ' + c.account + ' not found on this cTrader login (' + (c.demo ? 'demo' : 'live') + ')' : 'no ' + (c.demo ? 'demo' : 'live') + ' accounts on this cTrader login');
          ct.acctId = Number(pick.ctidTraderAccountId); ct.login = String(pick.traderLogin || ''); ct.broker = String(pick.brokerTitleShort || '');
        }
        await ctSend(PT.ACC_AUTH, { ctidTraderAccountId: ct.acctId, accessToken: t.access });
      };
      try { await auth(); }
      catch (e) { if (!/token|auth/i.test((e.ctCode || '') + ' ' + e.message)) throw e; await ctRefreshToken(); await auth(); }
      if (!t.at) { t.at = Date.now(); ctSaveTokens(); }
    } catch (e) { ctDrop(); throw e; }
  })().finally(() => { ct.connecting = null; });
  return ct.connecting;
}
async function ctReq(type, payload, ms) { await ctConnect(); return ctSend(type, Object.assign({ ctidTraderAccountId: ct.acctId }, payload || {}), ms); }
async function ctSymbols() {
  if (ct.syms && Date.now() - ct.symAt < 86400000) return ct.syms;
  const r = await ctReq(PT.SYMBOLS, {});
  const byPair = {}, byId = {};
  (r.pl.symbol || []).forEach((s) => {
    const nm = String(s.symbolName || '').toUpperCase(), key = nm.replace(/[^A-Z]/g, '').slice(0, 6);
    if (FX_PAIRS.indexOf(key) < 0 || s.enabled === false) return;
    const it = { id: Number(s.symbolId), name: nm, pair: key }; byId[it.id] = it;
    if (!byPair[key] || nm === key) byPair[key] = it;
  });
  ct.syms = { byPair, byId }; ct.symAt = Date.now(); return ct.syms;
}
async function ctInfo(ids) {
  const need = ids.filter((id) => !ct.info[id]);
  if (need.length) {
    const r = await ctReq(PT.SYMBOL_BY_ID, { symbolId: need });
    (r.pl.symbol || []).forEach((s) => { ct.info[Number(s.symbolId)] = { digits: Number(s.digits), pipPosition: Number(s.pipPosition), lotSize: Number(s.lotSize) || 10000000, minVolume: Number(s.minVolume) || 0, stepVolume: Number(s.stepVolume) || 1, maxVolume: Number(s.maxVolume) || 0 }; });
  }
  return ids.map((id) => ct.info[id]);
}
async function ctQuote(pair) {
  const sym = (await ctSymbols()).byPair[pair]; if (!sym) throw new TLError(pair + ' is not tradable on this account');
  const k = String(sym.id);
  if (!ct.spots[k] || !ct.spots[k].bid || !ct.spots[k].ask) {
    ct.spots[k] = ct.spots[k] || {};
    await ctReq(PT.SUB_SPOTS, { symbolId: [sym.id] }).catch((e) => { if (!/ALREADY/i.test(e.ctCode || '')) throw e; });
    for (let i = 0; i < 50 && !(ct.spots[k] && ct.spots[k].bid && ct.spots[k].ask); i++) await new Promise((ok) => setTimeout(ok, 100));
  }
  const s = ct.spots[k]; if (!s || !s.bid || !s.ask) throw new TLError('no price for ' + pair);
  return { ap: s.ask, bp: s.bid, mid: (s.ask + s.bid) / 2 };
}
async function ctQuoteToUsd(pair, px) {
  const q = pair.slice(3); if (q === 'USD') return 1;
  if (pair.slice(0, 3) === 'USD') return 1 / px;
  if (FX_PAIRS.indexOf(q + 'USD') > -1) return (await ctQuote(q + 'USD')).mid;
  return 1 / (await ctQuote('USD' + q)).mid;
}
const money = (v, md) => Number(v || 0) / Math.pow(10, Number(md) || 2);
const CT = {
  name: 'cTrader',
  conf: ctConf,
  async snapshot(fresh) {
    if (!fresh && ct.status && Date.now() - ct.statusAt < 5000) return ct.status;
    const syms = await ctSymbols();
    const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
    const [tr, rc, pnl, deals] = await Promise.all([ctReq(PT.TRADER, {}), ctReq(PT.RECONCILE, {}), ctReq(PT.PNL, {}).catch(() => null), ctReq(PT.DEALS, { fromTimestamp: dayStart.getTime(), toTimestamp: Date.now() + 60000, maxRows: 1000 }).catch(() => null)]);
    const trader = tr.pl.trader || {}, md = trader.moneyDigits, balance = money(trader.balance, md);
    const upnl = {}; if (pnl) (pnl.pl.positionUnrealizedPnL || []).forEach((x) => { upnl[String(x.positionId)] = money(x.netUnrealizedPnL, pnl.pl.moneyDigits); });
    const pos = rc.pl.position || [];
    const infos = await ctInfo([...new Set(pos.map((p) => Number(p.tradeData.symbolId)))]).catch(() => []);
    const positions = pos.map((p) => {
      const sid = Number(p.tradeData.symbolId), s = syms.byId[sid], inf = ct.info[sid] || { lotSize: 10000000 };
      return { id: String(p.positionId), pair: s ? s.pair : null, symbol: s ? s.name : String(sid), side: Number(p.tradeData.tradeSide) === 2 || p.tradeData.tradeSide === 'SELL' ? 'sell' : 'buy',
        lots: Math.round(Number(p.tradeData.volume) / inf.lotSize * 100) / 100, entry: Number(p.price), pnl: upnl[String(p.positionId)] != null ? upnl[String(p.positionId)] : null,
        stop: Number(p.stopLoss) || null, target: Number(p.takeProfit) || null, opened: Number(p.tradeData.openTimestamp) || null };
    });
    let todayNet = null;
    if (deals) { todayNet = 0; (deals.pl.deal || []).forEach((d) => { const cp = d.closePositionDetail; if (cp) todayNet += money(Number(cp.grossProfit) + Number(cp.swap) + Number(cp.commission), cp.moneyDigits != null ? cp.moneyDigits : md); else if (d.commission) todayNet += money(d.commission, d.moneyDigits != null ? d.moneyDigits : md); }); todayNet = Math.round(todayNet * 100) / 100; }
    const openPnl = Math.round(positions.reduce((a, x) => a + (x.pnl || 0), 0) * 100) / 100;
    ct.status = { account: { name: (ct.broker ? ct.broker + ' ' : '') + (ctConf().demo ? 'demo' : 'live'), id: ct.login || String(ct.acctId), currency: 'USD', balance, equity: Math.round((balance + openPnl) * 100) / 100, todayNet, openPnl }, positions };
    ct.statusAt = Date.now();
    return ct.status;
  },
  quote: ctQuote,
  quoteToUsd: ctQuoteToUsd,
  async place(o) {
    const sym = (await ctSymbols()).byPair[o.pair]; if (!sym) throw new TLError(o.pair + ' is not tradable on this account');
    const [inf] = await ctInfo([sym.id]);
    let volume = Math.round(o.lots * inf.lotSize); volume = Math.floor(volume / inf.stepVolume) * inf.stepVolume;
    if (inf.minVolume && volume < inf.minVolume) throw new TLError('Lot size is below the minimum for ' + o.pair);
    if (inf.maxVolume && volume > inf.maxVolume) throw new TLError('Lot size is above the maximum for ' + o.pair);
    const step = Math.pow(10, Math.max(0, 5 - inf.digits)), rel = (d) => Math.max(step, Math.round(Math.abs(d) * 1e5 / step) * step);
    const side = o.side === 'buy' ? 1 : 2;
    let filled = null, failed = null, wake = null;
    const waiter = (type, pl) => {
      const ord = pl.order || {}, mine = String(ord.clientOrderId || '') === o.nonce;
      if (type === PT.EXEC && mine && Number(pl.executionType) === 3) { filled = { orderId: String(ord.orderId), positionId: String((pl.position || {}).positionId || ord.positionId || ''), entry: Number((pl.deal || {}).executionPrice || (pl.position || {}).price) || null }; wake && wake(); }
      if (type === PT.EXEC && mine && Number(pl.executionType) === 7) { failed = new TLError('broker rejected: ' + String(pl.errorCode || 'order rejected')); wake && wake(); }
    };
    ct.waiters.add(waiter);
    try {
      await ctConnect();
      await ctReq(PT.NEW_ORDER, { symbolId: sym.id, orderType: 1, tradeSide: side, volume, relativeStopLoss: rel(o.px - o.stop), relativeTakeProfit: rel(o.target - o.px),
        label: 'aleiapps', comment: 'aleiapps trading page', clientOrderId: o.nonce }).catch((e) => { throw e.ctCode && !/rejected/.test(e.message) ? new TLError('broker rejected: ' + e.message) : e; });
      if (!filled && !failed) await new Promise((ok) => { wake = ok; setTimeout(ok, 8000); });
      if (failed) throw failed;
      ct.statusAt = 0;
      if (filled) return filled;
      // no fill event yet: look for the position by its label
      const s2 = await CT.snapshot(true).catch(() => null), p = s2 && s2.positions.find((x) => x.pair === o.pair && x.side === o.side);
      if (p) return { orderId: '', positionId: p.id, entry: p.entry };
      throw new TLError('The broker did not confirm the order. Check cTrader before trying again.');
    } finally { ct.waiters.delete(waiter); }
  },
  async closed(waiting) {
    const out = {};
    for (const t of waiting) {
      const r = await ctReq(PT.DEALS_BY_POS, { positionId: Number(t.broker.positionId), fromTimestamp: Date.parse(t.created) - 86400000, toTimestamp: Date.now() + 60000 });
      const closes = (r.pl.deal || []).filter((d) => d.closePositionDetail && (Number(d.dealStatus) === 2 || d.dealStatus === 'FILLED'));
      if (!closes.length) continue;
      let pnl = 0; closes.forEach((d) => { const cp = d.closePositionDetail; pnl += money(Number(cp.grossProfit) + Number(cp.swap) + Number(cp.commission), cp.moneyDigits != null ? cp.moneyDigits : d.moneyDigits); });
      closes.sort((a, b) => Number(b.executionTimestamp) - Number(a.executionTimestamp));
      out[t.id] = { exit: Number(closes[0].executionPrice), pnl: Math.round(pnl * 100) / 100, estimated: false };
    }
    return out;
  },
};
// ---- MT5 bridge: an EA (tools/mt5/AleiappsBridge.mq5) on the owner's own PC checks in every 2 seconds ----
// Env (root-only /etc/flappy/mt5.env via `sudo bash setup-mt5.sh`): MT5_KEY (shared secret typed into the EA), MT5_ALLOW (emails
// allowed to send orders). The EA posts account, positions, quotes and closed deals; the server answers with order commands.
// Each command is handed to the EA once, so a restart can never place it twice. Works only while the PC is on with MT5 + EA running.
function mt5Conf() {
  const key = String(process.env.MT5_KEY || '').trim();
  const allow = String(process.env.MT5_ALLOW || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  return { key, allow, ready: key.length >= 24 && allow.length > 0, demo: false };
}
const MT5_ONLINE_MS = 15000;
const mt5 = { at: 0, account: null, positions: [], quotes: {}, qerr: {}, deals: {}, want: {}, wantSent: {}, cmds: [], results: {}, waiters: new Set(), demo: false, lastErr: '' };
function mt5Online() { return Date.now() - mt5.at < MT5_ONLINE_MS; }
function mt5Pair(sym) { const m = /^([A-Z]{6})/.exec(String(sym || '').toUpperCase()); return m && FX_PAIRS.indexOf(m[1]) > -1 ? m[1] : null; }
function mt5Sync(b) {
  if (!b || typeof b !== 'object') return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const a = b.account || {};
  mt5.at = Date.now(); mt5.demo = !!a.demo; mt5.ver = Number(b.ver) || 1;
  mt5.account = { name: String(a.company || 'MT5').slice(0, 60) + (a.demo ? ' demo' : ' live'), id: String(a.login || '').slice(0, 20), server: String(a.server || '').slice(0, 60),
    currency: String(a.currency || 'USD').slice(0, 6), balance: n(a.balance), equity: n(a.equity), openPnl: n(a.profit), todayNet: n(a.today) };
  mt5.positions = (Array.isArray(b.positions) ? b.positions : []).slice(0, 200).map((p) => ({
    id: String(p.ticket || ''), pair: mt5Pair(p.symbol), symbol: String(p.symbol || '').slice(0, 20), side: p.type === 'sell' ? 'sell' : 'buy',
    lots: n(p.volume), entry: n(p.open), stop: n(p.sl) || null, target: n(p.tp) || null, pnl: n(p.profit), opened: n(p.time) ? n(p.time) * 1000 : null }));
  if (b.quotes && typeof b.quotes === 'object') Object.keys(b.quotes).slice(0, 60).forEach((s) => { const p = mt5Pair(s), q = b.quotes[s] || {}; if (!p) return;
    if (n(q.bid) > 0 && n(q.ask) > 0) { mt5.quotes[p] = { bp: n(q.bid), ap: n(q.ask), mid: (n(q.bid) + n(q.ask)) / 2, closed: !!q.closed, at: Date.now() }; delete mt5.qerr[p]; }
    else if (q.err) mt5.qerr[p] = { why: String(q.err).slice(0, 40), at: Date.now() }; });
  // deals arrive newest first; sum every close of a position (partial closes) and keep the newest price as the exit
  const seen = {};
  (Array.isArray(b.deals) ? b.deals : []).slice(0, 500).forEach((d) => { const id = String(d.pos || ''); if (!id) return;
    if (!seen[id]) { seen[id] = true; mt5.deals[id] = { exit: n(d.price), pnl: n(d.net) || 0, time: n(d.time) }; } else mt5.deals[id].pnl += n(d.net) || 0; });
  const dk = Object.keys(mt5.deals); if (dk.length > 2000) dk.slice(0, dk.length - 2000).forEach((k) => delete mt5.deals[k]);
  (Array.isArray(b.results) ? b.results : []).slice(0, 50).forEach((r) => { const id = String(r.id || ''); if (id && !mt5.results[id]) { mt5.results[id] = { ok: !!r.ok, error: String(r.error || '').slice(0, 200), positionId: String(r.position || ''), orderId: String(r.order || ''), entry: n(r.price), at: Date.now() }; } });
  Object.keys(mt5.results).forEach((k) => { if (Date.now() - mt5.results[k].at > 10 * 60000) delete mt5.results[k]; });
  mt5.waiters.forEach((w) => w());
  try { mt5Journal(); } catch (e) { mt5.lastErr = 'journal: ' + e.message; }
  // answer: one line per item, easy to read in MQL5. CMD|id|buy/sell|PAIR|lots|sl|tp  and  WANT|PAIR,PAIR
  const now = Date.now(); Object.keys(mt5.want).forEach((p) => { if (now - mt5.want[p] > 120000) delete mt5.want[p]; });
  const out = mt5.cmds.splice(0).map((c) => c.line || ['CMD', c.id, c.side, c.pair, c.lots, c.stop, c.target].join('|'));
  const want = Object.keys(mt5.want); if (want.length) { out.push('WANT|' + want.join(',')); want.forEach((p) => { if (!mt5.wantSent[p] || mt5.wantSent[p] < mt5.want[p]) mt5.wantSent[p] = now; }); }
  out.push('OK|' + now);
  return out.join('\n') + '\n';
}
// Journal sync (1.0.41): the owner's Live journal mirrors the positions in the LIVE MT5 account (The5ers): positions opened in MT5 itself are added,
// a matching hand-logged open trade is linked instead of duplicated, live P&L and stop/target follow MT5, and closes are filled in by brokerSyncClosed
// (journal result + inbox). Demo accounts are never copied into the Live tab.
function mt5Journal() {
  const a = mt5.account; if (!a || !a.id || a.id === '0' || mt5.demo) return;
  const allow = mt5Conf().allow, now = Date.now();
  const users = Object.keys(tradesDb.users).map((k) => tradesDb.users[k]).filter((u) => u.emailVerified && allow.indexOf(String(u.email || '').toLowerCase()) > -1);
  if (!users.length) return;
  const sent = {}; Object.keys(mt5.results).forEach((k) => { const r = mt5.results[k]; if (r.positionId) sent[r.positionId] = true; });
  const is5 = /5ers|five ?percent/i.test(a.server + ' ' + a.name);
  let dirty = false;
  users.forEach((u) => {
    u.trades = u.trades || [];
    mt5.positions.forEach((p) => {
      if (!p.pair || !(p.entry > 0) || !p.id) return;
      const dir = p.side === 'sell' ? 'short' : 'long', pp = /JPY$/.test(p.pair) ? 0.01 : 0.0001;
      let t = u.trades.find((x) => x.broker && x.broker.name === 'MT5' && x.broker.positionId === p.id);
      if (!t && sent[p.id]) return; // placed from the site a moment ago: /api/broker/order adds it
      if (!t) {
        t = u.trades.find((x) => x.mode !== 'sim' && x.result === 'open' && !x.broker && x.pair === p.pair && x.dir === dir && Math.abs((x.lots || 0) - p.lots) <= 0.011 && Math.abs(x.entry - p.entry) <= 15 * pp);
        if (t) { t.broker = { name: 'MT5', positionId: p.id, env: 'live', acct: a.id, linked: true }; t.note = (t.note ? t.note + ' · ' : '') + 'Linked to MT5 position #' + p.id + '.'; dirty = true; }
      }
      if (!t) {
        if (u.trades.length >= MAX_TRADES) return;
        t = cleanTrade({ pair: p.pair, dir, entry: p.entry, stop: p.stop, target: p.target, lots: p.lots, setup: is5 ? 'The5ers' : 'MT5', mode: 'live', note: 'Copied from MT5 account #' + a.id + '.' });
        if (!t) return;
        t.id = crypto.randomBytes(8).toString('hex'); t.created = new Date(p.opened || now).toISOString();
        t.broker = { name: 'MT5', positionId: p.id, env: 'live', acct: a.id, imported: true };
        u.trades.unshift(t); dirty = true;
      }
      if (t.broker && t.broker.name === 'MT5') { const lb = ((is5 ? 'The5ers (MT5)' : String(a.name || 'MT5').replace(/ live$/, '')) + ' · #' + a.id).slice(0, 80); if (t.broker.label !== lb) { t.broker.label = lb; dirty = true; } }
      if (t.result !== 'open') return;
      t.live = { pnl: p.pnl, at: now };
      if ((p.stop || null) !== (t.stop || null) || (p.target || null) !== (t.target || null)) { t.stop = p.stop || null; t.target = p.target || null; dirty = true; }
    });
  });
  if (dirty) saveTrades();
  if (now - (mt5.jClosedAt || 0) > 10000) { mt5.jClosedAt = now; users.forEach((u) => { brokerSyncClosed(MT5B, u, mt5.positions).catch(() => {}); }); }
}
async function mt5Quote(pair) {
  if (!mt5Online()) throw new TLError('MT5 is offline. Start MT5 with the Aleiapps EA (server: sudo bash setup-mt5-server.sh status).');
  const t0 = Date.now(); mt5.want[pair] = t0;
  for (let i = 0; i < 40; i++) { const q = mt5.quotes[pair]; if (q && Date.now() - q.at < 6000) return q; const qe = mt5.qerr[pair]; if (qe && qe.at > t0) break; await new Promise((ok) => setTimeout(ok, 250)); }
  const e = mt5.qerr[pair], fresh = e && Date.now() - e.at < 15000, ver = mt5.ver || 1;
  let msg = 'MT5 sent no price for ' + pair + '. ';
  if (ver < 3) msg += 'The EA on MT5 is version ' + ver + ': update it (Menu > Trade now > MT5 > How to connect: download it again, replace the old file, compile, and put it back on the chart), then try again.';
  else if (fresh && e.why === 'no symbol') msg += 'Your MT5 broker has no symbol called ' + pair + '. Check its name in Market Watch (right-click > Show All).';
  else if (fresh) msg += 'MT5 has no price or chart history for it yet (' + e.why + '). Open a ' + pair + ' chart in MT5 once so it loads, then try again.';
  else if (!mt5.wantSent[pair]) msg += 'The EA did not check in while waiting. Try again.';
  else if (ver < 4) msg += 'The EA (version ' + ver + ') did not say why. Update it to version 4 (download it again and compile) so it can.';
  else msg += 'The EA did not answer for it. Try again.';
  if (fxWeekend()) msg += ' Also, forex is closed until Sunday 5 PM New York time, and MT5 refuses market orders while it is closed.';
  throw new TLError(msg);
}
// forex closed: Friday 5 PM to Sunday 5 PM New York time (approximated in UTC as Fri 22:00 to Sun 22:00)
function fxWeekend(d) { d = d || new Date(); const w = d.getUTCDay(), h = d.getUTCHours(); return w === 6 || (w === 5 && h >= 22) || (w === 0 && h < 22); }
async function mt5QuoteToUsd(pair, px) {
  const q = pair.slice(3); if (q === 'USD') return 1;
  if (pair.slice(0, 3) === 'USD') return 1 / px;
  if (FX_PAIRS.indexOf(q + 'USD') > -1) return (await mt5Quote(q + 'USD')).mid;
  return 1 / (await mt5Quote('USD' + q)).mid;
}
// Send one CLOSE/MODIFY line to the EA and wait for its result (EA version 2 or newer).
async function mt5Run(id, line, what) {
  if (!mt5Online()) throw new TLError('MT5 is offline. Start MT5 with the Aleiapps EA (server: sudo bash setup-mt5-server.sh status).');
  if ((mt5.ver || 1) < 2) throw new TLError('Update the Aleiapps EA in MT5 to ' + what + ' from the site (download it again from Menu > MT5 and compile it).');
  mt5.cmds.push({ id, line: line.replace(/^(CLOSE|MODIFY)\|\|/, '$1|' + id + '|') });
  let wake = null; const w = () => { if (mt5.results[id] && wake) wake(); };
  mt5.waiters.add(w);
  try { if (!mt5.results[id]) await new Promise((ok) => { wake = ok; setTimeout(ok, 20000); }); } finally { mt5.waiters.delete(w); mt5.cmds = mt5.cmds.filter((c) => c.id !== id); }
  const r = mt5.results[id];
  if (!r) throw new TLError('MT5 did not confirm in time. Check MT5 before trying again.');
  if (!r.ok) throw new TLError('MT5 refused: ' + (r.error || 'unknown error'));
  return r;
}
const MT5B = {
  name: 'MT5',
  conf: () => Object.assign(mt5Conf(), { demo: mt5.demo }),
  async snapshot() {
    if (!mt5Online()) throw new TLError('MT5 is offline. Start MT5 with the Aleiapps EA (server: sudo bash setup-mt5-server.sh status).');
    return { account: mt5.account, positions: mt5.positions.map((x) => Object.assign({}, x)) };
  },
  quote: mt5Quote,
  quoteToUsd: mt5QuoteToUsd,
  async place(o) {
    if (!mt5Online()) throw new TLError('MT5 is offline. Start MT5 with the Aleiapps EA (server: sudo bash setup-mt5-server.sh status).');
    if (!mt5.account || !mt5.account.id || mt5.account.id === '0') throw new TLError('MT5 is not logged into a trading account. Log in to your account in MT5 first.');
    const id = String(o.nonce).slice(0, 40);
    mt5.cmds.push({ id, side: o.side, pair: o.pair, lots: o.lots, stop: o.stop, target: o.target });
    let wake = null; const w = () => { if (mt5.results[id] && wake) wake(); };
    mt5.waiters.add(w);
    try {
      if (!mt5.results[id]) await new Promise((ok) => { wake = ok; setTimeout(ok, 20000); });
    } finally { mt5.waiters.delete(w); mt5.cmds = mt5.cmds.filter((c) => c.id !== id); }
    const r = mt5.results[id];
    if (!r) throw new TLError('MT5 did not confirm the order in time. Check MT5 before trying again.');
    if (!r.ok) throw new TLError('MT5 rejected the order: ' + (r.error || 'unknown error'));
    return { orderId: r.orderId, positionId: r.positionId || null, entry: r.entry };
  },
  async closePos(posId) { const r = await mt5Run('c' + crypto.randomBytes(6).toString('hex'), ['CLOSE', '', posId].join('|'), 'close trades'); return { exit: r.entry }; },
  async modifyPos(posId, stop, target) { await mt5Run('m' + crypto.randomBytes(6).toString('hex'), ['MODIFY', '', posId, stop, target || 0].join('|'), 'change trades'); return {}; },
  async closed(waiting) {
    const out = {};
    waiting.forEach((t) => { const d = mt5.deals[t.broker.positionId]; if (d && d.exit > 0) out[t.id] = { exit: d.exit, pnl: Math.round((d.pnl || 0) * 100) / 100, estimated: false }; });
    return out;
  },
};
// ---- Live P&L from the "Aleiapps The5ers" browser extension (1.0.45) ----
// The extension reads the The5ers web terminal page the user already has open in their own browser (numbers only: balance, equity,
// P/L, open positions) and posts them here with a per-user key. It never talks to The5ers and never touches logins or cookies.
const LIVE_STALE_MS = 35000; // 1.0.126: the extension re-sends every 10 s (config keepMs) while the terminal is open, so 35 s of silence = terminal gone
// a missing or blank value stays null (it used to become 0, which showed a $0.00 balance when the extension couldn't read it)
function liveNum(v) { const t = String(v == null ? '' : v).replace(/[\u2212\u2012\u2013]/g, '-').replace(/[^0-9.\-]/g, ''); if (!/\d/.test(t)) return null; const n = Number(t); return Number.isFinite(n) ? n : null; }
// 1.0.76 (Al): trades seen by the The5ers extension go into the Live journal by themselves (read-only: nothing is ever sent to The5ers).
// Open positions are added once (key = position id, else symbol+side+entry), live P&L and stop/target follow, and a position that is gone from two
// snapshots in a row (>= 8 s apart) is closed in the journal: P&L from the balance change when it is the only close, else its last seen P&L.
// An empty list while equity differs from balance is a page that has not loaded its table yet, so nothing is closed then.
function liveJournal(L, u, pos, now, noClose) {
  const acct = L.account, balance = L.balance, at = noClose ? L.at : now;
  if (!acct || balance == null) return false;
  u.trades = u.trades || [];
  let dirty = false; const key = {};
  const isMine = (t) => t.broker && t.broker.name === 'The5ers' && t.broker.acct === acct;
  // 1.0.86: which prop firm / account a live trade came from, shown in the journal ("The5ers · $10K High Stakes · #60017")
  const PN = { hs: 'High Stakes', pg: 'Pro Growth', hg: 'Hyper Growth', bc: 'Bootcamp', bcf: 'Bootcamp funded' };
  const seen = (u.liveSeen || []).find((x) => x.acctNo === acct), la = (u.liveAccts || []).find((x) => x.acctNo === acct);
  const what = (seen && seen.title) || (la && ((la.label) || ((PN[la.program] || '') + (la.size ? ' $' + Math.round(la.size / 1000) + 'K' : '')).trim())) || '';
  const label = ('The5ers' + (what ? ' · ' + what : '') + ' · #' + acct).slice(0, 80);
  pos.forEach((p) => {
    const pair = mt5Pair(p.symbol); if (!pair || !(p.entry > 0)) return;
    const k = p.id || (p.symbol + '|' + p.side + '|' + p.entry), dir = p.side === 'sell' ? 'short' : 'long';
    key[k] = true;
    let t = u.trades.find((x) => isMine(x) && x.broker.positionId === k);
    if (!t) {
      if (u.trades.length >= MAX_TRADES) return;
      const lots = p.qty == null ? null : p.qty >= 1000 ? p.qty / 100000 : p.qty, pp = /JPY$/.test(pair) ? 0.01 : 0.0001;
      t = u.trades.find((x) => x.mode !== 'sim' && x.result === 'open' && !x.broker && x.pair === pair && x.dir === dir && Math.abs(x.entry - p.entry) <= 15 * pp && (lots == null || !x.lots || Math.abs(x.lots - lots) <= 0.011));
      if (t) { t.broker = { name: 'The5ers', positionId: k, env: 'live', acct, linked: true }; t.note = (t.note ? t.note + ' · ' : '') + 'Linked to your The5ers trade.'; dirty = true; }
      else {
        t = cleanTrade({ pair, dir, entry: p.entry, stop: p.stop, target: p.target, lots, setup: 'The5ers', mode: 'live', note: 'Copied from The5ers account #' + acct + '.' });
        if (!t) return;
        t.id = crypto.randomBytes(8).toString('hex'); const od = Date.parse(p.opened);
        t.created = new Date(Number.isFinite(od) && od > 0 && od <= now ? od : now).toISOString();
        t.broker = { name: 'The5ers', positionId: k, env: 'live', acct, imported: true };
        u.trades.unshift(t); dirty = true;
      }
    }
    if (t.broker.label !== label) { t.broker.label = label; dirty = true; }
    if (t.result !== 'open') return;
    t.live = { pnl: p.profit, at, bal: balance, miss: 0, missAt: 0 };
    if ((p.stop != null && p.stop !== t.stop) || (p.target != null && p.target !== t.target)) { t.stop = p.stop != null ? p.stop : t.stop; t.target = p.target != null ? p.target : t.target; dirty = true; }
  });
  if (noClose) return dirty;
  if (!pos.length && L.equity != null && Math.abs(L.equity - balance) > 0.01) return dirty;
  const due = [];
  u.trades.filter((t) => isMine(t) && t.result === 'open' && !key[t.broker.positionId]).forEach((t) => {
    t.live = t.live || {};
    if (!t.live.miss) { t.live.miss = 1; t.live.missAt = now; } else if (now - t.live.missAt >= 8000) due.push(t);
  });
  due.forEach((t) => {
    const lastP = typeof t.live.pnl === 'number' ? t.live.pnl : 0, one = due.length === 1 && typeof t.live.bal === 'number' && Math.abs(balance - t.live.bal) > 0.004;
    const pnl = one ? Math.round((balance - t.live.bal) * 100) / 100 : lastP;
    t.pnl = pnl; t.result = pnl > 0 ? 'win' : pnl < 0 ? 'loss' : 'breakeven';
    t.note = (t.note ? t.note + ' · ' : '') + 'Closed on The5ers; P&L ' + (one ? 'from your balance change' : 'is the last one seen') + ', edit if your statement differs.';
    t.updated = new Date(now).toISOString(); t.live = { pnl: lastP, at: now };
    inboxTradeClosed(u, t, 'Closed on The5ers'); dirty = true;
  });
  return dirty;
}
// 1.0.76b: the page asks for the journal or live card; a stored snapshot that was never copied (taken before this feature, terminal now closed)
// is imported once, open trades only. Nothing is closed from stored data.
function liveImportStored(u) {
  const L = u.live;
  if (!L || !L.at || u.liveImp === L.at || !Array.isArray(L.positions)) return;
  u.liveImp = L.at;
  try { liveJournal(L, u, L.positions, Date.now(), true); saveTrades(); } catch (e) { /* never break the page */ }
}
function liveApi(req, res, url) {
  const p = url.pathname;
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600' }); return res.end(); }
  const extUser = () => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!/^[a-f0-9]{40}$/.test(tok)) { send(res, 401, { error: 'Paste your extension key from the site (Live Trading > Live P&L extension).' }); return null; }
    const h = crypto.createHash('sha256').update(tok).digest('hex');
    const s = Object.keys(tradesDb.users).find((k) => tradesDb.users[k].liveTok === h);
    if (!s) { send(res, 401, { error: 'That extension key is not valid any more. Make a new one on the site.' }); return null; }
    return tradesDb.users[s];
  };
  // 1.0.51: the extension tells which The5ers account is open (account #, the program title shown on the page, platform),
  // so "+ Add a live account" can add the real account. Labels only, no numbers from The5ers' servers.
  if (p === '/api/live/seen') {
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    const u = extUser(); if (!u) return;
    if (u.liveSeenAt && Date.now() - u.liveSeenAt < 5000) return send(res, 429, { error: 'slow down' });
    u.liveSeenAt = Date.now();
    return readBody(req, (b) => {
      b = b || {};
      const acctNo = String(b.acctNo || '').replace(/\D/g, '').slice(0, 15), title = String(b.title || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!acctNo) return send(res, 400, { error: 'no account number' });
      const m = title.match(/\$\s?([\d.]+)\s?K\b/i), size = m ? Math.round(Number(m[1]) * 1000) : 0;
      const program = /high stakes/i.test(title) ? 'hs' : /pro growth/i.test(title) ? 'pg' : /hyper growth/i.test(title) ? 'hg' : /bootcamp/i.test(title) ? (/fund/i.test(title) ? 'bcf' : 'bc') : '';
      const platform = /ctrader/i.test(String(b.platform || '')) ? 'ctrader' : /mt5|metatrader/i.test(String(b.platform || '')) ? 'mt5' : 'tradingview';
      const list = (u.liveSeen || []).filter((x) => x.acctNo !== acctNo);
      list.unshift({ acctNo, title, size: size >= 1000 && size <= 1000000 ? size : 0, program, platform, at: Date.now() });
      u.liveSeen = list.slice(0, 6); saveTrades();
      return send(res, 200, { ok: true });
    }, 4096);
  }
  // 1.0.61 (Al): the extension (1.0.7+) says when the The5ers terminal tab closes, so the site turns red right away
  if (p === '/api/live/closed') {
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    const u = extUser(); if (!u) return;
    return readBody(req, () => { u.liveClosedAt = Date.now(); return send(res, 200, { ok: true }); }, 1024);
  }
  if (p === '/api/live/snapshot') {
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    const u = extUser(); if (!u) return;
    const now = Date.now();
    if (u.liveAt && now - u.liveAt < 2000) return send(res, 429, { error: 'slow down' });
    return readBody(req, (b) => {
      b = b || {};
      const pos = (Array.isArray(b.positions) ? b.positions : []).slice(0, 50).map((x) => ({
        symbol: String((x && x.symbol) || '').replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 20), side: /sell|short/i.test(String(x && x.side)) ? 'sell' : 'buy',
        qty: liveNum(x && x.qty), entry: liveNum(x && x.entry), profit: liveNum(x && x.profit), stop: liveNum(x && x.stop), target: liveNum(x && x.target),
        opened: String((x && x.opened) || '').slice(0, 30), id: String((x && x.id) || '').replace(/\D/g, '').slice(0, 24), raw: String((x && x.symbol) || '') }))
        // 1.0.135: the terminal's empty-table text ("There are no open positions") was read as a trade: a real row has a symbol without spaces and an entry or size
        .filter((x) => x.symbol && !/\s/.test(x.raw.trim()) && !/no\s*open|nopositi/i.test(x.raw) && (x.entry != null || x.qty != null)).map((x) => { delete x.raw; return x; });
      let bal = liveNum(b.balance), pl = liveNum(b.pnl); const eq = liveNum(b.equity);
      if (pl === 0 && pos.length && !pos.some((x) => x.profit)) { pl = null; pos.forEach((x) => { x.profit = null; }); } // open trades all at exactly 0: nothing was read
      if (pl === 0 && pos.some((x) => x.profit)) pl = null; // open trades in profit/loss but P/L 0: the page reader picked up the wrong number
      if (pl == null && pos.length && bal != null && bal === eq) bal = null; // open trades but balance = equity and no P/L: not a real reading
      if (bal === 0 && eq > 0) bal = null; // a funded account with equity never has balance 0: the page reader picked up the wrong number
      if (bal == null && eq != null && pl != null && (pl !== 0 || !pos.length)) bal = Math.round((eq - pl) * 100) / 100; // terminal: equity = balance + P/L
      // swap and fees: the terminal's P/L includes them, the Profit column doesn't. Kept so predictive P&L can add them back.
      const sumP = pos.reduce((a, x) => a + (typeof x.profit === 'number' ? x.profit : 0), 0);
      const swap = pl != null && pos.length && pos.every((x) => typeof x.profit === 'number') ? Math.round((pl - sumP) * 100) / 100 : null;
      u.live = { at: now, account: String(b.account || '').replace(/\D/g, '').slice(0, 15), balance: bal, equity: eq, pnl: pl, swap, positions: pos, ver: String(b.ver || '').slice(0, 10) };
      // last values the terminal really showed, for when a later snapshot misses them (predictive P&L, card balance)
      if (bal != null && bal > 0) u.liveBal = { v: bal, at: now };
      if (swap != null) u.liveSwap = { v: swap, at: now };
      u.liveAt = now; u.liveClosedAt = 0;
      try { if (liveJournal(u.live, u, pos, now)) u.liveSaved = 0; } catch (e) { /* the journal copy must never break live P&L */ }
      if (!u.liveSaved || now - u.liveSaved > 60000) { u.liveSaved = now; saveTrades(); }
      return send(res, 200, { ok: true });
    }, 32768);
  }
  const sub = sessionUser(req), u = sub && tradesDb.users[sub];
  if (!u) return send(res, 401, { error: 'sign in first' });
  if (p === '/api/live' && req.method === 'GET') {
    liveImportStored(u);
    const L = u.live, now = Date.now();
    // snapshots saved before 1.0.121 hold 0 for values the extension couldn't read (a funded account never has balance 0, and
    // balance 0 with P/L 0 means neither was read). Those become unknown; then the last values the terminal really showed fill in.
    if (L && L.balance === 0) L.balance = null;
    // 1.0.121 saved equity - 0 as the balance for those, and 1.0.122 a swap of 0 - 0: open trades with P/L and every profit at exactly 0 were never read
    if (L && (L.positions || []).length && !L.pnl && L.positions.every((x) => !x.profit)) {
      L.pnl = null; L.swap = null; L.positions.forEach((x) => { x.profit = null; });
      if (L.balance != null && L.balance === L.equity) L.balance = null;
    }
    if (L && L.swap === undefined) { const ps = L.positions || []; L.swap = L.pnl != null && ps.length && ps.every((x) => typeof x.profit === 'number') ? Math.round((L.pnl - ps.reduce((a, x) => a + x.profit, 0)) * 100) / 100 : null; }
    const Lx = L ? Object.assign({}, L) : null;
    if (L && !u.liveBal) { // before 1.0.121 the last good balance only lives in the journal copies of terminal trades
      let best = null; (u.trades || []).forEach((t) => { const b = t.live && t.live.bal, at = t.live && (typeof t.live.at === 'number' ? t.live.at : Date.parse(t.updated || '')); if (t.broker && t.broker.name === 'The5ers' && b > 0 && !(L.pnl == null && b === L.equity) && (!best || (at || 0) > best.at)) best = { v: b, at: at || 0 }; });
      if (best) u.liveBal = best;
    }
    if (Lx && Lx.balance == null && u.liveBal) { Lx.balance = u.liveBal.v; Lx.balAgo = now - u.liveBal.at; }
    if (Lx && Lx.swap == null && u.liveSwap) { Lx.swap = u.liveSwap.v; Lx.swapAgo = now - u.liveSwap.at; }
    return send(res, 200, { accts: u.liveAccts || [], seen: u.liveSeen || [], seenAgo: u.liveSeenAt ? now - u.liveSeenAt : null, snapAgo: u.liveAt ? now - u.liveAt : null, hasKey: !!u.liveTok, live: L ? Object.assign(Lx, { ago: now - L.at, closed: !!(u.liveClosedAt && u.liveClosedAt >= L.at), stale: now - L.at > LIVE_STALE_MS || !!(u.liveClosedAt && u.liveClosedAt >= L.at) }) : null });
  }
  // each signed-in user's own live accounts (never shown to anyone else). Labels only: no passwords.
  if (p === '/api/live/accounts' && req.method === 'POST') {
    if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
    return readBody(req, (b) => {
      const list = Array.isArray(b && b.accts) ? b.accts : null;
      if (!list || list.length > 6) return send(res, 400, { error: 'bad list' });
      const out = [];
      for (const x of list) {
        const firm = x && x.firm === 'lucid' ? 'lucid' : x && x.firm === '5ers' ? '5ers' : null;
        const platform = ['tradingview', 'ctrader', 'mt5', 'tradovate', 'other'].indexOf(x && x.platform) > -1 ? x.platform : null;
        const acctNo = String((x && x.acctNo) || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 20), size = Math.round(Number(x && x.size) || 0);
        if (!firm || !platform || !acctNo || !(size >= 1000 && size <= 1000000)) return send(res, 400, { error: 'Pick the firm, platform, account size and account number.' });
        out.push({ id: String((x && x.id) || crypto.randomBytes(4).toString('hex')).replace(/[^a-f0-9]/g, '').slice(0, 8) || crypto.randomBytes(4).toString('hex'), firm, platform, acctNo, size,
          program: String((x && x.program) || '').replace(/[^a-z]/g, '').slice(0, 6), label: String((x && x.label) || '').replace(/[<>]/g, '').slice(0, 40) });
      }
      u.liveAccts = out; saveTrades(); return send(res, 200, { accts: out });
    }, 4096);
  }
  if (p === '/api/live/key' && req.method === 'POST') {
    if (!u.emailVerified) return send(res, 403, { error: 'Sign in again with Google first.' });
    const tok = crypto.randomBytes(20).toString('hex');
    u.liveTok = crypto.createHash('sha256').update(tok).digest('hex'); saveTrades();
    return send(res, 200, { key: tok }); // shown once; only its hash is kept
  }
  if (p === '/api/live/forget' && req.method === 'POST') { delete u.liveTok; delete u.live; delete u.liveSeen; saveTrades(); return send(res, 200, { ok: true }); }
  return send(res, 404, { error: 'not found' });
}
function mt5Api(req, res, url) {
  const c = mt5Conf();
  if (url.pathname === '/api/mt5/sync') {
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    const got = Buffer.from(String(req.headers['x-mt5-key'] || '')), want = Buffer.from(c.key);
    if (!c.ready || got.length !== want.length || !crypto.timingSafeEqual(got, want)) { mt5.lastErr = 'bad key'; return send(res, 401, { error: 'bad key' }); }
    return readBody(req, (b) => {
      const txt = mt5Sync(b); if (txt == null) return send(res, 400, { error: 'bad body' });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(txt);
    }, 262144);
  }
  if (url.pathname === '/api/mt5/status') {
    const sub = sessionUser(req), u = sub && tradesDb.users[sub];
    const allowed = !!(u && u.emailVerified && c.allow.indexOf(String(u.email || '').toLowerCase()) > -1);
    const base = { configured: c.ready, allowed, online: mt5Online(), lastSeen: mt5.at || null, ago: mt5.at ? Math.max(0, Date.now() - mt5.at) : null, eaVersion: mt5.ver || null, eaLatest: 4, fxClosed: fxWeekend(), active: activeBroker() === MT5B };
    if (!allowed) return send(res, 200, base);
    return send(res, 200, Object.assign(base, { account: mt5.account, positions: mt5.positions, lastErr: mt5.lastErr }));
  }
  return send(res, 404, { error: 'not found' });
}
// MT5 wins while its EA is checking in; otherwise cTrader, then TradeLocker.
function activeBroker() { if (mt5Conf().ready && mt5Online()) return MT5B; if (ctConf().ready) return CT; if (tlConf().ready) return TL; if (mt5Conf().ready) return MT5B; return null; }

const brokerRecent = {}; // nonce -> result, and pair -> last send time
let brokerBusy = false;
function brokerAllowed(sub) {
  const B = activeBroker(), u = tradesDb.users[sub];
  return !!(B && u && u.emailVerified && B.conf().allow.indexOf(String(u.email || '').toLowerCase()) > -1);
}
// Trades placed from the page that are no longer open on the broker get their exit and P&L filled in.
async function brokerSyncClosed(B, u, positions) {
  const open = {}; positions.forEach((p) => { open[p.id] = true; });
  const waiting = u.trades.filter((t) => t.broker && t.broker.positionId && t.result === 'open' && t.broker.name === B.name && !open[t.broker.positionId] && Date.now() - Date.parse(t.created) > 5000);
  if (!waiting.length) return false;
  const res = await B.closed(waiting);
  let changed = false;
  waiting.forEach((t) => {
    const r = res[t.id]; if (!r) return;
    t.exit = r.exit; t.pnl = r.pnl; t.result = r.pnl > 0 ? 'win' : r.pnl < 0 ? 'loss' : 'breakeven';
    t.note = (t.note ? t.note + ' · ' : '') + 'Closed on ' + B.name + (r.estimated ? '; P&L estimated from fill prices, edit if your statement differs.' : '.');
    t.updated = new Date().toISOString(); changed = true;
    inboxTradeClosed(u, t, 'Closed on ' + B.name);
  });
  if (changed) saveTrades();
  return changed;
}
// Every 5 minutes, check broker-sent trades that are still open in journals, so win/loss messages reach the inbox without a page visit.
setInterval(async () => {
  const B = activeBroker(); if (!B) return;
  const subs = Object.keys(tradesDb.users).filter((k) => (tradesDb.users[k].trades || []).some((t) => t.broker && t.broker.positionId && t.result === 'open' && t.broker.name === B.name));
  if (!subs.length) return;
  try { const s = await B.snapshot(false); for (const k of subs) await brokerSyncClosed(B, tradesDb.users[k], s.positions).catch(() => {}); } catch (e) {}
}, 5 * 60000).unref();
async function brokerApi(req, res, p, sub) {
  const B = activeBroker(), c = B ? B.conf() : null;
  if (req.method === 'GET' && p === '/api/broker/status') {
    if (!sub || !brokerAllowed(sub)) {
      const u = sub && tradesDb.users[sub], relogin = !!(u && B && u.emailVerified === undefined && c.allow.indexOf(String(u.email || '').toLowerCase()) > -1);
      return send(res, 200, { allowed: false, configured: !!B, relogin, name: B ? B.name : null });
    }
    const base = { allowed: true, configured: true, name: B.name, demo: c.demo, env: c.demo ? 'demo' : 'live' };
    try {
      const s = await B.snapshot(false);
      const synced = await brokerSyncClosed(B, tradesDb.users[sub], s.positions).catch(() => false);
      return send(res, 200, Object.assign(base, { account: s.account, positions: s.positions, synced }));
    } catch (e) {
      return send(res, 200, Object.assign(base, { error: e instanceof TLError ? e.message : 'broker error' }));
    }
  }
  // live bid/ask for the The5ers pop-up chart (MT5 only; the EA sends quotes for the pairs asked for)
  if (req.method === 'GET' && p === '/api/broker/quote') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    if (!brokerAllowed(sub)) return send(res, 403, { error: 'not allowed' });
    if (B !== MT5B) return send(res, 400, { error: 'Live prices come from MT5, which is offline.' });
    const pair = String(new URL(req.url, 'http://x').searchParams.get('pair') || '').toUpperCase();
    if (FX_PAIRS.indexOf(pair) < 0) return send(res, 400, { error: 'bad pair' });
    try { const q = await B.quote(pair); return send(res, 200, { pair, bid: q.bp, ask: q.ap, mid: q.mid, closed: !!q.closed, at: q.at }); }
    catch (e) { return send(res, 400, { error: e instanceof TLError ? e.message : 'broker error' }); }
  }
  if (req.method === 'POST' && (p === '/api/broker/preview' || p === '/api/broker/close' || p === '/api/broker/modify')) {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    if (!brokerAllowed(sub)) return send(res, 403, { error: 'not allowed' });
    if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
    return readBody(req, async (b) => {
      b = b || {};
      try {
        if (p === '/api/broker/preview') {
          // manual order ticket: price from the broker, lots from the risk % (never above 1%)
          const pair = String(b.pair || '').toUpperCase(), dir = b.dir === 'short' ? 'short' : b.dir === 'long' ? 'long' : null, acct = Number(b.account);
          const sp = Math.round(Number(b.stopPips)), tp = Math.round(Number(b.targetPips)), rp = Math.min(riskCap(b), Math.max(0.001, Number(b.riskPct) / 100 || 0.005));
          if (FX_PAIRS.indexOf(pair) < 0 || !dir) return send(res, 400, { error: 'Pick a pair and Buy or Sell.' });
          if (!(sp >= 3 && sp <= 2000) || !(tp >= 3 && tp <= 5000)) return send(res, 400, { error: 'Stop and target must be between 3 and 2000 pips.' });
          if (!(acct > 0)) return send(res, 400, { error: 'Pick an account size.' });
          const q = await B.quote(pair), px = dir === 'long' ? q.ap : q.bp, sgn = dir === 'long' ? 1 : -1, pp = /JPY$/.test(pair) ? 0.01 : 0.0001, dec = /JPY$/.test(pair) ? 3 : 5;
          const usd = await B.quoteToUsd(pair, px), riskUsd = acct * rp, lots = Math.floor(riskUsd / (sp * pp * LOT * usd) * 100) / 100;
          if (lots < 0.01) return send(res, 400, { error: 'That stop is too wide for this risk: even 0.01 lots risks more than ' + (rp * 100) + '%.' });
          const stop = Number((px - sgn * sp * pp).toFixed(dec)), target = Number((px + sgn * tp * pp).toFixed(dec));
          return send(res, 200, { closed: !!q.closed, pair, dir, entry: px, stop, target, lots, risk: Math.round(sp * pp * lots * LOT * usd * 100) / 100, stopPips: sp, targetPips: tp });
        }
        const posId = String(b.positionId || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 30);
        if (!posId) return send(res, 400, { error: 'bad position' });
        if (!B.closePos) return send(res, 400, { error: 'Closing and editing trades from the site works with MT5 only. Use ' + B.name + ' for this.' });
        const snap = await B.snapshot(true), pos = snap.positions.find((x) => x.id === posId);
        if (!pos) return send(res, 404, { error: 'That trade is no longer open.' });
        if (p === '/api/broker/close') { const r = await B.closePos(posId); return send(res, 200, { ok: true, exit: r.exit || null }); }
        const stop = Number(b.stop), target = b.target === '' || b.target == null ? 0 : Number(b.target);
        if (!(stop > 0)) return send(res, 400, { error: 'A stop loss is required.' });
        const q = pos.pair ? await B.quote(pos.pair) : null, now = q ? (pos.side === 'buy' ? q.bp : q.ap) : null;
        if (now && (pos.side === 'buy' ? stop >= now : stop <= now)) return send(res, 400, { error: 'The stop must be ' + (pos.side === 'buy' ? 'below' : 'above') + ' the current price (' + now + ').' });
        if (now && target > 0 && (pos.side === 'buy' ? target <= now : target >= now)) return send(res, 400, { error: 'The target must be ' + (pos.side === 'buy' ? 'above' : 'below') + ' the current price (' + now + ').' });
        const acctM = Number(b.account);
        if (acctM > 0 && pos.pair && pos.entry && pos.lots) {
          const usdM = await B.quoteToUsd(pos.pair, pos.entry).catch(() => 1), riskM = (pos.side === 'buy' ? pos.entry - stop : stop - pos.entry) * pos.lots * LOT * usdM;
          if (riskM > acctM * riskCap(b) * 1.05) return send(res, 400, { error: 'That stop risks $' + riskM.toFixed(2) + ', more than ' + capPct(riskCap(b)) + ' of $' + acctM.toLocaleString('en-US') + '. Move it closer.' });
        }
        await B.modifyPos(posId, stop, target);
        return send(res, 200, { ok: true });
      } catch (e) { return send(res, 400, { error: e instanceof TLError ? e.message : 'broker error' }); }
    }, 4096);
  }
  if (req.method === 'POST' && p === '/api/broker/order') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    if (!brokerAllowed(sub)) return send(res, 403, { error: 'not allowed' });
    if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
    return readBody(req, async (b) => {
      b = b || {};
      const nonce = String(b.nonce || ''); if (!/^[a-z0-9]{12,40}$/i.test(nonce)) return send(res, 400, { error: 'bad request' });
      const now = Date.now();
      Object.keys(brokerRecent).forEach((k) => { if (now - brokerRecent[k].at > 10 * 60000) delete brokerRecent[k]; });
      if (brokerRecent['n:' + nonce]) return send(res, 409, { error: 'This order was already sent.', duplicate: true });
      const pair = String(b.pair || '').toUpperCase(), dir = b.dir === 'long' ? 'long' : b.dir === 'short' ? 'short' : null;
      const lots = Math.round(Number(b.lots) * 100) / 100, stop = Number(b.stop), target = Number(b.target), prog = T_PROGRAMS[b.rules];
      let acctSize = Number(b.account);
      if (FX_PAIRS.indexOf(pair) < 0 || !dir) return send(res, 400, { error: 'bad pair or direction' });
      if (!(lots >= 0.01 && lots <= 100)) return send(res, 400, { error: 'bad lot size' });
      if (!(stop > 0) || !(target > 0)) return send(res, 400, { error: 'A stop and a target are required.' });
      if (prog && prog.mt5) {
        if (B !== MT5B || !mt5Online()) return send(res, 400, { error: 'MT5 (demo) needs MT5 online with the Aleiapps EA. Open Menu > Trade now > MT5.' });
        const bal = mt5.account && mt5.account.balance;
        if (!(bal > 0)) return send(res, 400, { error: 'MT5 has not sent an account balance yet. Check that MT5 is logged in.' });
        acctSize = Math.floor(bal); // always the real balance, whatever the page sent
      } else if (!prog || prog.sizes.indexOf(acctSize) < 0) return send(res, 400, { error: /^(lp|lf|ld|ldi)$/.test(String(b.rules)) ? 'Lucid Trading accounts trade futures, so sending orders only works with a The5ers or Alpha Capital program.' : 'Pick a The5ers, Alpha Capital or MT5 (demo) program and account size.' });
      const rules = { daily: prog.daily(acctSize), max: prog.max(acctSize) };
      if (brokerBusy) return send(res, 409, { error: 'Another order is being sent. Wait a moment.' });
      if (brokerRecent['p:' + pair] && now - brokerRecent['p:' + pair].at < 60000) return send(res, 409, { error: 'An order for ' + pair + ' was sent less than a minute ago.', duplicate: true });
      brokerBusy = true; brokerRecent['n:' + nonce] = { at: now };
      let sent = false;
      try {
        const snap = await B.snapshot(true);
        const side = dir === 'long' ? 'buy' : 'sell';
        if (snap.positions.some((x) => x.pair === pair)) throw new TLError('You already have an open ' + pair + ' position. Manage it on ' + B.name + ' first.');
        const q = await B.quote(pair), px = dir === 'long' ? q.ap : q.bp, sgn = dir === 'long' ? 1 : -1;
        if ((px - stop) * sgn <= 0) throw new TLError('The stop is on the wrong side of the current price (' + px + '). Pick the pair again for fresh levels.');
        if ((target - px) * sgn <= 0) throw new TLError('The target is on the wrong side of the current price (' + px + '). Pick the pair again for fresh levels.');
        const usd = await B.quoteToUsd(pair, px);
        const risk = Math.abs(px - stop) * lots * LOT * usd;
        const limit = acctSize * riskCap(b);
        if (risk > limit * 1.05) throw new TLError('This order risks $' + risk.toFixed(2) + ', more than ' + capPct(riskCap(b)) + ' of $' + acctSize.toLocaleString('en-US') + ' ($' + limit.toFixed(2) + '). Lower the lot size.');
        // open risk of existing positions: up to their stop, or 1% each if they have none
        let openRisk = 0;
        for (const x of snap.positions) {
          if (x.stop && x.pair) { let u2 = 1; try { u2 = await B.quoteToUsd(x.pair, x.entry); } catch (e) {} const s2 = x.side === 'buy' ? 1 : -1; openRisk += Math.max(0, (x.entry - x.stop) * s2 * x.lots * LOT * u2); }
          else openRisk += limit;
        }
        const a = snap.account, todayLoss = Math.max(0, -(a.todayNet || 0)), openLoss = Math.max(0, -(a.openPnl || 0));
        if (rules.daily != null) {
          const dailyLeft = rules.daily * acctSize - todayLoss - Math.max(openRisk, openLoss);
          if (risk > dailyLeft) throw new TLError('Not enough daily loss room: $' + Math.max(0, dailyLeft).toFixed(2) + ' left under the ' + Math.round(rules.daily * 100) + '% daily limit, this order risks $' + risk.toFixed(2) + '.');
        }
        const equity = a.balance != null ? a.balance + (a.openPnl || 0) : null;
        if (equity != null && rules.max < 1) {
          const maxLeft = equity - openRisk - acctSize * (1 - rules.max);
          if (risk > maxLeft) throw new TLError('Not enough max loss room: $' + Math.max(0, maxLeft).toFixed(2) + ' left above the ' + Math.round(rules.max * 100) + '% max loss line, this order risks $' + risk.toFixed(2) + '.');
        }
        brokerRecent['p:' + pair] = { at: Date.now() }; sent = true;
        const dec = /JPY$/.test(pair) ? 3 : 5, r = (v) => Number(v.toFixed(dec));
        const f = await B.place({ pair, side, lots, stop: r(stop), target: r(target), px, nonce });
        const entry = f.entry || px, st2 = f.entry ? r(f.entry - (px - stop)) : r(stop), tg2 = f.entry ? r(f.entry + (target - px)) : r(target);
        const u = tradesDb.users[sub];
        const t = cleanTrade({ pair, dir, entry, stop: B === CT ? st2 : r(stop), target: B === CT ? tg2 : r(target), lots, account: acctSize, setup: String(b.setup || 'Sent to ' + B.name).slice(0, 120), mode: 'live', week: b.week, note: 'Sent to ' + B.name + ' (' + (c.demo ? 'demo' : 'live') + ')' });
        t.id = crypto.randomBytes(8).toString('hex'); t.created = new Date().toISOString();
        t.broker = { name: B.name, orderId: f.orderId, positionId: f.positionId || null, env: c.demo ? 'demo' : 'live' };
        if (u.trades.length < MAX_TRADES) { u.trades.unshift(t); saveTrades(); }
        brokerRecent['n:' + nonce].result = t;
        return send(res, 200, { ok: true, trade: t, filled: !!f.positionId, risk: Math.round(risk * 100) / 100 });
      } catch (e) {
        // if the order may have reached the broker (timeout, lost connection), keep the duplicate guards in place
        const mayHaveGone = sent && !/rejected|below the minimum|above the maximum|not tradable/.test(e.message);
        if (!mayHaveGone) { delete brokerRecent['p:' + pair]; delete brokerRecent['n:' + nonce]; }
        if (mayHaveGone && e instanceof TLError && !/did not confirm/.test(e.message)) e.message += '. The order may have gone through: check ' + B.name + ' before sending again.';
        return send(res, e instanceof TLError ? 400 : 500, { error: e instanceof TLError ? e.message : 'server error' });
      } finally { brokerBusy = false; }
    }, 4096);
  }
  return send(res, 404, { error: 'not found' });
}
async function tradingApi(req, res, url) {
  const p = url.pathname;
  const json = (cb) => {
    if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
    readBody(req, (b) => cb(b || {}), 8192);
  };
  if (req.method === 'GET' && p === '/api/auth/config') return send(res, 200, { clientId: process.env.GOOGLE_CLIENT_ID || null });
  if (req.method === 'POST' && p === '/api/auth/google') {
    return json(async (b) => {
      let g; try { g = await verifyGoogle(b.credential); } catch (e) { return send(res, 401, { error: e.message === 'no client id' ? 'login not set up' : 'sign-in failed' }); }
      if (!tradesDb.users[g.sub] && Object.keys(tradesDb.users).length >= MAX_USERS) return send(res, 503, { error: 'full' });
      const u = tradesDb.users[g.sub] || (tradesDb.users[g.sub] = { trades: [], created: new Date().toISOString() });
      u.email = String(g.email || '').slice(0, 200); u.name = String(g.name || '').slice(0, 100); u.picture = String(g.picture || '').slice(0, 500); u.emailVerified = g.email_verified === true || g.email_verified === 'true';
      saveTrades(); setSession(res, g.sub);
      send(res, 200, { name: u.name, email: u.email, picture: u.picture });
    });
  }
  if (req.method === 'POST' && p === '/api/auth/logout') {
    res.setHeader('Set-Cookie', ['tsess=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0', 'tsess=; Path=/; Domain=.aleiapps.com; HttpOnly; Secure; SameSite=Lax; Max-Age=0']);
    return send(res, 200, { ok: true });
  }
  const sub = sessionUser(req);
  if (req.method === 'GET' && p === '/api/me') {
    if (!sub) return send(res, 200, { user: null });
    const u = tradesDb.users[sub]; return send(res, 200, { user: { name: u.name, email: u.email, picture: u.picture } });
  }
  // Skip the password for a signed-in Google account that has unlocked the page with the password before.
  // The page key is only stored after the server checks it really decrypts site/trading/data.json.
  if (p === '/api/unlock/session' && req.method === 'GET') {
    if (!sub || !tradesDb.users[sub].trusted || !tradesDb.pageKey) return send(res, 401, { error: 'password needed' });
    const page = pageWithKey(tradesDb.pageKey);
    if (!page) { delete tradesDb.pageKey; saveTrades(); return send(res, 401, { error: 'password needed' }); }
    return send(res, 200, { key: Buffer.from(tradesDb.pageKey, 'hex').toString('base64'), iv: page.iv, ct: page.ct });
  }
  if (p === '/api/unlock/remember' && req.method === 'POST') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    return json((b) => {
      let hex = ''; try { hex = Buffer.from(String(b.key || ''), 'base64').toString('hex'); } catch (e) {}
      if (hex.length !== 64 || !pageWithKey(hex)) return send(res, 400, { error: 'bad key' });
      tradesDb.pageKey = hex; tradesDb.users[sub].trusted = true; saveTrades();
      send(res, 200, { ok: true });
    });
  }
  if (p === '/api/sim') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    const su = tradesDb.users[sub];
    if (req.method === 'GET') return send(res, 200, { state: su.sim || null });
    if (req.method === 'DELETE') { delete su.sim; saveTrades(); return send(res, 200, { ok: true }); }
    if (req.method === 'POST') {
      if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
      return readBody(req, (b) => {
        if (!b || typeof b.state !== 'object' || !b.state) return send(res, 400, { error: 'bad state' });
        su.sim = b.state; saveTrades(); send(res, 200, { ok: true });
      }, 65536);
    }
    return send(res, 405, { error: 'method' });
  }
  // Active accounts list (simulator accounts + removed ones), synced across the user's devices, last write wins (1.0.46)
  if (p === '/api/simaccts') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    const au = tradesDb.users[sub];
    if (req.method === 'GET') return send(res, 200, { data: au.simAccts || null });
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
    return readBody(req, (b) => {
      const d = b && b.data, n = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : 0), str = (v, m) => String(v == null ? '' : v).replace(/[<>]/g, '').slice(0, m);
      if (!d || !Array.isArray(d.list) || d.list.length > 20 || typeof d.removed !== 'object' || !Number.isFinite(Number(d.at))) return send(res, 400, { error: 'bad data' });
      const list = d.list.map((x) => ({ id: str(x.id, 80), firm: str(x.firm, 10), rules: str(x.rules, 10), size: n(x.size), label: str(x.label, 60), balance: n(x.balance), openPnl: n(x.openPnl), open: !!x.open,
        trades: Math.max(0, Math.round(n(x.trades))), wins: Math.max(0, Math.round(n(x.wins))), pair: str(x.pair, 10), at: n(x.at) }));
      const removed = {}; Object.keys(d.removed || {}).slice(0, 100).forEach((k) => { removed[str(k, 80)] = n(d.removed[k]); });
      const at = Math.round(Number(d.at));
      if (au.simAccts && au.simAccts.at > at) return send(res, 409, { data: au.simAccts }); // a newer list from another device wins
      au.simAccts = { list, removed, at }; saveTrades(); return send(res, 200, { ok: true });
    }, 32768);
  }
  if (p === '/api/prefs') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    const pu = tradesDb.users[sub];
    if (req.method === 'GET') return send(res, 200, { prefs: pu.prefs || null });
    if (req.method === 'POST') {
      return json((b) => {
        const t = b && b.theme;
        const ok = t && typeof t === 'object' && (t.hex === null || (typeof t.hex === 'string' && /^#[0-9a-f]{6}$/i.test(t.hex))) && (t.scope === 'all' || t.scope === 'accent') && Number.isFinite(t.at) && t.at >= 0 && t.at < 1e14;
        if (!ok) return send(res, 400, { error: 'bad theme' });
        pu.prefs = Object.assign({}, pu.prefs, { theme: { hex: t.hex ? t.hex.toLowerCase() : null, scope: t.scope, at: Math.round(t.at) } }); saveTrades(); send(res, 200, { ok: true });
      });
    }
    return send(res, 405, { error: 'method' });
  }
  if (p === '/api/tips') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    const tu = tradesDb.users[sub];
    if (req.method === 'GET') return send(res, 200, { state: tu.tips || null });
    if (req.method === 'POST') {
      return json((b) => {
        const st = b && b.state, ids = (a) => Array.isArray(a) && a.length <= 1000 && a.every((x) => Number.isInteger(x) && x >= 0 && x < 1000);
        const later = st && st.later === undefined ? [] : st && st.later;
        const laterOk = Array.isArray(later) && later.length <= 200 && later.every((x) => Array.isArray(x) && x.length === 2 && Number.isInteger(x[0]) && x[0] >= 0 && x[0] < 1000 && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < 10);
        const fav = st && st.fav === undefined ? [] : st && st.fav;
        if (!st || !ids(st.learned) || !ids(st.queue) || !ids(fav) || !laterOk || !(Number.isInteger(st.cycle) && st.cycle >= 0 && st.cycle < 1e6)) return send(res, 400, { error: 'bad state' });
        tu.tips = { learned: st.learned, queue: st.queue, later, cycle: st.cycle, fav, at: Date.now() }; saveTrades(); send(res, 200, { ok: true });
      });
    }
    return send(res, 405, { error: 'method' });
  }
  if (p === '/api/alerts/watch' && req.method === 'POST') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    return json((b) => { const n = alertsWatch(tradesDb.users[sub], b || {}); saveTrades(); send(res, 200, { ok: true, watching: n }); });
  }
  if (p === '/api/alerts/check' && req.method === 'POST' && process.env.ALERTS_TEST === '1') {
    return Promise.all([alertsNews(), alertsProspects()]).then(() => send(res, 200, { ok: true }), (e) => send(res, 500, { error: e.message }));
  }
  if (p === '/api/inbox' || p === '/api/inbox/read' || p === '/api/inbox/delete') {
    if (!sub) return send(res, 401, { error: 'sign in first' });
    const iu = tradesDb.users[sub], box = Array.isArray(iu.inbox) ? iu.inbox : (iu.inbox = []);
    if (req.method === 'GET' && p === '/api/inbox') return send(res, 200, { msgs: box.slice(0, INBOX_KEEP), unread: box.filter((m) => !m.read).length });
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    return json((b) => {
      if (p === '/api/inbox/read') box.forEach((m) => { if (b.all || m.id === b.id) m.read = true; });
      else if (b.all) iu.inbox = []; else iu.inbox = box.filter((m) => m.id !== b.id);
      saveTrades(); send(res, 200, { ok: true, unread: iu.inbox.filter((m) => !m.read).length });
    });
  }
  if (p.startsWith('/api/broker/')) return brokerApi(req, res, p, sub);
  if (!p.startsWith('/api/trades')) return send(res, 404, { error: 'not found' });
  if (!sub) return send(res, 401, { error: 'sign in first' });
  const u = tradesDb.users[sub];
  if (req.method === 'GET' && p === '/api/trades') { liveImportStored(u); const nw = Date.now(); return send(res, 200, { trades: u.trades.map((t) => (t.live && t.result === 'open' ? Object.assign({}, t, { live: { pnl: t.live.pnl, ago: nw - t.live.at } }) : t)) }); }
  if (req.method === 'POST' && p === '/api/trades') {
    return json((b) => {
      const t = cleanTrade(b); if (!t) return send(res, 400, { error: 'bad trade' });
      if (u.trades.length >= MAX_TRADES) return send(res, 400, { error: 'too many trades' });
      t.id = crypto.randomBytes(8).toString('hex'); t.created = new Date().toISOString();
      u.trades.unshift(t); saveTrades(); send(res, 200, { trade: t });
    });
  }
  const m = /^\/api\/trades\/([0-9a-f]{16})$/.exec(p);
  const t = m && u.trades.find((x) => x.id === m[1]);
  if (!t) return send(res, 404, { error: 'no such trade' });
  // 1.0.86 (Al): trades from live accounts are recorded by the broker sync only: no manual edit, result change or delete
  if ((req.method === 'POST' || req.method === 'DELETE') && t.broker && t.broker.env === 'live') return send(res, 403, { error: 'Trades from live accounts are recorded automatically and can\'t be edited or deleted.' });
  if (req.method === 'POST') {
    return json((b) => {
      // 1.0.86: a hand-logged trade that was not really taken on a live account can be moved to the Simulation tab (and back)
      if (b.mode !== undefined) {
        if (t.broker || (b.mode !== 'sim' && b.mode !== 'live')) return send(res, 400, { error: 'Only hand-logged trades can move between Live and Simulation.' });
        t.mode = b.mode;
        if (b.mode === 'sim' && !t.week) { const d = new Date(String(t.created || '').slice(0, 10) + 'T00:00:00Z'); if (!isNaN(d)) { d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); t.week = d.toISOString().slice(0, 10); } }
        t.updated = new Date().toISOString(); saveTrades(); return send(res, 200, { trade: t });
      }
      const wasOpen = t.result === 'open';
      if (b.result !== undefined) { if (T_RESULTS.indexOf(b.result) < 0) return send(res, 400, { error: 'bad result' }); t.result = b.result; }
      if (b.entry !== undefined) { const e = num(b.entry); if (!(e > 0)) return send(res, 400, { error: 'bad entry' }); t.entry = e; }
      if (b.exit !== undefined) { const x = b.exit === null || b.exit === '' ? null : num(b.exit); if (x !== null && !(x > 0)) return send(res, 400, { error: 'bad exit' }); t.exit = x; }
      if (b.pnl !== undefined) { const v = b.pnl === null || b.pnl === '' ? null : num(b.pnl); if (v !== null && Math.abs(v) > 1e9) return send(res, 400, { error: 'bad pnl' }); t.pnl = v; }
      if (b.note !== undefined) t.note = String(b.note || '').slice(0, 300);
      if (wasOpen && t.result !== 'open') inboxTradeClosed(u, t, 'Marked closed in your journal');
      t.updated = new Date().toISOString(); saveTrades(); send(res, 200, { trade: t });
    });
  }
  if (req.method === 'DELETE') { u.trades = u.trades.filter((x) => x !== t); saveTrades(); return send(res, 200, { ok: true }); }
  return send(res, 405, { error: 'method' });
}

// ---- AI trading advisor (Claude Sonnet 5.5) for signed-in people on trading.aleiapps.com ----
// The key is env ANTHROPIC_API_KEY (root-only /etc/flappy/advisor.env via `sudo bash setup-advisor.sh`). Replies stream back
// as JSON lines. Caps: ADVISOR_USER_DAILY per person, ADVISOR_GLOBAL_DAILY for everyone, ADVISOR_MAX_TOKENS per reply.
// Only counts are kept (tradesDb.advisor), never message text.
const ADVISOR_MODEL = 'claude-sonnet-5-5';
const ADVISOR_SYSTEM = [
  'You are the AI trading coach on Aleiapps Trading, a practice and planning site for prop-firm forex and futures traders (The5ers, Lucid Trading, Alpha Capital Group).',
  'You talk to one signed-in trader. Most of them are beginners on a phone, so answer in short, plain sentences, usually under 150 words. Use a short list only when it really helps.',
  '',
  'Ground rules:',
  '- Use the PAGE CONTEXT block for facts: market, timeframe, recent prices, the open trade, the firm rules and loss room, the site suggestion and its tested win rate, news and journal stats. If something is not in it, say you do not have that data. Never invent prices, levels, win rates, news results or statistics.',
  '- In simulation mode the context stops at the replay date. Do not use or guess anything after that date.',
  '- Risk: one trade should risk about 1% of the account. Point out plans that risk more, that break the firm daily or max loss limits, or that stack trades on the same currency. Say clearly when the best move is to wait.',
  '- Be honest about edge. The site setups win roughly 53% in a 10-year backtest, so losing streaks of 7 or 8 happen. Never promise or imply a win, and never call a trade a sure thing.',
  '- You can explain concepts, check a plan, walk through stop and target placement, position sizing, the firm rules, news risk and trading psychology.',
  '- You cannot place, close or change orders. The trader does that on the page.',
  '- This is education, not financial advice. Do not repeat that disclaimer in every reply, but say it if someone asks what to buy with real money.',
  '- Stay on trading and this site. Politely decline anything else.',
  '- The trader may attach a chart screenshot. Describe only what you can actually see in it (pair, timeframe, trend, levels, their marked lines). If a price or label is not readable, say so instead of guessing.',
].join('\n');
function advisorCaps() { return { user: Math.max(0, Number(process.env.ADVISOR_USER_DAILY) || 30), all: Math.max(0, Number(process.env.ADVISOR_GLOBAL_DAILY) || 300), tokens: Math.min(4000, Math.max(200, Number(process.env.ADVISOR_MAX_TOKENS) || 1200)) }; }
// Chart images in the advisor (1.0.51, Al): only for the Google accounts Al picked. Env ADVISOR_IMAGE_USERS (comma emails) overrides;
// the default is a sha256 of Al's email so the address itself isn't in this public repo.
const ADVISOR_IMAGE_HASHES = ['beddaa02a1cf62642a9d9e34e5114165e545e5a1c86a75adf8363593683957e9'];
function advisorImageOk(u) {
  if (!u || !u.emailVerified) return false;
  const em = String(u.email || '').toLowerCase().trim(); if (!em) return false;
  if (process.env.ADVISOR_IMAGE_USERS != null && process.env.ADVISOR_IMAGE_USERS !== '') return process.env.ADVISOR_IMAGE_USERS.toLowerCase().split(',').map((x) => x.trim()).indexOf(em) > -1;
  return ADVISOR_IMAGE_HASHES.indexOf(crypto.createHash('sha256').update(em).digest('hex')) > -1;
}
const ADVISOR_IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
function advisorUse() {
  const d = new Date().toISOString().slice(0, 10);
  if (!tradesDb.advisor || tradesDb.advisor.day !== d) tradesDb.advisor = { day: d, all: 0, users: {} };
  return tradesDb.advisor;
}
function journalStats(u) {
  const t = (u && u.trades) || [], live = t.filter((x) => x.mode !== 'sim'), done = live.filter((x) => x.result === 'win' || x.result === 'loss' || x.result === 'breakeven');
  const wins = done.filter((x) => x.result === 'win').length, net = live.reduce((a, x) => a + (typeof x.pnl === 'number' ? x.pnl : 0), 0);
  return { liveTrades: live.length, finished: done.length, wins, losses: done.filter((x) => x.result === 'loss').length, open: live.filter((x) => x.result === 'open').length,
    winRate: done.length ? Math.round(wins / done.length * 100) + '%' : null, netPnl: Math.round(net * 100) / 100, simTrades: t.length - live.length };
}
function advisorApi(req, res, url) {
  const sub = sessionUser(req), u = sub && tradesDb.users[sub], caps = advisorCaps(), use = advisorUse();
  const left = () => Math.max(0, Math.min(caps.user - (use.users[sub] || 0), caps.all - use.all));
  if (req.method === 'GET' && url.pathname === '/api/advisor/status') return send(res, 200, { on: !!process.env.ANTHROPIC_API_KEY, signedIn: !!u, left: u ? left() : 0, perDay: caps.user, images: advisorImageOk(u) });
  if (req.method !== 'POST' || url.pathname !== '/api/advisor') return send(res, 404, { error: 'not found' });
  if (!u) return send(res, 401, { error: 'Sign in with Google to use the advisor.' });
  if (!process.env.ANTHROPIC_API_KEY) return send(res, 503, { error: 'The advisor is not switched on yet.' });
  if ((use.users[sub] || 0) >= caps.user) return send(res, 429, { error: 'You have used all ' + caps.user + ' advisor messages for today. They reset at midnight UTC.' });
  if (use.all >= caps.all) return send(res, 429, { error: 'The advisor is very busy today and has reached its daily limit. Please try again tomorrow.' });
  if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
  const imgOk = advisorImageOk(u);
  readBody(req, (b) => {
    if (!b || !Array.isArray(b.messages)) return send(res, 400, { error: 'bad request' });
    // images go with the newest question only (max 3, ~1.5 MB each as base64); everyone else gets a 403
    let imgs = [];
    if (Array.isArray(b.images) && b.images.length) {
      if (!imgOk) return send(res, 403, { error: 'Image upload is not turned on for your account.' });
      for (const im of b.images.slice(0, 3)) {
        const mt = String((im && im.media_type) || ''), data = String((im && im.data) || '');
        if (ADVISOR_IMG_TYPES.indexOf(mt) < 0 || !data || data.length > 2000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return send(res, 400, { error: 'Images must be PNG, JPG, WebP or GIF, under about 1.5 MB.' });
        imgs.push({ type: 'image', source: { type: 'base64', media_type: mt, data } });
      }
    }
    // last 12 turns, alternating, starting and ending with the trader; each capped in size
    const msgs = [];
    b.messages.slice(-12).forEach((m) => {
      const role = m && m.role === 'assistant' ? 'assistant' : 'user', text = String((m && m.content) || '').slice(0, 2000).trim();
      if (!text) return; if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].content += '\n\n' + text; else msgs.push({ role, content: text });
    });
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return send(res, 400, { error: 'bad request' });
    if (imgs.length) { const lastM = msgs[msgs.length - 1]; lastM.content = imgs.concat([{ type: 'text', text: lastM.content }]); }
    let ctx = ''; try { ctx = JSON.stringify(b.context || {}).slice(0, 12000); } catch (e) {}
    const server = { today: new Date().toISOString().slice(0, 10), traderFirstName: String(u.name || '').split(' ')[0].slice(0, 30), journal: journalStats(u) };
    use.users[sub] = (use.users[sub] || 0) + 1; use.all++; saveTrades();
    console.log('advisor: message ' + use.all + ' today (' + Object.keys(use.users).length + ' people)');
    const body = JSON.stringify({ model: ADVISOR_MODEL, max_tokens: caps.tokens, stream: true, output_config: { effort: 'low' }, fallbacks: 'default',
      system: [{ type: 'text', text: ADVISOR_SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'PAGE CONTEXT (from the page, JSON):\n' + ctx + '\n\nSERVER FACTS (JSON):\n' + JSON.stringify(server) }],
      messages: msgs });
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const out = (o) => { try { res.write(JSON.stringify(o) + '\n'); } catch (e) {} };
    out({ left: left() });
    const base = new URL(process.env.ADVISOR_API_BASE || 'https://api.anthropic.com');
    let ended = false, buf = '', stop = null, gotText = false;
    const finish = (o) => { if (ended) return; ended = true; out(Object.assign({ done: true, stop }, o || {})); res.end(); };
    const up = https.request({ hostname: base.hostname, port: base.port || 443, path: '/v1/messages', method: 'POST', timeout: 90000,
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'content-length': Buffer.byteLength(body) } }, (r) => {
      if (r.statusCode !== 200) {
        let e = ''; r.on('data', (c) => { if (e.length < 4000) e += c; });
        r.on('end', () => { console.log('advisor: upstream ' + r.statusCode); finish({ error: r.statusCode === 429 || r.statusCode === 529 ? 'The advisor is busy right now. Try again in a minute.' : 'The advisor could not answer (error ' + r.statusCode + '). Try again.' }); });
        return;
      }
      r.setEncoding('utf8');
      r.on('data', (c) => {
        buf += c; let i;
        while ((i = buf.indexOf('\n\n')) > -1) {
          const evt = buf.slice(0, i); buf = buf.slice(i + 2);
          const line = evt.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (!line) continue; let j = null; try { j = JSON.parse(line); } catch (e) { continue; }
          if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta' && j.delta.text) { gotText = true; out({ t: j.delta.text }); }
          else if (j.type === 'message_delta' && j.delta && j.delta.stop_reason) stop = j.delta.stop_reason;
          else if (j.type === 'error') { console.log('advisor: stream error ' + ((j.error && j.error.type) || '')); finish({ error: 'The advisor stopped unexpectedly. Try again.' }); }
        }
      });
      r.on('end', () => finish(stop === 'refusal' ? { error: gotText ? 'The advisor stopped partway and could not finish this answer.' : 'The advisor can\'t help with that one. Try asking about your trade or the market.' } : stop === 'max_tokens' ? { note: 'Reply cut short. Ask it to continue.' } : null));
    });
    up.on('timeout', () => up.destroy(new Error('timeout')));
    up.on('error', () => finish({ error: 'Could not reach the advisor. Try again in a minute.' }));
    res.on('close', () => { if (!ended) { ended = true; try { up.destroy(); } catch (e) {} } }); // the trader closed the page mid-reply
    up.end(body);
  }, imgOk ? 6500000 : 24000);
}

// ---- Visitors (1.0.63, Al): each browser keeps a random anonymous id; only a short salted hash is stored (visitors.json, git-ignored).
// Per month and per site (main = aleiapps.com, trading = trading.aleiapps.com): unique visitors, visits (a new visit after 30 min away),
// daily uniques, and for signed-in trading users their name/email, first/last visit and visit count. No IP addresses are stored.
// Only the owner's Google account can read the details (GET /api/visitors on the trading site); everyone sees this month's unique count.
const VIS_DB = process.env.VISITORS_FILE || path.join(DIR, 'visitors.json'), VIS_MAX = 500000, VIS_MONTH_MAX = 200000, VIS_GAP = 30 * 60000, VIS_KEEP_MONTHS = 13;
let visIds = new Set(), visMonths = {};
try { const d = JSON.parse(fs.readFileSync(VIS_DB, 'utf8')); visIds = new Set(d.ids || []); visMonths = (d.months && typeof d.months === 'object') ? d.months : {}; } catch (e) {}
let visSaveT = null;
function visSave() { if (visSaveT) return; visSaveT = setTimeout(() => { visSaveT = null; try { fs.writeFileSync(VIS_DB + '.tmp', JSON.stringify({ ids: Array.from(visIds), months: visMonths })); fs.renameSync(VIS_DB + '.tmp', VIS_DB); } catch (e) { console.error('could not save visitors:', e.message); } }, 2000); }
function visHash(v) { v = String(v || ''); return /^[A-Za-z0-9_-]{16,64}$/.test(v) ? crypto.createHash('sha256').update('vis:' + v).digest('hex').slice(0, 20) : null; }
function visMonthKey(t) { return new Date(t).toISOString().slice(0, 7); }
function visMonth(k) {
  if (!visMonths[k]) { visMonths[k] = {}; const ks = Object.keys(visMonths).sort(); while (ks.length > VIS_KEEP_MONTHS) delete visMonths[ks.shift()]; }
  return visMonths[k];
}
function visSite(m, site) { return m[site] || (m[site] = { v: {}, n: 0, visits: 0, days: {} }); }
function visAdd(v) { const h = visHash(v); if (h && !visIds.has(h) && visIds.size < VIS_MAX) { visIds.add(h); visSave(); } return visIds.size; }
// one page view from a browser; returns this month's unique count for that site
function visUA(ua) {
  ua = String(ua || '');
  const device = /iPad|Tablet|Nexus 7|SM-T/i.test(ua) ? 'Tablet' : /Mobi|iPhone|Android/i.test(ua) ? 'Phone' : ua ? 'Computer' : 'Unknown';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : ua ? 'Other' : 'Unknown';
  return { device, browser };
}
// Demographics (Al: only these three): country (Cloudflare's CF-IPCountry header, no IP kept), device type and browser, counted once per new visitor per month.
function visDemo(req) {
  const c = String((req && req.headers && req.headers['cf-ipcountry']) || '').toUpperCase();
  const ua = visUA(req && req.headers && req.headers['user-agent']);
  return { country: /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : 'Unknown', device: ua.device, browser: ua.browser };
}
function visTally(S, d) {
  const D = S.demo || (S.demo = {});
  ['country', 'device', 'browser'].forEach((k) => { const o = D[k] || (D[k] = {}); if (Object.keys(o).length < 200 || o[d[k]]) o[d[k]] = (o[d[k]] || 0) + 1; });
  S.dn = (S.dn || 0) + 1;
}
function visHit(site, v, user, req) {
  const h = visHash(v), now = Date.now(), day = new Date(now).toISOString().slice(0, 10), m = visMonth(visMonthKey(now)), S = visSite(m, site);
  if (!h) return S.n;
  let e = S.v[h];
  if (!e) { if (S.n >= VIS_MONTH_MAX) return S.n; e = S.v[h] = { f: now, l: 0, c: 0, d: '' }; S.n++; visTally(S, visDemo(req)); }
  if (now - e.l > VIS_GAP) { e.c++; S.visits++; }
  if (e.d !== day) { e.d = day; S.days[day] = (S.days[day] || 0) + 1; }
  e.l = now;
  if (user && user.sub) {
    const U = m.users || (m.users = {}), r = U[user.sub] || (U[user.sub] = { f: now, l: 0, c: 0 });
    if (now - r.l > VIS_GAP) r.c++;
    r.l = now; r.name = String(user.name || '').slice(0, 80); r.email = String(user.email || '').slice(0, 120); e.u = 1;
  }
  if (site === 'main') visAdd(v);
  visSave();
  return S.n;
}
function visCount(site) { const m = visMonths[visMonthKey(Date.now())]; return m && m[site] ? m[site].n : 0; }
// the owner's view: same accounts as advisor images (sha256 of Al's email), or env VISITORS_ADMINS (comma emails)
function visAdminOk(u) {
  if (!u || !u.emailVerified) return false;
  const em = String(u.email || '').toLowerCase().trim(); if (!em) return false;
  if (process.env.VISITORS_ADMINS) return process.env.VISITORS_ADMINS.toLowerCase().split(',').map((x) => x.trim()).indexOf(em) > -1;
  return advisorImageOk(u);
}
function visReport() {
  const out = { months: [] };
  Object.keys(visMonths).sort().reverse().forEach((k) => {
    const m = visMonths[k], sites = {};
    ['main', 'trading'].forEach((st) => { const S = m[st]; if (!S) { sites[st] = { unique: 0, visits: 0, signedIn: 0, anon: 0, days: {} }; return; }
      const signed = Object.keys(S.v).filter((h) => S.v[h].u).length;
      sites[st] = { unique: S.n, visits: S.visits, signedIn: signed, anon: S.n - signed, days: S.days, demo: S.demo || {}, demoN: S.dn || 0 }; });
    const users = Object.keys(m.users || {}).map((sub) => { const r = m.users[sub]; return { name: r.name, email: r.email, first: r.f, last: r.l, visits: r.c }; }).sort((a, b) => b.last - a.last);
    out.months.push({ month: k, sites, users });
  });
  return out;
}

// ---- Who's online on trading.aleiapps.com: anonymous per-tab ids that ping every 30s; counted if seen in the last 70s ----
const ONLINE_WINDOW = 70000, onlineSeen = new Map(), onlineByIp = new Map();
function onlineCount() {
  const now = Date.now();
  for (const [id, v] of onlineSeen) if (now - v.at > ONLINE_WINDOW) { onlineSeen.delete(id); const n = (onlineByIp.get(v.ip) || 1) - 1; if (n > 0) onlineByIp.set(v.ip, n); else onlineByIp.delete(v.ip); }
  return onlineSeen.size;
}
function onlinePing(id, ip, bye) {
  const cur = onlineSeen.get(id);
  if (bye) { if (cur) { onlineSeen.delete(id); const n = (onlineByIp.get(cur.ip) || 1) - 1; if (n > 0) onlineByIp.set(cur.ip, n); else onlineByIp.delete(cur.ip); } return onlineCount(); }
  onlineCount();
  if (cur) cur.at = Date.now();
  else if (onlineSeen.size < 20000 && (onlineByIp.get(ip) || 0) < 20) { onlineSeen.set(id, { at: Date.now(), ip }); onlineByIp.set(ip, (onlineByIp.get(ip) || 0) + 1); }
  return onlineSeen.size;
}

// ---- Chat for signed-in people on trading.aleiapps.com: one shared room plus direct messages ----
// Stored in chat.json (git-ignored, env CHAT_FILE). Plain text only (the page escapes it), max 500 characters, rate-limited.
// Only signed-in Google accounts with a verified email can read or post. Names shown are first names; emails are never sent.
// Admins (env CHAT_ADMINS, comma-separated emails; defaults to the broker allow lists) can delete any message; everyone can delete their own.
const CHAT_FILE = process.env.CHAT_FILE || path.join(DIR, 'chat.json'), CHAT_MAX_LEN = 500, CHAT_KEEP = 400, CHAT_SEEN_MS = 70000;
// Messages clear automatically after CHAT_TTL_HOURS (default 24).
const CHAT_TTL_MS = Math.max(0.0001, Number(process.env.CHAT_TTL_HOURS) || 24) * 3600000;
let chatDb = { seq: 0, msgs: [] };
try { chatDb = JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8')); if (!Array.isArray(chatDb.msgs)) chatDb = { seq: 0, msgs: [] }; } catch (e) {}
let chatSaveT = null;
function chatPrune() {
  const cut = Date.now() - CHAT_TTL_MS, n = chatDb.msgs.length;
  chatDb.msgs = chatDb.msgs.filter((m) => m.at > cut);
  if (chatDb.msgs.length !== n) chatSave();
}
setInterval(() => chatPrune(), 5 * 60000).unref();
function chatSave() { clearTimeout(chatSaveT); chatSaveT = setTimeout(() => { try { fs.writeFileSync(CHAT_FILE + '.tmp', JSON.stringify(chatDb)); fs.renameSync(CHAT_FILE + '.tmp', CHAT_FILE); } catch (e) { console.error('could not save chat:', e.message); } }, 500); }
const chatSeen = new Map(), chatRate = new Map();
function chatUid(sub) { return crypto.createHmac('sha256', tradesDb.secret).update('chat:' + sub).digest('base64url').slice(0, 16); }
function chatName(u) { const n = String((u && u.name) || '').trim().split(/\s+/)[0] || 'Trader'; return n.slice(0, 24); }
function chatAdmins() { return String(process.env.CHAT_ADMINS || process.env.CT_ALLOW || process.env.TL_ALLOW || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean); }
function chatIsAdmin(u) { return !!(u && u.emailVerified && chatAdmins().indexOf(String(u.email || '').toLowerCase()) > -1); }
// ---- Disk watch: every 30 min check free space on the app's disk; over 80% used writes a log line and one inbox note a day to admins ----
function diskWatch() {
  try {
    const st = fs.statfsSync(DIR), total = st.blocks * st.bsize, free = st.bavail * st.bsize, pct = total ? Math.round((1 - free / total) * 100) : 0;
    if (pct < 80) return;
    console.error('disk ' + pct + '% full, ' + Math.round(free / 1048576) + ' MB free: run sudo bash setup-diskguard.sh');
    const day = new Date().toISOString().slice(0, 10); let changed = false;
    Object.keys(tradesDb.users || {}).forEach((k) => { const u = tradesDb.users[k]; if (!chatIsAdmin(u)) return;
      if (Array.isArray(u.inbox) && u.inbox.some((m) => m.kind === 'disk' && m.day === day)) return;
      inboxAdd(u, { kind: 'disk', day, title: 'Server disk ' + pct + '% full', text: Math.round(free / 1048576) + ' MB left. Run: sudo bash setup-diskguard.sh (cleans logs and caches). Updates stop when the disk is full.' }); changed = true; });
    if (changed) saveTrades();
  } catch (e) { /* statfs needs Node 18.15+ */ }
}
setInterval(diskWatch, 30 * 60000).unref(); setTimeout(diskWatch, 60000).unref();
function chatClean(t) { return String(t || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, CHAT_MAX_LEN); }
function chatOnline(now) {
  const out = [];
  for (const [uid, v] of chatSeen) { if (now - v.at > CHAT_SEEN_MS) chatSeen.delete(uid); else out.push({ id: uid, name: v.name, pic: v.pic }); }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
function chatView(m, me) { return { id: m.id, at: m.at, from: m.from, name: m.name, pic: m.pic, to: m.to || null, text: m.text, mine: m.from === me }; }
function chatState(sub, since) {
  chatPrune();
  const u = tradesDb.users[sub], me = chatUid(sub), now = Date.now();
  chatSeen.set(me, { at: now, name: chatName(u), pic: /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(String(u.picture || '')) ? String(u.picture).slice(0, 500) : '' });
  const msgs = chatDb.msgs.filter((m) => m.id > since && (!m.to || m.to === me || m.from === me)).slice(-200).map((m) => chatView(m, me));
  return { me, admin: chatIsAdmin(u), online: chatOnline(now), msgs, last: chatDb.seq, ttlHours: Math.round(CHAT_TTL_MS / 360000) / 10, ids: since > 0 ? chatDb.msgs.filter((m) => !m.to || m.to === me || m.from === me).map((m) => m.id) : null };
}

const tradeTries = {}, TRADE_MAX_FAILS = 4, TRADE_LOCK_MS = 30 * 60 * 1000;
setInterval(() => { const n = Date.now(); Object.keys(tradeTries).forEach((k) => { if (tradeTries[k].until < n && !tradeTries[k].fails) delete tradeTries[k]; }); }, 600000).unref();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase().split(':')[0];
  if (host === 'trading.aleiapps.com') {
    if (req.method === 'GET' && url.pathname === '/api/fx/candles') {
      const pair = String(url.searchParams.get('pair') || '').toUpperCase(), period = String(url.searchParams.get('period') || '');
      const iv = String(url.searchParams.get('interval') || '');
      if (FX_PAIRS.indexOf(pair) < 0 || !SIM_PERIODS[period] || (iv && SIM_PERIODS[period].intervals.indexOf(iv) < 0)) return send(res, 400, { error: 'bad pair, period or timeframe' });
      return simCandles(pair, period, iv).then((d) => send(res, 200, d), (e) => send(res, 503, { error: 'unavailable', why: ['no key', 'budget'].indexOf(e.message) > -1 ? e.message : 'upstream' }));
    }
    if (req.method === 'GET' && (url.pathname === '/api/fut' || url.pathname === '/api/fut/candles')) {
      const root = String(url.searchParams.get('sym') || '').toUpperCase();
      if (!FUT_ROOTS[root]) return send(res, 400, { error: 'bad symbol' });
      const fail = () => send(res, 503, { error: 'unavailable' });
      if (url.pathname === '/api/fut') return futData(root).then((d) => send(res, 200, d), fail);
      const period = String(url.searchParams.get('period') || ''), iv = String(url.searchParams.get('interval') || '');
      if (!SIM_PERIODS[period] || (iv && SIM_PERIODS[period].intervals.indexOf(iv) < 0)) return send(res, 400, { error: 'bad period or timeframe' });
      return futSimCandles(root, period, iv).then((d) => send(res, 200, d), fail);
    }
    if (req.method === 'GET' && url.pathname === '/api/fx/status') {
      const iso = (t) => (t ? new Date(t).toISOString() : null);
      const now = Date.now();
      return send(res, 200, {
        keySet: !!process.env.TWELVEDATA_API_KEY,
        lastSuccess: iso(fxLast.ok), lastError: iso(fxLast.err), lastErrorReason: fxLast.why || null,
        callsToday: fxDay.d === new Date().toISOString().slice(0, 10) ? fxDay.n : 0,
        callsLastMinute: fxCalls.filter((t) => now - t <= 60000).length,
        limits: { perMinute: FX_PER_MIN, perDay: FX_PER_DAY },
        cache: {
          seriesHitsToday: fxStats.day === new Date().toISOString().slice(0, 10) ? fxStats.hits : 0,
          fullFetchesToday: fxStats.full, newCandleFetchesToday: fxStats.incremental, servedStaleToday: fxStats.stale,
          priceHitsToday: fxStats.priceHits, priceFetchesToday: fxStats.priceFetches,
          storedSeries: Object.keys(fxStore.series).length,
          storedCandles: Object.keys(fxStore.series).reduce((a, k) => a + fxStore.series[k].length, 0),
        },
        cachedPairs: Array.from(new Set(Object.keys(fxStore.series).filter((k) => k.indexOf('F:') !== 0).map((k) => k.split(':')[0]))),
        futures: { lastYahooSuccess: iso(yLast.ok), lastYahooError: iso(yLast.err) },
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/fx') {
      const pair = String(url.searchParams.get('pair') || '').toUpperCase();
      if (FX_PAIRS.indexOf(pair) < 0) return send(res, 400, { error: 'bad pair' });
      return fxData(pair).then((d) => send(res, 200, d), (e) => send(res, 503, { error: 'unavailable', why: ['no key', 'budget'].indexOf(e.message) > -1 ? e.message : 'upstream' }));
    }
    if (req.method === 'GET' && url.pathname === '/api/news') {
      const from = String(url.searchParams.get('from') || ''), to = String(url.searchParams.get('to') || '');
      const ccys = String(url.searchParams.get('ccy') || '').toUpperCase().split(',').filter((c) => /^[A-Z]{3}$/.test(c)).slice(0, 4);
      if (!/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to) || to < from || !ccys.length) return send(res, 400, { error: 'bad request' });
      return newsBetween(from, to, ccys).then((events) => send(res, 200, { events, liveFeed: !!ffCache.events }), () => send(res, 200, { events: [] }));
    }
    if (url.pathname === '/api/chat' || url.pathname === '/api/chat/delete') {
      const sub = sessionUser(req), u = sub && tradesDb.users[sub];
      if (!u) return send(res, 401, { error: 'Sign in with Google to chat.' });
      if (!u.emailVerified) return send(res, 403, { error: 'Your Google email must be verified to chat.' });
      if (req.method === 'GET' && url.pathname === '/api/chat') return send(res, 200, chatState(sub, Math.max(0, Number(url.searchParams.get('since')) || 0)));
      if (req.method !== 'POST') return send(res, 405, { error: 'method' });
      if (!/application\/json/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
      return readBody(req, (b) => {
        b = b || {}; const me = chatUid(sub), now = Date.now();
        if (url.pathname === '/api/chat/delete') {
          const id = Number(b.id), i = chatDb.msgs.findIndex((m) => m.id === id);
          if (i < 0) return send(res, 404, { error: 'not found' });
          if (chatDb.msgs[i].from !== me && !chatIsAdmin(u)) return send(res, 403, { error: 'You can only delete your own messages.' });
          chatDb.msgs.splice(i, 1); chatSave(); return send(res, 200, { ok: true });
        }
        const text = chatClean(b.text), to = b.to ? String(b.to) : null;
        if (!text) return send(res, 400, { error: 'Write a message first.' });
        if (to && (!/^[A-Za-z0-9_-]{16}$/.test(to) || to === me)) return send(res, 400, { error: 'Pick someone who is online.' });
        if (to && !chatSeen.has(to) && !chatDb.msgs.some((m) => (m.from === to && m.to === me) || (m.from === me && m.to === to))) return send(res, 400, { error: 'That person is no longer online.' });
        const r = chatRate.get(me) || { t: [], last: 0 }; r.t = r.t.filter((x) => now - x < 60000);
        if (now - r.last < 600 || r.t.length >= 15) return send(res, 429, { error: 'Slow down a little.' });
        r.t.push(now); r.last = now; chatRate.set(me, r);
        const v = chatSeen.get(me) || { name: chatName(u), pic: '' };
        const m = { id: ++chatDb.seq, at: now, from: me, name: v.name, pic: v.pic, to, text };
        chatDb.msgs.push(m);
        const rooms = chatDb.msgs.filter((x) => !x.to), dms = chatDb.msgs.filter((x) => x.to);
        if (rooms.length > CHAT_KEEP || dms.length > CHAT_KEEP * 2) chatDb.msgs = rooms.slice(-CHAT_KEEP).concat(dms.slice(-CHAT_KEEP * 2)).sort((a, c) => a.id - c.id);
        chatSave(); return send(res, 200, { ok: true, msg: chatView(m, me) });
      }, 4096);
    }
    // Trading page version tag (hash of the encrypted page): open tabs poll it to offer a reload after an update.
    if (req.method === 'GET' && url.pathname === '/api/tver') {
      let v = '';
      try { v = crypto.createHash('sha1').update(fs.readFileSync(path.join(DIR, 'site', 'trading', 'data.json'))).digest('hex').slice(0, 12); } catch (e) {}
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ v }));
    }
    if (req.method === 'POST' && url.pathname === '/api/visit') {
      const sub = sessionUser(req), u = sub && tradesDb.users[sub];
      return readBody(req, (b) => send(res, 200, { n: visHit('trading', b && b.v, u ? { sub, name: u.name, email: u.email } : null, req) }), 512);
    }
    if (req.method === 'GET' && url.pathname === '/api/visitors') {
      const sub = sessionUser(req), u = sub && tradesDb.users[sub];
      if (!u) return send(res, 401, { error: 'sign in' });
      if (!visAdminOk(u)) return send(res, 403, { error: 'not allowed' });
      return send(res, 200, visReport());
    }
    if (req.method === 'POST' && url.pathname === '/api/online') {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      return readBody(req, (b) => {
        const id = String((b && b.id) || '');
        if (!/^[a-z0-9]{16,40}$/.test(id)) return send(res, 400, { error: 'bad request' });
        send(res, 200, { n: onlinePing(id, ip, !!(b && b.bye)) });
      }, 256);
    }
    if (req.method === 'POST' && url.pathname === '/api/try') {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const now = Date.now();
      const rec = tradeTries[ip] || (tradeTries[ip] = { fails: 0, until: 0 });
      if (now - (rec.t || 0) > TRADE_LOCK_MS && rec.until < now) rec.fails = 0;
      rec.t = now;
      if (rec.until > now) return send(res, 429, { error: 'locked', wait: Math.ceil((rec.until - now) / 1000) });
      return readBody(req, (b) => {
        let data = null;
        try { data = JSON.parse(fs.readFileSync(path.join(DIR, 'site', 'trading', 'data.json'), 'utf8')); } catch (e) {}
        if (!data) return send(res, 500, { error: 'missing' });
        let ok = false;
        try {
          const proof = Buffer.from(String((b && b.proof) || ''), 'base64');
          const got = crypto.createHash('sha256').update(proof).digest();
          const want = Buffer.from(data.vh, 'hex');
          ok = proof.length === 32 && got.length === want.length && crypto.timingSafeEqual(got, want);
        } catch (e) { ok = false; }
        if (ok) { rec.fails = 0; return send(res, 200, { iv: data.iv, ct: data.ct }); }
        rec.fails++;
        if (rec.fails >= TRADE_MAX_FAILS) { rec.fails = 0; rec.until = Date.now() + TRADE_LOCK_MS; return send(res, 429, { error: 'locked', wait: Math.ceil(TRADE_LOCK_MS / 1000) }); }
        send(res, 401, { error: 'wrong', left: TRADE_MAX_FAILS - rec.fails });
      });
    }
    if (url.pathname === '/api/advisor' || url.pathname === '/api/advisor/status') return advisorApi(req, res, url);
    if (url.pathname === '/api/mt5/sync' || url.pathname === '/api/mt5/status') return mt5Api(req, res, url);
    if (url.pathname.startsWith('/api/live')) return liveApi(req, res, url);
    // 1.0.52: page-reading rules the extension (1.0.3+) downloads every few hours, so layout fixes need no new download. Data only.
    if (url.pathname === '/ext/the5ers-config.json' && (req.method === 'GET' || req.method === 'HEAD')) { try { const f = fs.readFileSync(path.join(DIR, 'tools', 'the5ers-ext-config.json')); JSON.parse(f); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' }); return res.end(req.method === 'HEAD' ? undefined : f); } catch (e) { return send(res, 404, { error: 'not found' }); } }
    if (url.pathname === '/ext/aleiapps-the5ers.zip' && (req.method === 'GET' || req.method === 'HEAD')) { try { const f = fs.readFileSync(path.join(DIR, 'tools', 'the5ers-ext.zip')); res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="aleiapps-the5ers.zip"', 'Cache-Control': 'no-store' }); return res.end(req.method === 'HEAD' ? undefined : f); } catch (e) { return send(res, 404, { error: 'not found' }); } }
    if (url.pathname === '/mt5/AleiappsBridge.mq5' && (req.method === 'GET' || req.method === 'HEAD')) { try { const f = fs.readFileSync(path.join(DIR, 'tools', 'mt5', 'AleiappsBridge.mq5')); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="AleiappsBridge.mq5"', 'Cache-Control': 'no-store' }); return res.end(req.method === 'HEAD' ? undefined : f); } catch (e) { return send(res, 404, { error: 'not found' }); } }
    if (/^\/api\/(auth\/|me$|trades|sim$|simaccts$|tips$|prefs$|unlock\/|broker\/|inbox|alerts\/)/.test(url.pathname)) return tradingApi(req, res, url).catch(() => send(res, 500, { error: 'server error' }));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return fs.readFile(path.join(DIR, 'site', 'trading', 'index.html'), (err, buf) => {
        if (err) return send(res, 500, 'trading page is missing', 'text/plain');
        send(res, 200, buf.toString('utf8'), 'text/html; charset=utf-8');
      });
    }
    return send(res, 404, 'Not found', 'text/plain');
  }
  if (host === 'aleiapps.com' || host === 'www.aleiapps.com') {
    if (req.method === 'POST' && url.pathname === '/api/visit') return readBody(req, (b) => send(res, 200, { n: visHit('main', b && b.v, null, req), all: visIds.size }), 512);
    if (req.method === 'GET' && url.pathname === '/api/visit') return send(res, 200, { n: visCount('main'), all: visIds.size });
    // owner-only update log (checked here on the server, same account check as the Visitors view)
    if (req.method === 'GET' && url.pathname === '/api/updatelog') {
      const sub = sessionUser(req), u = sub && tradesDb.users[sub];
      if (!u || !visAdminOk(u)) return send(res, 404, 'Not found', 'text/plain');
      return fs.readFile(path.join(DIR, 'updatelog.json'), (err, buf) => { res.setHeader('Cache-Control', 'no-store'); err ? send(res, 200, []) : send(res, 200, JSON.parse(buf.toString('utf8'))); });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return fs.readFile(path.join(DIR, 'site', 'index.html'), (err, buf) => {
        if (err) return send(res, 500, 'site is missing', 'text/plain');
        send(res, 200, renderSite(buf.toString('utf8')), 'text/html; charset=utf-8');
      });
    }
    if (url.pathname === '/projects' || url.pathname === '/projects/' || url.pathname === '/projects.html') {
      return fs.readFile(path.join(DIR, 'site', 'projects.html'), (err, buf) => err ? send(res, 500, 'page is missing', 'text/plain') : send(res, 200, buf.toString('utf8'), 'text/html; charset=utf-8'));
    }
    return send(res, 404, 'Not found', 'text/plain');
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return fs.readFile(path.join(DIR, 'index.html'), (err, buf) => {
      if (err) return send(res, 500, 'index.html is missing', 'text/plain');
      send(res, 200, buf.toString('utf8'), 'text/html; charset=utf-8');
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/leaderboard') {
    const qid = url.searchParams.get('id') || '';
    return send(res, 200, board(validId(qid) ? qid : ''));
  }
  if (req.method === 'POST' && url.pathname === '/api/score') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const score = Math.floor(Number(b.score));
      if (!(score >= 1 && score <= MAX_SCORE)) return send(res, 400, { error: 'bad score' });
      if (!(() => { const bf = boardIds(), ok = recordScore(b.id, b.name, score, b.skin, b.acc, String(b.biome || ''), Math.max(0, Math.floor(Number(b.rev) || 0))); if (ok) { notifyDisplaced(bf, boardIds(), b.id); persist(); } return ok; })()) return send(res, 503, { error: 'full' });
      send(res, 200, { ok: true });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/presence') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const pl = getPlayer(b.id);
      if (!pl) return send(res, 503, { error: 'full' });
      const claim = Math.max(0, Math.min(1e9, Math.floor(Number(b.coins) || 0)));
      const skin = SKINS.indexOf(b.skin) > -1 ? b.skin : 'classic';
      const hadName = pl.name;
      adoptName(pl, b.id, b.name);
      if (pl.name !== hadName) persist();
      const now = Date.now();
      let dirty = false;
      if (!pl.cs) { pl.coins = pl.coins > 0 ? pl.coins : Math.min(5000, claim); pl.cs = 1; pl.eb = 1000; pl.et = now; dirty = true; }
      const cp = Math.trunc(Number(b.cp) || 0), cid = Math.floor(Number(b.cid) || 0);
      if (cid && cid !== pl.lastCid) {
        pl.eb = Math.min(20000, (pl.eb || 0) + Math.max(0, now - (pl.et || now)) / 1000 * 10); pl.et = now;
        if (cp > 0) { const g = Math.min(cp, pl.eb, 100000); pl.eb -= g; pl.coins = pcoins(b.id) + Math.floor(g); }
        else if (cp < 0) pl.coins = Math.max(0, pcoins(b.id) + Math.max(cp, -1e9));
        pl.lastCid = cid; dirty = true;
      }
      pl.coins = Math.min(1e9, pcoins(b.id));
      lastSeen[b.id] = { t: now, coins: pl.coins, skin, acc: cleanAcc(b.acc), dnd: !!b.dnd };
      if (pl.skin !== skin || dirty) { pl.skin = skin; pl.accWorn = cleanAcc(b.acc); if (now - (pl.coinsSaved || 0) > 10000) { pl.coinsSaved = now; persist(); } }
      if (b.items && typeof b.items === 'object') {
        const items = {};
        ACC_IDS.forEach((k) => { const n = Math.floor(Number(b.items[k]) || 0); if (n > 0) items[k] = Math.min(n, 10000); });
        if (JSON.stringify(items) !== JSON.stringify(pl.items || {})) { pl.items = items; persist(); }
      }
      if (Array.isArray(b.mack)) {
        let ch = false;
        b.mack.slice(0, 50).forEach((m) => { const l = listings[String((m && m.lid) || '')]; if (!l || l.status !== 'sold') return; if (m.role === 'sell' && l.seller === b.id) { l.sellerClaimed = true; ch = true; } if (m.role === 'buy' && l.buyer === b.id) { l.buyerClaimed = true; ch = true; } });
        if (ch) persist();
      }
      pubToId[pubOf(b.id)] = b.id;
      if (Array.isArray(b.ack)) {
        b.ack.slice(0, 50).forEach((did) => {
          const d = duels[did];
          if (!d || d.status === 'pending') return;
          if (d.from === b.id) d.seen.from = true;
          if (d.to === b.id) d.seen.to = true;
        });
      }
      const sy = syncFor(b.id); frInit(pl); if (Array.isArray(b.rack)) b.rack.slice(0, 20).forEach((rid) => { const r = races[String(rid)]; if (r && r.ids.indexOf(b.id) > -1) r.seen[b.id] = true; });
      sy.race = raceView(b.id);
      if (Array.isArray(b.nack) && Array.isArray(pl.notes)) { const na = b.nack.slice(0, 40).map(String); pl.notes = pl.notes.filter((n) => na.indexOf(n.id) < 0); }
      sy.notes = Array.isArray(pl.notes) ? pl.notes.slice(0, 20) : [];
      sy.frReq = pl.reqIn.length; sy.coins = pl.coins; sy.ack = pl.lastCid || 0; send(res, 200, sy);
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/census') {
    const acc = {}; ACC_IDS.forEach((k) => { acc[k] = 0; });
    Object.keys(players).forEach((id) => { const it = players[id].items || {}; ACC_IDS.forEach((k) => { acc[k] += it[k] || 0; }); });
    Object.keys(listings).forEach((k) => { const l = listings[k]; if (l.status === 'active' && l.item && acc[l.item.id] !== undefined) acc[l.item.id] += 1; });
    let total = 0; ACC_IDS.forEach((k) => { total += acc[k]; });
    return send(res, 200, { acc, total });
  }
  if (req.method === 'GET' && url.pathname === '/api/online') {
    const qid = url.searchParams.get('id') || '';
    const list = [];
    Object.keys(lastSeen).forEach((id) => {
      if (!isOnline(id) || id === qid) return;
      const pp = publicPlayer(id);
      const busy = Object.keys(duels).some((k) => (duels[k].status === 'pending' || duels[k].status === 'live') && (duels[k].from === id || duels[k].to === id));
      pp.busy = busy || inRace(id);
      pp.dnd = !!(lastSeen[id] && lastSeen[id].dnd);
      pp.rel = relOf(qid, id);
      list.push(pp);
    });
    list.sort((a, b) => a.name.localeCompare(b.name));
    return send(res, 200, { players: list, total: list.length + (isOnline(qid) ? 1 : 0) });
  }
  if (req.method === 'POST' && url.pathname === '/api/friends') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      expireDuels();
      const pl = getPlayer(b.id);
      if (!pl) return send(res, 503, { error: 'full' });
      frInit(pl);
      const view = (fid) => {
        if (!players[fid]) return null;
        const pp = publicPlayer(fid);
        pp.online = isOnline(fid);
        pp.busy = pp.online && Object.keys(duels).some((k) => (duels[k].status === 'pending' || duels[k].status === 'live') && (duels[k].from === fid || duels[k].to === fid));
        pp.ago = lastSeen[fid] ? Math.max(0, Math.round((Date.now() - lastSeen[fid].t) / 1000)) : -1;
        return pp;
      };
      const sent = Object.keys(players).filter((o) => o !== b.id && Array.isArray(players[o].reqIn) && players[o].reqIn.indexOf(b.id) > -1);
      send(res, 200, { friends: pl.friends.map(view).filter(Boolean), requests: pl.reqIn.map(view).filter(Boolean), sent: sent.map(view).filter(Boolean) });
    });
  }
  if (req.method === 'POST' && (url.pathname === '/api/friend/request' || url.pathname === '/api/friend/respond' || url.pathname === '/api/friend/remove' || url.pathname === '/api/friend/cancel')) {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const me = getPlayer(b.id);
      if (!me) return send(res, 503, { error: 'full' });
      frInit(me);
      const oid = pubToId[String(b.pub || b.to || b.from || '')];
      const other = oid && players[oid];
      if (!other || oid === b.id) return send(res, 404, { error: 'unknown player' });
      frInit(other);
      const link = () => {
        if (me.friends.indexOf(oid) < 0) me.friends.push(oid);
        if (other.friends.indexOf(b.id) < 0) other.friends.push(b.id);
        me.reqIn = me.reqIn.filter((x) => x !== oid);
        other.reqIn = other.reqIn.filter((x) => x !== b.id);
        persist();
      };
      if (url.pathname === '/api/friend/request') {
        if (me.friends.indexOf(oid) > -1) return send(res, 200, { ok: true, rel: 'friend' });
        if (me.reqIn.indexOf(oid) > -1) { link(); return send(res, 200, { ok: true, rel: 'friend' });  }
        if (other.reqIn.indexOf(b.id) > -1) return send(res, 200, { ok: true, rel: 'sent' });
        if (other.reqIn.length >= 30 || me.friends.length >= 100) return send(res, 429, { error: 'too many' });
        other.reqIn.push(b.id); persist();
        return send(res, 200, { ok: true, rel: 'sent' });
      }
      if (url.pathname === '/api/friend/respond') {
        if (me.reqIn.indexOf(oid) < 0) return send(res, 404, { error: 'no request' });
        if (b.accept) link(); else { me.reqIn = me.reqIn.filter((x) => x !== oid); persist(); }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/friend/cancel') {
        other.reqIn = other.reqIn.filter((x) => x !== b.id); persist();
        return send(res, 200, { ok: true, rel: other.friends.indexOf(b.id) > -1 ? 'friend' : '' });
      }
      me.friends = me.friends.filter((x) => x !== oid);
      other.friends = other.friends.filter((x) => x !== b.id);
      persist();
      send(res, 200, { ok: true });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/duel/ai') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const wager = Math.floor(Number(b.wager));
      const tier = AI_TIERS[String(b.tier || 'common')];
      if (!tier) return send(res, 400, { error: 'bad tier' });
      if (!(wager >= 1 && wager <= tier.max)) return send(res, 400, { error: 'bad wager' });
      if (!isOnline(b.id)) return send(res, 400, { error: 'offline' });
      if (pcoins(b.id) < wager) return send(res, 400, { error: 'not enough coins' });
      const won = crypto.randomInt(100) < tier.win, pl = players[b.id];
      const gain = aiGain(tier, wager);
      pl.coins = won ? pcoins(b.id) + gain : Math.max(0, pcoins(b.id) - wager); persist();
      send(res, 200, { ok: true, won, wager, gain, coins: pl.coins });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/open') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id) || !players[b.id]) return send(res, 400, { error: 'bad id' });
      raceExpire();
      if (!isOnline(b.id)) return send(res, 400, { error: 'offline' });
      const duelBusy = Object.keys(duels).some((k) => (duels[k].status === 'pending' || duels[k].status === 'live') && (duels[k].from === b.id || duels[k].to === b.id));
      if (duelBusy || inRace(b.id)) return send(res, 409, { error: 'busy' });
      const rid = crypto.randomBytes(8).toString('hex');
      races[rid] = { rid, host: b.id, ids: [b.id], acc: { [b.id]: true }, open: true, status: 'pending', at: Date.now(), reports: {}, seen: {} };
      send(res, 200, { ok: true, rid });
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/race/lobbies') {
    raceExpire();
    const id = String(url.searchParams.get('id') || '');
    const out = Object.keys(races).map((k) => races[k]).filter((r) => r.status === 'pending' && r.open && raceCount(r) < 3 && r.ids.indexOf(id) < 0 && isOnline(r.host))
      .map((r) => ({ rid: r.rid, host: publicPlayer(r.host), count: raceCount(r) }));
    return send(res, 200, { lobbies: out });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/join') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id) || !players[b.id]) return send(res, 400, { error: 'bad id' });
      raceExpire();
      const r = races[String(b.rid || '')];
      if (!r || r.status !== 'pending' || !r.open) return send(res, 404, { error: 'gone' });
      if (r.ids.indexOf(b.id) > -1) return send(res, 200, { ok: true, status: r.status });
      if (raceCount(r) >= 3) return send(res, 409, { error: 'full' });
      if (!isOnline(b.id)) return send(res, 400, { error: 'offline' });
      const duelBusy = Object.keys(duels).some((k) => (duels[k].status === 'pending' || duels[k].status === 'live') && (duels[k].from === b.id || duels[k].to === b.id));
      if (duelBusy || inRace(b.id)) return send(res, 409, { error: 'busy' });
      r.ids.push(b.id); r.acc[b.id] = true; r.at = Date.now();
      raceMaybeStart(r);
      send(res, 200, { ok: true, status: r.status });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/fill') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      raceExpire();
      const r = races[String(b.rid || '')];
      if (!r || r.status !== 'pending' || r.host !== b.id) return send(res, 404, { error: 'gone' });
      r.bots = r.bots || [];
      const def = BOT_DEFS.find((d) => d.id === String(b.tier || 'common')) || BOT_DEFS[0];
      while (raceCount(r) < 3) r.bots.push(makeBot(def));
      r.at = Date.now();
      raceMaybeStart(r);
      send(res, 200, { ok: true, status: r.status });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/rematch') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id) || !players[b.id]) return send(res, 400, { error: 'bad id' });
      raceExpire();
      const r = races[String(b.rid || '')];
      if (!r || r.status !== 'done' || r.ids.indexOf(b.id) < 0) return send(res, 404, { error: 'gone' });
      const ex = r.rematch && races[r.rematch];
      if (ex) {
        if (ex.status === 'pending' && ex.ids.indexOf(b.id) < 0 && raceCount(ex) < 3 && !inRace(b.id)) ex.ids.push(b.id);
        if (ex.status === 'pending' && ex.ids.indexOf(b.id) > -1) { ex.acc[b.id] = true; ex.at = Date.now(); raceMaybeStart(ex); return send(res, 200, { ok: true, rid: ex.rid, joined: true }); }
        return send(res, 409, { error: 'gone' });
      }
      const duelBusy = (id) => Object.keys(duels).some((k) => (duels[k].status === 'pending' || duels[k].status === 'live') && (duels[k].from === id || duels[k].to === id));
      if (duelBusy(b.id) || inRace(b.id)) return send(res, 409, { error: 'busy' });
      const ids = [b.id];
      r.ids.forEach((o) => { if (o !== b.id && isOnline(o) && !(lastSeen[o] && lastSeen[o].dnd) && !duelBusy(o) && !inRace(o)) ids.push(o); });
      const bots = (r.bots || []).map((x) => makeBot(BOT_DEFS.find((d) => d.name === x.name) || BOT_DEFS[0]));
      const rid = crypto.randomBytes(8).toString('hex');
      const nr = { rid, host: b.id, ids, acc: { [b.id]: true }, bots, open: ids.length + bots.length < 3, status: 'pending', at: Date.now(), reports: {}, seen: {} };
      races[rid] = nr; r.rematch = rid;
      raceMaybeStart(nr);
      send(res, 200, { ok: true, rid, status: nr.status });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/invite') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id) || !players[b.id]) return send(res, 400, { error: 'bad id' });
      raceExpire();
      const r = races[String(b.rid || '')];
      if (!r || r.status !== 'pending' || r.host !== b.id) return send(res, 404, { error: 'gone' });
      const tos = Array.isArray(b.to) ? b.to.slice(0, 2).map((p) => pubToId[String(p || '')]) : [];
      if (!tos.length || tos.some((t) => !t || t === b.id)) return send(res, 400, { error: 'bad target' });
      const fresh = tos.filter((t, i) => tos.indexOf(t) === i && r.ids.indexOf(t) < 0);
      if (raceCount(r) + fresh.length > 3) return send(res, 409, { error: 'full' });
      for (const t of fresh) { if (!isOnline(t)) return send(res, 409, { error: 'target offline' }); if (lastSeen[t] && lastSeen[t].dnd) return send(res, 409, { error: 'dnd' }); }
      const duelBusy = Object.keys(duels).some((k) => (duels[k].status === 'pending' || duels[k].status === 'live') && fresh.some((i) => duels[k].from === i || duels[k].to === i));
      if (duelBusy || fresh.some(inRace)) return send(res, 409, { error: 'busy' });
      fresh.forEach((t) => { r.ids.push(t); delete r.seen[t]; });
      r.at = Date.now();
      send(res, 200, { ok: true, rid: r.rid });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/respond') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      raceExpire();
      const r = races[String(b.rid || '')];
      if (!r || r.status !== 'pending' || r.ids.indexOf(b.id) < 0) return send(res, 404, { error: 'gone' });
      if (!b.accept) {
        if (r.host !== b.id) { r.ids = r.ids.filter((i) => i !== b.id); delete r.acc[b.id]; r.at = Date.now(); return send(res, 200, { ok: true }); }
        r.status = 'declined'; r.by = ''; r.doneAt = Date.now(); r.seen[b.id] = true; return send(res, 200, { ok: true });
      }
      r.acc[b.id] = true; r.at = Date.now();
      raceMaybeStart(r);
      send(res, 200, { ok: true, status: r.status });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/race/progress') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const r = races[String(b.rid || '')];
      if (!r || r.ids.indexOf(b.id) < 0) return send(res, 404, { error: 'gone' });
      if (r.status === 'live') {
        const prev = r.reports[b.id] || { score: 0, dead: false, t: 0 };
        const sc = Math.max(prev.score, Math.min(10000, Math.max(0, Math.floor(Number(b.score) || 0))));
        const nm = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
        r.reports[b.id] = { score: sc, dead: prev.dead || !!b.dead, t: Date.now(), y: nm(b.y, 0, 640), d: nm(b.d, 0, 10000000) };
        raceResolve(r);
      }
      send(res, 200, { status: r.status, opps: raceMembers(r).filter((i) => i !== b.id).map((i) => { const o = r.reports[i] || { score: 0, dead: false }; return { pub: i.indexOf('bot:') === 0 ? i : pubOf(i), score: o.score, dead: o.dead, y: o.y || 0, d: o.d || 0 }; }) });
    }, 4000);
  }
  if (req.method === 'GET' && url.pathname === '/api/history') {
    const id = String(url.searchParams.get('id') || '');
    if (!validId(id) || !players[id]) return send(res, 200, { hist: [] });
    const me = players[id]; frInit(me);
    const hist = (me.hist || []).map((h) => {
      const f = (o) => { const oid = pubToId[o.pub]; return !o.pub || !oid ? '' : me.friends.indexOf(oid) > -1 ? 'friend' : me.reqIn.indexOf(oid) > -1 ? 'incoming' : (players[oid] && players[oid].reqIn && players[oid].reqIn.indexOf(id) > -1) ? 'sent' : ''; };
      const c = JSON.parse(JSON.stringify(h));
      if (c.opp) c.opp.rel = f(c.opp);
      (c.opps || []).forEach((o) => { o.rel = f(o); });
      return c;
    });
    return send(res, 200, { hist });
  }
  if (req.method === 'POST' && url.pathname === '/api/testcoins') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id) || !players[b.id]) return send(res, 400, { error: 'bad id' });
      const pl = players[b.id];
      if (Date.now() - (pl.tcAt || 0) < 150) return send(res, 200, { ok: true, coins: pcoins(b.id), skipped: true });
      pl.tcAt = Date.now(); pl.coins = Math.min(1e9, pcoins(b.id) + 1000); persist();
      send(res, 200, { ok: true, coins: pl.coins });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/duel/aivs') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id) || !players[b.id]) return send(res, 400, { error: 'bad id' });
      const tier = AI_TIERS[String(b.tier || 'common')], wager = Math.floor(Number(b.wager)), pl = players[b.id];
      if (!tier || !(wager >= 1 && wager <= tier.max)) return send(res, 400, { error: 'bad wager' });
      if (Date.now() - (pl.avAt || 0) < 15000) return send(res, 429, { error: 'too fast', coins: pcoins(b.id) });
      pl.avAt = Date.now();
      pl.coins = b.won ? pcoins(b.id) + aiGain(tier, wager) : Math.max(0, pcoins(b.id) - wager); persist();
      send(res, 200, { ok: true, coins: pl.coins });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/duel/challenge') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      expireDuels();
      const to = pubToId[String(b.to || '')];
      const mode = b.mode === 'versus' ? 'versus' : 'coinflip';
      const wager = Math.floor(Number(b.wager));
      if (!to || to === b.id) return send(res, 400, { error: 'bad target' });
      if (!(wager >= (mode === 'versus' ? 0 : 1) && wager <= MAX_WAGER)) return send(res, 400, { error: 'bad wager' });
      if (!isOnline(b.id)) return send(res, 400, { error: 'offline' });
      if (!isOnline(to)) return send(res, 409, { error: 'target offline' });
      if (lastSeen[to] && lastSeen[to].dnd) return send(res, 409, { error: 'dnd' });
      if (wager > 0 && pcoins(b.id) < wager) return send(res, 400, { error: 'not enough coins' });
      if (wager > 0 && (!lastSeen[to] || pcoins(to) < wager)) return send(res, 400, { error: 'target short' });
      const live = Object.keys(duels).map((k) => duels[k]).filter((d) => d.status === 'live');
      if (live.some((d) => d.from === b.id || d.to === b.id || d.from === to || d.to === to) || inRace(b.id) || inRace(to)) return send(res, 409, { error: 'busy' });
      const open = Object.keys(duels).map((k) => duels[k]).filter((d) => d.status === 'pending');
      open.forEach((d) => { if (d.from === b.id) { d.status = 'cancelled'; d.doneAt = Date.now(); d.seen.from = true; } });
      if (open.filter((d) => d.to === to).length >= 3 || open.some((d) => d.from === to)) return send(res, 409, { error: 'busy' });
      const did = crypto.randomBytes(6).toString('hex');
      duels[did] = { did, mode, from: b.id, to, wager, status: 'pending', at: Date.now(), seen: { from: false, to: false } };
      send(res, 200, { ok: true, did });
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/market') {
    const qid = url.searchParams.get('id') || '';
    const mine = [], open = [];
    Object.keys(listings).forEach((k) => {
      const l = listings[k];
      if (l.status !== 'active') return;
      if (l.seller === qid) { mine.push({ lid: l.lid, item: l.item, price: l.price, at: l.at }); return; }
      open.push({ lid: l.lid, item: l.item, price: l.price, tax: taxOf(l.price), at: l.at, seller: (players[l.seller] && players[l.seller].name) || 'Player' });
    });
    open.sort((a, b) => a.price - b.price || b.at - a.at);
    mine.sort((a, b) => b.at - a.at);
    return send(res, 200, { listings: open.slice(0, 100), mine, taxPct: TAX_PCT });
  }
  if (req.method === 'POST' && url.pathname === '/api/market/list') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const price = Math.floor(Number(b.price)), it = b.item || {};
      if (!(price >= 1 && price <= MAX_PRICE)) return send(res, 400, { error: 'bad price' });
      if ((it.k !== 'acc' && it.k !== 'drop') || ACC_IDS.indexOf(it.id) < 0) return send(res, 400, { error: 'bad item' });
      if (!getPlayer(b.id)) return send(res, 503, { error: 'full' });
      const act = Object.keys(listings).filter((k) => listings[k].status === 'active' && listings[k].seller === b.id).length;
      if (act >= MAX_ACTIVE) return send(res, 409, { error: 'too many listings' });
      const lid = crypto.randomBytes(6).toString('hex');
      listings[lid] = { lid, seller: b.id, item: { k: it.k, id: it.id }, price, status: 'active', at: Date.now() };
      persist(); send(res, 200, { ok: true, lid });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/market/remove') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const l = listings[String(b.lid || '')];
      if (!l || l.seller !== b.id) return send(res, 404, { error: 'gone' });
      if (l.status !== 'active') return send(res, 409, { error: 'already sold' });
      l.status = 'removed'; l.doneAt = Date.now(); persist();
      send(res, 200, { ok: true, item: l.item });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/market/buy') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const l = listings[String(b.lid || '')];
      if (!l || l.status !== 'active') return send(res, 409, { error: 'gone' });
      if (l.seller === b.id) return send(res, 400, { error: 'own listing' });
      if (!isOnline(b.id)) return send(res, 400, { error: 'offline' });
      if (pcoins(b.id) < l.price + taxOf(l.price)) return send(res, 400, { error: 'not enough coins' });
      l.status = 'sold'; l.buyer = b.id; l.doneAt = Date.now();
      players[b.id].coins = pcoins(b.id) - l.price - taxOf(l.price);
      if (players[l.seller]) players[l.seller].coins = pcoins(l.seller) + l.price;
      persist();
      send(res, 200, { ok: true, price: l.price, tax: taxOf(l.price), item: l.item, coins: players[b.id].coins });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/duel/chat') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const d = duels[String(b.did || '')];
      if (!d || d.status !== 'done' || (d.from !== b.id && d.to !== b.id)) return send(res, 404, { error: 'no chat' });
      if (Date.now() - d.doneAt > CHAT_WINDOW) return send(res, 403, { error: 'chat closed' });
      d.chat = d.chat || [];
      if (d.chat.length >= 40) return send(res, 429, { error: 'chat full' });
      const last = d.lastMsg && d.lastMsg[b.id];
      if (last && Date.now() - last < 800) return send(res, 429, { error: 'slow down' });
      const text = cleanMsg(b.text);
      if (!text) return send(res, 400, { error: 'empty' });
      d.lastMsg = d.lastMsg || {};
      d.lastMsg[b.id] = Date.now();
      d.chat.push({ from: pubOf(b.id), text, at: Date.now() });
      send(res, 200, { ok: true });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/duel/chat/leave') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const d = duels[String(b.did || '')];
      if (!d || d.status !== 'done' || (d.from !== b.id && d.to !== b.id)) return send(res, 404, { error: 'no chat' });
      d.left = d.left || {};
      d.left[b.id] = Date.now();
      send(res, 200, { ok: true });
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/duel/chat') {
    const id = url.searchParams.get('id') || '';
    const d = duels[url.searchParams.get('did') || ''];
    if (!validId(id) || !d || d.status !== 'done' || (d.from !== id && d.to !== id)) return send(res, 404, { error: 'no chat' });
    const oppId = d.from === id ? d.to : d.from;
    return send(res, 200, { messages: d.chat || [], open: Date.now() - d.doneAt <= CHAT_WINDOW, otherLeft: !!(d.left && d.left[oppId]) });
  }
  if (req.method === 'GET' && url.pathname === '/api/spectate/list') {
    expireDuels();
    const list = Object.keys(duels).map((k) => duels[k]).filter((d) => d.mode === 'versus' && d.status === 'live').slice(0, 20).map((d) => {
      const r = d.reports || {};
      const side = (id) => Object.assign(publicPlayer(id), { score: (r[id] && r[id].score) || 0, dead: !!(r[id] && r[id].dead) });
      return { did: d.did, wager: d.wager, a: side(d.from), b: side(d.to) };
    });
    return send(res, 200, { matches: list });
  }
  if (req.method === 'GET' && url.pathname === '/api/spectate') {
    expireDuels();
    const d = duels[url.searchParams.get('did') || ''];
    if (!d || d.mode !== 'versus' || (d.status !== 'live' && d.status !== 'done')) return send(res, 404, { error: 'no match' });
    const r = d.reports || {};
    const side = (id) => {
      const x = r[id] || {};
      return Object.assign(publicPlayer(id), { score: x.score || 0, dead: !!x.dead, y: x.y || 0, p: x.p || [], bo: !!x.bo });
    };
    return send(res, 200, { status: d.status, startAt: d.startAt, now: Date.now(), a: side(d.from), b: side(d.to), winner: d.status === 'done' && d.winner ? pubOf(d.winner) : null });
  }
  if (req.method === 'POST' && url.pathname === '/api/versus/progress') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const d = duels[String(b.did || '')];
      if (!d || d.mode !== 'versus' || (d.from !== b.id && d.to !== b.id)) return send(res, 404, { error: 'no match' });
      const oppId = d.from === b.id ? d.to : d.from;
      if (d.status === 'live') {
        const prev = d.reports[b.id] || { score: 0, dead: false, t: 0 };
        const sc = Math.max(prev.score, Math.min(10000, Math.max(0, Math.floor(Number(b.score) || 0))));
        const nm = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
        const pp = (Array.isArray(b.p) ? b.p : []).slice(0, 6).map((a) => (Array.isArray(a) ? [nm(a[0], -300, 700), nm(a[1], 0, 640), nm(a[2], -3, 3)] : [0, 0, 0]));
        d.reports[b.id] = { score: sc, dead: prev.dead || !!b.dead, t: Date.now(), y: nm(b.y, 0, 640), d: nm(b.d, 0, 10000000), p: pp, bo: !!b.bo };
        vsResolve(d);
      }
      const o = (d.reports && d.reports[oppId]) || { score: 0, dead: false };
      send(res, 200, { status: d.status, opp: { score: o.score, dead: o.dead, y: o.y || 0, d: o.d || 0 } });
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/duel/respond') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      expireDuels();
      const d = duels[String(b.did || '')];
      if (!d || d.status !== 'pending') return send(res, 404, { error: 'gone' });
      const now = Date.now();
      if (d.to === b.id) {
        if (!b.accept) { d.status = 'declined'; d.doneAt = now; return send(res, 200, { ok: true }); }
        if (!isOnline(d.from)) { d.status = 'expired'; d.doneAt = now; return send(res, 409, { error: 'challenger left' }); }
        if (d.wager > 0 && (!lastSeen[b.id] || pcoins(b.id) < d.wager)) return send(res, 400, { error: 'not enough coins' });
        if (d.wager > 0 && pcoins(d.from) < d.wager) { d.status = 'expired'; d.doneAt = now; return send(res, 409, { error: 'challenger short' }); }
        if (d.mode === 'versus') {
          d.seed = crypto.randomInt(1, 2147483646);
          d.startAt = now + 7000; d.reports = {}; d.status = 'live';
          return send(res, 200, { ok: true });
        }
        d.winner = crypto.randomInt(2) === 0 ? d.from : d.to;
        d.status = 'done'; d.doneAt = now;
        settleDuel(d);
        return send(res, 200, { ok: true });
      }
      if (d.from === b.id && !b.accept) { d.status = 'cancelled'; d.doneAt = now; d.seen.from = true; return send(res, 200, { ok: true }); }
      send(res, 403, { error: 'not yours' });
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { googleClientId: GOOGLE_CLIENT_ID });
  if (req.method === 'POST' && url.pathname === '/api/google/login') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      verifyGoogleGame(b.credential, (g, why) => {
        if (!g) return send(res, 401, { error: 'google verify failed', why: why || '' });
        const have = googleMap[g.sub];
        if (have) return send(res, 200, { ok: true, existing: true, pid: have, email: g.email, name: g.name, save: saves[have] ? Object.assign({}, saves[have], players[have] ? { coins: pcoins(have) } : {}) : null });
        if (!getPlayer(b.id)) return send(res, 503, { error: 'full' });
        googleMap[g.sub] = b.id; saves[b.id] = cleanSave(b.save); persist();
        send(res, 200, { ok: true, existing: false, pid: b.id, email: g.email, name: g.name });
      });
    }, 8000);
  }
  if (req.method === 'POST' && url.pathname === '/api/google/save') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      if (!Object.keys(googleMap).some((k) => googleMap[k] === b.id)) return send(res, 403, { error: 'not linked' });
      saves[b.id] = cleanSave(b.save); persist(); send(res, 200, { ok: true });
    }, 8000);
  }
  if (req.method === 'GET' && url.pathname === '/api/country') {
    const pl = players[url.searchParams.get('id') || ''];
    return send(res, 200, { country: (pl && pl.country) || '', until: pl && pl.countryAt ? pl.countryAt + COUNTRY_COOLDOWN : 0 });
  }
  if (req.method === 'POST' && url.pathname === '/api/country') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const cc = String(b.country || '').toLowerCase();
      if (!COUNTRIES.has(cc)) return send(res, 400, { error: 'bad country' });
      const pl = getPlayer(b.id);
      if (!pl) return send(res, 503, { error: 'full' });
      const now = Date.now();
      if (pl.country && pl.countryAt && now < pl.countryAt + COUNTRY_COOLDOWN) {
        return send(res, 429, { error: 'cooldown', until: pl.countryAt + COUNTRY_COOLDOWN });
      }
      const at = Number(b.at);
      const restore = !pl.country && at > now - COUNTRY_COOLDOWN && at <= now;
      pl.country = cc; pl.countryAt = restore ? at : now; persist();
      send(res, 200, { ok: true, country: cc, until: pl.countryAt + COUNTRY_COOLDOWN });
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/name-free') {
    const nm = cleanName(url.searchParams.get('name'));
    const id = url.searchParams.get('id') || '';
    const pq = players[id];
    const wait = pq && pq.nameAt ? Math.max(0, pq.nameAt + NAME_COOLDOWN - Date.now()) : 0;
    return send(res, 200, { free: !!nm && !nameTaken(nm, id), wait });
  }
  if (req.method === 'POST' && url.pathname === '/api/name') {
    return readBody(req, (b) => {
      if (!b || !validId(b.id)) return send(res, 400, { error: 'bad id' });
      const nm = cleanName(b.name);
      if (!nm) return send(res, 400, { error: 'bad name' });
      if (badName(nm)) return send(res, 400, { error: 'name not allowed' });
      const pl = getPlayer(b.id);
      if (!pl) return send(res, 503, { error: 'full' });
      if (pl.nameAt && Date.now() < pl.nameAt + NAME_COOLDOWN && pl.name !== nm) return send(res, 429, { error: 'cooldown', until: pl.nameAt + NAME_COOLDOWN });
      if (nameTaken(nm, b.id)) return send(res, 409, { error: 'taken' });
      pl.name = nm; pl.nameAt = Date.now(); persist();
      send(res, 200, { ok: true });
    });
  }
  send(res, 404, 'Not found', 'text/plain');
});

let listenHost = '::';
server.on('error', (e) => {
  if (listenHost === '::' && (e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL')) { listenHost = '0.0.0.0'; server.listen(PORT, listenHost); return; }
  if (e.code === 'EADDRINUSE') { console.log('\nPort ' + PORT + ' is already in use. Another copy of the server is probably still running.\nClose ALL old server windows (or end node.exe in Task Manager), then run start.bat again.\n'); return; }
  console.log('Server error: ' + e.message);
});
server.listen(PORT, listenHost, () => {
  console.log('Flappy server is running.\n');
  console.log('  On this computer:  http://localhost:' + PORT);
  Object.values(os.networkInterfaces()).flat().forEach((i) => {
    if (i && i.family === 'IPv4' && !i.internal) console.log('  On your Wi-Fi:     http://' + i.address + ':' + PORT);
  });
  console.log('\nScores are saved in scores.json next to this file.');
  console.log('Keep this window open while people play. Press Ctrl+C to stop.\n');
});

process.on('uncaughtException', (e) => { console.log('Recovered from an error: ' + (e && e.stack || e)); });
process.on('unhandledRejection', (e) => { console.log('Recovered from an error: ' + e); });

function bye() {
  try { fs.writeFileSync(DB, JSON.stringify({ players, google: googleMap, saves, listings })); } catch (e) {}
  process.exit(0);
}
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
