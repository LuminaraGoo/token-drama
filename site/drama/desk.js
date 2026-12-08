// The laptop desktop: little apps that open over the screen. Just for fun, no data in here.
import * as music from './music.js?v=11';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const APPS = {
  bags: {
    title: 'my_bags.xls', side: 'left',
    body: () => `
      ${[
        ['SOL', 'for gas and for vibes'],
        ['3 cat jpegs', 'floor: emotional'],
        ['1 coin bought at the top', 'see: this episode'],
        ['pink sour candy', 'the only bag that went up'],
        ['0 regrets', '(lie)'],
      ].map(([a, b]) => `<div class="bag"><b>${a}</b><span>${b}</span></div>`).join('')}
      <p class="hint">total value: priceless. total pnl: don't ask.</p>`,
  },
  alpha: {
    title: 'alpha.txt', side: 'left',
    body: () => `<ol class="mono">
      <li>if the dev funded the whale, that's not a coincidence, that's a plot.</li>
      <li>check who sold the top before you buy the top.</li>
      <li>top 10 hold 60%? that's not a community, that's a group chat.</li>
      <li>a wallet made today with 400 SOL is not "a new friend".</li>
      <li>bots trade 1000 times a day. you don't have to.</li>
      <li>the chart is the trailer. the wallets are the movie.</li>
    </ol>
    <p class="hint">not financial advice. it's drama advice ♡</p>`,
  },
  dms: {
    title: 'dms (5)', side: 'left',
    body: () => [
      ['anon', 'ser can u roll my coin\'s episode 🥺'],
      ['dev_wallet_7xk…', 'pls delete the plot twist'],
      ['whale', 'how did you know'],
      ['me', 'it\'s onchain babe, everyone knows'],
      ['bot_4411', 'gm gm gm gm gm gm gm gm'],
      ['mom', 'are you still doing the internet coins'],
    ].map(([who, msg]) => `<div class="dm ${who === 'me' ? 'me' : ''}"><small>${who === 'me' ? 'luminara' : esc(who)}</small>${esc(msg)}</div>`).join(''),
    open: () => document.querySelector('[data-app="dms"] .badge')?.classList.add('read'),
  },
  vibes: {
    title: 'vibes.mp3', side: 'right', cls: 'ipod-app',
    body: () => `
      <div class="ipod">
        <div class="lcd" id="lcd" aria-live="polite"></div>
        <div class="wheel" id="wheel">
          <button type="button" class="w-menu" data-w="menu">MENU</button>
          <button type="button" class="w-prev" data-w="prev" aria-label="previous track">«</button>
          <button type="button" class="w-next" data-w="next" aria-label="next track">»</button>
          <button type="button" class="w-play" data-w="play" aria-label="play or pause">▶❚❚</button>
          <button type="button" class="w-center" data-w="ok" aria-label="select"></button>
        </div>
      </div>`,
    mount: (el) => mountIpod(el),
  },
  wishlist: {
    title: 'wishlist.txt', side: 'right',
    body: () => `<ul>
      <li>a dev who doesn't sell in 4 minutes</li>
      <li>a chart that only goes up (pls)</li>
      <li>this pink laptop, but real</li>
      <li>one episode with no plot twist</li>
      <li>my followers to paste their coins here ♡</li>
    </ul>`,
  },
  trash: {
    title: 'trash', side: 'right',
    body: () => `<ul class="mono">
      <li>rugged_coins/ (37 items)</li>
      <li>"wagmi".txt</li>
      <li>dev_promises.pdf</li>
      <li>the stop loss i never set</li>
      <li>screenshot_of_my_ath.png</li>
    </ul>
    <button type="button" class="xbtn" id="empty-trash">empty trash</button>
    <p class="hint" id="trash-msg"></p>`,
    mount: (el) => {
      el.querySelector('#empty-trash').onclick = () => { el.querySelector('#trash-msg').textContent = "can't. it's onchain forever ♡"; };
    },
  },
};

// ---------- the iPod-style player behind vibes.mp3 ----------
function mountIpod(el) {
  const lcd = el.querySelector('#lcd');
  const MAIN = ['now playing', 'tracks', 'shuffle vibes', 'about'];
  let view = 'main'; let hi = 0; let timer = null;
  const fmt = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
  const items = () => (view === 'main' ? MAIN : view === 'tracks' ? music.TRACKS.map((t) => t.title) : []);

  function draw() {
    const st = music.state();
    const head = { main: 'vibes', tracks: 'tracks', now: 'now playing', about: 'about' }[view];
    const bar = `<div class="lcd-bar"><span>${st.playing ? '▶' : '❚❚'}</span><b>${head}</b><span class="batt"></span></div>`;
    if (view === 'now') {
      const { t, dur } = music.progress();
      lcd.innerHTML = `${bar}<div class="lcd-now"><small>${st.index + 1} of ${music.TRACKS.length}</small>
        <b>${esc(st.track.title)}</b><span>${esc(st.track.artist)}</span><em>${esc(st.track.mood)}</em>
        <div class="prog"><i style="width:${(100 * t / dur).toFixed(1)}%"></i></div>
        <div class="times"><span>${fmt(t)}</span><span>-${fmt(dur - t)}</span></div></div>`;
    } else if (view === 'about') {
      lcd.innerHTML = `${bar}<div class="lcd-about">the track playing here goes into your episode video and your mp4.<br><br>all tracks are CC0: free to post, no credit needed.</div>`;
    } else {
      lcd.innerHTML = bar + '<ul class="lcd-list">' + items().map((x, i) => {
        const now = view === 'tracks' && i === st.index && st.playing ? ' ♫' : '';
        return `<li class="${i === hi ? 'hi' : ''}" data-i="${i}">${esc(x)}${now}<span>›</span></li>`;
      }).join('') + '</ul>';
    }
  }
  function go(v, h = 0) {
    view = v; hi = h; draw();
    clearInterval(timer); if (v === 'now') timer = setInterval(draw, 500);
  }
  async function select(i) {
    await music.unlock();
    if (view === 'main') {
      if (i === 0) go('now');
      else if (i === 1) go('tracks', music.state().index);
      else if (i === 2) { await music.setTrack(Math.floor(Math.random() * music.TRACKS.length), { keepPlaying: false }); await music.play(); go('now'); }
      else go('about');
    } else if (view === 'tracks') {
      await music.setTrack(i, { keepPlaying: false }); await music.play(); go('now');
    }
  }
  el.querySelector('#wheel').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-w]'); if (!b) return;
    await music.unlock();
    const w = b.dataset.w;
    if (w === 'menu') go(view === 'tracks' || view === 'now' || view === 'about' ? 'main' : 'main', view === 'tracks' ? 1 : view === 'now' ? 0 : view === 'about' ? 3 : hi);
    if (w === 'prev') await music.setTrack(music.state().index - 1);
    if (w === 'next') await music.setTrack(music.state().index + 1);
    if (w === 'play') music.state().playing ? music.stop() : await music.play();
    if (w === 'ok') { if (items().length) await select(hi); else go('main'); }
  });
  // scroll on the wheel (or the screen) moves the highlight, like spinning a click wheel
  el.querySelector('.ipod').addEventListener('wheel', (e) => {
    const n = items().length; if (!n) return;
    e.preventDefault(); hi = (hi + (e.deltaY > 0 ? 1 : -1) + n) % n; draw();
  }, { passive: false });
  lcd.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) { hi = Number(li.dataset.i); select(hi); } });
  const off = music.onChange(draw);
  go(music.state().playing ? 'now' : 'main');
  return () => { off(); clearInterval(timer); };
}

let openApp = null;
function close() {
  if (!openApp) return;
  openApp.cleanup?.(); openApp.el.remove();
  document.querySelector(`[data-app="${openApp.id}"]`)?.classList.remove('on');
  openApp = null;
}

function open(id) {
  const was = openApp?.id; close();
  if (was === id) return;
  const app = APPS[id];
  const el = document.createElement('div');
  el.className = `app ${app.side} ${app.cls || ''}`; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', app.title);
  el.innerHTML = `<div class="app-bar"><span>${esc(app.title)}</span><button type="button" aria-label="close">×</button></div><div class="app-body">${app.body()}</div>`;
  el.querySelector('.app-bar button').onclick = close;
  $('apps').appendChild(el);
  document.querySelector(`[data-app="${id}"]`)?.classList.add('on');
  const cleanup = app.mount?.(el);
  app.open?.();
  openApp = { id, el, cleanup };
}

export function setupDesk() {
  document.querySelectorAll('.desk-icons [data-app]').forEach((b) => { b.onclick = () => open(b.dataset.app); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
