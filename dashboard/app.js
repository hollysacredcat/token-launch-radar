// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail view with the model's
// own inputs and the protocol's farm plan, the comparables the multiples come from, and the
// tokenized protocols kept off the board. No network: every byte it shows is in data.js.
//
// The model in one function: the page recomputes a row from the snapshot figures and checks the
// number board.json carries, so the page's code and the board's data are visibly the same
// arithmetic. implied = TVL x multiple x growth x age, with the multiple, the growth factor
// and the age factor the row itself carries.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var lede = document.getElementById('lede');
  if (!DATA || !DATA.rows) {
    if (lede) lede.textContent = 'No board data found. Run main.ts first: it writes data.js beside dashboard/.';
    return;
  }

  var rows = DATA.rows;
  var state = { q: '', category: 'all', chain: 'all', watch: false, sort: 'rank', dir: 1, selected: null };

  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.multiple * row.growth_multiplier * row.age_multiplier));
  }

  // Every row recomputes exactly: the model rounds each factor before it multiplies, and the
  // board carries those same rounded factors.
  var mismatches = 0;
  rows.forEach(function (r) { if (impliedOf(r) !== r.implied_value_usd) mismatches++; });

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtUsdFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') + 'x';
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function tdNum(text, cls) { return el('td', { class: 'num ' + (cls || ''), text: text }); }

  // ------------------------------------------------------------ state from the address
  function readHash() {
    var h = window.location.hash.slice(1);
    if (!h) return;
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var k = decodeURIComponent(kv[0] || '');
      var v = decodeURIComponent(kv[1] || '');
      if (k === 'q') state.q = v;
      else if (k === 'cat') state.category = v;
      else if (k === 'chain') state.chain = v;
      else if (k === 'watch') state.watch = v === '1';
      else if (k === 'sel') state.selected = v || null;
    });
  }
  function writeHash() {
    var parts = [];
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.category !== 'all') parts.push('cat=' + encodeURIComponent(state.category));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.watch) parts.push('watch=1');
    if (state.selected) parts.push('sel=' + encodeURIComponent(state.selected));
    var hash = parts.length ? '#' + parts.join('&') : '';
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash || window.location.pathname + window.location.search);
  }

  // ------------------------------------------------------------ filtering and sorting
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.watch && !r.on_watchlist) return false;
      if (state.category !== 'all' && (r.category || '(no category)') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (q && r.slug.toLowerCase().indexOf(q) === -1 && r.name.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sort;
    var dir = state.dir;
    out.sort(function (a, b) {
      var av = a[key];
      var bv = b[key];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'string') return dir * av.localeCompare(bv);
      return dir * (av - bv);
    });
    return out;
  }

  function renderBoard() {
    var body = document.getElementById('rows');
    body.textContent = '';
    var list = filtered();
    list.forEach(function (r) {
      var tr = el('tr', { onclick: function () { select(r.slug); } });
      if (state.selected === r.slug) tr.className = 'selected';
      tr.appendChild(el('td', { class: 'rank', text: String(r.rank) }));
      var nameCell = el('td', { class: 'name' }, r.name, el('span', { class: 'slug', text: r.slug }));
      if (r.on_watchlist) nameCell.appendChild(el('span', { class: 'badge', text: 'WATCHLIST' }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { text: r.category || '—' }));
      tr.appendChild(el('td', { text: r.chains.length ? r.chains.join(', ') : '—' }));
      tr.appendChild(tdNum(fmtUsd(r.tvl_usd)));
      var chg = el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) });
      tr.appendChild(chg);
      tr.appendChild(tdNum(fmtAge(r.age_days)));
      tr.appendChild(tdNum(fmtMult(r.multiple)));
      tr.appendChild(tdNum(fmtUsd(r.implied_value_usd)));
      body.appendChild(tr);
    });
    var count = document.getElementById('count');
    count.textContent = 'Showing ' + list.length + ' of ' + rows.length + ' rows' +
      (mismatches === 0 ? ' · all rows recompute exactly' : ' · ' + mismatches + ' rows differ from recomputation');
    document.querySelectorAll('#board th[data-sort]').forEach(function (th) {
      th.classList.toggle('sorted', th.getAttribute('data-sort') === state.sort);
    });
  }

  // ------------------------------------------------------------ detail view
  function select(slug) {
    state.selected = state.selected === slug ? null : slug;
    writeHash();
    renderBoard();
    renderDetail();
  }

  function renderDetail() {
    var box = document.getElementById('detail');
    box.textContent = '';
    var r = null;
    if (state.selected) {
      for (var i = 0; i < rows.length; i++) if (rows[i].slug === state.selected) { r = rows[i]; break; }
    }
    if (!r) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(el('button', { class: 'close', text: 'Close', onclick: function () { select(r.slug); } }));
    var head = el('h2', {}, '#' + r.rank + ' ' + r.name);
    if (r.on_watchlist) head.appendChild(el('span', { class: 'badge', text: 'WATCHLIST' }));
    box.appendChild(head);
    box.appendChild(el('p', { text: (r.category || 'No category') + ' · ' + (r.chains.length ? r.chains.join(', ') : 'no chain listed') + ' · tracked since ' + (r.listed_at || 'unknown') + '.' }));
    var kv = el('div', { class: 'kv' });
    kv.appendChild(el('div', {}, el('b', { text: fmtUsdFull(r.implied_value_usd) }), el('span', { text: 'Implied value' })));
    kv.appendChild(el('div', {}, el('b', { text: fmtUsdFull(r.tvl_usd) }), el('span', { text: 'TVL' })));
    kv.appendChild(el('div', {}, el('b', { text: fmtPct(r.change_7d) }), el('span', { text: 'TVL change, 7 days' })));
    kv.appendChild(el('div', {}, el('b', { text: fmtAge(r.age_days) }), el('span', { text: 'Age' })));
    kv.appendChild(el('div', {}, el('b', { text: fmtMult(r.multiple) }), el('span', { text: 'Category multiple' })));
    box.appendChild(kv);
    box.appendChild(el('h3', { text: 'How this number is built' }));
    var recomputed = impliedOf(r);
    var math = 'TVL            ' + fmtUsdFull(r.tvl_usd) + '\n' +
      'x multiple     ' + r.multiple.toFixed(4) + '  (' + r.multiple_basis + ', ' + r.multiple_n + ' peers)\n' +
      'x growth       ' + r.growth_multiplier.toFixed(4) + '  (7d ' + fmtPct(r.change_7d) + ')\n' +
      'x age          ' + r.age_multiplier.toFixed(4) + '  (' + fmtAge(r.age_days) + ' tracked)\n' +
      '= implied      ' + fmtUsdFull(recomputed);
    box.appendChild(el('pre', { class: 'math', text: math }));
    box.appendChild(el('p', { class: 'checkline', text: recomputed === r.implied_value_usd
      ? 'The page recomputed this value from the row above: it matches the board exactly.'
      : 'The page recomputed ' + fmtUsdFull(recomputed) + ' while the board carries ' + fmtUsdFull(r.implied_value_usd) + '.' }));
    box.appendChild(el('h3', { text: 'Farm plan — what to do about it' }));
    var ol = el('ol', { class: 'farm' });
    r.farm_steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    box.appendChild(ol);
    box.appendChild(el('p', { text: 'This protocol records no token in the snapshot. That is a record, not a promise: it may still have a token the record does not carry, and farming it promises no airdrop.' }));
  }

  // ------------------------------------------------------------ comparables and live tokens
  function renderComps() {
    var body = document.getElementById('comps');
    body.textContent = '';
    DATA.comps.forEach(function (c) {
      var tr = el('tr');
      tr.appendChild(el('td', { text: c.category }));
      tr.appendChild(tdNum(String(c.peers)));
      tr.appendChild(tdNum(fmtMult(c.median_mcap_per_tvl)));
      tr.appendChild(tdNum(fmtMult(c.multiple_used)));
      body.appendChild(tr);
    });
    var note = document.getElementById('compnote');
    note.textContent = 'Categories with fewer than ' + DATA.model.min_comps + ' tokenized peers use the global median of ' +
      DATA.global_multiple.toFixed(4) + 'x, read from ' + DATA.global_peers + ' tokenized protocols.';
  }

  function renderLive() {
    var body = document.getElementById('liverows');
    body.textContent = '';
    DATA.live.forEach(function (p) {
      var tr = el('tr');
      tr.appendChild(el('td', { class: 'name' }, p.name, el('span', { class: 'slug', text: p.slug })));
      tr.appendChild(el('td', { text: p.category || '—' }));
      tr.appendChild(tdNum(fmtUsd(p.tvl_usd)));
      tr.appendChild(tdNum(fmtUsd(p.mcap_usd)));
      tr.appendChild(tdNum(fmtMult(p.mcap_per_tvl)));
      body.appendChild(tr);
    });
  }

  // ------------------------------------------------------------ controls
  function fillSelect(id, values) {
    var sel = document.getElementById(id);
    values.forEach(function (v) {
      sel.appendChild(el('option', { value: v, text: v }));
    });
  }
  var cats = [];
  var chains = [];
  rows.forEach(function (r) {
    var c = r.category || '(no category)';
    if (cats.indexOf(c) === -1) cats.push(c);
    r.chains.forEach(function (ch) { if (chains.indexOf(ch) === -1) chains.push(ch); });
  });
  cats.sort();
  chains.sort();
  fillSelect('cat', cats);
  fillSelect('chain', chains);

  var qEl = document.getElementById('q');
  var catEl = document.getElementById('cat');
  var chainEl = document.getElementById('chain');
  var watchEl = document.getElementById('watch');
  qEl.addEventListener('input', function () { state.q = qEl.value; writeHash(); renderBoard(); });
  catEl.addEventListener('change', function () { state.category = catEl.value; writeHash(); renderBoard(); });
  chainEl.addEventListener('change', function () { state.chain = chainEl.value; writeHash(); renderBoard(); });
  watchEl.addEventListener('change', function () { state.watch = watchEl.checked; writeHash(); renderBoard(); });
  document.querySelectorAll('#board th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else {
        state.sort = key;
        state.dir = (key === 'rank' || key === 'name' || key === 'category') ? 1 : -1;
      }
      renderBoard();
    });
  });

  // ------------------------------------------------------------ first paint
  readHash();
  qEl.value = state.q;
  catEl.value = state.category;
  chainEl.value = state.chain;
  watchEl.checked = state.watch;
  lede.textContent = 'Snapshot ' + DATA.as_of + ' · ' + DATA.board_size + ' protocols ranked · ' +
    DATA.watchlist_size + ' on the watchlist · model ' + DATA.model_version +
    ' · implied values are this entry\u2019s own claim, not a market price.';
  renderBoard();
  renderDetail();
  renderComps();
  renderLive();
  if (state.selected) {
    var box = document.getElementById('detail');
    if (box && !box.hidden) box.scrollIntoView();
  }
})();
