// Shared little pieces: formatting, art thumbnails, artist avatars, meters.
import type { ComponentChildren } from 'preact';
import { relationshipLabel, type Artist, type Artwork, type GameState } from '../game';
import { PAINTINGS, type PaintingSeed } from '../data/paintings';
import { SCULPTURES, type SculptureSeed } from '../data/sculptures';
import { artistLook } from '../data/artistTalk';
import { hueOf } from '../render/iso';
import { portraitUrl } from '../render/sprites';
import { paintingUrl } from '../render/paintings';
import { Icon } from './icons';

export const money = (n: number) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');

export const shortMoney = (n: number) => {
  const a = Math.abs(n);
  const s =
    a >= 1_000_000 ? `${(a / 1_000_000).toFixed(2)}M` : a >= 10_000 ? `${(a / 1000).toFixed(1)}k` : Math.round(a).toLocaleString('en-US');
  return (n < 0 ? '-$' : '$') + s;
};

/** Procedural painting thumbnail that matches what hangs on the floor. */
export function ArtThumb({ work, size = 'md' }: { work: Pick<Artwork, 'id' | 'image' | 'form'>; size?: 'sm' | 'md' | 'lg' }) {
  const src = work.image && paintingUrl(work.image);
  if (src)
    return (
      <span class={`thumb ${size} img${work.form && work.form !== 'painting' ? ' obj' : ''}`}>
        <img src={src} alt="" loading="lazy" />
      </span>
    );
  const h = hueOf(work.id);
  return (
    <span class={`thumb ${size}`} style={{ '--h': h, '--h2': (h + 140) % 360 }}>
      <i />
    </span>
  );
}

/**
 * One piece that shows what an artist makes: something of theirs you own,
 * else something of theirs in the game, else the first piece in their catalogue.
 */
export function sampleWork(state: GameState, a: Artist) {
  const theirs = Object.values(state.artworks).filter((w) => w.artistId === a.id && w.image && !w.stolen);
  const owned = theirs.find((w) => w.status === 'display') ?? theirs.find((w) => w.status === 'storage');
  if (owned) return { id: owned.id, image: owned.image, form: owned.form, title: owned.title, note: 'In your collection' };
  if (theirs[0]) return { id: theirs[0].id, image: theirs[0].image, form: theirs[0].form, title: theirs[0].title, note: 'Recent work' };
  const seed: (PaintingSeed & { form?: SculptureSeed['form'] }) | undefined =
    PAINTINGS.find((w) => w.artistId === a.id) ?? SCULPTURES.find((w) => w.artistId === a.id);
  if (seed) return { id: seed.image, image: seed.image, form: seed.form, title: seed.title, note: 'Recent work' };
  return null;
}

const initialsOf = (name: string) =>
  name
    .split(' ')
    .filter((p) => /^[A-Za-z]/.test(p))
    .map((p) => p[0].toUpperCase())
    .join('')
    .slice(0, 2);

/**
 * An artist as a pick: one of their works with their initials pinned to the
 * corner. Artists with nothing to show get a plain colour block instead.
 */
export function ArtistPick({ state, artist, size = 'md' }: { state: GameState; artist: Artist; size?: 'sm' | 'md' }) {
  const work = sampleWork(state, artist);
  const src = work?.image && paintingUrl(work.image);
  const mood = artist.relationship >= 35 ? 'warm' : artist.relationship < -10 ? 'cold' : 'neutral';
  return (
    <span class={`pick-art ${size} ${mood}`} style={{ '--h': hueOf(artist.id) }} title={work ? `“${work.title}”` : relationshipLabel(artist.relationship)}>
      {src ? <img class={work?.form && work.form !== 'painting' ? 'obj' : ''} src={src} alt="" loading="lazy" /> : <span class="pick-blank" />}
      <b class="pick-initials">{initialsOf(artist.name)}</b>
    </span>
  );
}

export function Avatar({ artist, size = 'md' }: { artist: Artist; size?: 'sm' | 'md' | 'lg' }) {
  const initials = artist.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);
  const mood = artist.relationship >= 35 ? 'warm' : artist.relationship < -10 ? 'cold' : 'neutral';
  // Artists with a sprite sheet of their own show their talk portrait; the rest, initials.
  const look = artistLook(artist.id);
  const face = look.variant === 0 ? portraitUrl(look.sprite) : undefined;
  return (
    <span class={`avatar ${size} ${mood}`} style={{ '--h': hueOf(artist.id) }} title={relationshipLabel(artist.relationship)}>
      {face ? <img src={face} alt="" /> : initials}
    </span>
  );
}

export function Meter({ value, max = 100, tone = 'accent' }: { value: number; max?: number; tone?: 'accent' | 'good' | 'bad' }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <span class={`meter ${tone}`}>
      <i style={{ width: `${pct}%` }} />
    </span>
  );
}

/** Two-sided bar for relationships, -100 .. 100 with the centre at zero. */
export function RelationshipBar({ value }: { value: number }) {
  const pct = Math.abs(value) / 2;
  return (
    <span class="relbar">
      <i class={value < 0 ? 'neg' : 'pos'} style={value < 0 ? { right: '50%', width: `${pct}%` } : { left: '50%', width: `${pct}%` }} />
    </span>
  );
}

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren }) {
  return (
    <div class="sheet">
      <header>
        <span class="grab" />
        <h2>{title}</h2>
        <button class="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <div class="sheet-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </div>
  );
}

export function Seg<T extends string | number>({
  options,
  value,
  onPick,
}: {
  options: { value: T; label: ComponentChildren; disabled?: boolean }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div class="seg">
      {options.map((o) => (
        <button class={o.value === value ? 'on' : ''} disabled={o.disabled} onClick={() => onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
