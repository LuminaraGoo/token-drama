import { playEpisode, recordEpisode } from './video.js?v=18';
import * as music from './music.js?v=18';
import { setupDesk } from './desk.js?v=18';
import { episodePicture, battlePicture } from './card.js?v=18';

const $ = (id) => document.getElementById(id);
const API = new URL('api/', location.href).href;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#2a1238';
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
function usd(n) {
  if (n == null || Number.isNaN(n)) return '?';
  const a = Math.abs(n);
  const s = a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K' : a >= 1 ? a.toFixed(2) : a === 0 ? '0' : a.toPrecision(2);
  return (n < 0 ? '-$' : '$') + s;
}
const signed = (n) => (n > 0 ? '+' : '') + usd(n);
const ago = (iso) => {
  const d = (Date.now() - Date.parse(iso)) / 864e5;
  return d < 1 ? 'today' : d < 60 ? `${Math.floor(d)}d old` : d < 730 ? `${Math.floor(d / 30)}mo old` : `${(d / 365).toFixed(1)}y old`;
};

function status(msg, err) { $('status').textContent = msg; $('status').className = err ? 'err' : ''; }

const LOADING = ['calling the cast…', 'reading wallets on Solana…', 'asking CoinGecko who sold…', 'checking who funded who…'];

async function roll(mint) {
  mint = mint.trim();
  // "A vs B" in the main box starts a battle
  const pair = mint.split(/\s+(?:vs\.?|x|⚔)\s+|\s*,\s*|\s+/i).filter(Boolean);
  if (pair.length === 2) return battle(pair[0], pair[1]);
  if (!mint) return status('paste a token address first', true);
  $('go').disabled = true;
  music.unlock(); music.preload();
  $('loader').hidden = false;
  let i = 0; status(LOADING[0]);
  const tick = setInterval(() => status(LOADING[++i % LOADING.length]), 1800);
  try {
    const res = await fetch(API + 'episode?token=' + encodeURIComponent(mint));
    const ep = await res.json();
    // not a token: maybe it's a wallet. show its season instead
    if (res.status === 404) { status('not a token… checking it as a wallet'); return await season(mint); }
    if (!res.ok) throw new Error(ep.error || 'something broke');
    render(ep); status('');
    $('season').hidden = true; $('battle').hidden = true;
    history.replaceState(null, '', '?t=' + mint);
  } catch (e) { status(e.message, true); }
  finally { clearInterval(tick); $('go').disabled = false; $('loader').hidden = true; }
}

// ---------- battle: two episodes side by side ----------
const xRun = (ep) => (ep.price?.ath && ep.price.start ? ep.price.ath / ep.price.start : null);
const fall = (ep) => (ep.price?.ath ? (ep.price.now / ep.price.ath - 1) * 100 : null);
const upShare = (ep) => (ep.crowd?.people ? (ep.crowd.inProfit / ep.crowd.people) * 100 : null);
const twistScore = (ep) => {
  const t = ep.beats.find((b) => b.twist);
  return !t ? 0 : t.kind === 'data' ? 1 : 2;
};
// each row: label, value, how to show it, which side has more drama
const ROWS = [
  ['the pump: start to peak', xRun, (v) => `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}x`, 'max'],
  ['the fall: peak to now', fall, (v) => `${v.toFixed(0)}%`, 'min'],
  ['bots in the top traders', (ep) => ep.crowd?.bots ?? null, (v) => String(v), 'max'],
  ["bots' profit", (ep) => ep.crowd?.botPnl ?? null, (v) => signed(v), 'max'],
  ['big wallets in profit', upShare, (v) => `${v.toFixed(0)}%`, 'min'],
  ['top 10 wallets hold', (ep) => ep.token.top10Pct, (v) => `${v.toFixed(0)}%`, 'max'],
  ['dev still holds', (ep) => ep.devHoldingPct, (v) => `${v.toFixed(1)}%`, 'max'],
  ['plot twist', twistScore, (v) => ['none', 'in the numbers', 'on chain'][v], 'max'],
];

async function battle(a, b) {
  if (a === b) return status('pick two different tokens', true);
  $('go').disabled = true; $('loader').hidden = false;
  music.unlock();
  let i = 0; status('two shows at once… this takes a bit longer');
  const tick = setInterval(() => status(['rolling both episodes…', 'counting the bots on both sides…', 'checking both devs…'][++i % 3]), 2200);
  try {
    const get = async (m) => {
      const res = await fetch(API + 'episode?token=' + encodeURIComponent(m));
      const ep = await res.json();
      if (!res.ok) throw new Error(`${short(m)}: ${ep.error || 'something broke'}`);
      return ep;
    };
    const [A, B] = await Promise.all([get(a), get(b)]);
    renderBattle(A, B); status('');
    history.replaceState(null, '', `?vs=${a},${b}`);
  } catch (e) { status(e.message, true); }
  finally { clearInterval(tick); $('go').disabled = false; $('loader').hidden = true; }
}

function renderBattle(A, B) {
  const side = (ep) => `<div class="b-side">${ep.token.image ? `<img src="${esc(ep.token.image)}" alt="">` : '<span class="ph"></span>'}<b>$${esc(ep.token.symbol)}</b><small>${esc(ep.title)}</small></div>`;
  $('b-head').innerHTML = `${side(A)}<span class="b-vs">vs</span>${side(B)}`;
  let a = 0; let b = 0; const bRows = [];
  $('b-rows').innerHTML = ROWS.map(([label, get, show, more]) => {
    const va = get(A); const vb = get(B);
    let win = 0;
    if (va != null && vb != null && va !== vb) win = (more === 'max' ? va > vb : va < vb) ? 1 : 2;
    if (win === 1) a++; if (win === 2) b++;
    bRows.push({ label, a: va == null ? '—' : show(va), b: vb == null ? '—' : show(vb), win });
    const cell = (v, w) => `<span class="b-cell ${w ? 'won' : ''}">${v == null ? '—' : esc(show(v))}${w ? ' ✦' : ''}</span>`;
    return `<div class="b-row">${cell(va, win === 1)}<span class="b-label">${esc(label)}</span>${cell(vb, win === 2)}</div>`;
  }).join('');
  const sa = A.token.symbol; const sb = B.token.symbol;
  const result = a === b ? `a tie: ${a} to ${b}. both shows are a mess.` : `more drama: $${a > b ? sa : sb}, ${Math.max(a, b)} of ${ROWS.length} rounds.`;
  $('b-result').textContent = result + ' ✦ marks the side with more drama in that round.';
  const text = `$${sa} vs $${sb} 🎬⚔\n${result}\n\nwhich show is messier?`;
  const bUrl = location.origin + location.pathname + `?vs=${A.token.address},${B.token.address}`;
  $('b-share').href = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(bUrl);
  const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '') || 'token';
  $('b-pic').onclick = () => showPicture(battlePicture(A, B, bRows, result), `${slug(sa)}-vs-${slug(sb)}.png`, `$${sa} vs $${sb} 🎬⚔\n${bUrl}`);
  $('episode').hidden = true; $('season').hidden = true;
  $('battle').hidden = false;
  $('battle').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('vs-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const other = $('vs-token').value.trim();
  if (lastEp && other) battle(lastEp.token.address, other);
});

// ---------- your season: one wallet across every Solana token it traded ----------
async function season(addr) {
  const res = await fetch(API + 'wallet?address=' + encodeURIComponent(addr));
  const w = await res.json();
  if (!res.ok) throw new Error(w.error || 'something broke');
  renderSeason(w); status('');
  history.replaceState(null, '', '?w=' + addr);
}

function renderSeason(w) {
  const f = w.wallet;
  $('s-kicker').textContent = [`wallet ${short(w.address)}`, f?.firstSeen && f.firstSeenExact && ago(f.firstSeen), f?.txCount && (f.txCountCapped ? `${f.txCount.toLocaleString('en-US')}+ txs` : `${f.txCount.toLocaleString('en-US')} txs`)].filter(Boolean).join(' · ');
  $('s-title').textContent = w.persona;
  $('s-meta').textContent = w.shows
    ? `${w.shows} shows · ${w.wins} wins, ${w.losses} losses · ${w.trades.toLocaleString('en-US')} trades · net ${signed(w.net)} (${signed(w.realized)} cashed out, ${signed(w.unrealized)} on paper)`
    : 'no shows yet';
  $('s-roles').innerHTML = w.roles.map((r) => `<article class="card" data-role="${esc(r.role)}" data-mint="${esc(r.mint)}" tabindex="0" title="roll the ${esc(r.symbol)} episode">
      <span class="role">${esc(r.title)}</span>
      <div class="s-token">${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<b>$${esc(r.symbol)}</b><small>${esc(r.name || '')}</small></div>
      <div class="pnl ${r.stats.pnl >= 0 ? 'up' : 'down'}">${signed(r.stats.pnl)}</div>
      <p class="line">${esc(r.line)}</p>
      <button type="button" class="chart-btn">watch the $${esc(r.symbol)} episode →</button>
    </article>`).join('');
  $('s-none').hidden = w.shows > 0;
  const brief = w.roles.slice(0, 3).map((r) => `${r.title} in $${r.symbol}`).join(', ');
  const text = `my solana season: ${w.persona} 🎬\n${brief || 'no shows yet'}\n\nwhat's your role?`;
  $('s-share').href = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(location.origin + location.pathname + '?w=' + w.address);
  $('episode').hidden = true; $('battle').hidden = true;
  $('season').hidden = false;
  $('season').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('s-roles').addEventListener('click', (e) => {
  const c = e.target.closest('[data-mint]'); if (!c || e.target.closest('a')) return;
  $('token').value = c.dataset.mint; roll(c.dataset.mint);
});
$('s-roles').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.closest('[data-mint]')?.click(); });

let lastEp = null;
function render(ep) {
  lastEp = ep;
  const t = ep.token;
  $('ep-file').textContent = `${(t.symbol || 'token').toLowerCase().replace(/[^a-z0-9]/g, '')}_episode.mp4`;
  $('ep-img').src = t.image || ''; $('ep-img').style.visibility = t.image ? 'visible' : 'hidden';
  $('ep-kicker').textContent = `${t.name} · ${t.createdAt ? 'first pool ' + ago(t.createdAt) : ''}`;
  $('ep-title').textContent = ep.title;
  $('ep-meta').textContent = [
    t.priceUsd != null && `price ${usd(t.priceUsd)}`,
    t.fdvUsd && `fdv ${usd(t.fdvUsd)}`,
    t.holderCount != null && `${t.holderCount.toLocaleString('en-US')} holders`,
    t.top10Pct != null && `top 10 hold ${t.top10Pct.toFixed(0)}%`,
  ].filter(Boolean).join(' · ');

  if (ep.locked.length) {
    $('locked').hidden = false;
    $('locked').textContent = `coming soon on this page: ${ep.locked.join(', ')} (CoinGecko Analyst data). what you see now is public data only.`;
  } else $('locked').hidden = true;

  $('beats').innerHTML = ep.beats.map((b) => `<li class="${b.twist ? 'twist' : ''}">${esc(b.text)}${b.tx ? ` <a href="https://solscan.io/tx/${esc(b.tx)}" target="_blank" rel="noopener">see the tx ↗</a>` : ''}${b.wallet ? ` <a href="https://solscan.io/account/${esc(b.wallet)}" target="_blank" rel="noopener">see that wallet ↗</a>` : ''}${b.kind === 'data' ? ' <span class="src">from the numbers</span>' : ''}</li>`).join('');

  $('cast').innerHTML = ep.cast.map((c) => {
    const s = c.stats || {};
    const w = c.wallet;
    const facts = [];
    if (w?.firstSeen && w.firstSeenExact) facts.push(`wallet ${ago(w.firstSeen).replace(' old', '')} old`);
    if (w?.txCount) facts.push(w.txCountCapped ? `very busy: ${w.txCount.toLocaleString('en-US')}+ txs` : `${w.txCount.toLocaleString('en-US')} txs ever`);
    if (c.role === 'dev' && w?.txCountCapped) facts.push('busy deployer, maybe a launch service');
    if (w?.funder) facts.push(`funded by ${short(w.funder)}`);
    if (c.label) facts.push(c.label);
    const pnl = s.pnl != null && (s.buyUsd || s.sellUsd) ? `<div class="pnl ${s.pnl >= 0 ? 'up' : 'down'}">${signed(s.pnl)}</div>` : '';
    const onChart = hasLevels(c);
    const gt = ep.token.pool?.address ? `https://www.geckoterminal.com/solana/pools/${ep.token.pool.address}` : `https://www.geckoterminal.com/solana/tokens/${ep.token.address}`;
    return `<article class="card" data-role="${esc(c.role)}" data-addr="${esc(c.address)}" data-href="https://solscan.io/account/${esc(c.address)}" tabindex="0" title="${onChart ? 'show where this wallet bought and sold on the chart' : 'open this wallet on solscan'}">
      <span class="role">${esc(c.title)}</span>
      <div class="addr"><span>${esc(short(c.address))}</span><span class="links"><a href="https://solscan.io/account/${esc(c.address)}" target="_blank" rel="noopener" title="this wallet on solscan">solscan ↗</a><a class="cg" href="${esc(gt)}" target="_blank" rel="noopener" title="the chart and every trade on CoinGecko's GeckoTerminal. tap the filter next to a wallet to see only its trades">CoinGecko ↗</a></span></div>
      ${pnl}
      <p class="line">${esc(c.line)}</p>
      <div class="facts">${facts.map((f) => `<span class="fact">${esc(f)}</span>`).join('')}${c.linked ? '<span class="fact link">linked to the cast</span>' : ''}</div>
      ${onChart ? '<button type="button" class="chart-btn">see it on the chart ↑</button>' : ''}
    </article>`;
  }).join('') + verdictCard(ep);
  const noCast = ep.cast.length < 2;
  $('no-cast').hidden = !noCast;
  if (noCast) $('no-cast').textContent = ep.locked.includes('top traders')
    ? 'the full cast (winners, bagholders, bots, whales) arrives with CoinGecko Analyst data.'
    : 'CoinGecko has no trader data for this token yet. top traders cover tokens created after Sept 2023, and not stablecoins or wSOL.';

  $('episode').hidden = false;
  if ($('pic-open')) $('pic-open').onclick = () => openPicture(ep);
  focus = null; $('focus').hidden = true;
  drawChart(ep);
  setupVideo(ep);
  const watch = new URLSearchParams(location.search).get('watch');
  (watch ? document.querySelector('.laptop') : $('episode')).scrollIntoView({ behavior: 'smooth', block: watch ? 'center' : 'start' });
}

// ---------- the verdict: the episode in a few lines, from the same data ----------
function verdict(ep) {
  const sym = String(ep.token.symbol || 'token').replace(/^\$/, '');
  const cr = ep.crowd;
  const lines = []; const brief = [];
  let big = null;
  if (cr?.people) {
    big = { n: `${cr.inProfit}/${cr.people}`, label: 'of the biggest wallets are up' };
    lines.push(`CoinGecko's top traders (the biggest wallets by profit, buys and holdings): ${cr.inProfit} of ${cr.people} are up${cr.profit ? `, ${signed(cr.profit)} together` : ''}. ${cr.inLoss ? `${cr.inLoss} down, ${usd(cr.loss)}.` : 'none of them is down.'}`);
    brief.push(`${cr.inProfit}/${cr.people} of the biggest wallets are up`);
  } else {
    const best = ep.cast.filter((c) => c.stats?.pnl != null).sort((a, b) => b.stats.pnl - a.stats.pnl)[0];
    if (best) { big = { n: signed(best.stats.pnl), label: `best result: ${best.title}` }; brief.push(`best result ${signed(best.stats.pnl)}`); }
  }
  if (ep.devHoldingPct != null) {
    const out = ep.devHoldingPct < 0.05;
    lines.push(out ? 'the dev is out: holds none of the supply.' : `the dev still holds ${ep.devHoldingPct.toFixed(1)}% of the supply.`);
    brief.push(out ? 'dev is out' : `dev holds ${ep.devHoldingPct.toFixed(1)}%`);
  }
  if (cr?.bots) {
    lines.push(`${cr.bots} bot${cr.bots > 1 ? 's' : ''} in the top traders, ${signed(cr.botPnl)} between them.`);
    brief.push(`${cr.bots} bot${cr.bots > 1 ? 's' : ''}`);
  }
  const chain = ep.beats.filter((b) => b.twist && b.kind !== 'data');
  const data = ep.beats.find((b) => b.twist && b.kind === 'data');
  const bundle = chain.find((b) => b.wallet);
  if (chain.length) {
    lines.push(bundle ? 'plot twist: wallets in the top share one funder, read from Solana.' : `plot twist: ${chain.length > 1 ? `${chain.length} links` : 'a link'} between top wallets, read from Solana.`);
    brief.push(bundle ? 'one funder behind the top wallets 👀' : 'plot twist found 👀');
  } else if (data) {
    lines.push(data.text.replace(/^plot twist:\s*/, 'plot twist (from the numbers): ') + ' no wallet links found on Solana this time.');
    brief.push('twist in the numbers 👀');
  } else {
    lines.push('no plot twist: no links found between the top wallets we checked.');
    brief.push('no twist, clean episode');
  }
  return { sym, big, lines, brief };
}

function verdictCard(ep) {
  if (!ep.cast.length) return '';
  const v = verdict(ep);
  const text = `the $${v.sym} verdict 🎬\n${v.brief.join(' · ')}\n\nwho really made money on your coin?`;
  const href = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(shareUrl(ep));
  return `<article class="card verdict">
    <span class="role">the verdict</span>
    ${v.big ? `<div class="big"><b>${esc(v.big.n)}</b><span>${esc(v.big.label)}</span></div>` : ''}
    <ul>${v.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <div class="v-actions"><a class="btn" href="${esc(href)}" target="_blank" rel="noopener">share the verdict on X</a>
    <button type="button" class="ghost" id="pic-open">get the picture ✦</button></div>
  </article>`;
}

// ---------- the episode as one picture: copy it, save it, or share it from a phone ----------
let picUrl = null;
function openPicture(ep) {
  const v = verdict(ep);
  const name = `${v.sym.toLowerCase().replace(/[^a-z0-9]/g, '') || 'token'}-drama.png`;
  return showPicture(episodePicture(ep, v), name, `the $${v.sym} verdict 🎬\n${shareUrl(ep)}`);
}
async function showPicture(blobP, name, shareText) {
  $('pic-name').textContent = name;
  $('pic-status').textContent = 'drawing the picture…';
  $('pic-img').removeAttribute('src');
  $('pic').showModal();
  const blob = await blobP;
  if (picUrl) URL.revokeObjectURL(picUrl);
  picUrl = URL.createObjectURL(blob);
  $('pic-img').src = picUrl;
  $('pic-save').href = picUrl; $('pic-save').download = name;
  $('pic-status').textContent = 'copy it, then paste into your X post ♡';
  const file = new File([blob], name, { type: 'image/png' });
  const canShare = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] });
  $('pic-share').hidden = !canShare;
  $('pic-share').onclick = async () => {
    try { await navigator.share({ files: [file], text: shareText }); $('pic-status').textContent = 'sent ♡'; }
    catch (e) { if (e.name !== 'AbortError') $('pic-status').textContent = 'could not open sharing here: ' + e.message; }
  };
  $('pic-copy').hidden = !(navigator.clipboard?.write && window.ClipboardItem);
  $('pic-copy').onclick = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      $('pic-status').textContent = 'copied ♡ now paste it into your X post (ctrl+v / cmd+v)';
    } catch (e) { $('pic-status').textContent = 'copy is blocked in this browser. use "save png" or right-click the picture'; }
  };
}
$('pic-close').onclick = () => $('pic').close();
$('pic').addEventListener('click', (e) => { if (e.target === $('pic')) $('pic').close(); });

// ---------- the episode video: plays in the pink laptop, shares as a link, saves as a file ----------
function shareUrl(ep) {
  return `${location.origin}${location.pathname}?t=${ep.token.address}&watch=1`;
}

function setupVideo(ep) {
  const cv = $('vid');
  const sym = String(ep.token.symbol || '').replace(/^\$/, '');
  const play = () => {
    $('vid-status').textContent = '';
    playEpisode(ep, cv, () => { $('vid-status').textContent = 'the end ♡ watch again, share it or save it'; })
      .then(() => { $('sound').hidden = !music.state().locked; });
  };
  play();
  $('sound').onclick = async () => { await music.unlock(); $('sound').hidden = true; play(); };
  const text = `${ep.title} 🎬\nwho really made money on $${sym}? the cast, the plot, the twist`;
  $('share').href = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(shareUrl(ep));
  $('replay').onclick = async () => { await music.unlock(); play(); };
  const name = `${sym.toLowerCase().replace(/[^a-z0-9]/g, '') || 'token'}-drama`;
  // phones: hand the file to the system share sheet (X, Telegram...) instead of downloading it
  const phone = matchMedia('(pointer: coarse)').matches && !!navigator.canShare
    && navigator.canShare({ files: [new File([''], 'x.mp4', { type: 'video/mp4' })] });
  $('save').textContent = phone ? 'share video' : 'save mp4';
  let ready = null; // a recorded file waiting for a tap: phones only open sharing on a fresh tap
  $('save').onclick = async () => {
    if (ready) {
      try { await navigator.share({ files: [ready], text }); $('vid-status').textContent = 'sent ♡'; }
      catch (e) { if (e.name !== 'AbortError') $('vid-status').textContent = 'could not open sharing here: ' + e.message; }
      return;
    }
    const btns = [$('save'), $('replay')];
    btns.forEach((b) => { b.disabled = true; });
    $('sound').hidden = true;
    try {
      const { blob, ext } = await recordEpisode(ep, cv, (p) => { $('vid-status').textContent = `recording in real time… ${Math.round(p * 100)}%`; });
      if (phone) {
        ready = new File([blob], `${name}.${ext}`, { type: blob.type });
        $('save').textContent = 'send to X ↗';
        $('vid-status').textContent = 'ready ♡ tap "send to X ↗" and pick X';
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${name}.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      $('vid-status').textContent = ext === 'mp4' ? 'saved ♡ attach the mp4 to your post' : 'saved as .webm (this browser has no mp4). Chrome saves mp4';
    } catch (e) { $('vid-status').textContent = e.message; }
    finally { btns.forEach((b) => { b.disabled = false; }); }
  };
}

// ---------- one cast member on the chart: their average buy and sell price, from CoinGecko top traders ----------
let focus = null;
const hasLevels = (c) => !!(c.stats?.avgBuy || c.stats?.avgSell);
function showOnChart(c) {
  focus = focus?.address === c.address ? null : c;
  document.querySelectorAll('.card').forEach((el) => el.classList.toggle('focus', el.dataset.addr === focus?.address));
  drawChart(lastEp);
  const box = $('focus');
  if (!focus) { box.hidden = true; return; }
  const s = focus.stats;
  box.hidden = false;
  box.innerHTML = `<span class="who">${esc(focus.title)} · ${esc(short(focus.address))}</span>
    ${s.avgBuy ? `<span class="lg buy">bought at ${usd(s.avgBuy)} on average</span>` : '<span class="lg">no DEX buy on record</span>'}
    ${s.avgSell ? `<span class="lg sell">sold at ${usd(s.avgSell)} on average</span>` : '<span class="lg">never sold</span>'}
    <button type="button" class="x" aria-label="hide">×</button>`;
  box.querySelector('.x').onclick = () => showOnChart(focus);
  $('chart').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function drawChart(ep) {
  const cv = $('chart');
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth; const H = 260;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  const cs = ep.price?.candles;
  if (!cs?.length) { g.font = '16px Space Grotesk'; g.fillStyle = cssVar('--muted'); g.fillText('no price history for this token', 12, H / 2); return; }
  const pad = { l: 8, r: 8, t: 18, b: 24 };
  const t0 = cs[0][0]; const t1 = cs[cs.length - 1][0];
  const x = (t) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const lo = Math.min(...cs.map((c) => c[3])); const hi = Math.max(...cs.map((c) => c[2]));
  const logScale = hi / Math.max(lo, 1e-18) > 20;
  const f = logScale ? Math.log : (v) => v;
  const y = (v) => pad.t + (1 - (f(v) - f(lo)) / Math.max(1e-12, f(hi) - f(lo))) * (H - pad.t - pad.b);

  const h = ep.holders?.series?.filter(([t]) => t >= t0 - 86400);
  if (h?.length > 1) {
    const hmin = Math.min(...h.map((p) => p[1])); const hmax = Math.max(...h.map((p) => p[1]));
    const hy = (v) => pad.t + (1 - (v - hmin) / Math.max(1, hmax - hmin)) * (H - pad.t - pad.b);
    g.strokeStyle = '#b79cff'; g.lineWidth = 2.5; g.setLineDash([6, 5]); g.beginPath();
    h.forEach(([t, v], i) => (i ? g.lineTo(x(Math.max(t, t0)), hy(v)) : g.moveTo(x(Math.max(t, t0)), hy(v)))); g.stroke(); g.setLineDash([]);
  }

  const grad = g.createLinearGradient(0, pad.t, 0, H - pad.b);
  grad.addColorStop(0, 'rgba(255,95,176,.35)'); grad.addColorStop(1, 'rgba(255,95,176,0)');
  g.beginPath(); cs.forEach((c, i) => (i ? g.lineTo(x(c[0]), y(c[4])) : g.moveTo(x(c[0]), y(c[4]))));
  g.lineTo(x(t1), H - pad.b); g.lineTo(x(t0), H - pad.b); g.closePath(); g.fillStyle = grad; g.fill();
  g.beginPath(); cs.forEach((c, i) => (i ? g.lineTo(x(c[0]), y(c[4])) : g.moveTo(x(c[0]), y(c[4]))));
  g.strokeStyle = '#ff5fb0'; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke();

  const p = ep.price;
  g.fillStyle = cssVar('--ink'); g.font = '700 13px Space Grotesk';
  const px = x(p.athAt); const py = y(p.ath);
  g.beginPath(); g.arc(px, py, 6, 0, Math.PI * 2); g.fill();
  const label = 'peak ' + usd(p.ath);
  g.fillText(label, Math.min(Math.max(px - g.measureText(label).width / 2, 4), W - g.measureText(label).width - 4), Math.max(py - 9, 12));

  if (focus && focus.stats) {
    const lines = [[focus.stats.avgBuy, '#12a36b', 'bought ~'], [focus.stats.avgSell, '#e3365b', 'sold ~']].filter(([v]) => v);
    for (const [v, col, word] of lines) {
      const inside = v >= lo && v <= hi;
      const ly = Math.min(Math.max(y(Math.min(Math.max(v, lo), hi)), pad.t + 2), H - pad.b - 2);
      g.strokeStyle = col; g.lineWidth = 2.5; g.setLineDash([8, 6]);
      g.beginPath(); g.moveTo(pad.l, ly); g.lineTo(W - pad.r, ly); g.stroke(); g.setLineDash([]);
      const lab = `${word}${usd(v)}${inside ? '' : v < lo ? ' (below the chart)' : ' (above the chart)'}`;
      g.font = '700 13px Space Grotesk';
      const lw = g.measureText(lab).width + 14;
      const lx = word.startsWith('sold') ? W - pad.r - lw - 4 : pad.l + 4;
      const ty = ly > H / 2 ? ly - 24 : ly + 6;
      g.fillStyle = col; g.beginPath(); g.roundRect(lx, ty, lw, 20, 10); g.fill();
      g.fillStyle = '#fff'; g.fillText(lab, lx + 7, ty + 14);
    }
  }

  g.fillStyle = cssVar('--muted'); g.font = '12px Space Grotesk';
  const long = t1 - t0 > 300 * 86400; // over ~10 months: show the year too
  const d = (s) => new Date(s * 1000).toLocaleDateString('en-GB', long ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  g.fillText(d(t0), pad.l, H - 6);
  const end = d(t1); g.fillText(end, W - pad.r - g.measureText(end).width, H - 6);
}

async function loadHot() {
  try {
    const res = await fetch(API + 'hot');
    const list = await res.json();
    if (!res.ok || !Array.isArray(list)) return;
    $('hot').innerHTML = list.map((t) => `<button class="chip" data-mint="${esc(t.address)}" type="button">
      ${t.image ? `<img src="${esc(t.image)}" alt="" loading="lazy">` : '<span class="ph"></span>'}${esc(t.symbol)}
      <small class="${t.change24h >= 0 ? 'up' : 'down'}">${t.change24h >= 0 ? '+' : ''}${t.change24h.toFixed(0)}%</small></button>`).join('');
  } catch { /* the hot list is optional */ }
}

// drama of the day: the juiciest episode anyone (or the site itself) rolled today
async function loadDaily() {
  try {
    const res = await fetch(API + 'daily');
    const d = await res.json();
    if (!res.ok || !d.top) return;
    const t = d.top;
    const when = d.day === new Date().toISOString().slice(0, 10) ? 'today' : 'yesterday';
    $('daily').innerHTML = `<div class="daily-card" data-mint="${esc(t.mint)}" role="button" tabindex="0">
      <span class="daily-tag">✦ drama of the day · ${when}</span>
      <div class="daily-main">
        ${t.img ? `<img src="${esc(t.img)}" alt="" loading="lazy">` : '<span class="ph"></span>'}
        <div><b>${esc(t.title)}</b>${t.twist ? `<p>“${esc(t.twist)}”${t.kind === 'data' ? ' <span class="src">from the numbers</span>' : ''}</p>` : ''}</div>
      </div>
      <span class="daily-go">watch the episode →</span>
    </div>${d.more?.length ? `<p class="daily-more">also ${when}: ${d.more.map((m) => `<button class="chip" data-mint="${esc(m.mint)}" type="button">${esc(m.sym)}</button>`).join(' ')}</p>` : ''}`;
    $('daily').hidden = false;
  } catch { /* optional */ }
}
$('daily').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mint]'); if (!b) return;
  $('token').value = b.dataset.mint; roll(b.dataset.mint);
});
$('daily').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.closest('[data-mint]')?.click(); });

$('hot').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mint]'); if (!b) return;
  $('token').value = b.dataset.mint; roll(b.dataset.mint);
});
// a cast card opens its wallet on solscan, unless you clicked a link inside it or were selecting text
const openCard = (card) => {
  if (!card) return;
  const c = lastEp?.cast.find((x) => x.address === card.dataset.addr);
  if (c && hasLevels(c)) showOnChart(c); else window.open(card.dataset.href, '_blank', 'noopener');
};
$('cast').addEventListener('click', (e) => {
  if (e.target.closest('a') || String(getSelection())) return;
  openCard(e.target.closest('.card[data-href]'));
});
$('cast').addEventListener('keydown', (e) => { if (e.key === 'Enter') openCard(e.target.closest('.card[data-href]')); });
$('form').addEventListener('submit', (e) => { e.preventDefault(); roll($('token').value); });
window.addEventListener('resize', () => { if (!$('episode').hidden && lastEp) drawChart(lastEp); });

// dark / light switch, remembered on this device
const themeIcon = () => { $('theme').textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾'; };
themeIcon();
$('theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('td-theme', next); } catch { /* private mode */ }
  themeIcon();
  if (lastEp && !$('episode').hidden) drawChart(lastEp);
});

setupDesk();
loadHot();
loadDaily();
const fromUrl = new URLSearchParams(location.search).get('t');
const walletUrl = new URLSearchParams(location.search).get('w');
const vsUrl = (new URLSearchParams(location.search).get('vs') || '').split(',').filter(Boolean);
if (fromUrl) { $('token').value = fromUrl; roll(fromUrl); }
else if (vsUrl.length === 2) { $('token').value = vsUrl.join(' vs '); battle(vsUrl[0], vsUrl[1]); }
else if (walletUrl) {
  $('token').value = walletUrl;
  status('reading the season…'); $('loader').hidden = false;
  season(walletUrl).catch((e) => status(e.message, true)).finally(() => { $('loader').hidden = true; });
}
