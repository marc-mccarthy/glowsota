import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act } from 'react';
import { Animated } from 'react-native';

import { LightHunt } from '@/components/LightHunt';
import { useAnnounce } from '@/lib/announce';
import { claimHouse, finish, type Hunt, item, mark, newHunt, pickFavorite, starFavorites } from '@/lib/hunt';
import { useReducedMotion } from '@/lib/motion';
import type { RouteStop } from '@/lib/route';
import { visitorSession } from '@/lib/stars';
import { cleanup, press as click, render, type } from '@/testing/web';

jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() } }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { router: { canGoBack: jest.fn(), back: jest.fn(), replace: jest.fn(), push: jest.fn() }, useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 10, bottom: 20, left: 0, right: 0 }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/stars', () => ({ visitorSession: jest.fn(), toggleStar: jest.fn() }));
jest.mock('@/lib/motion', () => ({ useReducedMotion: jest.fn() }));
jest.mock('@/lib/announce', () => ({ useAnnounce: jest.fn() }));
jest.mock('@/lib/hunt', () => ({ ...jest.requireActual('@/lib/hunt'), newCode: jest.fn(() => 'ABCD'), starFavorites: jest.fn() }));

// react-native-web reports layout through a ResizeObserver, which the test page lacks.
let resized: (entries: { target: Element }[]) => void = () => {};
(window as { ResizeObserver?: unknown }).ResizeObserver = class {
  constructor(report: typeof resized) {
    resized = report;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
};

const storage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
const nav = router as jest.Mocked<typeof router>;
const announce = useAnnounce as jest.Mock;
const reducedMotion = useReducedMotion as jest.Mock;
const session = visitorSession as jest.Mock;
const star = starFavorites as jest.Mock;

const sides = (name: string, value: string) => ['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-${name}: ${value};`).join(' ');
const radius = (px: number) => ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius: ${px}px;`).join(' ');
const LINE = sides('color', 'rgb(28, 35, 56)');
const GLOW = sides('color', 'rgb(201, 154, 58)');
const W1 = sides('width', '1px');
const TEXT = 'color: rgb(207, 214, 230); font-size: 17px; line-height: 24px;';
const BOLD = `${TEXT} font-weight: 700;`;
const DIM = 'color: rgb(139, 150, 176); font-size: 15px; line-height: 21px;';
const CARD = `background-color: rgb(8, 11, 20); ${LINE} ${W1} ${radius(16)} padding: 16px 16px 16px 16px; gap: 10px;`;
const BUTTON = `min-height: 56px; min-width: 56px; ${radius(14)} padding-right: 16px; padding-left: 16px; align-items: center; justify-content: center; ${W1}`;
const PLAIN_BUTTON = `${BUTTON} ${LINE} background-color: rgb(8, 11, 20);`;
const PRIMARY_BUTTON = `${BUTTON} ${GLOW} background-color: rgb(201, 154, 58);`;
const INPUT = `${radius(14)} ${W1} ${LINE} background-color: rgb(0, 0, 0); color: rgb(207, 214, 230);`;

const stop = (kind: 'display' | 'street', id: string, title: string) => ({ kind, id, slug: id, title, city: 'Edina', lng: -93, lat: 45, displays: 1, lit: 0, popular: 0 }) as RouteStop;
const STOPS = [stop('display', 'a', 'Candy Lane'), stop('street', 's', 'Elm Street'), stop('display', 'b', 'Gumdrop House')];
const CHOICES = [{ id: 'a', name: 'Candy Lane' }, { id: 'b', name: 'Gumdrop House' }];
const TRIP = JSON.stringify({ stops: STOPS, travel: 'drive', start: null, finish: null, at: 0, passenger: null });

const flush = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
const style = (el: Element | null | undefined) => el!.getAttribute('style');
const texts = (els: Iterable<Element>) => [...els].map((el) => el.textContent);
const labels = (els: Iterable<Element>) => [...els].map((el) => el.getAttribute('aria-label'));

// The game is redrawn from the query cache, which tells its watchers a moment later.
async function press(el: Element) {
  await click(el);
  await flush();
}

async function key(el: Element, name: string) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  act(() => void el.dispatchEvent(event));
  await flush();
  return event;
}

type Kept = Hunt | string | null | Promise<string | null>;

async function open(kept: Kept = null, trip: string | null = null, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  storage.getItem.mockImplementation(async (name) => {
    if (name === 'drive-trip') return trip;
    if (name !== 'light-hunt') throw new Error(`Unexpected key ${name}`);
    return kept !== null && typeof kept === 'object' && !(kept instanceof Promise) ? JSON.stringify(kept) : kept;
  });
  const ui = () => <QueryClientProvider client={client}><LightHunt /></QueryClientProvider>;
  const page = await render(ui());
  await flush();
  const all = (selector: string) => [...page.container.querySelectorAll<HTMLElement>(selector)];
  const one = (selector: string) => page.container.querySelector<HTMLElement>(selector);
  const button = (name: string) => all('[role="button"]').find((el) => (el.getAttribute('aria-label') ?? el.textContent) === name)!;
  return {
    ...page, client, all, one, button,
    id: (testId: string) => one(`[data-testid="${testId}"]`),
    named: (name: string) => one(`[aria-label="${name}"]`)!,
    body: () => one('[data-testid="light-hunt"]')!.firstElementChild!.firstElementChild!,
    back: () => button('Back: leave the light hunt'),
    again: () => page.rerender(ui()),
  };
}

const saved = () => storage.setItem.mock.calls.map(([name, value]) => [name, JSON.parse(value)]);
const lastSaved = () => saved().at(-1);
const names = (hunt: Hunt, card: number) => hunt.cards[card].map((id) => item(id)!.name);

function blur() {
  act(() => (document.activeElement as HTMLElement).blur());
  expect(document.activeElement).toBe(document.body);
}

beforeEach(() => {
  jest.clearAllMocks();
  reducedMotion.mockReturnValue(false);
  storage.setItem.mockResolvedValue();
  storage.removeItem.mockResolvedValue();
  document.title = '';
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('LightHunt', () => {
  describe('the screen around the game', () => {
    it('names the tab, and shows the heading and a Back button on the night background', async () => {
      const page = await open();
      expect(document.title).toBe('Light hunt | Lit & Found');
      const screen = page.id('light-hunt')!;
      expect(style(screen)).toBe('flex: 1 1 0%; background-color: rgb(0, 0, 0);');
      expect(style(page.body())).toBe('padding: 26px 16px 36px 16px; gap: 14px; max-width: 560px; width: 100%; align-self: center;');
      const top = page.body().firstElementChild!;
      expect(style(top)).toBe('flex-direction: row; align-items: center; justify-content: space-between; gap: 8px;');
      const heading = top.firstElementChild!;
      expect(heading.getAttribute('role')).toBe('heading');
      expect(heading.getAttribute('aria-level')).toBe('1');
      expect(heading.textContent).toBe('Light hunt');
      expect(style(heading)).toBe('color: rgb(207, 214, 230); font-size: 26px; font-weight: 700; line-height: 32px;');
      expect(page.back().textContent).toBe('Back');
      expect(top.lastElementChild).toBe(page.back());
    });

    it('reads the kept game and the kept trip from the phone, once each, and never tries again', async () => {
      const page = await open();
      expect(storage.getItem.mock.calls).toEqual([['light-hunt'], ['drive-trip']]);
      const queries = page.client.getQueryCache().getAll();
      expect(queries.map((query) => query.queryKey)).toEqual([['light-hunt'], ['drive-trip']]);
      for (const query of queries) {
        expect(query.options.retry).toBe(false);
        expect(query.options.gcTime).toBe(Infinity);
        expect(query.observers[0].options.staleTime).toBe(Infinity);
      }
    });

    it('goes back when there is a screen to go back to', async () => {
      nav.canGoBack.mockReturnValue(true);
      const page = await open();
      await press(page.back());
      expect(nav.back).toHaveBeenCalledTimes(1);
      expect(nav.replace).not.toHaveBeenCalled();
    });

    it('goes to the map when there is no screen to go back to', async () => {
      nav.canGoBack.mockReturnValue(false);
      const page = await open();
      await press(page.back());
      expect(nav.replace.mock.calls).toEqual([['/']]);
      expect(nav.back).not.toHaveBeenCalled();
    });

    it('says it is loading, politely, with a gold spinner, until the phone answers', async () => {
      let answer: (kept: string | null) => void = () => {};
      const page = await open(new Promise<string | null>((done) => (answer = done)));
      const loading = page.body().children[1];
      expect(page.body().childElementCount).toBe(2);
      expect(loading.getAttribute('aria-live')).toBe('polite');
      expect(style(loading)).toBe('flex-direction: row; gap: 8px; align-items: center;');
      expect(loading.textContent).toBe('Loading the hunt…');
      expect(style(loading.lastElementChild)).toBe(DIM);
      expect([...loading.querySelectorAll('circle')].map((circle) => circle.style.stroke)).toEqual(['#c99a3a', '#c99a3a']);
      expect(page.one('[role="alert"]')).toBeNull();
      await act(async () => answer(null));
      await flush();
      expect(page.container.textContent).not.toContain('Loading the hunt…');
      expect(page.named('Player 1 first name')).not.toBeNull();
    });

    it('leaves focus alone when the game first appears', async () => {
      const page = await open();
      expect(document.activeElement).toBe(document.body);
      expect(page.named('Player 1 first name')).not.toBe(document.activeElement);
    });

    it('leaves focus alone when the game is already known as the screen opens', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      client.setQueryData(['light-hunt'], newHunt('together', 3, 'ABCD3', ['Ann']));
      const page = await open(null, null, client);
      expect(page.id('hunt-card')).not.toBeNull();
      expect(document.activeElement).toBe(document.body);
    });

    it('offers a new hunt when the kept game cannot be read, and starts over on a tap', async () => {
      const page = await open('not a game');
      const alert = page.one('[role="alert"]')!;
      expect(alert.textContent).toBe('Could not read the hunt kept on this phone.');
      expect(style(alert)).toBe(TEXT);
      expect(page.body().childElementCount).toBe(3);
      const fresh = page.button('Start a new hunt');
      expect(fresh.textContent).toBe('New hunt');
      expect(style(fresh)).toBe(PRIMARY_BUTTON);
      expect(page.container.textContent).not.toContain('Loading the hunt…');

      await press(fresh);
      expect(storage.removeItem.mock.calls).toEqual([['light-hunt']]);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(page.one('[role="alert"]')).toBeNull();
      expect(page.named('Player 1 first name')).not.toBeNull();
      expect(document.activeElement).toBe(page.back());
    });

    it('logs it when the phone cannot keep the game, and plays on', async () => {
      const full = new Error('disk full');
      storage.setItem.mockRejectedValue(full);
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
      const page = await open(newHunt('house', 3, 'ABCD3', ['Ann', 'Bo']));
      await press(page.button('Ann claims it: the next house'));
      await flush();
      expect(logged.mock.calls).toEqual([['Could not keep the light hunt on this phone', full]]);
      expect(page.id('hunt-turn')!.textContent).toBe("Bo's turn");
    });

    it('moves focus to Back each time one screen of the game replaces another', async () => {
      const page = await open(null, TRIP);
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.button('Start the hunt'));
      expect(page.id('hunt-card')).not.toBeNull();
      expect(document.activeElement).toBe(page.back());

      blur();
      await press(page.all('[role="checkbox"]')[0]);
      expect(document.activeElement).toBe(document.body);

      await press(page.button('Finish the hunt'));
      expect(page.container.textContent).toContain('Pick a favorite stop');
      expect(document.activeElement).toBe(page.back());

      blur();
      await press(page.button('Keep playing'));
      expect(page.id('hunt-card')).not.toBeNull();
      expect(document.activeElement).toBe(page.back());

      blur();
      await press(page.button('Finish the hunt'));
      blur();
      await press(page.button('Start a new hunt'));
      expect(page.named('Player 1 first name')).not.toBeNull();
      expect(document.activeElement).toBe(page.back());
    });

    it('keeps a text box focused when a touch ends after something inside the page scrolled', async () => {
      const page = await open();
      const box = page.named('Player 1 first name');
      const target = page.button('Start the hunt');
      act(() => box.focus());
      const touch = (name: string, touches: object[]) => {
        const event = new Event(name, { bubbles: true, cancelable: true });
        Object.defineProperties(event, { changedTouches: { value: [{ identifier: 0, target, pageX: 10, pageY: 10, clientX: 10, clientY: 10 }] }, touches: { value: touches } });
        act(() => void target.dispatchEvent(event));
      };
      touch('touchstart', [{ identifier: 0, target, pageX: 10, pageY: 10, clientX: 10, clientY: 10 }]);
      act(() => void target.dispatchEvent(new Event('scroll')));
      touch('touchend', []);
      expect(document.activeElement).toBe(box);
    });
  });

  describe('setting up', () => {
    it('explains the game and asks who is playing, with one name box and no way to remove it', async () => {
      const page = await open();
      const intro = page.body().children[1];
      expect(intro.textContent).toBe('Spot things in the lights and mark them on your card. Names stay on this phone.');
      expect(style(intro)).toBe(TEXT);
      const who = page.one('[role="group"]')!;
      expect(who).toBe(page.body().children[2]);
      expect(who.getAttribute('aria-label')).toBe("Who's playing?");
      expect(style(who)).toBe(CARD);
      expect(texts(who.children)).toEqual(["Who's playing?", "The kids in the back. The driver doesn't play.", '', '+ Add a player']);
      expect(style(who.children[0])).toBe(BOLD);
      expect(style(who.children[1])).toBe(DIM);
      expect(style(who.children[2])).toBe('flex-direction: row; gap: 10px; align-items: center;');
      const box = who.querySelector('input')!;
      expect(who.querySelectorAll('input')).toHaveLength(1);
      expect(box.getAttribute('aria-label')).toBe('Player 1 first name');
      expect(box.getAttribute('placeholder')).toBe('Player 1 first name');
      expect(box.getAttribute('maxlength')).toBe('20');
      expect(box.getAttribute('autocapitalize')).toBe('words');
      expect(box.getAttribute('autocomplete')).toBe('off');
      expect(box.value).toBe('');
      expect(style(box)).toBe(`--placeholderTextColor: #8b96b0; flex: 1 1 0%; min-height: 56px; ${INPUT} font-size: 18px; padding-right: 14px; padding-left: 14px;`);
      expect(who.querySelectorAll('[role="button"]')).toHaveLength(1);
      expect(style(page.button('+ Add a player'))).toBe(PLAIN_BUTTON);
    });

    it('adds a name box that takes the typing, up to four players, each with its own Remove button', async () => {
      const page = await open();
      await press(page.button('+ Add a player'));
      expect(labels(page.all('input'))).toEqual(['Player 1 first name', 'Player 2 first name']);
      expect(page.all('input').map((box) => box.getAttribute('placeholder'))).toEqual(['Player 1 first name', 'Player 2 first name']);
      expect(document.activeElement).toBe(page.named('Player 2 first name'));
      expect(page.button('Remove player 1').textContent).toBe('✕');
      expect(page.button('Remove player 2').textContent).toBe('✕');
      expect(page.button('Remove player 3')).toBeUndefined();

      await press(page.button('+ Add a player'));
      expect(page.all('input')).toHaveLength(3);
      expect(page.button('+ Add a player')).toBeDefined();
      await press(page.button('+ Add a player'));
      expect(page.all('input')).toHaveLength(4);
      expect(document.activeElement).toBe(page.named('Player 4 first name'));
      expect(page.button('+ Add a player')).toBeUndefined();
      expect(page.button('Remove player 4')).toBeDefined();
    });

    it('changes only the name typed into, and removes only the player asked for', async () => {
      const page = await open();
      await press(page.button('+ Add a player'));
      await press(page.button('+ Add a player'));
      await type(page.named('Player 1 first name'), 'Ann');
      await type(page.named('Player 2 first name'), 'Bo');
      await type(page.named('Player 3 first name'), 'Cy');
      expect(page.all('input').map((box) => (box as HTMLInputElement).value)).toEqual(['Ann', 'Bo', 'Cy']);
      await press(page.button('Remove player 2'));
      expect(page.all('input').map((box) => (box as HTMLInputElement).value)).toEqual(['Ann', 'Cy']);
      await press(page.button('Remove player 1'));
      expect(page.all('input').map((box) => (box as HTMLInputElement).value)).toEqual(['Cy']);
      expect(page.button('Remove player 1')).toBeUndefined();
    });

    it('offers the four ways to play as radios, Race chosen, with one Tab stop on the chosen one', async () => {
      const page = await open();
      const group = page.one('[role="radiogroup"]')!;
      expect(group.getAttribute('aria-label')).toBe('How to play');
      expect(style(group)).toBe(CARD);
      expect(group.firstElementChild!.textContent).toBe('How to play');
      expect(style(group.firstElementChild)).toBe(BOLD);
      const radios = page.all('[role="radio"]');
      expect(labels(radios)).toEqual([
        'Together: Everyone shares one card.',
        'Race: Each player gets a card. First to a line wins.',
        'Race another car: One car reads its code to the other, so both cars play the same cards.',
        "That's my house: Take turns claiming the next house.",
      ]);
      expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
      expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '0', '-1', '-1']);
      expect(texts(radios.map((radio) => radio.children[0]))).toEqual(['○ Together', '● Race', '○ Race another car', "○ That's my house"]);
      expect(texts(radios.map((radio) => radio.children[1]))).toEqual([
        'Everyone shares one card.', 'Each player gets a card. First to a line wins.',
        'One car reads its code to the other, so both cars play the same cards.', 'Take turns claiming the next house.',
      ]);
      const look = (color: string) => `min-height: 56px; ${radius(14)} ${W1} ${color} padding: 12px 12px 12px 12px; gap: 2px;`;
      expect(radios.map(style)).toEqual([look(LINE), look(GLOW), look(LINE), look(LINE)]);
      expect(style(radios[0].children[0])).toBe(BOLD);
      expect(style(radios[0].children[1])).toBe(DIM);
    });

    it('picks a way to play on a tap', async () => {
      const page = await open();
      await press(page.all('[role="radio"]')[3]);
      expect(page.all('[role="radio"]').map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'true']);
      expect(page.all('[role="radio"]').map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '-1', '-1', '0']);
      expect(page.all('[role="radio"]')[3].children[0].textContent).toBe("● That's my house");
      expect(document.activeElement).toBe(document.body);
    });

    it('picks a way to play with Space, without scrolling the page', async () => {
      const page = await open();
      const pressed = await key(page.all('[role="radio"]')[0], ' ');
      expect(pressed.defaultPrevented).toBe(true);
      expect(page.all('[role="radio"]').map((radio) => radio.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'false']);
      expect(document.activeElement).toBe(document.body);
    });

    it.each([['ArrowDown', 1, 2], ['ArrowRight', 1, 2], ['ArrowUp', 1, 0], ['ArrowLeft', 1, 0], ['ArrowDown', 3, 0], ['ArrowRight', 3, 0], ['ArrowUp', 0, 3], ['ArrowLeft', 0, 3]])(
      '%s on way %i picks and focuses way %i',
      async (name, from, to) => {
        const page = await open();
        const pressed = await key(page.all('[role="radio"]')[from], name);
        expect(pressed.defaultPrevented).toBe(true);
        const radios = page.all('[role="radio"]');
        expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([0, 1, 2, 3].map((i) => String(i === to)));
        expect(document.activeElement).toBe(radios[to]);
      },
    );

    it.each(['a', 'Tab', 'Home'])('leaves the %s key alone on a way to play', async (name) => {
      const page = await open();
      const pressed = await key(page.all('[role="radio"]')[0], name);
      expect(pressed.defaultPrevented).toBe(false);
      expect(page.all('[role="radio"]').map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
      expect(document.activeElement).toBe(document.body);
    });

    it('offers the two card sizes, 3 × 3 chosen, for every way to play but That\'s my house', async () => {
      const page = await open();
      const sizes = page.named('Card size');
      expect(sizes.getAttribute('role')).toBe('group');
      expect(style(sizes)).toBe('flex-direction: row; gap: 10px; flex-wrap: nowrap;');
      const [easy, hard] = [...sizes.children];
      expect(texts([easy, hard])).toEqual(['3 × 3 · Easier', '4 × 4 · Harder']);
      expect([easy, hard].map((el) => el.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
      expect(style(easy)).toBe(`${BUTTON} ${GLOW} background-color: rgb(8, 11, 20); flex: 1 1 0%;`);
      expect(style(hard)).toBe(`${PLAIN_BUTTON} flex: 1 1 0%;`);
      await press(hard);
      expect([...page.named('Card size').children].map((el) => el.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      await press(page.button('3 × 3 · Easier'));
      expect([...page.named('Card size').children].map((el) => el.getAttribute('aria-pressed'))).toEqual(['true', 'false']);

      for (const way of [0, 2]) {
        await press(page.all('[role="radio"]')[way]);
        expect(page.one('[aria-label="Card size"]')).not.toBeNull();
      }
      await press(page.all('[role="radio"]')[3]);
      expect(page.one('[aria-label="Card size"]')).toBeNull();
    });

    it('shows no code unless racing another car', async () => {
      const page = await open();
      for (const way of [0, 1, 3]) {
        await press(page.all('[role="radio"]')[way]);
        expect(page.id('hunt-code')).toBeNull();
      }
    });

    it('shows this car\'s code to read out, with the card size on its end, and a box for the other car\'s', async () => {
      const page = await open();
      await press(page.all('[role="radio"]')[2]);
      const code = page.id('hunt-code')!;
      expect(style(code)).toBe(CARD);
      expect(texts(code.children)).toEqual([
        'Your code', 'ABCD3', 'Read it to the other car, or type theirs. Only one car types a code. Player 1 in each car gets the same card.', '',
        'Playing on your code. The other car types it.',
      ]);
      expect(style(code.children[0])).toBe(DIM);
      expect(code.children[1].getAttribute('aria-label')).toBe('Your code: A B C D 3');
      expect(style(code.children[1])).toBe('color: rgb(201, 154, 58); font-size: 36px; font-weight: 700; letter-spacing: 6px;');
      expect(style(code.children[2])).toBe(DIM);
      const box = code.querySelector('input')!;
      expect(box.getAttribute('placeholder')).toBe('Their code');
      expect(box.getAttribute('aria-label')).toBe("The other car's code");
      expect(box.getAttribute('autocapitalize')).toBe('characters');
      expect(box.getAttribute('autocomplete')).toBe('off');
      expect(box.getAttribute('autocorrect')).toBe('off');
      expect(style(box)).toBe(`--placeholderTextColor: #8b96b0; min-height: 56px; ${INPUT} font-size: 22px; letter-spacing: 4px; padding-right: 14px; padding-left: 14px;`);
      expect(page.id('hunt-code-used')).toBe(code.children[4]);
      expect(style(code.children[4])).toBe(TEXT);

      await press(page.button('4 × 4 · Harder'));
      expect(page.id('hunt-code')!.children[1].textContent).toBe('ABCD4');
      expect(page.id('hunt-code')!.children[1].getAttribute('aria-label')).toBe('Your code: A B C D 4');
    });

    it('cleans the other car\'s code as it is typed, and plays on it, at its size, once it is whole', async () => {
      const page = await open();
      await press(page.all('[role="radio"]')[2]);
      const box = page.named("The other car's code") as HTMLInputElement;
      await type(box, 'wx-yz');
      expect(box.value).toBe('WXYZ');
      expect(page.id('hunt-code-used')!.textContent).toBe('Playing on your code. The other car types it.');
      expect(page.one('[aria-label="Card size"]')).not.toBeNull();

      await type(box, 'wxyz4!');
      expect(box.value).toBe('WXYZ4');
      expect(page.id('hunt-code-used')!.textContent).toBe("Playing on their code, 4 × 4. They don't type yours.");
      expect(page.one('[aria-label="Card size"]')).toBeNull();
      expect(page.id('hunt-code')!.children[1].textContent).toBe('ABCD3');

      await type(box, 'wxyz3');
      expect(page.id('hunt-code-used')!.textContent).toBe("Playing on their code, 3 × 3. They don't type yours.");
    });

    it('goes back to this car\'s code and the card sizes when the way to play is no longer the car race', async () => {
      const page = await open();
      await press(page.all('[role="radio"]')[2]);
      await type(page.named("The other car's code"), 'WXYZ4');
      await press(page.all('[role="radio"]')[1]);
      expect(page.one('[aria-label="Card size"]')).not.toBeNull();
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.button('Start the hunt'));
      expect(saved()).toEqual([['light-hunt', newHunt('race', 3, 'ABCD3', ['Ann'])]]);
    });

    it('asks for a player before starting, as an alert, and keeps nothing', async () => {
      const page = await open();
      expect(page.one('[role="alert"]')).toBeNull();
      const start = page.button('Start the hunt');
      expect(style(start)).toBe(PRIMARY_BUTTON);
      expect(page.body().lastElementChild).toBe(start);
      await type(page.named('Player 1 first name'), '   ');
      await press(start);
      const alert = page.one('[role="alert"]')!;
      expect(alert.textContent).toBe('Add at least one player.');
      expect(style(alert)).toBe('color: rgb(214, 90, 90); font-size: 15px;');
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(page.id('hunt-card')).toBeNull();
    });

    it('asks for a whole code before starting a car race on a half-typed one', async () => {
      const page = await open();
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.all('[role="radio"]')[2]);
      await type(page.named("The other car's code"), 'WX');
      await press(page.button('Start the hunt'));
      expect(page.one('[role="alert"]')!.textContent).toBe('A code has 4 letters and a 3 or 4, like ABCD3.');
      expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('ignores a half-typed code once the way to play is no longer the car race', async () => {
      const page = await open();
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.all('[role="radio"]')[2]);
      await type(page.named("The other car's code"), 'WX');
      await press(page.all('[role="radio"]')[0]);
      await press(page.button('Start the hunt'));
      expect(saved()).toEqual([['light-hunt', newHunt('together', 3, 'ABCD3', ['Ann'])]]);
    });

    it('starts a race for the named players on this phone\'s code, keeps it on the phone, and shows the first card', async () => {
      const page = await open(null, TRIP);
      await press(page.button('+ Add a player'));
      await press(page.button('+ Add a player'));
      await type(page.named('Player 1 first name'), ' Ann ');
      await type(page.named('Player 3 first name'), 'Bo');
      await press(page.button('4 × 4 · Harder'));
      await press(page.button('Start the hunt'));
      const hunt = newHunt('race', 4, 'ABCD4', ['Ann', 'Bo'], CHOICES);
      expect(saved()).toEqual([['light-hunt', hunt]]);
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(page.one('[role="heading"][aria-level="2"]')!.textContent).toBe("Ann's card");
      expect(labels(page.all('[role="checkbox"]'))).toEqual(names(hunt, 0));
    });

    it('starts a car race on this car\'s code when no code was typed', async () => {
      const page = await open();
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.all('[role="radio"]')[2]);
      await press(page.button('4 × 4 · Harder'));
      await press(page.button('Start the hunt'));
      expect(saved()).toEqual([['light-hunt', newHunt('car', 4, 'ABCD4', ['Ann'])]]);
    });

    it('starts a car race on the other car\'s code and size once theirs is typed', async () => {
      const page = await open();
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.all('[role="radio"]')[2]);
      await type(page.named("The other car's code"), 'WXYZ4');
      await press(page.button('Start the hunt'));
      expect(saved()).toEqual([['light-hunt', newHunt('car', 4, 'WXYZ4', ['Ann'])]]);
      expect(page.id('hunt-car-code')!.textContent).toBe('Racing the other car · code WXYZ4');
    });

    it('starts That\'s my house with no cards', async () => {
      const page = await open();
      await type(page.named('Player 1 first name'), 'Ann');
      await press(page.all('[role="radio"]')[3]);
      await press(page.button('Start the hunt'));
      expect(saved()).toEqual([['light-hunt', newHunt('house', 3, 'ABCD3', ['Ann'])]]);
      expect(page.id('hunt-turn')!.textContent).toBe("Ann's turn");
    });
  });

  describe('playing on a card', () => {
    const RACE = newHunt('race', 3, 'ABCD3', ['Ann', 'Bo'], CHOICES);
    const TOGETHER = newHunt('together', 4, 'ABCD4', ['Ann', 'Bo']);
    const SQUARE = `flex: 1 1 0%; aspect-ratio: 1; min-height: 56px; ${radius(12)}`;
    const SQUARE_OFF = `${SQUARE} ${W1} padding: 4px 2px 4px 2px; gap: 2px; align-items: center; justify-content: center; ${LINE} background-color: rgb(8, 11, 20);`;
    const SQUARE_ON = `${SQUARE} ${sides('width', '2px')} padding: 4px 2px 4px 2px; gap: 2px; align-items: center; justify-content: center; ${GLOW} background-color: rgba(201, 154, 58, 0.22);`;

    it('shows the first player\'s card as rows of named checkboxes, with a picture and the name in each', async () => {
      const page = await open(RACE);
      const heading = page.one('[role="heading"][aria-level="2"]')!;
      expect(heading.textContent).toBe("Ann's card");
      expect(style(heading)).toBe(BOLD);
      const card = page.id('hunt-card')!;
      expect(style(card)).toBe('gap: 6px;');
      expect(card.childElementCount).toBe(3);
      for (const row of card.children) {
        expect(style(row)).toBe('flex-direction: row; gap: 6px;');
        expect(row.childElementCount).toBe(3);
      }
      const squares = page.all('[role="checkbox"]');
      expect(labels(squares)).toEqual(names(RACE, 0));
      expect(squares.map((square) => square.getAttribute('aria-checked'))).toEqual(Array(9).fill('false'));
      expect(squares.map((square) => square.parentElement)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2].map((row) => card.children[row]));
      const first = item(RACE.cards[0][0])!;
      expect(style(squares[0])).toBe(SQUARE_OFF);
      expect(squares[0].childElementCount).toBe(2);
      const [picture, name] = [...squares[0].children];
      expect(picture.textContent).toBe(first.picture);
      expect(picture.getAttribute('aria-hidden')).toBe('true');
      expect(style(picture)).toBe('font-size: 34px; line-height: 41px; opacity: 1;');
      expect(name.textContent).toBe(first.name);
      expect(name.getAttribute('aria-hidden')).toBe('true');
      expect(style(name)).toBe('-webkit-line-clamp: 2; color: rgb(207, 214, 230); font-size: 13px; line-height: 16px; text-align: center;');
      expect(page.id('hunt-car-code')).toBeNull();
      expect(page.id('hunt-winner')).toBeNull();
      expect(page.body().lastElementChild).toBe(page.button('Finish the hunt'));
    });

    it('draws a 4 × 4 card with smaller pictures and names', async () => {
      const page = await open(TOGETHER);
      const squares = page.all('[role="checkbox"]');
      expect(page.id('hunt-card')!.childElementCount).toBe(4);
      expect(labels(squares)).toEqual(names(TOGETHER, 0));
      expect(style(squares[5].children[0])).toBe('font-size: 26px; line-height: 31px; opacity: 1;');
      expect(style(squares[5].children[1])).toBe('-webkit-line-clamp: 2; color: rgb(207, 214, 230); font-size: 12px; line-height: 15px; text-align: center;');
    });

    it('shrinks the pictures and names to fit a narrow card once it is measured', async () => {
      const page = await open(RACE);
      const card = page.id('hunt-card')!;
      Object.defineProperty(card, 'offsetWidth', { value: 200 });
      act(() => resized([{ target: card }]));
      await flush();
      const squares = page.all('[role="checkbox"]');
      const longest = Math.max(...names(RACE, 0).map((name) => Math.max(...name.split(' ').map((word) => word.length))));
      expect(longest).toBeGreaterThan(8);
      const tight = squares[names(RACE, 0).findIndex((name) => name.split(' ').some((word) => word.length === longest))];
      expect(style(tight.children[0])).toBe('font-size: 13px; line-height: 16px; opacity: 1;');
      expect((tight.children[1] as HTMLElement).style.fontSize).toBe(`${Math.max(10, Math.min(13, Math.floor(54.666 / (0.56 * longest))))}px`);
      expect((tight.children[1] as HTMLElement).style.fontSize).not.toBe('13px');
    });

    it('names a square it does not know "Unknown", with no picture or name shown', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const odd = { ...RACE, cards: [['no-such-thing', ...RACE.cards[0].slice(1)], RACE.cards[1]] };
      client.setQueryData(['light-hunt'], odd);
      const page = await open(null, null, client);
      const card = page.id('hunt-card')!;
      Object.defineProperty(card, 'offsetWidth', { value: 120 });
      act(() => resized([{ target: card }]));
      await flush();
      const [unknown, known] = page.all('[role="checkbox"]');
      expect(unknown.getAttribute('aria-label')).toBe('Unknown');
      expect(unknown.textContent).toBe('');
      expect((unknown.children[1] as HTMLElement).style.fontSize).toBe('13px');
      expect(known.getAttribute('aria-label')).toBe(names(RACE, 0)[1]);
    });

    it('marks a square on a tap, shows it ticked and gold, keeps it on the phone, and unmarks it on the next tap', async () => {
      const page = await open(RACE);
      await press(page.all('[role="checkbox"]')[4]);
      const marked = mark(RACE, 0, 4);
      expect(saved()).toEqual([['light-hunt', marked]]);
      const squares = page.all('[role="checkbox"]');
      expect(squares.map((square) => square.getAttribute('aria-checked'))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => String(i === 4)));
      expect(style(squares[4])).toBe(SQUARE_ON);
      expect(style(squares[3])).toBe(SQUARE_OFF);
      expect(squares[4].childElementCount).toBe(3);
      expect(squares[3].childElementCount).toBe(2);
      expect((squares[4].children[0] as HTMLElement).style.opacity).toBe('0.55');
      const tick = squares[4].children[2];
      expect(tick.textContent).toBe('✓');
      expect(tick.getAttribute('aria-hidden')).toBe('true');
      expect(style(tick)).toBe('position: absolute; top: 4px; right: 4px; color: rgb(201, 154, 58); font-size: 13px; font-weight: 700; line-height: 16px;');

      await press(page.all('[role="checkbox"]')[4]);
      expect(lastSaved()).toEqual(['light-hunt', RACE]);
      expect(page.all('[role="checkbox"]')[4].getAttribute('aria-checked')).toBe('false');
    });

    it('marks a square with Space, without scrolling the page, and leaves other keys alone', async () => {
      const page = await open(RACE);
      const other = await key(page.all('[role="checkbox"]')[2], 'a');
      expect(other.defaultPrevented).toBe(false);
      expect(storage.setItem).not.toHaveBeenCalled();
      const space = await key(page.all('[role="checkbox"]')[2], ' ');
      expect(space.defaultPrevented).toBe(true);
      expect(saved()).toEqual([['light-hunt', mark(RACE, 0, 2)]]);
      expect(page.all('[role="checkbox"]')[2].getAttribute('aria-checked')).toBe('true');
    });

    it('lets each player in a race see their own card, and marks land on the card shown', async () => {
      const page = await open(RACE);
      const whose = page.named('Whose card');
      expect(whose.getAttribute('role')).toBe('group');
      expect(style(whose)).toBe('flex-direction: row; flex-wrap: wrap; gap: 10px;');
      expect(texts(whose.children)).toEqual(['Ann', 'Bo']);
      expect(labels(whose.children)).toEqual(["Ann's card", "Bo's card"]);
      expect([...whose.children].map((el) => el.getAttribute('aria-pressed'))).toEqual(['true', 'false']);

      await press(page.button("Bo's card"));
      expect([...page.named('Whose card').children].map((el) => el.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      expect(page.one('[role="heading"][aria-level="2"]')!.textContent).toBe("Bo's card");
      expect(labels(page.all('[role="checkbox"]'))).toEqual(names(RACE, 1));
      await press(page.all('[role="checkbox"]')[0]);
      expect(saved()).toEqual([['light-hunt', mark(RACE, 1, 0)]]);

      await press(page.button("Ann's card"));
      expect(page.one('[role="heading"][aria-level="2"]')!.textContent).toBe("Ann's card");
      expect(page.all('[role="checkbox"]')[0].getAttribute('aria-checked')).toBe('false');
    });

    it('shows one shared card, with nobody to choose, when playing together', async () => {
      const page = await open(TOGETHER);
      expect(page.one('[aria-label="Whose card"]')).toBeNull();
      expect(page.one('[role="heading"][aria-level="2"]')!.textContent).toBe("Everyone's card");
      expect(page.id('hunt-car-code')).toBeNull();
    });

    it('shows nobody to choose in a race with one player', async () => {
      const page = await open(newHunt('race', 3, 'ABCD3', ['Ann']));
      expect(page.one('[aria-label="Whose card"]')).toBeNull();
      expect(page.one('[role="heading"][aria-level="2"]')!.textContent).toBe("Ann's card");
    });

    it('shows the code both cars play on in a car race, above the players', async () => {
      const page = await open(newHunt('car', 3, 'WXYZ3', ['Ann', 'Bo']));
      const code = page.id('hunt-car-code')!;
      expect(code.textContent).toBe('Racing the other car · code WXYZ3');
      expect(style(code)).toBe(DIM);
      expect(page.body().children[1]).toBe(code);
      expect(page.body().children[2]).toBe(page.named('Whose card'));
    });

    it('falls back to the last card when the game changes to one with fewer cards', async () => {
      const page = await open(RACE);
      await press(page.button("Bo's card"));
      const solo = newHunt('race', 3, 'ABCD3', ['Cy']);
      act(() => void page.client.setQueryData(['light-hunt'], solo));
      await flush();
      expect(page.one('[role="heading"][aria-level="2"]')!.textContent).toBe("Cy's card");
      expect(labels(page.all('[role="checkbox"]'))).toEqual(names(solo, 0));
    });

    it('has an empty, polite status region for cheers, and announces nothing, until a line is made', async () => {
      const page = await open(RACE);
      const cheers = page.id('hunt-cheers')!;
      expect(cheers.getAttribute('role')).toBe('status');
      expect(cheers.getAttribute('aria-live')).toBe('polite');
      expect(cheers.childElementCount).toBe(0);
      expect(announce).toHaveBeenLastCalledWith(null, undefined);
      await press(page.all('[role="checkbox"]')[0]);
      await press(page.all('[role="checkbox"]')[1]);
      expect(page.id('hunt-cheer')).toBeNull();
      expect(announce).toHaveBeenLastCalledWith(null, undefined);
      expect(announce.mock.calls.every(([message]) => message === null)).toBe(true);
    });

    it('cheers the winner of a race at their first line, names them above the card, and keeps the win on the phone', async () => {
      const two = mark(mark(RACE, 0, 0), 0, 1);
      const page = await open(two);
      expect(page.id('hunt-winner')).toBeNull();
      await press(page.all('[role="checkbox"]')[2]);
      const won = mark(two, 0, 2);
      expect(won.winner).toBe(0);
      expect(saved()).toEqual([['light-hunt', won]]);
      const cheer = page.id('hunt-cheer')!;
      expect(cheer.textContent).toBe('Ann wins! First line.');
      expect(style(cheer)).toBe('color: rgb(201, 154, 58); font-size: 24px; font-weight: 700; text-align: center;');
      expect(page.id('hunt-cheers')!.textContent).toBe('Ann wins! First line.');
      expect(style(cheer.parentElement)).toBe(`background-color: rgb(8, 11, 20); ${W1} ${radius(16)} padding: 16px 16px 16px 16px; gap: 10px; ${GLOW} transform: scale(1);`);
      expect(announce).toHaveBeenLastCalledWith('Ann wins! First line.', 1);
      const winner = page.id('hunt-winner')!;
      expect(winner.textContent).toBe('🏆 Ann got the first line');
      expect(style(winner)).toBe('font-size: 17px; line-height: 24px; color: rgb(201, 154, 58); font-weight: 700;');
      expect(winner.nextElementSibling).toBe(page.one('[role="heading"][aria-level="2"]'));
    });

    it('cheers the second player by name when they win', async () => {
      const two = mark(mark(RACE, 1, 0), 1, 3);
      const page = await open(two);
      await press(page.button("Bo's card"));
      await press(page.all('[role="checkbox"]')[6]);
      expect(page.id('hunt-cheer')!.textContent).toBe('Bo wins! First line.');
      expect(page.id('hunt-winner')!.textContent).toBe('🏆 Bo got the first line');
    });

    it('cheers a later line by the card\'s owner, counts each cheer, and drops the cheer on a tap that makes no line', async () => {
      const lined = mark(mark(mark(mark(mark(RACE, 0, 0), 0, 1), 0, 2), 0, 3), 0, 4);
      expect(lined.winner).toBe(0);
      const page = await open(lined);
      expect(page.id('hunt-winner')!.textContent).toBe('🏆 Ann got the first line');
      await press(page.all('[role="checkbox"]')[5]);
      expect(page.id('hunt-cheer')!.textContent).toBe('Ann got a line!');
      expect(announce).toHaveBeenLastCalledWith('Ann got a line!', 1);
      await press(page.all('[role="checkbox"]')[6]);
      expect(page.id('hunt-cheer')!.textContent).toBe('Ann got a line!');
      expect(announce).toHaveBeenLastCalledWith('Ann got a line!', 2);
      await press(page.all('[role="checkbox"]')[7]);
      expect(page.id('hunt-cheer')!.textContent).toBe('Ann got a line!');
      expect(announce).toHaveBeenLastCalledWith('Ann got a line!', 3);

      await press(page.all('[role="checkbox"]')[7]);
      expect(page.id('hunt-cheer')).toBeNull();
      expect(announce).toHaveBeenLastCalledWith(null, undefined);
      await press(page.all('[role="checkbox"]')[7]);
      expect(announce).toHaveBeenLastCalledWith('Ann got a line!', 1);
    });

    it('cheers another player\'s line without making them the winner', async () => {
      const lined = mark(mark(mark(mark(mark(RACE, 0, 0), 0, 1), 0, 2), 1, 0), 1, 1);
      const page = await open(lined);
      await press(page.button("Bo's card"));
      await press(page.all('[role="checkbox"]')[2]);
      expect(page.id('hunt-cheer')!.textContent).toBe('Bo got a line!');
      expect(page.id('hunt-winner')!.textContent).toBe('🏆 Ann got the first line');
    });

    it('drops the cheer when another card is chosen', async () => {
      const two = mark(mark(RACE, 0, 0), 0, 1);
      const page = await open(two);
      await press(page.all('[role="checkbox"]')[2]);
      expect(page.id('hunt-cheer')).not.toBeNull();
      await press(page.button("Bo's card"));
      expect(page.id('hunt-cheer')).toBeNull();
      expect(announce).toHaveBeenLastCalledWith(null, undefined);
    });

    it('cheers "A line!" with no winner when playing together', async () => {
      const three = mark(mark(mark(TOGETHER, 0, 0), 0, 1), 0, 2);
      const page = await open(three);
      await press(page.all('[role="checkbox"]')[3]);
      expect(page.id('hunt-cheer')!.textContent).toBe('A line!');
      expect(announce).toHaveBeenLastCalledWith('A line!', 1);
      expect(page.id('hunt-winner')).toBeNull();
    });

    it('pops a cheer from a little smaller over 200 ms', async () => {
      const made: number[] = [];
      const Value = Animated.Value;
      jest.spyOn(Animated, 'Value').mockImplementation(((start: number) => {
        made.push(start);
        return new Value(start);
      }) as never);
      const timing = jest.spyOn(Animated, 'timing');
      const page = await open(mark(mark(RACE, 0, 0), 0, 1));
      expect(made).toEqual([]);
      await press(page.all('[role="checkbox"]')[2]);
      expect(made).toEqual([0.85]);
      expect(timing.mock.calls.map((call) => call[1])).toEqual([{ toValue: 1, duration: 200, useNativeDriver: false }]);
      expect(timing.mock.calls[0][0]).toBe((Animated.Value as unknown as jest.Mock).mock.results[0].value);
    });

    it('keeps a cheer still with reduced motion, and pops it once motion is allowed again', async () => {
      reducedMotion.mockReturnValue(true);
      const made: number[] = [];
      const Value = Animated.Value;
      jest.spyOn(Animated, 'Value').mockImplementation(((start: number) => {
        made.push(start);
        return new Value(start);
      }) as never);
      const timing = jest.spyOn(Animated, 'timing');
      const page = await open(mark(mark(RACE, 0, 0), 0, 1));
      await press(page.all('[role="checkbox"]')[2]);
      expect(made).toEqual([1]);
      expect(timing).not.toHaveBeenCalled();
      expect((page.id('hunt-cheer')!.parentElement as HTMLElement).style.transform).toBe('scale(1)');

      reducedMotion.mockReturnValue(false);
      await page.again();
      expect(timing).toHaveBeenCalledTimes(1);
    });

    it('finishes the hunt with the trip\'s displays to pick from, and keeps that on the phone', async () => {
      const page = await open(newHunt('race', 3, 'ABCD3', ['Ann']), TRIP);
      await press(page.button('Finish the hunt'));
      const done = finish(newHunt('race', 3, 'ABCD3', ['Ann']), STOPS);
      expect(done.choices).toEqual(CHOICES);
      expect(saved()).toEqual([['light-hunt', done]]);
      expect(page.id('hunt-card')).toBeNull();
      expect(texts(page.all('[role="radio"]'))).toEqual(['Candy Lane', 'Gumdrop House']);
    });

    it('finishes with the displays kept at the start when the trip has ended', async () => {
      const page = await open(RACE);
      await press(page.button('Finish the hunt'));
      expect(saved()).toEqual([['light-hunt', { ...RACE, ended: true }]]);
    });

    it('plays on without a trip when the kept trip cannot be read', async () => {
      const page = await open(RACE, 'not a trip');
      await press(page.button('Finish the hunt'));
      expect(saved()).toEqual([['light-hunt', { ...RACE, ended: true }]]);
    });
  });

  describe('playing That\'s my house', () => {
    const HOUSE = newHunt('house', 3, 'ABCD3', ['Ann', 'Bo']);

    it('says whose turn it is and lists what each player has claimed, with no card and no Undo yet', async () => {
      const page = await open(HOUSE);
      const turn = page.body().children[1];
      expect(style(turn)).toBe(CARD);
      expect(texts(turn.children)).toEqual(["That's my house", "Ann's turn", 'Ann claims the next lit house.']);
      expect(style(turn.children[0])).toBe(DIM);
      expect(turn.children[1]).toBe(page.id('hunt-turn'));
      expect(turn.children[1].getAttribute('aria-live')).toBe('polite');
      expect(style(turn.children[1])).toBe('color: rgb(201, 154, 58); font-size: 30px; font-weight: 700; line-height: 36px;');
      expect(style(turn.children[2])).toBe(TEXT);
      const claim = page.button('Ann claims it: the next house');
      expect(claim.textContent).toBe('Ann claims it');
      expect(style(claim)).toBe(PRIMARY_BUTTON);
      expect(page.all('[role="button"]').map((el) => el.textContent)).toEqual(['Back', 'Ann claims it', 'Finish the hunt']);
      const list = page.one('[role="list"]')!;
      expect(list.getAttribute('aria-label')).toBe('Houses claimed');
      expect(style(list)).toBe(CARD);
      expect(texts(list.querySelectorAll('[role="listitem"]'))).toEqual(['Ann: 0 houses', 'Bo: 0 houses']);
      expect(style(list.firstElementChild)).toBe(TEXT);
      expect(page.id('hunt-card')).toBeNull();
      expect(page.id('hunt-cheers')).toBeNull();
      expect(page.body().lastElementChild).toBe(page.button('Finish the hunt'));
    });

    it('gives the house to the player whose turn it is, passes the turn on, and offers to undo that claim', async () => {
      const page = await open(HOUSE);
      await press(page.button('Ann claims it: the next house'));
      const claimed = claimHouse(HOUSE);
      expect(saved()).toEqual([['light-hunt', claimed]]);
      expect(page.id('hunt-turn')!.textContent).toBe("Bo's turn");
      expect(page.body().children[1].lastElementChild!.textContent).toBe('Bo claims the next lit house.');
      expect(page.button('Bo claims it: the next house').textContent).toBe('Bo claims it');
      expect(texts(page.all('[role="listitem"]'))).toEqual(['Ann: 1 house', 'Bo: 0 houses']);
      const undo = page.button("Undo Ann's last claim");
      expect(undo.textContent).toBe('Undo');
      expect(undo.previousElementSibling).toBe(page.button('Bo claims it: the next house'));

      await press(page.button('Bo claims it: the next house'));
      await press(page.button('Ann claims it: the next house'));
      expect(texts(page.all('[role="listitem"]'))).toEqual(['Ann: 2 houses', 'Bo: 1 house']);
      expect(page.button("Undo Ann's last claim")).toBeDefined();
    });

    it('takes back the last claim and the turn with it', async () => {
      const page = await open(claimHouse(HOUSE));
      await press(page.button("Undo Ann's last claim"));
      expect(saved()).toEqual([['light-hunt', HOUSE]]);
      expect(page.id('hunt-turn')!.textContent).toBe("Ann's turn");
      expect(page.all('[role="button"]').map((el) => el.textContent)).toEqual(['Back', 'Ann claims it', 'Finish the hunt']);
    });

    it('finishes from here too', async () => {
      const page = await open(claimHouse(HOUSE), TRIP);
      await press(page.button('Finish the hunt'));
      expect(saved()).toEqual([['light-hunt', finish(claimHouse(HOUSE), STOPS)]]);
      expect(page.container.textContent).toContain('Pick a favorite stop');
    });
  });

  describe('the end', () => {
    const ended = (hunt: Hunt, choices = CHOICES): Hunt => ({ ...hunt, choices, ended: true });
    const RACE = ended(newHunt('race', 3, 'ABCD3', ['Ann', 'Bo']));
    const CHIP = `min-height: 56px; ${radius(999)} ${W1}`;
    const CHIP_OFF = `${CHIP} ${LINE} background-color: rgb(8, 11, 20); padding-right: 14px; padding-left: 14px; justify-content: center;`;
    const CHIP_ON = `${CHIP} ${GLOW} background-color: rgba(201, 154, 58, 0.22); padding-right: 14px; padding-left: 14px; justify-content: center;`;

    it('asks each player for a favorite stop, with nothing picked, no star button, and the two ways on', async () => {
      const page = await open(RACE);
      const heading = page.one('[role="heading"][aria-level="2"]')!;
      expect(heading.textContent).toBe('Pick a favorite stop');
      expect(style(heading)).toBe(BOLD);
      expect(page.body().children[1]).toBe(heading);
      const groups = page.all('[role="radiogroup"]');
      expect(labels(groups)).toEqual(["Ann's favorite", "Bo's favorite"]);
      expect(style(groups[0])).toBe(CARD);
      expect(groups[0].children[0].textContent).toBe('Ann');
      expect(style(groups[0].children[0])).toBe(BOLD);
      expect(style(groups[0].children[1])).toBe('flex-direction: row; flex-wrap: wrap; gap: 10px;');
      for (const group of groups) {
        const radios = [...group.querySelectorAll('[role="radio"]')];
        expect(texts(radios)).toEqual(['Candy Lane', 'Gumdrop House']);
        expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'false']);
        expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['0', '-1']);
        expect(radios.map(style)).toEqual([CHIP_OFF, CHIP_OFF]);
        expect(style(radios[0].firstElementChild)).toBe('color: rgb(207, 214, 230); font-size: 16px;');
      }
      expect(page.container.textContent).not.toContain('For the grown-up');
      expect(page.container.textContent).not.toContain('🏆');
      expect(page.one('[role="list"]')).toBeNull();
      expect(page.one('[role="status"]')).toBeNull();
      expect(page.one('[role="alert"]')).toBeNull();
      const foot = page.body().lastElementChild!;
      expect(style(foot)).toBe('flex-direction: row; gap: 10px; flex-wrap: nowrap;');
      expect(texts(foot.children)).toEqual(['Keep playing', 'New hunt']);
      expect(labels(foot.children)).toEqual([null, 'Start a new hunt']);
      expect([...foot.children].map(style)).toEqual([`${PLAIN_BUTTON} flex: 1 1 0%;`, `${PLAIN_BUTTON} flex: 1 1 0%;`]);
    });

    it('says where favorites come from when the game has no stops to pick from', async () => {
      const page = await open(ended(newHunt('race', 3, 'ABCD3', ['Ann']), []));
      const none = page.body().children[2];
      expect(none.textContent).toBe('Favorites come from a route. Start one from Tonight or the route planner next time.');
      expect(style(none)).toBe(DIM);
      expect(page.one('[role="radiogroup"]')).toBeNull();
      expect(page.container.textContent).not.toContain('For the grown-up');
    });

    it('names the winner of a race above the favorites', async () => {
      const page = await open({ ...RACE, winner: 0 });
      const winner = page.body().children[1];
      expect(winner.textContent).toBe('🏆 Ann got the first line');
      expect(style(winner)).toBe('font-size: 17px; line-height: 24px; color: rgb(201, 154, 58); font-weight: 700;');
      expect(page.one('[role="list"]')).toBeNull();
    });

    it('names the second player when they won', async () => {
      const page = await open({ ...RACE, winner: 1 });
      expect(page.body().children[1].textContent).toBe('🏆 Bo got the first line');
    });

    it('lists the houses each player claimed after That\'s my house, and no winner', async () => {
      const house = ended({ ...newHunt('house', 3, 'ABCD3', ['Ann', 'Bo']), houses: [1, 2], winner: 0 });
      const page = await open(house);
      const list = page.body().children[1];
      expect(list.getAttribute('role')).toBe('list');
      expect(list.getAttribute('aria-label')).toBe('Houses claimed');
      expect(style(list)).toBe(CARD);
      expect(texts(list.querySelectorAll('[role="listitem"]'))).toEqual(['Ann: 1 house', 'Bo: 2 houses']);
      expect(style(list.firstElementChild)).toBe(TEXT);
      expect(page.container.textContent).not.toContain('🏆');
    });

    it('picks a favorite on a tap, stars it gold, moves the Tab stop to it, and unpicks it on the next tap', async () => {
      const page = await open(RACE);
      const radio = (player: number, choice: number) => page.all('[role="radiogroup"]')[player].querySelectorAll('[role="radio"]')[choice];
      await press(radio(1, 1));
      const picked = pickFavorite(RACE, 1, 'b');
      expect(saved()).toEqual([['light-hunt', picked]]);
      expect(radio(1, 1).textContent).toBe('★ Gumdrop House');
      expect(radio(1, 1).getAttribute('aria-checked')).toBe('true');
      expect(style(radio(1, 1))).toBe(CHIP_ON);
      expect([radio(1, 0), radio(1, 1)].map((el) => el.getAttribute('tabindex'))).toEqual(['-1', '0']);
      expect(radio(1, 0).textContent).toBe('Candy Lane');
      expect([radio(0, 0), radio(0, 1)].map((el) => el.getAttribute('aria-checked'))).toEqual(['false', 'false']);
      expect([radio(0, 0), radio(0, 1)].map((el) => el.getAttribute('tabindex'))).toEqual(['0', '-1']);
      expect(document.activeElement).toBe(document.body);

      await press(radio(1, 1));
      expect(lastSaved()).toEqual(['light-hunt', RACE]);
      expect(radio(1, 1).getAttribute('aria-checked')).toBe('false');
    });

    it('keeps the Tab stop on the first stop when the kept favorite is no longer one of the stops', async () => {
      const page = await open({ ...RACE, favorites: ['gone', 'a'] });
      const tabs = (player: number) => [...page.all('[role="radiogroup"]')[player].querySelectorAll('[role="radio"]')].map((el) => el.getAttribute('tabindex'));
      expect(tabs(0)).toEqual(['0', '-1']);
      expect(tabs(1)).toEqual(['0', '-1']);
    });

    it('picks and unpicks a favorite with Space, without scrolling the page', async () => {
      const page = await open(RACE);
      const first = () => page.all('[role="radio"]')[0];
      expect((await key(first(), ' ')).defaultPrevented).toBe(true);
      expect(saved()).toEqual([['light-hunt', pickFavorite(RACE, 0, 'a')]]);
      expect((await key(first(), ' ')).defaultPrevented).toBe(true);
      expect(lastSaved()).toEqual(['light-hunt', RACE]);
      expect(document.activeElement).toBe(document.body);
    });

    it.each([['ArrowRight', 0, 1], ['ArrowDown', 1, 0], ['ArrowLeft', 0, 1], ['ArrowUp', 1, 0]])('%s on stop %i picks and focuses stop %i, for that player only', async (name, from, to) => {
      const page = await open(RACE);
      const radios = () => [...page.all('[role="radiogroup"]')[1].querySelectorAll('[role="radio"]')];
      expect((await key(radios()[from], name)).defaultPrevented).toBe(true);
      expect(saved()).toEqual([['light-hunt', pickFavorite(RACE, 1, CHOICES[to].id)]]);
      expect(document.activeElement).toBe(radios()[to]);
      expect(radios()[to].getAttribute('aria-checked')).toBe('true');
    });

    it('leaves other keys alone on a favorite', async () => {
      const page = await open(RACE);
      expect((await key(page.all('[role="radio"]')[0], 'a')).defaultPrevented).toBe(false);
      expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('offers the grown-up one star button once a favorite is picked, worded for one display', async () => {
      const page = await open({ ...RACE, favorites: ['a', 'a'] });
      const card = page.body().children[4];
      expect(style(card)).toBe(CARD);
      expect(card.firstElementChild!.textContent).toBe('For the grown-up: stars go on your account, so the kids never star on their own.');
      expect(style(card.firstElementChild)).toBe(DIM);
      const button = page.button('Star the picked display on your account');
      expect(button.parentElement).toBe(card);
      expect(button.textContent).toBe('Star the favorite');
      expect(style(button)).toBe(PRIMARY_BUTTON);
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.hasAttribute('aria-disabled')).toBe(false);
    });

    it('words the star button for several displays', async () => {
      const page = await open({ ...RACE, favorites: ['a', 'b'] });
      expect(page.button('Star the 2 picked displays on your account').textContent).toBe('Star 2 favorites');
    });

    it('stars the one picked display on the grown-up\'s account, shows it busy meanwhile, then says so and rests', async () => {
      let signedIn: (value: unknown) => void = () => {};
      session.mockReturnValue(new Promise((done) => (signedIn = done)));
      star.mockResolvedValue(undefined);
      const page = await open({ ...RACE, favorites: ['a', null] });
      await press(page.button('Star the picked display on your account'));
      expect(page.button('Star the picked display on your account').getAttribute('aria-busy')).toBe('true');
      expect(star).not.toHaveBeenCalled();
      await act(async () => signedIn({ user: { id: 'grown-up' } }));
      expect(session).toHaveBeenCalledTimes(1);
      expect(star.mock.calls).toEqual([[['a'], 'grown-up']]);
      const note = page.one('[role="status"]')!;
      expect(note.textContent).toBe('Starred your favorite.');
      expect(style(note)).toBe(TEXT);
      expect(note.nextElementSibling).toBe(page.body().lastElementChild);
      expect(page.one('[role="alert"]')).toBeNull();
      const button = page.button('Star the picked display on your account');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(nav.push).not.toHaveBeenCalled();
    });

    it('says how many it starred, and readies the button again once a pick changes', async () => {
      session.mockResolvedValue({ user: { id: 'grown-up' } });
      star.mockResolvedValue(undefined);
      const page = await open({ ...RACE, favorites: ['a', 'b'] });
      await press(page.button('Star the 2 picked displays on your account'));
      expect(star.mock.calls).toEqual([[['a', 'b'], 'grown-up']]);
      expect(page.one('[role="status"]')!.textContent).toBe('Starred all 2 favorites.');

      await press(page.all('[role="radiogroup"]')[1].querySelectorAll('[role="radio"]')[1]);
      expect(page.one('[role="status"]')).toBeNull();
      const button = page.button('Star the picked display on your account');
      expect(button.hasAttribute('aria-disabled')).toBe(false);

      await press(page.all('[role="radiogroup"]')[1].querySelectorAll('[role="radio"]')[1]);
      expect(page.one('[role="status"]')!.textContent).toBe('Starred all 2 favorites.');
      expect(page.button('Star the 2 picked displays on your account').getAttribute('aria-disabled')).toBe('true');
    });

    it('sends a grown-up with no session to sign in and come back, saying nothing', async () => {
      session.mockResolvedValue(null);
      const page = await open({ ...RACE, favorites: ['a', null] });
      await press(page.button('Star the picked display on your account'));
      expect(nav.push.mock.calls).toEqual([['/login?next=%2Fhunt']]);
      expect(star).not.toHaveBeenCalled();
      expect(page.one('[role="status"]')).toBeNull();
      expect(page.one('[role="alert"]')).toBeNull();
      const button = page.button('Star the picked display on your account');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.hasAttribute('aria-disabled')).toBe(false);
    });

    it('shows why starring failed as an alert, keeps it when a pick changes, and clears it for the next try', async () => {
      session.mockResolvedValue({ user: { id: 'grown-up' } });
      star.mockRejectedValueOnce(new Error('No signal'));
      const page = await open({ ...RACE, favorites: ['a', null] });
      await press(page.button('Star the picked display on your account'));
      const alert = page.one('[role="alert"]')!;
      expect(alert.textContent).toBe('No signal');
      expect(style(alert)).toBe('color: rgb(214, 90, 90); font-size: 15px;');
      expect(page.one('[role="status"]')).toBeNull();
      const button = page.button('Star the picked display on your account');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.hasAttribute('aria-disabled')).toBe(false);

      await press(page.all('[role="radiogroup"]')[1].querySelectorAll('[role="radio"]')[1]);
      expect(page.one('[role="alert"]')!.textContent).toBe('No signal');

      let signedIn: (value: unknown) => void = () => {};
      session.mockReturnValue(new Promise((done) => (signedIn = done)));
      star.mockResolvedValue(undefined);
      await press(page.button('Star the 2 picked displays on your account'));
      expect(page.one('[role="alert"]')).toBeNull();
      await act(async () => signedIn({ user: { id: 'grown-up' } }));
      expect(page.one('[role="status"]')!.textContent).toBe('Starred all 2 favorites.');
    });

    it('shows a failure that is not an Error as it is', async () => {
      session.mockRejectedValue('offline');
      const page = await open({ ...RACE, favorites: ['a', null] });
      await press(page.button('Star the picked display on your account'));
      expect(page.one('[role="alert"]')!.textContent).toBe('offline');
    });

    it('goes back to the game on "Keep playing", keeping the picks', async () => {
      const picked = { ...RACE, favorites: ['a', null] };
      const page = await open(picked);
      await press(page.button('Keep playing'));
      expect(saved()).toEqual([['light-hunt', { ...picked, ended: false }]]);
      expect(page.id('hunt-card')).not.toBeNull();
    });

    it('forgets the game on "New hunt" and asks who is playing', async () => {
      const page = await open(RACE);
      await press(page.button('Start a new hunt'));
      expect(storage.removeItem.mock.calls).toEqual([['light-hunt']]);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(page.named('Player 1 first name')).not.toBeNull();
    });

    it('logs it when the phone cannot forget the game', async () => {
      const locked = new Error('locked');
      storage.removeItem.mockRejectedValue(locked);
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
      const page = await open(RACE);
      await press(page.button('Start a new hunt'));
      await flush();
      expect(logged.mock.calls).toEqual([['Could not keep the light hunt on this phone', locked]]);
    });
  });
});
