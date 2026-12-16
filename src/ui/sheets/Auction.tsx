import { useState } from 'preact/hooks';
import { AUCTION, bidIncrement, biddingOpen, minimumBid, rivalOf, RULES, saleTimeLabel, weekday, withPremium, type AuctionLot, type GameState } from '../../game';
import { ArtThumb, Avatar, money } from '../bits';
import { useGame } from '../context';

/** The auction house's weekly sale: lots on view, one sealed bid each, all opened at the sale. */
export function AuctionPanel() {
  const { state } = useGame();
  const sale = state.auction;
  if (!sale) return <p class="hint">No sale catalogued yet.</p>;
  const today = sale.day === state.day;
  const open = biddingOpen(state);
  const inDays = sale.day - state.day;
  const premium = Math.round(AUCTION.buyersPremium * 100);

  return (
    <>
      <div class={`sale-head ${today ? 'live' : ''}`}>
        <div class="sale-date">
          <small>{weekday(sale.day)}</small>
          <b>{today ? (open ? 'Today' : 'Sold') : inDays === 1 ? 'Tmrw' : `${inDays}d`}</b>
        </div>
        <div class="grow">
          <b>{sale.house}</b>
          <small class="muted">
            {open ? `Sale ${today ? 'today' : inDays === 1 ? 'tomorrow' : weekday(sale.day)} at ${saleTimeLabel}. Sealed bids close then.` : 'The sale is over. Next week’s lots go on view tonight.'} Buyer’s premium {premium}%.
          </small>
        </div>
      </div>
      {open && <p class="hint">Leave one sealed maximum per lot. If yours is highest you pay one step over the runner-up, not your full bid. Nobody sees anything until the sale.</p>}

      <div class="list">
        {sale.lots.map((lot, i) => (
          <Lot key={lot.artworkId} state={state} lot={lot} index={i} open={open} />
        ))}
      </div>
    </>
  );
}

function Lot({ state, lot, index, open }: { state: GameState; lot: AuctionLot; index: number; open: boolean }) {
  const { act } = useGame();
  const w = state.artworks[lot.artworkId];
  const a = w && state.artists[w.artistId];
  const rival = rivalOf(lot);
  const min = minimumBid(lot);
  const [draft, setDraft] = useState(lot.myBid ?? Math.max(min, lot.low));
  const affordable = (n: number) => state.cash - withPremium(n) >= RULES.overdraftLimit;
  const down = Math.max(min, draft - bidIncrement(Math.max(min, draft - 1)));
  const up = draft + bidIncrement(draft);
  const live = open && lot.state === 'open';
  const sealed = lot.myBid !== undefined;

  return (
    <div class={`lot ${lot.state} ${sealed && live ? 'sealed' : ''}`}>
      <div class="lot-top">
        <span class="lot-no">{index + 1}</span>
        {w ? <ArtThumb work={w} /> : <span class="thumb md" />}
        <div class="grow">
          <b>{w ? `“${w.title}”` : 'Sold elsewhere'}</b>
          {a && (
            <span class="by">
              <Avatar artist={a} size="sm" /> <small class="muted">{a.name}</small>
            </span>
          )}
          <small class="muted">
            Estimate {money(lot.low)}–{money(lot.high)}
          </small>
        </div>
      </div>

      {live && (
        <small class="lot-rival">
          Word is <b>{rival.name}</b> wants it: {rival.note}.
        </small>
      )}
      {lot.call && <p class="lot-call">{lot.call}</p>}

      {live && (
        <div class="lot-bid">
          <span class="stepper">
            <button class="btn round sm" disabled={draft <= min} onClick={() => setDraft(down)} aria-label="Lower bid">
              −
            </button>
            <b class="num lot-amount">{money(draft)}</b>
            <button class="btn round sm" disabled={!affordable(up)} onClick={() => setDraft(up)} aria-label="Raise bid">
              +
            </button>
          </span>
          <span class="grow" />
          {sealed && (
            <button class="btn tiny ghost" onClick={() => act({ type: 'auctionWithdraw', lot: index })}>
              Withdraw
            </button>
          )}
          <button
            class="btn tiny primary"
            disabled={!affordable(draft) || draft === lot.myBid}
            title={`${money(withPremium(draft))} with premium`}
            onClick={() => act({ type: 'auctionBid', lot: index, amount: draft })}
          >
            {sealed ? (draft === lot.myBid ? 'Sealed' : 'Change bid') : 'Seal bid'}
          </button>
        </div>
      )}
      {live && sealed && (
        <small class="lot-status won-tag">
          Your sealed bid {money(lot.myBid!)} · up to {money(withPremium(lot.myBid!))} with premium
        </small>
      )}
      {live && !sealed && <small class="muted lot-status">No bid · at most {money(withPremium(draft))} with premium</small>}
      {lot.state === 'open' && !open && <small class="muted lot-status">Bids closed</small>}
      {lot.state === 'won' && <small class="lot-status won-tag">Yours · {money(withPremium(lot.hammer!))} with premium</small>}
      {lot.state === 'lost' && <small class="muted lot-status">Sold to {rival.name}</small>}
      {lot.state === 'passed' && <small class="muted lot-status">Unsold</small>}
    </div>
  );
}
