import { AUCTION, bidIncrement, HOSTED_AUCTION, RULES } from '../config';
import { clamp, Rng } from '../rng';
import type { Artist, AuctionLot, AuctionSale, GameState } from '../types';
import { adjustRelationship } from './artists';
import { addFame, workValue } from './careers';
import { notify } from './feed';
import { post } from './ledger';
import { freshPainting, rollGrade } from './market';

// Auctions, both sides of the paddle.
//
// Buying: an auction house holds a sale every week. Its lots are on view for
// the days before, and you leave one sealed maximum bid per lot. At the sale
// (2 PM on sale day) every bid is opened at once. The top bid wins and pays
// one step over the runner-up (never less than the reserve), plus the buyer's
// premium. You learn nothing until the sale, so there's nothing to gain from
// pausing and fiddling: bid what the work is worth to you.
//
// Each lot has one strong rival collector, whose name the catalogue lets slip.
// Their personality sets how high they're likely to go.
//
// Hosting: an "auction night" event. Collectors consign work, you sell it to
// the evening's crowd and keep a commission on every lot that sells.

const $ = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const round50 = (n: number) => Math.round(n / 50) * 50;

/**
 * A private stream for auction rolls, so a sale doesn't shift the game's main
 * RNG (and every seeded run stays the same as before auctions existed).
 */
const saleRng = (state: GameState, salt: number) => new Rng(((state.rng ^ Math.imul(state.day + 1, 0x9e3779b1) ^ salt) >>> 0) || 1);

/** The first sale day on or after `fromDay`. */
export function nextSaleDay(fromDay: number): number {
  let d = fromDay;
  while ((d - 1) % 7 !== AUCTION.weekday) d++;
  return d;
}

const pickConsigned = (artists: Artist[], rng: Rng): Artist => {
  // Auction houses want names: weight by fame.
  const total = artists.reduce((s, a) => s + a.fame, 0);
  let r = rng.next() * total;
  for (const a of artists) if ((r -= a.fame) <= 0) return a;
  return artists[artists.length - 1];
};

/** Catalogues the sale on `day`: creates its lots as works with status 'lot'. */
export function createSale(state: GameState, day: number, rng: Rng = saleRng(state, day)): AuctionSale {
  const sale: AuctionSale = { id: `sale-${day}`, house: AUCTION.houses[Math.floor(day / 7) % AUCTION.houses.length], day, lots: [] };
  const pool = Object.values(state.artists).filter((a) => a.fame >= AUCTION.minFame);
  const artists = pool.length ? pool : Object.values(state.artists);
  for (let tries = 0; sale.lots.length < AUCTION.lots && tries < AUCTION.lots * 4; tries++) {
    const artist = pickConsigned(artists, rng);
    const { painting } = freshPainting(state, artist, rng);
    if (!painting) continue;
    const grade = rollGrade(artist, rng);
    const value = workValue(artist, { grade });
    const id = `w-${state.nextId++}`;
    state.artworks[id] = {
      id,
      title: painting.title,
      artistId: artist.id,
      value,
      grade,
      acquiredFor: 0,
      price: 0,
      status: 'lot',
      day,
      image: painting.image,
      tags: painting.tags,
      ...(painting.form && { form: painting.form }),
    };
    const low = round50(value * AUCTION.estimate[0]);
    const high = round50(value * AUCTION.estimate[1]);
    const rival = Math.floor(rng.next() * AUCTION.rivals.length);
    const [lo, hi] = AUCTION.rivals[rival].room;
    sale.lots.push({
      artworkId: id,
      low,
      high,
      reserve: round50(low * AUCTION.reserve),
      rival,
      roomMax: round50(value * rng.range(lo, hi)),
      state: 'open',
    });
  }
  return sale;
}

/** The smallest sealed bid the house takes on a lot. */
export const minimumBid = (lot: AuctionLot) => Math.max(50, round50(lot.low * AUCTION.opening));

/** What winning at `hammer` actually costs, premium included. */
export const withPremium = (hammer: number) => Math.round(hammer * (1 + AUCTION.buyersPremium));

export const saleIsLive = (state: GameState) => !!state.auction && state.auction.day === state.day;

/** Sealed bids are still being taken (any day up to the sale hour on sale day). */
export const biddingOpen = (state: GameState) => {
  const sale = state.auction;
  return !!sale && (state.day < sale.day || (state.day === sale.day && state.tick <= AUCTION.saleTick && sale.lots.some((l) => l.state === 'open')));
};

export const rivalOf = (lot: AuctionLot) => AUCTION.rivals[lot.rival] ?? AUCTION.rivals[0];

/** Leave (or change) your sealed maximum on a lot. */
export function placeBid(state: GameState, lotIndex: number, amount: number): string | void {
  const sale = state.auction;
  if (!sale) return 'There’s no sale on.';
  const lot = sale.lots[lotIndex];
  if (!lot || lot.state !== 'open' || !biddingOpen(state)) return 'Bids for that lot have closed.';
  const bid = round50(amount);
  if (!(bid >= minimumBid(lot))) return `The house won’t take less than ${$(minimumBid(lot))}.`;
  if (state.cash - withPremium(bid) < RULES.overdraftLimit) return 'You can’t cover that bid and the buyer’s premium.';
  lot.myBid = bid;
}

/** Take your sealed bid back before the sale. */
export function withdrawBid(state: GameState, lotIndex: number): string | void {
  const sale = state.auction;
  const lot = sale?.lots[lotIndex];
  if (!sale || !lot || lot.state !== 'open' || !biddingOpen(state)) return 'Bids for that lot have closed.';
  delete lot.myBid;
}

/**
 * Opens the sealed bids on one lot. Second price: the winner pays one step
 * over the runner-up, at least the reserve, never more than their own bid.
 */
function settleLot(state: GameState, sale: AuctionSale, lot: AuctionLot): void {
  const rival = rivalOf(lot);
  let mine = lot.myBid ?? 0;
  // A bid you can no longer cover is void.
  if (mine && state.cash - withPremium(Math.min(mine, Math.max(lot.reserve, lot.roomMax + bidIncrement(lot.roomMax)))) < RULES.overdraftLimit) {
    mine = 0;
    lot.call = 'Your bid was void: you couldn’t cover it on the day. ';
  } else lot.call = '';

  if (mine > lot.roomMax && mine >= lot.reserve) {
    const hammer = Math.min(mine, Math.max(lot.reserve, lot.roomMax + bidIncrement(lot.roomMax)));
    lot.state = 'won';
    lot.hammer = hammer;
    lot.call += lot.roomMax >= lot.reserve ? `${rival.name} went to ${$(lot.roomMax)}. Yours at ${$(hammer)}.` : `Nobody else came close. Yours at the reserve, ${$(hammer)}.`;
    const work = state.artworks[lot.artworkId];
    const cost = withPremium(hammer);
    post(state, 'art', -cost, `Won "${work.title}" at ${sale.house}`);
    work.acquiredFor = cost;
    work.price = round50(work.value * state.settings.defaultMarkup);
    work.status = 'storage';
    work.day = state.day;
    work.source = 'auction';
    adjustRelationship(state, work.artistId, 2);
    notify(state, { kind: 'market', text: `Won “${work.title}” for ${$(hammer)} (${$(cost)} with premium).`, amount: -cost });
  } else if (lot.roomMax >= lot.reserve) {
    lot.state = 'lost';
    lot.hammer = mine ? Math.min(lot.roomMax, Math.max(lot.reserve, mine + bidIncrement(mine))) : Math.max(lot.reserve, round50(lot.roomMax * 0.92));
    lot.call += `Sold to ${rival.name} for ${$(lot.hammer)}.${mine ? ` They’d have gone to ${$(lot.roomMax)}.` : ''}`;
  } else {
    lot.state = 'passed';
    lot.call += 'No sale: nothing met the reserve.';
  }
}

/** The sale itself: every sealed bid is opened at once. */
export function runSale(state: GameState): void {
  const sale = state.auction;
  if (!sale || sale.day !== state.day) return;
  const open = sale.lots.filter((l) => l.state === 'open');
  if (!open.length) return;
  for (const lot of open) settleLot(state, sale, lot);
  const won = sale.lots.filter((l) => l.state === 'won').length;
  const bid = open.filter((l) => l.myBid).length;
  notify(state, {
    kind: 'market',
    text: `${sale.house}’s sale is done. ${won ? `You won ${won} of ${bid} lot${bid > 1 ? 's' : ''} you bid on.` : bid ? 'You were outbid on everything.' : 'You didn’t bid this time.'}`,
  });
}

/** Each hour: the sale runs at its hour on sale day. */
export function auctionHour(state: GameState): void {
  if (state.auction?.day === state.day && state.tick === AUCTION.saleTick) runSale(state);
}

/**
 * At midnight. The evening before a sale, says so; when a sale day ends,
 * clears it away and catalogues next week's sale.
 */
export function auctionEndOfDay(state: GameState): void {
  const sale = state.auction;
  if (!sale) return;
  if (sale.day === state.day) {
    runSale(state); // in case the sale hour was skipped (old saves)
    // Lots that left with someone else go back into the world; they may turn up again.
    for (const lot of sale.lots) if (lot.state !== 'won') delete state.artworks[lot.artworkId];
    state.auction = createSale(state, nextSaleDay(sale.day + 1));
  } else if (sale.day === state.day + 1) {
    const bids = sale.lots.filter((l) => l.myBid).length;
    notify(state, {
      kind: 'market',
      text: `${sale.house} sells ${sale.lots.length} lots tomorrow at ${saleTimeLabel}. ${bids ? `You have ${bids} sealed bid${bids > 1 ? 's' : ''} in.` : 'Leave a sealed bid before then.'}`,
    });
  }
}

const h = AUCTION.saleTick % 12 || 12;
export const saleTimeLabel = `${h} ${AUCTION.saleTick >= 12 ? 'PM' : 'AM'}`;

// ---- Hosting -----------------------------------------------------------------

export interface HostedAuctionResult {
  lots: number;
  sold: number;
  total: number;
  commission: number;
}

/** Lots collectors will consign to you, by reputation. */
export const hostedLots = (state: GameState) => Math.min(HOSTED_AUCTION.maxLots, HOSTED_AUCTION.baseLots + Math.floor(state.reputation / HOSTED_AUCTION.repPerLot));

/** Runs the sale at your own auction night. A full, happy room bids higher. */
export function hostAuction(state: GameState, attendance: number, satisfaction: number, rng: Rng): HostedAuctionResult {
  const artists = Object.values(state.artists);
  const lots = hostedLots(state);
  const room = (0.75 + 0.5 * satisfaction) * clamp(0.7 + attendance / 150, 0.7, 1.3);
  let sold = 0;
  let total = 0;
  let best: { title: string; hammer: number } | null = null;
  for (let i = 0; i < lots; i++) {
    const artist = pickConsigned(artists, rng);
    const value = workValue(artist, { grade: rollGrade(artist, rng) });
    const share = rng.range(HOSTED_AUCTION.hammer[0], HOSTED_AUCTION.hammer[1]) * room;
    if (share < HOSTED_AUCTION.reserve) continue;
    const hammer = round50(value * share);
    sold++;
    total += hammer;
    // A strong price is good for the artist's market.
    if (share >= 1) addFame(state, artist.id, 0.3);
    if (!best || hammer > best.hammer) best = { title: `a ${artist.name.split(' ').pop()}`, hammer };
  }
  const commission = Math.round(total * HOSTED_AUCTION.commission);
  if (commission > 0) post(state, 'auctions', commission, `Auction night commission (${sold} of ${lots} lots sold)`);
  notify(state, {
    kind: 'sale',
    text: sold
      ? `Auction night: ${sold} of ${lots} lots sold for ${$(total)}. Your commission: ${$(commission)}.${best ? ` Top lot, ${best.title}, made ${$(best.hammer)}.` : ''}`
      : `Auction night: the room sat on its hands. None of the ${lots} lots met its reserve.`,
    amount: commission || undefined,
  });
  return { lots, sold, total, commission };
}

/** Consignors need time: no two auction nights within a week of each other. */
export function hostedAuctionTooSoon(state: GameState, day: number): boolean {
  const days = [...state.events.filter((e) => e.kind === 'auction').map((e) => e.day), ...(state.hostedAuctionDay ? [state.hostedAuctionDay] : [])];
  return days.some((d) => Math.abs(d - day) < HOSTED_AUCTION.minDaysBetween);
}
