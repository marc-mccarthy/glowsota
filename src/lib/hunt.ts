import type { SupabaseClient } from '@supabase/supabase-js';

import { type RouteStop, stopName } from '@/lib/route';
import { toggleStar } from '@/lib/stars';
import { supabase } from '@/lib/supabase';

/** The device key that keeps the game, so names and marks never leave the phone and survive a lost signal. */
export const HUNT_KEY = 'light-hunt';
export const MAX_PLAYERS = 4;
export const MAX_NAME = 20;

export type HuntItem = { id: string; name: string; picture: string };

/** Things to spot, each with a picture for kids who can't read yet. */
export const ITEMS: HuntItem[] = [
  { id: 'snowman', name: 'Blow-up snowman', picture: '⛄' },
  { id: 'nativity', name: 'Nativity scene', picture: '🐑' },
  { id: 'music', name: 'Lights dancing to music', picture: '🎵' },
  { id: 'blue', name: 'All blue lights', picture: '💙' },
  { id: 'grinch', name: 'A Grinch', picture: '💚' },
  { id: 'tunnel', name: 'Light tunnel', picture: '🌀' },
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
  { id: 'train', name: 'Toy train', picture: '🚂' },
  { id: 'elf', name: 'Elf', picture: '🧝' },
  { id: 'candles', name: 'Candles in windows', picture: '🕯️' },
  { id: 'rainbow', name: 'Rainbow lights', picture: '🌈' },
  { id: 'red', name: 'All red lights', picture: '🔴' },
  { id: 'white', name: 'All white lights', picture: '⚪' },
  { id: 'twinkle', name: 'Twinkling lights', picture: '✨' },
  { id: 'trunk', name: 'Tree trunk wrapped in lights', picture: '🌳' },
  { id: 'icicles', name: 'Icicle lights', picture: '🧊' },
  { id: 'projector', name: 'Light projector', picture: '🔦' },
  { id: 'nutcracker', name: 'Nutcracker', picture: '💂' },
  { id: 'teddy', name: 'Teddy bear', picture: '🧸' },
  { id: 'mailbox', name: 'Mailbox with lights', picture: '📫' },
  { id: 'car', name: 'Car with lights', picture: '🚗' },
  { id: 'peppermint', name: 'Peppermint candy', picture: '🍬' },
  { id: 'menorah', name: 'Menorah', picture: '🕎' },
  { id: 'sleigh', name: 'Sleigh', picture: '🛷' },
  { id: 'stockings', name: 'Stockings', picture: '🧦' },
  { id: 'roofline', name: 'Roof outlined in lights', picture: '🏠' },
  { id: 'five-blowups', name: 'Five blow-ups in one yard', picture: '🎪' },
  { id: 'castle', name: 'Castle of lights', picture: '🏰' },
  { id: 'path', name: 'Lit-up path', picture: '🚶' },
  { id: 'dinosaur', name: 'Dinosaur in a Santa hat', picture: '🦖' },
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const item = (id: string): HuntItem | undefined => BY_ID.get(id);

export type Mode = 'together' | 'race' | 'car' | 'house';
export type Size = 3 | 4;

export const MODES: { mode: Mode; name: string; about: string }[] = [
  { mode: 'together', name: 'Together', about: 'Everyone shares one card.' },
  { mode: 'race', name: 'Race', about: 'Each player gets a card. First to a line wins.' },
  { mode: 'car', name: 'Race another car', about: 'Share a 4-letter code so both cars play the same cards.' },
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

export const newCode = (random: () => number = Math.random) =>
  Array.from({ length: 4 }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('');

/** What was typed as a code, kept to the code's letters; a full code has 4. */
export const cleanCode = (input: string) => input.toUpperCase().replace(/[^A-Z]/g, '').replace(/[IO]/g, '').slice(0, 4);
export const isCode = (code: string) => code.length === 4 && [...code].every((ch) => LETTERS.includes(ch));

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

function drawCard(seed: string, size: Size): string[] {
  const random = seeded(seed);
  const ids = ITEMS.map((i) => i.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, size * size);
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** The cards for a game: the same code, mode, size and player count give the same cards on any phone; siblings never share one. */
export function dealCards(code: string, mode: Mode, size: Size, players: number): string[][] {
  if (mode === 'house') return [];
  const count = mode === 'together' ? 1 : players;
  const cards: string[][] = [];
  for (let p = 0; p < count; p++) {
    let card = drawCard(`${code}-${size}-${p}`, size);
    for (let n = 1; cards.some((other) => sameSet(other, card)); n++) card = drawCard(`${code}-${size}-${p}-${n}`, size);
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

export const pickFavorite = (hunt: Hunt, player: number, displayId: string | null): Hunt => ({
  ...hunt, favorites: hunt.favorites.map((f, i) => (i === player ? displayId : f)),
});

/** The stops a player can pick as a favorite: the route's displays, as streets have no one display to star. */
export const favoriteChoices = (stops: RouteStop[]): Choice[] =>
  stops.filter((s) => s.kind === 'display').map((s) => ({ id: s.id, name: stopName(s) }));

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
