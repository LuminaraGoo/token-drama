// The laptop desktop: little apps that open over the screen. Just for fun, no data in here.
import * as music from './music.js?v=3';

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
    title: 'vibes.mp3', side: 'right',
    body: () => `
      <div class="np" id="np"><span class="disc"></span><div><b id="np-title"></b><small id="np-artist"></small></div>
        <span class="eq"><i></i><i></i><i></i><i></i></span></div>
      <div class="ctrls"><button type="button" data-m="prev" aria-label="previous">«</button>
        <button type="button" data-m="toggle" class="main" id="np-toggle" aria-label="play">▶</button>
        <button type="button" data-m="next" aria-label="next">»</button></div>
      <ul class="tracks">${music.TRACKS.map((t, i) => `<li><button type="button" data-track="${i}">♫ ${esc(t.title)} <small>· ${esc(t.mood)}</small></button></li>`).join('')}</ul>
      <p class="hint">the track that's on here goes into your video and your mp4. all tracks are CC0, free to post.</p>`,
    mount: (el) => {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        await music.unlock();
        if (b.dataset.track != null) { await music.setTrack(Number(b.dataset.track), { keepPlaying: false }); await music.play(); }
        if (b.dataset.m === 'next') await music.setTrack(music.state().index + 1);
        if (b.dataset.m === 'prev') await music.setTrack(music.state().index - 1);
        if (b.dataset.m === 'toggle') music.state().playing ? music.stop() : music.play();
      });
      return music.onChange((st) => {
        el.querySelector('#np-title').textContent = st.track.title;
        el.querySelector('#np-artist').textContent = st.track.artist;
        el.querySelector('#np').classList.toggle('playing', st.playing);
        el.querySelector('#np-toggle').textContent = st.playing ? '❚❚' : '▶';
        el.querySelectorAll('[data-track]').forEach((x) => x.classList.toggle('on', Number(x.dataset.track) === st.index));
      });
    },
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
  el.className = `app ${app.side}`; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', app.title);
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
