import { describe, expect, it } from 'vitest';
import { AUCTION, COLLECTION, createNewGame, DIFFICULTY, dispatch, EVENT_KIND, TIME, type Action, type GameState } from '../src/game';
import { migrate } from '../src/game/save';
import { minimumBid, withPremium } from '../src/game/systems/auctions';

const run = (s: GameState, a: Action) => {
  const r = dispatch(s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const hours = (s: GameState, n: number) => run(s, { type: 'tick', hours: n });
const game = (opts: Partial<Parameters<typeof createNewGame>[0]> = {}) =>
  createNewGame({ name: 'x', difficulty: 'normal', venue: 'gallery', seed: 5, ...opts });
/** Fast-forward to 10 AM on the sale day. */
const toSaleDay = (s: GameState) => {
  while (s.day < s.auction!.day) s = hours(s, TIME.ticksPerDay - s.tick);
  return s;
};
const owned = (s: GameState) => Object.values(s.artworks).filter((w) => w.status === 'storage' || w.status === 'display');

describe('starting collections', () => {
  it('no collection by default: full cash, nothing owned', () => {
    const s = game();
    expect(owned(s)).toHaveLength(0);
    expect(s.cash).toBe(DIFFICULTY.normal.startingCash);
  });

  it('personal: a couple of pieces by different artists, hung where they fit, all your cash', () => {
    const s = game({ collection: 'personal' });
    expect(owned(s)).toHaveLength(COLLECTION.personal.works);
    expect(owned(s).every((w) => w.source === 'personal')).toBe(true);
    expect(owned(s).some((w) => w.status === 'display')).toBe(true);
    expect(new Set(owned(s).map((w) => w.artistId)).size).toBe(COLLECTION.personal.works);
    expect(s.cash).toBe(DIFFICULTY.normal.startingCash);
  });

  it('family: a bigger inventory with a big name, less cash, overflow in storage', () => {
    const s = game({ collection: 'family', venue: 'museum' });
    const works = owned(s);
    expect(works).toHaveLength(COLLECTION.family.works);
    expect(works.some((w) => w.status === 'storage')).toBe(true);
    const fames = works.map((w) => s.artists[w.artistId].fame);
    expect(Math.max(...fames)).toBeGreaterThanOrEqual(70);
    expect(s.cash).toBeLessThan(DIFFICULTY.normal.startingCash);
    const personal = owned(game({ collection: 'personal', venue: 'museum' }));
    const sum = (ws: typeof works) => ws.reduce((t, w) => t + w.value, 0);
    expect(sum(works)).toBeGreaterThan(sum(personal) * 3);
  });

  it('does not change the rest of the run (market and RNG)', () => {
    const a = game();
    const b = game({ collection: 'family' });
    expect(b.rng).toBe(a.rng);
    const offers = (s: GameState) => Object.values(s.artworks).filter((w) => w.status === 'offered').map((w) => w.title);
    expect(offers(b)).toEqual(offers(a));
  });
});

describe('dealers', () => {
  it('ask more than the work is worth', () => {
    const s = createNewGame({ name: 'x', difficulty: 'normal', venue: 'gallery', seed: 9 });
    for (const w of Object.values(s.artworks).filter((w) => w.status === 'offered')) {
      if (s.artists[w.artistId].relationship <= 0) expect(w.price).toBeGreaterThanOrEqual(w.value * 1.2);
    }
  });
});

describe('auction house (sealed bids)', () => {
  /** Run the clock through the sale hour on sale day. */
  const throughSale = (s: GameState) => {
    s = toSaleDay(s);
    while (s.tick <= AUCTION.saleTick) s = hours(s, 1);
    return s;
  };

  it('catalogues a weekly sale, each lot with a named rival', () => {
    const s = game();
    const sale = s.auction!;
    expect((sale.day - 1) % 7).toBe(AUCTION.weekday);
    expect(sale.day).toBeGreaterThan(s.day);
    expect(sale.lots.length).toBe(AUCTION.lots);
    for (const lot of sale.lots) {
      expect(s.artworks[lot.artworkId].status).toBe('lot');
      expect(lot.low).toBeLessThan(lot.high);
      expect(AUCTION.rivals[lot.rival]).toBeDefined();
    }
  });

  it('takes one sealed bid per lot while on view, which can be changed or withdrawn, and reveals nothing', () => {
    let s = game();
    const lot = s.auction!.lots[0];
    expect(dispatch(s, { type: 'auctionBid', lot: 0, amount: minimumBid(lot) - 50 }).ok).toBe(false);
    s = run(s, { type: 'auctionBid', lot: 0, amount: lot.low });
    expect(s.auction!.lots[0].myBid).toBe(lot.low);
    s = run(s, { type: 'auctionBid', lot: 0, amount: lot.high });
    expect(s.auction!.lots[0].myBid).toBe(lot.high);
    expect(s.auction!.lots[0].state).toBe('open');
    expect(s.auction!.lots[0].call).toBeUndefined();
    s = run(s, { type: 'auctionWithdraw', lot: 0 });
    expect(s.auction!.lots[0].myBid).toBeUndefined();
    // Can't bid more than you could cover.
    expect(dispatch(s, { type: 'auctionBid', lot: 0, amount: s.cash * 10 }).ok).toBe(false);
  });

  it('opens every bid at the sale hour: second price, at least the reserve, plus premium', () => {
    let s = game({ difficulty: 'easy' });
    const before = s.auction!;
    for (let i = 0; i < before.lots.length; i++) s = run(s, { type: 'auctionBid', lot: i, amount: before.lots[i].high });
    s = toSaleDay(s);
    expect(s.auction!.lots.every((l) => l.state === 'open')).toBe(true);
    while (s.tick <= AUCTION.saleTick) s = hours(s, 1);
    const lots = s.auction!.lots;
    expect(lots.every((l) => l.state !== 'open')).toBe(true);
    // Bids closed after the sale.
    expect(dispatch(s, { type: 'auctionBid', lot: 0, amount: lots[0].high }).ok).toBe(false);
    let spent = 0;
    for (const lot of lots) {
      if (lot.state === 'won') {
        expect(lot.myBid).toBeGreaterThan(lot.roomMax);
        expect(lot.hammer).toBeLessThanOrEqual(lot.myBid!);
        expect(lot.hammer).toBeGreaterThanOrEqual(lot.reserve);
        if (lot.roomMax >= lot.reserve) expect(lot.hammer).toBeGreaterThan(lot.roomMax);
        spent += withPremium(lot.hammer!);
        const w = s.artworks[lot.artworkId];
        expect(['storage', 'display']).toContain(w.status);
        expect(w.source).toBe('auction');
      } else if (lot.state === 'lost') {
        expect(lot.roomMax).toBeGreaterThanOrEqual(lot.myBid!);
        expect(lot.hammer).toBeLessThanOrEqual(lot.roomMax);
      }
    }
    expect(lots.some((l) => l.state === 'won')).toBe(true);
    // The winning lots were paid for, premium included.
    expect(s.ledger.filter((e) => e.category === 'art' && e.amount < 0 && e.day === s.day).reduce((t, e) => t - e.amount, 0)).toBe(spent);
  });

  it('a bigger bid never pays more when the rival stays the same (no reason to shade or fiddle)', () => {
    const outcome = (mult: number) => {
      let s = game({ difficulty: 'easy' });
      const lot = s.auction!.lots[0];
      s = run(s, { type: 'auctionBid', lot: 0, amount: Math.round((lot.high * mult) / 50) * 50 });
      return throughSale(s).auction!.lots[0];
    };
    const a = outcome(1.5);
    const b = outcome(3);
    if (a.state === 'won') expect(b.hammer).toBe(a.hammer);
  });

  it('closing the sale day clears the lots and catalogues next week', () => {
    let s = throughSale(game());
    const sale = s.auction!;
    s = hours(s, TIME.ticksPerDay - s.tick);
    expect(s.auction!.day).toBe(sale.day + 7);
    for (const lot of sale.lots) expect(s.artworks[lot.artworkId]?.status).not.toBe('lot');
    expect(Object.values(s.artworks).filter((w) => w.status === 'lot')).toHaveLength(s.auction!.lots.length);
  });

  it('is cheaper than a dealer on average for a sensible bidder', () => {
    let paid = 0;
    let worth = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let s = createNewGame({ name: 'x', difficulty: 'easy', venue: 'gallery', seed });
      s.auction!.lots.forEach((lot, i) => {
        const r = dispatch(s, { type: 'auctionBid', lot: i, amount: lot.high });
        if (r.ok) s = r.state;
      });
      s = throughSale(s);
      for (const lot of s.auction!.lots) {
        if (lot.state === 'won') {
          paid += withPremium(lot.hammer!);
          worth += s.artworks[lot.artworkId].value;
        }
      }
    }
    expect(worth).toBeGreaterThan(0);
    expect(paid / worth).toBeLessThan(1.25);
  });

  it('older saves get a sale catalogued, and paddle-era lots are converted', () => {
    const s = game() as any;
    delete s.auction;
    const m = migrate(JSON.parse(JSON.stringify(s)))!;
    expect(m.auction!.lots.length).toBeGreaterThan(0);
    const old = game() as any;
    for (const lot of old.auction.lots) {
      delete lot.rival;
      lot.bid = 500;
      lot.leader = 'room';
    }
    const m2 = migrate(JSON.parse(JSON.stringify(old)))! as any;
    expect(m2.auction.lots.every((l: any) => l.rival === 0 && l.bid === undefined && l.leader === undefined)).toBe(true);
  });
});

describe('hosting an auction night', () => {
  const book = (s: GameState, day: number) =>
    dispatch(s, { type: 'scheduleEvent', kind: 'auction', day, featuredArtistIds: [], hospitality: { wine: 2, cheese: 2, guests: 60 } });

  for (const venue of ['gallery', 'museum'] as const) {
    it(`earns a commission in a ${venue}`, () => {
      let s = game({ venue, difficulty: 'easy' });
      s = run(s, { type: 'scheduleEvent', kind: 'auction', day: s.day + EVENT_KIND.auction.minDaysAhead, featuredArtistIds: [], hospitality: { wine: 2, cheese: 2, guests: 60 } });
      const day = s.events[0].day;
      while (s.day < day || s.tick <= TIME.eventTick) s = hours(s, 1);
      const commission = s.ledger.filter((e) => e.category === 'auctions').reduce((t, e) => t + e.amount, 0);
      expect(commission).toBeGreaterThan(0);
      expect(s.hostedAuctionDay).toBe(day);
    });
  }

  it('needs a week between auction nights', () => {
    let s = game();
    const day = s.day + EVENT_KIND.auction.minDaysAhead;
    s = book(s, day).state;
    expect(book(s, day + 3).ok).toBe(false);
    expect(book(s, day + 7).ok).toBe(true);
  });
});
