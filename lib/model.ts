// Token Radar's model (radar-2): rank the protocols that record no token by what a token
// would be worth if the protocol's record stayed as it is.
//
// The implied value is a comps multiple, not a guess at a name. For each category the model
// takes the median market-cap-to-TVL ratio of the tokenized protocols in that same category,
// straight from the snapshot, and applies it to a protocol's TVL. A category with fewer than
// three tokenized peers falls back to the median over every tokenized protocol. Growth over
// seven days and the age of the protocol then adjust the value, each inside a fixed band, so
// no single week and no single birthday can carry the ranking. Every input is a figure the
// snapshot itself carries; no protocol name is ever special-cased, and the same function
// scores every row.
//
// The board ranks only protocols that pass the house's own watchlist screen: they record no
// token, and they are not a wrapped, staked or bridged product, a versioned pool, or an
// exchange. WBTC and Binance staked ETH record no token of their own, but they are Bitcoin
// and ETH in another wrapper, so they are not launches waiting to happen and the board leaves
// them out, exactly as the watchlist does. A row says the protocol "records no token", never
// that it has none: DefiLlama's record is not proof.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, written out so the dashboard can quote them. */
export interface ModelConstants {
  /** Tokenized peers needed in a category before its own median is used. */
  min_comps: number;
  /** The multiple is never above this, whatever the peers say. */
  multiple_cap: number;
  /** The multiple is never below this. */
  multiple_floor: number;
  /** Seven-day change is read only inside this band, in per cent. */
  growth_floor: number;
  growth_cap: number;
  /** How much of the (clamped) seven-day change moves the value. */
  growth_weight: number;
  /** Each year of age adds this much, up to the cap below. */
  age_rate: number;
  /** Age stops adding after this many years. */
  age_cap_years: number;
}

export const MODEL: ModelConstants = {
  min_comps: 3,
  multiple_cap: 3,
  multiple_floor: 0.01,
  growth_floor: -50,
  growth_cap: 100,
  growth_weight: 0.5,
  age_rate: 0.05,
  age_cap_years: 5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  listed_at: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  implied_value_usd: number;
  model: {
    multiple: number;
    multiple_basis: string;
    multiple_n: number;
    growth_pct: number;
    growth_multiplier: number;
    age_multiplier: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  listed_at: string | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  multiple: number;
  multiple_basis: string;
  multiple_n: number;
  growth_multiplier: number;
  age_multiplier: number;
  farm_steps: string[];
}

/** One tokenized peer the board's multiples are read from. */
export interface CompRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  mcap_per_tvl: number;
}

/** One category's comps multiple, as the dashboard's comparables table shows it. */
export interface CompCategory {
  category: string;
  peers: number;
  median_mcap_per_tvl: number;
  multiple_used: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  global_multiple: number;
  global_peers: number;
  rows: RadarRow[];
  comps: CompCategory[];
  live: CompRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The middle value of a sorted list, or null when it holds nothing. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped or staked product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** A name that begins with an exchange's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
/** Categories that are a product of a token that already trades, not a launch of their own. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * Whether the board may rank a protocol: it records no token, and it passes the same screen
 * the house used for its watchlist — not a wrapped, staked or bridged product, not a versioned
 * pool, not an exchange. Every watchlist protocol passes this screen by construction.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The comps multiples: one median per category, and the global median as the fallback. */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, { multiple: number; n: number }>; global: { multiple: number; n: number } } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || !(p.tvl_usd > 0)) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const key = p.category ?? '(no category)';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  const globalMedian = median(all) ?? 0.17;
  const clamp = (m: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, m));
  const out = new Map<string, { multiple: number; n: number }>();
  for (const [key, ratios] of byCategory) {
    if (ratios.length >= model.min_comps) {
      const m = median(ratios);
      if (m !== null) out.set(key, { multiple: clamp(m), n: ratios.length });
    }
  }
  return { byCategory: out, global: { multiple: clamp(globalMedian), n: all.length } };
}

/** The three factors and the implied value one protocol gets under the model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiples: { byCategory: Map<string, { multiple: number; n: number }>; global: { multiple: number; n: number } },
  model: ModelConstants = MODEL,
): {
  implied: number;
  multiple: number;
  multipleBasis: string;
  multipleN: number;
  growthPct: number;
  growthMult: number;
  ageMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const key = protocol.category ?? '(no category)';
  const own = multiples.byCategory.get(key);
  // The factors are rounded before they are multiplied, so the value the page recomputes
  // from the stored factors is the value the board carries, to the dollar.
  const multiple = round4(own !== undefined ? own.multiple : multiples.global.multiple);
  const multipleBasis = own !== undefined ? `category median (${key})` : 'global median (all tokenized protocols)';
  const multipleN = own !== undefined ? own.n : multiples.global.n;
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = round4(Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth)));
  const growthMult = round4(1 + (growthPct / 100) * model.growth_weight);
  const years = age === null ? 0 : age / 365;
  const ageMult = round4(1 + model.age_rate * Math.min(Math.max(years, 0), model.age_cap_years));
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * ageMult));
  return { implied, multiple, multipleBasis, multipleN, growthPct, growthMult, ageMult, age };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** What one transaction typically costs on the protocol's main chain, as a range, not a promise. */
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $5–$20 of gas';
  if (chain === 'Bitcoin' || chain === 'Tron') return 'about $1–$5 of gas';
  return 'about $1–$3 of gas';
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and leave the position open so it is counted in the protocol's snapshots.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and leave the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the same wallet.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one position on a market you have read.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('option')) return `Deposit $${capital} of USDC on ${name} and open one small defined-risk options position.`;
  if (c.includes('launchpad')) return `Hold $${capital} of the launch asset on ${name} and join one sale you have read.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. Nothing here promises a token: the plan farms the protocol as it is today.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const action = actionFor(p, capital, chain);
  return [
    stepText(
      `Start from ${p.name}'s official site or docs, reached from a bookmark you trust, and connect a fresh wallet that holds only the funds you plan to farm. Keep the seed phrase offline.`,
      'no cost to set up',
      '10 minutes',
    ),
    stepText(action, `$${capital} of capital and ${gas}`, '15 minutes to set up'),
    stepText(
      `Do one qualifying action each week — a deposit, a swap, a borrow, a vote or a claim — so the wallet shows steady use rather than a single visit.`,
      'about $2 of gas a week',
      '10 minutes a week',
    ),
    stepText(
      `Keep the position open for at least ${hold} days, so it is counted in more than one snapshot window.`,
      `the $${capital} stays in the position`,
      `${hold} days`,
    ),
    stepText(
      `Before you withdraw, open the protocol's own points or rewards page and claim only through the link that page publishes — never pay a fee to claim.`,
      'no fee to check',
      '10 minutes',
    ),
    stepText(
      `Write the wallet, the dates and every transaction hash in a farm log, so you can repeat the position or unwind it in small steps.`,
      'nothing but the log',
      '5 minutes',
    ),
  ];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = categoryMultiples(snapshot, model);
  const ranked = snapshot.protocols
    .filter(isRankable)
    .map((p) => ({ p, v: impliedValue(p, snapshot.as_of, multiples, model) }))
    .sort((a, b) => b.v.implied - a.v.implied || a.p.slug.localeCompare(b.p.slug));
  return ranked.map(({ p, v }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: v.age,
    listed_at: p.listed_at,
    token_status: 'pre-token' as const,
    on_watchlist: snapshot.watchlist.includes(p.slug),
    implied_value_usd: v.implied,
    model: {
      multiple: round4(v.multiple),
      multiple_basis: v.multipleBasis,
      multiple_n: v.multipleN,
      growth_pct: round4(v.growthPct),
      growth_multiplier: round4(v.growthMult),
      age_multiplier: round4(v.ageMult),
    },
    farm_steps: farmSteps(p, v.age),
  }));
}

/** The tokenized peers, by market cap, for the dashboard's live-token view. */
export function liveRows(snapshot: Snapshot, count: number): CompRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.tvl_usd > 0)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      mcap_per_tvl: round4((p.mcap_usd as number) / p.tvl_usd),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || a.slug.localeCompare(b.slug))
    .slice(0, count);
}

/** One category's comps multiple, as the dashboard's comparables table shows it. */
export function compCategories(snapshot: Snapshot, model: ModelConstants = MODEL): CompCategory[] {
  const multiples = categoryMultiples(snapshot, model);
  const rows: CompCategory[] = [];
  for (const [category, info] of [...multiples.byCategory.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))) {
    rows.push({ category, peers: info.n, median_mcap_per_tvl: round4(info.multiple), multiple_used: round4(info.multiple) });
  }
  return rows;
}

/** A board row's compact form for data.js. */
function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    listed_at: row.listed_at,
    on_watchlist: row.on_watchlist,
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    multiple_basis: row.model.multiple_basis,
    multiple_n: row.model.multiple_n,
    growth_multiplier: row.model.growth_multiplier,
    age_multiplier: row.model.age_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const multiples = categoryMultiples(snapshot, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source.replace(/https?:\/\/\S+/g, 'API'),
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    global_multiple: round4(multiples.global.multiple),
    global_peers: multiples.global.n,
    rows: board.map(radarRow),
    comps: compCategories(snapshot, model),
    live: liveRows(snapshot, 24),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isFinite(o.floor_usd)) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || !o.watchlist.every((s) => typeof s === 'string')) throw new SnapshotError('snapshot.json has no watchlist array');
  const protocols = (o.protocols as Record<string, unknown>[]).map((p, i) => {
    if (typeof p !== 'object' || p === null) throw new SnapshotError(`protocols[${i}] is not an object`);
    const req = ['slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'mcap_usd', 'listed_at', 'gecko_id', 'symbol'];
    for (const k of req) if (!(k in p)) throw new SnapshotError(`protocols[${i}] has no ${k}`);
    if (typeof p.slug !== 'string' || typeof p.name !== 'string') throw new SnapshotError(`protocols[${i}] has no slug or name`);
    if (!Array.isArray(p.chains) || !p.chains.every((c) => typeof c === 'string')) throw new SnapshotError(`protocols[${i}] has no chains array`);
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) throw new SnapshotError(`protocols[${i}] has no tvl_usd`);
    return p as unknown as SnapshotProtocol;
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/**
 * The board the gate refuses, or null when it passes: ranks 1..N once each, implied values
 * non-increasing with rank, every watchlist slug covered, farm steps in shape, and no two rows
 * sharing a slug. This is the program's own check before it writes anything.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `board holds ${board.length} rows, under the 100 the gate needs`;
  if (board.length > 4000) return `board holds ${board.length} rows, over the 4000 the gate allows`;
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (row.rank !== i + 1) return `row ${row.slug} has rank ${row.rank}, expected ${i + 1}`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    if (row.implied_value_usd > prev) return `row ${row.slug} is worth more than the row ranked above it`;
    prev = row.implied_value_usd;
    if (typeof row.name !== 'string' || row.name.length === 0) return `row ${row.slug} has no name`;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      const t = step.trim();
      if (t.length < 20 || t.length > 600) return `row ${row.slug} has a farm step of ${t.length} characters`;
    }
  }
  if (board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) return 'every row carries the same implied value';
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  return null;
}

/** The dashboard's data as one script: `window.RADAR = {...};`, no generation time inside. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
