import type { SupabaseClient } from '@supabase/supabase-js';

import { type RouteStop, stopName } from '@/lib/route';
import { toggleStar } from '@/lib/stars';
import { supabase } from '@/lib/supabase';

/** The device key that keeps the game, so names and marks never leave the phone and survive a lost signal. */
export const HUNT_KEY = 'light-hunt';
export const MAX_PLAYERS = 4;
export const MAX_NAME = 20;

export type HuntItem = { id: string; name: string; picture: string; rare?: true };

/** Things to spot, each with a picture for kids who can't read yet. */
export const ITEMS: HuntItem[] = [
  { id: 'snowman', name: 'Blow-up snowman', picture: '⛄' },
  { id: 'nativity', name: 'Nativity scene', picture: '🐑', rare: true },
  { id: 'music', name: 'Lights dancing to music', picture: '🎵', rare: true },
  { id: 'blue', name: 'All blue lights', picture: '💙' },
  { id: 'grinch', name: 'A Grinch', picture: '💚' },
  { id: 'tunnel', name: 'Light tunnel', picture: '🌀', rare: true },
  { id: 'roof-star', name: 'Star on a roof', picture: '⭐' },
  { id: 'santa', name: 'Santa', picture: '🎅' },
  { id: 'reindeer', name: 'Reindeer', picture: '🦌' },
  { id: 'candy-cane', name: 'Candy canes', picture: '🍭' },
  { id: 'snowflake', name: 'Snowflake lights', picture: '❄️' },
  { id: 'tree', name: 'Lit-up tree', picture: '🎄' },
  { id: 'presents', name: 'Giant presents', picture: '🎁' },
  { id: 'bell', name: 'Bells', picture: '🔔' },
  { id: 'angel', name: 'Angel', picture: '👼' },
  { id: 'gingerbread', name: 'Gingerbread person', picture: '🍪' },
  { id: 'penguin', name: 'Penguin', picture: '🐧' },
  { id: 'train', name: 'Toy train', picture: '🚂', rare: true },
  { id: 'elf', name: 'Elf', picture: '🧝' },
  { id: 'candles', name: 'Candles in windows', picture: '🕯️' },
  { id: 'rainbow', name: 'Rainbow lights', picture: '🌈' },
  { id: 'red', name: 'All red lights', picture: '🔴' },
  { id: 'white', name: 'All white lights', picture: '⚪' },
  { id: 'twinkle', name: 'Twinkling lights', picture: '✨' },
  { id: 'trunk', name: 'Tree trunk wrapped in lights', picture: '🌳' },
  { id: 'icicles', name: 'Icicle lights', picture: '🧊' },
  { id: 'projector', name: 'Light projector', picture: '🔦', rare: true },
  { id: 'nutcracker', name: 'Nutcracker', picture: '💂', rare: true },
  { id: 'teddy', name: 'Teddy bear', picture: '🧸', rare: true },
  { id: 'mailbox', name: 'Mailbox with lights', picture: '📫' },
  { id: 'car', name: 'Car with lights', picture: '🚗' },
  { id: 'peppermint', name: 'Peppermint candy', picture: '🍬' },
  { id: 'menorah', name: 'Menorah', picture: '🕎', rare: true },
  { id: 'sleigh', name: 'Sleigh', picture: '🛷', rare: true },
  { id: 'stockings', name: 'Stockings', picture: '🧦' },
  { id: 'roofline', name: 'Roof outlined in lights', picture: '🏠' },
  { id: 'five-blowups', name: 'Five blow-ups in one yard', picture: '🎪', rare: true },
  { id: 'castle', name: 'Castle of lights', picture: '🏰', rare: true },
  { id: 'path', name: 'Lit-up path', picture: '🚶' },
  { id: 'dinosaur', name: 'Dinosaur in a Santa hat', picture: '🦖', rare: true },
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const item = (id: string): HuntItem | undefined => BY_ID.get(id);

export type Mode = 'together' | 'race' | 'car' | 'house';
export type Size = 3 | 4;

export const MODES: { mode: Mode; name: string; about: string }[] = [
  { mode: 'together', name: 'Together', about: 'Everyone shares one card.' },
  { mode: 'race', name: 'Race', about: 'Each player gets a card. First to a line wins.' },
  { mode: 'car', name: 'Race another car', about: 'One car reads its code to the other, so both cars play the same cards.' },
  { mode: 'house', name: "That's my house", about: 'Take turns claiming the next house.' },
];

export type Hunt = {
  mode: Mode;
  size: Size;
  code: string;
  names: string[];
  /** Item ids per card: one shared card for Together, one per player for the races, none for That's my house. */
  cards: string[][];
  /** Marked squares per card. */
  marks: number[][];
  /** The first player to a line in a race; null until then. */
  winner: number | null;
  /** That's my house: whose turn it is, and how many houses each player has claimed. */
  turn: number;
  houses: number[];
  /** Each player's favorite stop, by display id, picked at the end. */
  favorites: (string | null)[];
  /** The route's displays to pick favorites from, kept with the game so ending the drive first never loses them. */
  choices: Choice[];
  ended: boolean;
};

export type Choice = { id: string; name: string };

// No I or O, so a code read aloud between cars is never mistaken for 1 or 0.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** A game code's 4 letters; the card size follows them (see `carCode`). */
export const newCode = (random: () => number = Math.random) =>
  Array.from({ length: 4 }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('');

/** The code one car reads to the other: the letters and the card size, so both cars always get the same cards. */
export const carCode = (letters: string, size: Size) => `${letters}${size}`;

/** What was typed as a code: up to 4 of the code's letters, then the card size. */
export function cleanCode(input: string) {
  let out = '';
  for (const ch of input.toUpperCase()) {
    if (out.length < 4 && LETTERS.includes(ch)) out += ch;
    else if (out.length === 4 && (ch === '3' || ch === '4')) return out + ch;
  }
  return out;
}

export const isCode = (code: string) => code.length === 5 && [...code.slice(0, 4)].every((ch) => LETTERS.includes(ch)) && (code[4] === '3' || code[4] === '4');
export const codeSize = (code: string): Size => (code[4] === '4' ? 4 : 3);

/** A random number generator that gives the same numbers for the same seed on every phone. */
function seeded(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Every card holds the same few rare things (one fewer than a row), so no sibling gets a much harder card. */
export const rareCount = (size: Size) => size - 1;

const GAP = 6;
/** A square's picture is 30% of its width, at least the phone size, but always fits above a two-line name. */
export function pictureSize(cardWidth: number, size: Size) {
  const square = (cardWidth - GAP * (size - 1)) / size;
  const wanted = Math.max(size === 3 ? 34 : 26, Math.floor(square * 0.3));
  if (!cardWidth) return wanted;
  // The square's border (2 when marked), padding, gap and two name lines, the picture's line being 1.2 times its size.
  const room = square - 2 * 2 - 4 * 2 - 2 - 2 * (size === 3 ? 16 : 15);
  return Math.min(wanted, Math.floor(room / 1.2));
}

/** A square's name size: the usual size, smaller on a narrow card so its longest word fits one line, down to 10. */
export function nameSize(cardWidth: number, size: Size, name: string) {
  const usual = size === 3 ? 13 : 12;
  if (!cardWidth) return usual;
  // The square's 2 px border and 2 px side padding; a system font's letters average under 0.56 of its size.
  const inner = (cardWidth - GAP * (size - 1)) / size - 2 * 2 - 2 * 2;
  const longest = Math.max(...name.split(' ').map((w) => w.length));
  return Math.max(10, Math.min(usual, Math.floor(inner / (0.56 * longest))));
}

function drawCard(seed: string, size: Size): string[] {
  const random = seeded(seed);
  const rare = shuffle(ITEMS.filter((i) => i.rare).map((i) => i.id), random).slice(0, rareCount(size));
  const common = shuffle(ITEMS.filter((i) => !i.rare).map((i) => i.id), random).slice(0, size * size - rare.length);
  return shuffle([...rare, ...common], random);
}

// Every card in a deal holds size × size different items, so holding all of another's is holding the same set.
const sameSet = (a: string[], b: string[]) => a.every((id) => b.includes(id));

/** The cards for a game: the same code, mode, size and player count give the same cards on any phone; siblings never share one. */
export function dealCards(code: string, mode: Mode, size: Size, players: number): string[][] {
  if (mode === 'house') return [];
  const count = mode === 'together' ? 1 : players;
  const cards: string[][] = [];
  for (let p = 0; p < count; p++) {
    let card = drawCard(`${code}-${size}-${p}`, size);
    let n = 0;
    while (cards.some((other) => sameSet(other, card))) card = drawCard(`${code}-${size}-${p}-${++n}`, size);
    cards.push(card);
  }
  return cards;
}

/** First names typed for the players, trimmed and without blanks. */
export const cleanNames = (names: string[]) => names.map((n) => n.trim().slice(0, MAX_NAME)).filter(Boolean).slice(0, MAX_PLAYERS);

export function newHunt(mode: Mode, size: Size, code: string, names: string[], choices: Choice[] = []): Hunt {
  const players = cleanNames(names);
  if (!players.length) throw new Error('Add at least one player.');
  const cards = dealCards(code, mode, size, players.length);
  return {
    mode, size, code, names: players, cards, marks: cards.map(() => []), winner: null,
    turn: 0, houses: players.map(() => 0), favorites: players.map(() => null), choices, ended: false,
  };
}

/** Every row, column and the two diagonals, as square indexes. */
export function lines(size: Size): number[][] {
  const range = [...Array(size).keys()];
  return [
    ...range.map((r) => range.map((col) => r * size + col)),
    ...range.map((col) => range.map((r) => r * size + col)),
    range.map((i) => i * size + i),
    range.map((i) => i * size + size - 1 - i),
  ];
}

export const lineCount = (marks: number[], size: Size) => lines(size).filter((l) => l.every((i) => marks.includes(i))).length;

/** Marks or unmarks one square; in a race the first card to a line wins and stays the winner. */
export function mark(hunt: Hunt, card: number, square: number): Hunt {
  const now = hunt.marks[card];
  if (!now || square < 0 || square >= hunt.size * hunt.size) return hunt;
  const next = now.includes(square) ? now.filter((i) => i !== square) : [...now, square].sort((a, b) => a - b);
  const marks = hunt.marks.map((m, i) => (i === card ? next : m));
  const racing = hunt.mode === 'race' || hunt.mode === 'car';
  const lined = lineCount(next, hunt.size) > 0;
  // An unmarked square takes back a win it made, so one stray tap in a bumpy car never decides the race.
  let winner = !racing ? null : hunt.winner === null && lined ? card : hunt.winner;
  if (racing && winner === card && !lined) {
    const other = marks.findIndex((m) => lineCount(m, hunt.size) > 0);
    winner = other < 0 ? null : other;
  }
  return { ...hunt, marks, winner };
}

/** That's my house: the player whose turn it is claims the house, and the turn passes on. */
export function claimHouse(hunt: Hunt): Hunt {
  const houses = hunt.houses.map((n, i) => (i === hunt.turn ? n + 1 : n));
  return { ...hunt, houses, turn: (hunt.turn + 1) % hunt.names.length };
}

/** The player whose claim Undo takes back: the one before the turn, or null when they have no house to give back. */
export function lastClaimer(hunt: Hunt): number | null {
  const last = (hunt.turn - 1 + hunt.names.length) % hunt.names.length;
  return hunt.houses[last] > 0 ? last : null;
}

/** Takes back the last claim, and the turn with it. */
export function undoHouse(hunt: Hunt): Hunt {
  const last = lastClaimer(hunt);
  if (last === null) return hunt;
  return { ...hunt, houses: hunt.houses.map((n, i) => (i === last ? n - 1 : n)), turn: last };
}

export const pickFavorite = (hunt: Hunt, player: number, displayId: string | null): Hunt => ({
  ...hunt, favorites: hunt.favorites.map((f, i) => (i === player ? displayId : f)),
});

/**
 * The stops a player can pick as a favorite: the route's displays, as streets have no one display to star. A name
 * two stops share says its stop number, as the route numbers them, so the kids can tell them apart.
 */
export function favoriteChoices(stops: RouteStop[]): Choice[] {
  const names = stops.map((s) => stopName(s));
  return stops.flatMap((s, i) => {
    if (s.kind !== 'display') return [];
    const twice = names.filter((n) => n === names[i]).length > 1;
    return [{ id: s.id, name: twice ? `${names[i]} (stop ${i + 1})` : names[i] }];
  });
}

/** Ends the game with the drive's displays to pick from, or the ones kept at the start once the drive has ended. */
export const finish = (hunt: Hunt, stops: RouteStop[]): Hunt => ({
  ...hunt, ended: true, choices: stops.length ? favoriteChoices(stops) : hunt.choices,
});

/** The displays the players picked, each once. */
export const pickedIds = (hunt: Hunt) => [...new Set(hunt.favorites.filter((f): f is string => !!f))];

/** A stored game, or null for none or an old copy; text that is not JSON throws, and the screen offers a new hunt. */
export function readHunt(raw: string | null): Hunt | null {
  if (!raw) return null;
  const h = JSON.parse(raw) as Partial<Hunt>;
  const players = Array.isArray(h.names) ? h.names.length : 0;
  const square = h.size === 3 || h.size === 4 ? h.size * h.size : 0;
  const ok = MODES.some((m) => m.mode === h.mode) && square > 0 && players > 0
    && Array.isArray(h.cards) && h.cards.every((card) => Array.isArray(card) && card.length === square && card.every((id) => BY_ID.has(id)))
    && Array.isArray(h.marks) && h.marks.length === h.cards.length && h.marks.every(Array.isArray)
    && Array.isArray(h.houses) && h.houses.length === players && Array.isArray(h.favorites) && h.favorites.length === players
    && (h.winner === null || (Number.isInteger(h.winner) && h.winner! >= 0 && h.winner! < players)) && typeof h.turn === 'number';
  return ok ? ({ ...h, choices: Array.isArray(h.choices) ? h.choices : [] } as Hunt) : null;
}

/** The adult stars every favorite in one tap; a star already there counts as done. */
export async function starFavorites(ids: string[], userId: string, client: SupabaseClient = supabase) {
  for (const id of ids) await toggleStar(id, userId, false, client);
}
