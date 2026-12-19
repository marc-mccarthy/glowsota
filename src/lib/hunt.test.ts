import type { SupabaseClient } from '@supabase/supabase-js';

import {
  carCode, claimHouse, cleanCode, cleanNames, codeSize, dealCards, favoriteChoices, finish, isCode, ITEMS, lastClaimer, lineCount, lines,
  mark, nameSize, newCode, newHunt, pickedIds, pickFavorite, pictureSize, rareCount, readHunt, starFavorites, undoHouse,
} from '@/lib/hunt';
import type { RouteStop } from '@/lib/route';

describe('light hunt', () => {
  it('has about 40 different things to spot, each with a name and a picture', () => {
    expect(ITEMS.length).toBeGreaterThanOrEqual(38);
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    expect(new Set(ITEMS.map((i) => i.picture)).size).toBe(ITEMS.length);
    for (const i of ITEMS) expect(i.name && i.picture).toBeTruthy();
  });

  it('gives the same cards for the same code on any phone, and different ones for another code', () => {
    const a = dealCards('BCDE', 'car', 3, 3);
    expect(dealCards('BCDE', 'car', 3, 3)).toEqual(a);
    expect(dealCards('BCDF', 'car', 3, 3)).not.toEqual(a);
    expect(a.every((card) => card.length === 9 && new Set(card).size === 9)).toBe(true);
    expect(dealCards('BCDE', 'race', 4, 1)[0]).toHaveLength(16);
  });

  it('never gives two siblings the same card, and Together has one shared card', () => {
    for (const code of ['AAAA', 'ZZZZ', 'KMPQ']) {
      const cards = dealCards(code, 'race', 3, 4).map((c) => [...c].sort().join());
      expect(new Set(cards).size).toBe(4);
    }
    expect(dealCards('BCDE', 'together', 3, 4)).toHaveLength(1);
    expect(dealCards('BCDE', 'house', 3, 4)).toEqual([]);
  });

  it('makes codes of 4 letters without I or O and the card size, and cleans a typed one', () => {
    const letters = newCode(() => 0.99);
    expect(letters).toBe('ZZZZ');
    expect(carCode(letters, 4)).toBe('ZZZZ4');
    expect(isCode(carCode(newCode(), 3))).toBe(true);
    expect(cleanCode(' ab-c d9e3 ')).toBe('ABCD3');
    expect(cleanCode('abc4d')).toBe('ABCD');
    expect(cleanCode('oil')).toBe('L');
    expect(isCode('ABCD')).toBe(false);
    expect(isCode('ABCI3')).toBe(false);
    expect(isCode('ABCD5')).toBe(false);
    expect(codeSize('ABCD4')).toBe(4);
    expect(codeSize('ABCD3')).toBe(3);
  });

  it('gives every card in a game the same small number of rare things', () => {
    const rare = new Set(ITEMS.filter((i) => i.rare).map((i) => i.id));
    expect(rare.size).toBeGreaterThanOrEqual(8);
    for (const code of ['BCDE3', 'ZZZZ4', 'KMPQ3', 'AAAA4']) {
      const size = codeSize(code);
      for (const card of dealCards(code, 'race', size, 4)) {
        expect(card.filter((id) => rare.has(id))).toHaveLength(rareCount(size));
      }
    }
  });

  it('keeps 1 to 4 first names, trimmed', () => {
    expect(cleanNames([' Ava ', '', 'Ben', 'Cy', 'Dee', 'Eli'])).toEqual(['Ava', 'Ben', 'Cy', 'Dee']);
    expect(() => newHunt('race', 3, 'BCDE', ['  '])).toThrow('Add at least one player.');
  });

  it('counts rows, columns and both diagonals as lines', () => {
    expect(lines(3)).toHaveLength(8);
    expect(lines(4)).toHaveLength(10);
    expect(lineCount([0, 4, 8], 3)).toBe(1);
    expect(lineCount([2, 4, 6], 3)).toBe(1);
    expect(lineCount([0, 1, 3, 4], 3)).toBe(0);
    expect(lineCount([3, 7, 11, 15], 4)).toBe(1);
    expect(lineCount([0, 1, 2], 4)).toBe(0);
  });

  it('in a race the first card to a line wins, and stays the winner', () => {
    let h = newHunt('race', 3, 'BCDE', ['Ava', 'Ben']);
    h = mark(mark(h, 1, 0), 1, 1);
    expect(h.winner).toBeNull();
    h = mark(h, 1, 2);
    expect(h.winner).toBe(1);
    h = mark(mark(mark(h, 0, 0), 0, 4), 0, 8);
    expect(h.winner).toBe(1);
    // Tapping again unmarks.
    expect(mark(h, 0, 4).marks[0]).toEqual([0, 8]);
    // A stray tap that made the winner's line takes the win back when unmarked.
    // Ava already has a line, so the win passes to her.
    expect(mark(h, 1, 1).winner).toBe(0);
    const alone = mark(mark(newHunt('race', 3, 'BCDE', ['Ava', 'Ben']), 0, 0), 0, 1);
    const won = mark(alone, 0, 2);
    expect(won.winner).toBe(0);
    expect(mark(won, 0, 2).winner).toBeNull();
    // Off the card does nothing.
    expect(mark(h, 0, 9)).toBe(h);
    expect(mark(h, 5, 0)).toBe(h);
  });

  it('Together never names a winner', () => {
    const h = [0, 1, 2].reduce((g, sq) => mark(g, 0, sq), newHunt('together', 3, 'BCDE', ['Ava', 'Ben']));
    expect(lineCount(h.marks[0], 3)).toBe(1);
    expect(h.winner).toBeNull();
  });

  it("That's my house passes the turn round and counts each claim", () => {
    let h = newHunt('house', 3, 'BCDE', ['Ava', 'Ben', 'Cy']);
    expect(h.cards).toEqual([]);
    h = claimHouse(claimHouse(claimHouse(claimHouse(h))));
    expect(h.houses).toEqual([2, 1, 1]);
    expect(h.turn).toBe(1);
    // Undo takes back Ava's last claim and gives her the turn again.
    expect(lastClaimer(h)).toBe(0);
    h = undoHouse(h);
    expect(h.houses).toEqual([1, 1, 1]);
    expect(h.turn).toBe(0);
    const fresh = newHunt('house', 3, 'BCDE', ['Ava', 'Ben']);
    expect(lastClaimer(fresh)).toBeNull();
    expect(undoHouse(fresh)).toBe(fresh);
  });

  it('two route stops with the same name each say their stop number', () => {
    const stop = (id: string, title: string): RouteStop => ({
      kind: 'display', id, slug: id, title, city: null, lng: 0, lat: 0, displays: 1, lit: 0, popular: 0, lights: 0,
    });
    const route = [stop('t1', 'The Twinkle House'), stop('x', 'Reindeer Yard'), stop('t2', 'The Twinkle House')];
    expect(favoriteChoices(route).map((c) => c.name)).toEqual(['The Twinkle House (stop 1)', 'Reindeer Yard', 'The Twinkle House (stop 3)']);
  });

  it('players pick favorites from the route displays, each display starred once', () => {
    const stop = (id: string, kind: RouteStop['kind']): RouteStop => ({
      kind, id, slug: id, title: id, city: null, lng: 0, lat: 0, displays: 1, lit: 0, popular: 0, lights: 0,
    });
    const route = [stop('a', 'display'), stop('s', 'street'), stop('b', 'display')];
    expect(favoriteChoices(route)).toEqual([{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }]);
    // Kept from the start, so ending the drive before the hunt still leaves the choices.
    let h = newHunt('race', 3, 'BCDE', ['Ava', 'Ben', 'Cy'], favoriteChoices(route));
    expect(finish(h, []).choices).toEqual([{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }]);
    expect(finish(h, [stop('c', 'display')])).toMatchObject({ ended: true, choices: [{ id: 'c', name: 'c' }] });
    h = pickFavorite(pickFavorite(h, 0, 'a'), 1, 'a');
    expect(pickedIds(h)).toEqual(['a']);
    expect(pickedIds(pickFavorite(h, 2, 'b'))).toEqual(['a', 'b']);
  });

  it('reads back a kept game, and nothing for a broken one', () => {
    const h = newHunt('race', 4, 'BCDE', ['Ava']);
    expect(readHunt(JSON.stringify(h))).toEqual(h);
    expect(readHunt(null)).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, size: 5 }))).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, names: [] }))).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, marks: [] }))).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, cards: [['no-such-item', ...h.cards[0].slice(1)]] }))).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, cards: [h.cards[0].slice(1)] }))).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, winner: 'Ava' }))).toBeNull();
    expect(readHunt(JSON.stringify({ ...h, houses: [] }))).toBeNull();
  });

  it('stars each favorite as the adult, counting a star already there as done', async () => {
    const rows: unknown[] = [];
    const client = {
      from: () => ({
        insert: async (row: { display_id: string }) => {
          rows.push(row);
          return { error: row.display_id === 'b' ? { code: '23505' } : null };
        },
      }),
    } as unknown as SupabaseClient;
    await starFavorites(['a', 'b'], 'u1', client);
    expect(rows).toEqual([{ display_id: 'a', user_id: 'u1' }, { display_id: 'b', user_id: 'u1' }]);
  });
});

describe('nameSize', () => {
  it('keeps the usual sizes when the longest word fits', () => {
    expect(nameSize(358, 4, 'Gingerbread person')).toBe(12);
    expect(nameSize(288, 3, 'Gingerbread person')).toBe(13);
    expect(nameSize(288, 4, 'Toy train')).toBe(12);
  });

  it('shrinks a long word on a narrow 4 × 4 card so it fits one line, never below 10', () => {
    expect(nameSize(288, 4, 'Peppermint candy')).toBe(10);
    expect(nameSize(288, 4, 'Snowflake lights')).toBe(11);
    expect(nameSize(200, 4, 'Gingerbread person')).toBe(10);
  });

  it('every item fits its longest word at 320 px, measured at 0.54 of the size per letter', () => {
    // A 288 px card of 4 squares, 6 px apart, each with 4 px of padding a side: 59.5 px for the name.
    const inner = 59.5;
    for (const { name } of ITEMS) {
      const longest = Math.max(...name.split(' ').map((w) => w.length));
      expect(longest * 0.54 * nameSize(288, 4, name)).toBeLessThanOrEqual(inner);
    }
  });

  it('uses the usual size before the card is measured', () => {
    expect(nameSize(0, 4, 'Gingerbread person')).toBe(12);
  });
});

describe('pictureSize', () => {
  it('keeps the phone sizes on a 390-wide screen', () => {
    expect(pictureSize(358, 3)).toBe(34);
    expect(pictureSize(358, 4)).toBe(26);
  });

  it('grows with the square on a wide card, so the pictures do not look lost', () => {
    expect(pictureSize(528, 3)).toBe(51);
    expect(pictureSize(528, 4)).toBe(38);
  });

  it('shrinks the picture on a narrow phone, so it fits above a two-line name', () => {
    expect(pictureSize(288, 4)).toBe(19);
    expect(pictureSize(288, 3)).toBe(34);
  });

  it('uses the phone size before the card is measured', () => {
    expect(pictureSize(0, 3)).toBe(34);
  });
});
