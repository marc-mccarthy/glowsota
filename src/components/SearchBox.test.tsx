import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type StyleProp, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import { ICON_PATHS } from '@/components/iconPaths';
import { SearchBox } from '@/components/SearchBox';
import { searchAll, type Suggestion } from '@/lib/search';
import { s } from '@/lib/theme';
import { cleanup, press, render, submit, type } from '@/testing/web';

let mockConfigured = true;
jest.mock('@/lib/search', () => ({ MIN_QUERY: 3, searchAll: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  get configured() {
    return mockConfigured;
  },
}));

const search = searchAll as jest.Mock;

const NEAR = { lng: -93.26, lat: 44.97 };
const CANDY: Suggestion = { kind: 'display', id: 'display:candy-lane', slug: 'candy-lane', label: 'Candy Lane', detail: 'Edina', lng: -93.3, lat: 44.9, zoom: 16 };
const FRANCE = { kind: 'address', id: 'address:5000 france ave s|edina 55410', label: '5000 France Ave S', detail: 'Edina 55410', lng: -93.33, lat: 44.91, zoom: 17 } as Suggestion;
const EDINA = { kind: 'place', id: 'place:edina|', label: 'Edina', detail: '', lng: -93.35, lat: 44.89, zoom: 12 } as Suggestion;
const found = (rows: Suggestion[], partial = false) => ({ rows, partial });

const LINE = 'rgb(39, 48, 79)';
const BORDER = `border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px; border-top-color: ${LINE}; border-right-color: ${LINE}; border-bottom-color: ${LINE}; border-left-color: ${LINE};`;
const radius = (px: number) => `border-top-left-radius: ${px}px; border-top-right-radius: ${px}px; border-bottom-right-radius: ${px}px; border-bottom-left-radius: ${px}px;`;
const card = (px: number, shadow = '') => `background-color: rgb(20, 27, 51); ${BORDER} ${radius(px)} overflow-x: hidden; overflow-y: hidden;${shadow}`;
const HIDDEN = 'position: absolute; width: 1px; height: 1px; overflow-x: hidden; overflow-y: hidden; opacity: 0;';
const NOTE = `padding: 12px 16px 12px 16px; line-height: 18px; border-top-width: 1px; border-top-color: ${LINE}; border-right-color: ${LINE}; border-bottom-color: ${LINE}; border-left-color: ${LINE};`;
const OPTION = 'flex-wrap: nowrap; gap: 12px; min-height: 52px; padding: 6px 14px 6px 14px;';
const NOT_WORKING = 'Search is not working right now. Check your connection and try again.';
const SHORT = 'Type at least 3 letters.';

const flush = () => act(async () => void (await jest.advanceTimersByTimeAsync(0)));

/** Lets time pass, then lets the search that started answer and the box redraw. */
async function wait(ms: number) {
  await act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  await flush();
  await flush();
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
type Props = Partial<Parameters<typeof SearchBox>[0]>;

async function draw(props: Props = {}, client = newClient()) {
  const onChoose = jest.fn();
  const ui = (more: Props = {}) => (
    <QueryClientProvider client={client}>
      <SearchBox near={NEAR} onChoose={onChoose} listHeight={300} {...props} {...more} />
    </QueryClientProvider>
  );
  const view = await render(ui());
  const box = view.container.firstElementChild as HTMLElement;
  const find = (selector: string) => box.querySelector(selector) as HTMLElement | null;
  const input = find('input') as HTMLInputElement;
  return {
    ...view, box, input, onChoose, client,
    again: (more: Props) => view.rerender(ui(more)),
    list: () => find('[role="listbox"]'),
    options: () => [...box.querySelectorAll('[role="option"]')] as HTMLElement[],
    live: () => find('[aria-live]')!,
    spinner: () => find('[role="progressbar"]'),
    clear: () => find('[aria-label="Clear search"]'),
    /** Types and waits out the pause before the search. */
    look: async (text: string) => {
      await type(input, text);
      await wait(300);
    },
    key: (name: string) => act(async () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))),
    focus: () => act(async () => input.focus()),
    blur: () => act(async () => input.blur()),
    selected: () => [...box.querySelectorAll('[role="option"]')].map((el) => el.getAttribute('aria-selected')),
  };
}

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-') && !/^r-(cursor|touchAction)-/.test(name)).sort();

/** Whether the element is drawn exactly as a plain element with this style would be. */
async function expectStyle(el: Element, style: StyleProp<ViewStyle & TextStyle>, text = false, lines?: number) {
  const { container } = await render(text ? <Text style={style} numberOfLines={lines}>x</Text> : <View style={style} />);
  const probe = container.firstElementChild!;
  expect(sheet(el)).toEqual(sheet(probe));
  expect(el.getAttribute('style')).toBe(probe.getAttribute('style'));
}

function pending() {
  let answer: (value: ReturnType<typeof found>) => void = () => {};
  let fail: (reason: Error) => void = () => {};
  search.mockReturnValueOnce(new Promise((yes, no) => ((answer = yes), (fail = no))));
  return { answer: (value: ReturnType<typeof found>) => act(async () => answer(value)), fail: (reason: Error) => act(async () => fail(reason)) };
}

const setOs = (os: string) => jest.replaceProperty(jest.requireActual('react-native-web/dist/exports/Platform').default, 'OS', os);

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
  jest.clearAllMocks();
  mockConfigured = true;
  search.mockReset();
  search.mockResolvedValue(found([CANDY, EDINA]));
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('SearchBox', () => {
  describe('the box', () => {
    it('is an empty combobox named for the map, with nothing listed', async () => {
      const { box, input, list, live, spinner, clear } = await draw();
      expect(box.getAttribute('style')).toBe(card(12));
      const row = box.firstElementChild!;
      await expectStyle(row, [s.row, { flexWrap: 'nowrap', gap: 4, paddingLeft: 14 }]);
      const icon = row.firstElementChild!;
      expect(icon.getAttribute('stroke')).toBe('#9fb0d0');
      expect(icon.querySelector('path')!.getAttribute('d')).toBe(ICON_PATHS.search);
      expect(input.value).toBe('');
      expect(input.getAttribute('role')).toBe('combobox');
      expect(input.getAttribute('aria-label')).toBe('Search the map');
      expect(input.getAttribute('placeholder')).toBe('Search a place, address or display');
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(input.getAttribute('aria-controls')).toBe('search-results');
      expect(input.getAttribute('aria-activedescendant')).toBeNull();
      expect(input.getAttribute('autocorrect')).toBe('off');
      expect(input.getAttribute('autocapitalize')).toBe('none');
      expect(input.getAttribute('enterkeyhint')).toBe('search');
      expect(input.getAttribute('style')).toBe('--placeholderTextColor: #9fb0d0; flex: 1 1 0%; min-width: 0px; height: 48px; padding-right: 8px; padding-left: 8px; color: rgb(238, 242, 255); font-size: 16px; outline-offset: -3px;');
      expect(row.children).toHaveLength(2);
      expect(spinner()).toBeNull();
      expect(clear()).toBeNull();
      expect(list()).toBeNull();
      expect(box.children).toHaveLength(2);
      expect(live().getAttribute('aria-live')).toBe('polite');
      expect(live().textContent).toBe('');
      expect(live().getAttribute('style')).toBe(HIDDEN);
      expect(sheet(live())).toEqual([]);
      await wait(1000);
      expect(search).not.toHaveBeenCalled();
    });

    it('floats over the map on phones, rounder and with a shadow', async () => {
      const { box } = await draw({ floating: true });
      expect(box.getAttribute('style')).toBe(card(24, ' box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);'));
    });

    it('takes its own name and placeholder, and keeps its list ids apart by that name', async () => {
      const { input, look, list, options } = await draw({ label: 'Stop 2 (END)', placeholder: 'Where to?' });
      expect(input.getAttribute('aria-label')).toBe('Stop 2 (END)');
      expect(input.getAttribute('placeholder')).toBe('Where to?');
      expect(input.getAttribute('aria-controls')).toBe('stop-2-end--results');
      await look('edi');
      expect(list()!.id).toBe('stop-2-end--results');
      expect(options().map((el) => el.id)).toEqual(['stop-2-end--option-0', 'stop-2-end--option-1']);
      expect(input.getAttribute('aria-activedescendant')).toBe('stop-2-end--option-0');
    });
  });

  describe('looking up', () => {
    it('waits 300 ms after typing, then searches once near the map center for the map\'s season', async () => {
      const { input, client } = await draw({ season: 'halloween' });
      await type(input, 'Edi');
      await wait(299);
      expect(search).not.toHaveBeenCalled();
      await wait(1);
      expect(search).toHaveBeenCalledTimes(1);
      expect(search).toHaveBeenCalledWith('Edi', NEAR, undefined, expect.any(AbortSignal), 'halloween');
      expect(client.getQueryData(['search', 'edi', '45.0,-93.3', 'halloween'])).toEqual(found([CANDY, EDINA]));
      await wait(1000);
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('searches without a place or a season when it has neither', async () => {
      const { look, client } = await draw({ near: null });
      await look('edi');
      expect(search).toHaveBeenCalledWith('edi', null, undefined, expect.any(AbortSignal), undefined);
      expect(client.getQueryData(['search', 'edi', null, undefined])).toEqual(found([CANDY, EDINA]));
    });

    it('starts the wait again with each letter', async () => {
      const { input } = await draw();
      await type(input, 'edi');
      await wait(200);
      await type(input, 'edin');
      await wait(100);
      expect(search).not.toHaveBeenCalled();
      await wait(199);
      expect(search).not.toHaveBeenCalled();
      await wait(1);
      expect(search).toHaveBeenCalledTimes(1);
      expect(search.mock.calls[0][0]).toBe('edin');
    });

    it('leaves out the spaces around what was typed', async () => {
      const { look, input } = await draw();
      await look('  edi ');
      expect(search.mock.calls[0][0]).toBe('edi');
      expect(input.value).toBe('  edi ');
    });

    it.each(['e', 'ed', ' ed '])('asks for 3 letters and does not search for "%s"', async (text) => {
      const { input, live, spinner, clear, list } = await draw();
      await type(input, text);
      expect(live().textContent).toBe(SHORT);
      expect(live().getAttribute('style')).toBe(NOTE);
      await expectStyle(live(), [s.dim, { paddingHorizontal: 16, paddingVertical: 12, lineHeight: 18, borderTopWidth: 1, borderColor: LINE }], true);
      await wait(1000);
      expect(search).not.toHaveBeenCalled();
      expect(live().textContent).toBe(SHORT);
      expect(spinner()).toBeNull();
      expect(clear()).not.toBeNull();
      expect(list()).toBeNull();
    });

    it('shows nothing for spaces alone, but offers to clear them', async () => {
      const { input, live, clear } = await draw();
      await type(input, '   ');
      expect(live().textContent).toBe('');
      expect(live().getAttribute('style')).toBe(HIDDEN);
      expect(clear()).not.toBeNull();
    });

    it('shows a spinner in place of the clear button until the results are in', async () => {
      const wanted = pending();
      const { input, spinner, clear, live, list, box } = await draw();
      await type(input, 'edi');
      const spin = spinner()!;
      expect(spin.getAttribute('aria-label')).toBe('Searching');
      expect(spin.getAttribute('style')).toBe('width: 44px;');
      expect([...spin.querySelectorAll('circle')].map((ring) => (ring as unknown as HTMLElement).style.stroke)).toEqual(['#9fb0d0', '#9fb0d0']);
      expect(spin.previousElementSibling).toBe(input);
      expect(clear()).toBeNull();
      expect(live().textContent).toBe('');
      await wait(300);
      expect(search).toHaveBeenCalledTimes(1);
      expect(spinner()).not.toBeNull();
      expect(clear()).toBeNull();
      expect(list()).toBeNull();
      expect(live().textContent).toBe('');
      await wanted.answer(found([CANDY]));
      await flush();
      expect(spinner()).toBeNull();
      const button = clear()!;
      expect(button.getAttribute('role')).toBe('button');
      expect(button.getAttribute('style')).toBe('width: 44px; height: 48px; align-items: center; justify-content: center;');
      expect(button.querySelector('svg')!.getAttribute('stroke')).toBe('#9fb0d0');
      expect(button.querySelector('path')!.getAttribute('d')).toBe(ICON_PATHS.close);
      expect(box.firstElementChild!.lastElementChild).toBe(button);
      expect(live().textContent).toBe('1 result');
    });

    it('lists the results under the box, the first one selected, and says how many', async () => {
      search.mockResolvedValue(found([CANDY, FRANCE, EDINA]));
      const { box, input, look, list, options, live } = await draw({ listHeight: 280 });
      await look('edi');
      expect(input.getAttribute('aria-expanded')).toBe('true');
      expect(input.getAttribute('aria-activedescendant')).toBe('search-option-0');
      const results = list()!;
      expect(box.children[1]).toBe(results);
      expect(results.id).toBe('search-results');
      expect(results.getAttribute('aria-label')).toBe('Search results');
      expect(results.getAttribute('style')).toBe(`max-height: 280px; border-top-width: 1px; border-top-color: ${LINE}; border-right-color: ${LINE}; border-bottom-color: ${LINE}; border-left-color: ${LINE};`);
      expect(results.firstElementChild!.getAttribute('style')).toBe('padding-top: 4px; padding-bottom: 4px;');
      expect(options().map((el) => el.id)).toEqual(['search-option-0', 'search-option-1', 'search-option-2']);
      expect(options().map((el) => el.getAttribute('aria-label'))).toEqual(['Candy Lane, Edina', '5000 France Ave S, Edina 55410', 'Edina']);
      expect(options().map((el) => el.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
      expect(options().map((el) => el.getAttribute('style'))).toEqual([`${OPTION} background-color: ${LINE};`, OPTION, OPTION]);
      await expectStyle(options()[1], [s.row, { flexWrap: 'nowrap', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 6 }]);
      expect(options().map((el) => el.querySelector('path')!.getAttribute('d'))).toEqual([ICON_PATHS.lights, ICON_PATHS.pin, ICON_PATHS.place]);
      expect(options().map((el) => el.querySelector('svg')!.getAttribute('stroke'))).toEqual(['#ffd166', '#9fb0d0', '#9fb0d0']);
      const words = options()[0].lastElementChild!;
      expect(words.getAttribute('style')).toBe('flex: 1 1 0%; min-width: 0px;');
      expect([...words.children].map((el) => el.textContent)).toEqual(['Candy Lane', 'Edina']);
      await expectStyle(words.children[0], [s.text, { fontWeight: '600' }], true, 1);
      await expectStyle(words.children[1], s.dim, true, 1);
      expect([...options()[2].lastElementChild!.children].map((el) => el.textContent)).toEqual(['Edina']);
      expect(live().textContent).toBe('3 results');
      expect(live().getAttribute('style')).toBe(HIDDEN);
      expect(sheet(live())).toEqual([]);
      expect(box.lastElementChild).toBe(live());
    });

    it('says when nothing was found, naming what was typed', async () => {
      search.mockResolvedValue(found([]));
      const { look, live, list, input, spinner } = await draw();
      await look(' zzz ');
      expect(live().textContent).toBe('Nothing found for “zzz”. Try a street, a city or a display name.');
      expect(live().getAttribute('style')).toBe(NOTE);
      expect(list()).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(spinner()).toBeNull();
    });

    it('says when only some results could load, and still lists them', async () => {
      search.mockResolvedValue(found([CANDY], true));
      const { look, live, options } = await draw();
      await look('edi');
      expect(live().textContent).toBe('Some results could not load. Try again in a moment.');
      expect(live().getAttribute('style')).toBe(NOTE);
      expect(options()).toHaveLength(1);
    });

    it('says when the search is not working, and stops spinning', async () => {
      search.mockRejectedValue(new Error('offline'));
      const { look, live, spinner, clear, list } = await draw();
      await look('edi');
      expect(live().textContent).toBe(NOT_WORKING);
      expect(live().getAttribute('style')).toBe(NOTE);
      expect(spinner()).toBeNull();
      expect(clear()).not.toBeNull();
      expect(list()).toBeNull();
    });

    it('drops the failure message as soon as the text changes', async () => {
      search.mockRejectedValueOnce(new Error('offline'));
      const wanted = pending();
      const { look, input, live, spinner } = await draw();
      await look('edi');
      expect(live().textContent).toBe(NOT_WORKING);
      await type(input, 'edin');
      expect(live().textContent).toBe('');
      expect(spinner()).not.toBeNull();
      await wait(300);
      await wanted.answer(found([EDINA]));
      await flush();
      expect(live().textContent).toBe('1 result');
    });

    it('says the app has no database set up, and does not search', async () => {
      mockConfigured = false;
      const { look, input, live, onChoose } = await draw();
      await type(input, 'e');
      expect(live().textContent).toBe('Search needs the Supabase keys in .env.');
      await look('edi');
      expect(live().textContent).toBe('Search needs the Supabase keys in .env.');
      expect(live().getAttribute('style')).toBe(NOTE);
      await submit(input);
      await wait(1000);
      expect(search).not.toHaveBeenCalled();
      expect(onChoose).not.toHaveBeenCalled();
      await type(input, '');
      expect(live().textContent).toBe('');
    });

    it('keeps the last results listed, without counting them, while the next ones load', async () => {
      search.mockResolvedValueOnce(found([CANDY, EDINA], true));
      const { look, input, options, live, spinner } = await draw();
      await look('edi');
      const wanted = pending();
      await type(input, 'edin');
      expect(options().map((el) => el.getAttribute('aria-label'))).toEqual(['Candy Lane, Edina', 'Edina']);
      expect(live().textContent).toBe('');
      await wait(300);
      expect(options()).toHaveLength(2);
      expect(live().textContent).toBe('');
      expect(spinner()).not.toBeNull();
      await wanted.answer(found([EDINA]));
      await flush();
      expect(options().map((el) => el.getAttribute('aria-label'))).toEqual(['Edina']);
      expect(live().textContent).toBe('1 result');
      expect(spinner()).toBeNull();
    });

    it('hides the results once fewer than 3 letters are left', async () => {
      const { look, input, list, live } = await draw();
      await look('edi');
      await type(input, 'ed');
      expect(list()).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(live().textContent).toBe(SHORT);
      await wait(300);
      expect(list()).toBeNull();
    });

    it('answers a search it has already made from memory', async () => {
      const { look } = await draw();
      await look('edi');
      await look('edin');
      await look('EDI');
      expect(search.mock.calls.map(([term]) => term)).toEqual(['edi', 'edin']);
    });

    it('reuses the results after a small pan and searches again after a long one', async () => {
      const { look, again, live } = await draw();
      await look('edi');
      await again({ near: { lng: -93.34, lat: 45.04 } });
      await wait(0);
      expect(search).toHaveBeenCalledTimes(1);
      expect(live().textContent).toBe('2 results');
      const far = { lng: -92.1, lat: 46.78 };
      await again({ near: far });
      await wait(0);
      expect(search).toHaveBeenCalledTimes(2);
      expect(search).toHaveBeenLastCalledWith('edi', far, undefined, expect.any(AbortSignal), undefined);
    });

    it('does not search for text left in a box that lost focus, until it has focus again', async () => {
      const { input, blur, focus, live, spinner, clear, options } = await draw();
      await focus();
      await type(input, 'ed');
      expect(live().textContent).toBe(SHORT);
      await type(input, 'edi');
      await blur();
      expect(spinner()).toBeNull();
      expect(clear()).not.toBeNull();
      await wait(1000);
      expect(search).not.toHaveBeenCalled();
      expect(live().textContent).toBe('');
      await focus();
      await wait(0);
      expect(search).toHaveBeenCalledTimes(1);
      expect(options()).toHaveLength(2);
    });

    it('hides the short-text message when the box loses focus', async () => {
      const { input, focus, blur, live } = await draw();
      await focus();
      await type(input, 'ed');
      expect(live().textContent).toBe(SHORT);
      await blur();
      expect(live().textContent).toBe('');
    });

    it('does not count old results for text that was never searched', async () => {
      const { look, input, blur, live } = await draw();
      await look('edi');
      expect(live().textContent).toBe('2 results');
      await act(async () => input.focus());
      await type(input, 'edin');
      await blur();
      await wait(300);
      expect(search).toHaveBeenCalledTimes(1);
      expect(live().textContent).toBe('');
    });

    it('spins, without counting, while shown results are fetched again', async () => {
      const { look, live, spinner, client, options } = await draw();
      await look('edi');
      const wanted = pending();
      await act(async () => void client.invalidateQueries({ queryKey: ['search'] }));
      await flush();
      expect(spinner()).not.toBeNull();
      expect(live().textContent).toBe('');
      expect(options()).toHaveLength(2);
      await wanted.answer(found([CANDY]));
      await flush();
      expect(spinner()).toBeNull();
      expect(live().textContent).toBe('1 result');
    });
  });

  describe('the keyboard', () => {
    const three = async () => {
      search.mockResolvedValue(found([CANDY, FRANCE, EDINA]));
      const view = await draw();
      await view.look('edi');
      return view;
    };

    it('moves the selection down and up with the arrow keys, stopping at both ends', async () => {
      const { key, selected, input, options } = await three();
      await key('ArrowDown');
      expect(selected()).toEqual(['false', 'true', 'false']);
      expect(input.getAttribute('aria-activedescendant')).toBe('search-option-1');
      expect(options().map((el) => el.getAttribute('style'))).toEqual([OPTION, `${OPTION} background-color: ${LINE};`, OPTION]);
      await key('ArrowDown');
      expect(selected()).toEqual(['false', 'false', 'true']);
      expect(input.getAttribute('aria-activedescendant')).toBe('search-option-2');
      await key('ArrowDown');
      await key('ArrowDown');
      expect(selected()).toEqual(['false', 'false', 'true']);
      await key('ArrowUp');
      expect(selected()).toEqual(['false', 'true', 'false']);
      await key('ArrowUp');
      await key('ArrowUp');
      await key('ArrowUp');
      expect(selected()).toEqual(['true', 'false', 'false']);
      await key('ArrowDown');
      expect(selected()).toEqual(['false', 'true', 'false']);
    });

    it('closes the list on Escape and opens it again on the down arrow', async () => {
      const { key, list, input, live, selected } = await three();
      await key('Escape');
      expect(list()).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(input.getAttribute('aria-activedescendant')).toBeNull();
      expect(input.value).toBe('edi');
      expect(live().textContent).toBe('3 results');
      await key('ArrowUp');
      expect(list()).toBeNull();
      await key('ArrowDown');
      expect(list()).not.toBeNull();
      expect(selected()).toEqual(['false', 'true', 'false']);
    });

    it('hides a message on Escape', async () => {
      const { input, key, live } = await draw();
      await type(input, 'ed');
      await key('Escape');
      expect(live().textContent).toBe('');
    });

    it('leaves the list alone on other keys', async () => {
      const { key, selected, list } = await three();
      await key('ArrowDown');
      for (const name of ['a', 'Shift', 'Tab', 'ArrowLeft']) await key(name);
      expect(list()).not.toBeNull();
      expect(selected()).toEqual(['false', 'true', 'false']);
    });

    it('selects the first result when the down arrow was pressed before any came', async () => {
      const { input, key, selected } = await draw();
      await type(input, 'edi');
      await key('ArrowDown');
      await key('ArrowDown');
      await wait(300);
      expect(selected()).toEqual(['true', 'false']);
    });

    it('goes back to the first result when the text changes', async () => {
      const { key, input, selected } = await three();
      await key('ArrowDown');
      pending();
      await type(input, 'edin');
      expect(selected()).toEqual(['true', 'false', 'false']);
    });

    it('selects the result under the pointer', async () => {
      const { options, selected, input } = await three();
      await act(async () => void options()[2].dispatchEvent(new MouseEvent('mouseenter')));
      expect(selected()).toEqual(['false', 'false', 'true']);
      expect(input.getAttribute('aria-activedescendant')).toBe('search-option-2');
    });

    it('keeps a result selected when the list gets shorter', async () => {
      const { key, again, selected, input } = await three();
      await key('ArrowDown');
      await key('ArrowDown');
      search.mockResolvedValue(found([EDINA]));
      await again({ near: { lng: -92.1, lat: 46.78 } });
      await wait(0);
      expect(selected()).toEqual(['true']);
      expect(input.getAttribute('aria-activedescendant')).toBe('search-option-0');
    });
  });

  describe('choosing', () => {
    it('takes the pressed result: fills the box, closes the list, leaves the box and tells the map', async () => {
      const { look, focus, options, input, onChoose, list, live, clear, spinner } = await draw();
      await focus();
      await look('edi');
      expect(document.activeElement).toBe(input);
      await press(options()[1]);
      expect(onChoose).toHaveBeenCalledTimes(1);
      expect(onChoose).toHaveBeenCalledWith(EDINA);
      expect(input.value).toBe('Edina');
      expect(list()).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).not.toBe(input);
      expect(live().textContent).toBe('');
      expect(clear()).not.toBeNull();
      expect(spinner()).toBeNull();
    });

    it('does not search for the chosen name, even when the box has focus again', async () => {
      const { look, focus, options, list, live, spinner, input, onChoose } = await draw();
      await look('edi');
      await press(options()[1]);
      await wait(1000);
      await focus();
      await wait(1000);
      expect(search).toHaveBeenCalledTimes(1);
      expect(list()).toBeNull();
      expect(spinner()).toBeNull();
      expect(live().textContent).toBe('');
      await submit(input);
      await wait(1000);
      expect(search).toHaveBeenCalledTimes(1);
      expect(onChoose).toHaveBeenCalledTimes(1);
    });

    it('treats a chosen name with spaces around it the same way', async () => {
      const spaced = { ...EDINA, label: ' Edina Center ' } as Suggestion;
      search.mockResolvedValue(found([spaced]));
      const { look, focus, options, input, spinner } = await draw();
      await look('edi');
      await press(options()[0]);
      expect(input.value).toBe(' Edina Center ');
      await focus();
      expect(spinner()).toBeNull();
      await wait(1000);
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('shows no message for a chosen name shorter than 3 letters', async () => {
      search.mockResolvedValue(found([{ ...EDINA, label: 'MN' } as Suggestion]));
      const { look, focus, options, live } = await draw();
      await look('min');
      await press(options()[0]);
      await focus();
      expect(live().textContent).toBe('');
    });

    it('searches again once the chosen name is edited, and lists results when it is typed back', async () => {
      const { look, options, live } = await draw();
      await look('edi');
      await press(options()[1]);
      await look('Edina ');
      await look('Edinas');
      expect(search.mock.calls.map(([term]) => term)).toEqual(['edi', 'Edina', 'Edinas']);
      await look('Edina');
      expect(options().map((el) => el.textContent)).toEqual(['Candy LaneEdina', 'Edina']);
      expect(live().textContent).toBe('2 results');
    });

    it('takes the selected result on Enter', async () => {
      const { look, key, input, onChoose, list } = await draw();
      await look('edi');
      await key('ArrowDown');
      await submit(input);
      expect(onChoose).toHaveBeenCalledTimes(1);
      expect(onChoose).toHaveBeenCalledWith(EDINA);
      expect(input.value).toBe('Edina');
      expect(list()).toBeNull();
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('searches at once on Enter and takes the first result when it arrives', async () => {
      const wanted = pending();
      const { input, onChoose } = await draw({ season: 'halloween' });
      await type(input, ' Edi');
      await submit(input);
      expect(search).toHaveBeenCalledTimes(1);
      expect(search).toHaveBeenCalledWith('Edi', NEAR, undefined, expect.any(AbortSignal), 'halloween');
      expect(onChoose).not.toHaveBeenCalled();
      await wanted.answer(found([FRANCE, CANDY]));
      await flush();
      expect(onChoose).toHaveBeenCalledTimes(1);
      expect(onChoose).toHaveBeenCalledWith(FRANCE);
      expect(input.value).toBe('5000 France Ave S');
      await wait(1000);
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('takes the first new result, not an old one still listed, on Enter while the next search loads', async () => {
      const { look, input, onChoose, options } = await draw();
      await look('edi');
      const wanted = pending();
      await type(input, 'edin');
      expect(options()).toHaveLength(2);
      await submit(input);
      expect(onChoose).not.toHaveBeenCalled();
      await wanted.answer(found([EDINA]));
      await flush();
      expect(onChoose).toHaveBeenCalledTimes(1);
      expect(onChoose).toHaveBeenCalledWith(EDINA);
    });

    it('takes nothing when the text changed while Enter\'s search was loading', async () => {
      const wanted = pending();
      const { input, onChoose } = await draw();
      await type(input, 'edi');
      await submit(input);
      await type(input, 'edin');
      await wanted.answer(found([CANDY]));
      await flush();
      expect(onChoose).not.toHaveBeenCalled();
      expect(input.value).toBe('edin');
    });

    it('says at once that nothing was found when Enter\'s search comes back empty', async () => {
      search.mockResolvedValue(found([]));
      const { input, onChoose, live } = await draw();
      await type(input, 'zzz');
      await submit(input);
      await flush();
      await flush();
      expect(live().textContent).toBe('Nothing found for “zzz”. Try a street, a city or a display name.');
      expect(onChoose).not.toHaveBeenCalled();
    });

    it('takes nothing and shows the failure when Enter\'s search fails', async () => {
      const failures: unknown[] = [];
      const onFailure = (reason: unknown) => failures.push(reason);
      process.on('unhandledRejection', onFailure);
      search.mockRejectedValue(new Error('offline'));
      const { input, onChoose, live } = await draw();
      await type(input, 'edi');
      await submit(input);
      await flush();
      await flush();
      jest.useRealTimers();
      await new Promise((done) => setTimeout(done, 5));
      process.off('unhandledRejection', onFailure);
      expect(failures).toEqual([]);
      expect(onChoose).not.toHaveBeenCalled();
      expect(live().textContent).toBe(NOT_WORKING);
    });

    it('does not take a listed result on Enter after fetching it again failed', async () => {
      const { look, input, onChoose, client, options } = await draw();
      await look('edi');
      search.mockRejectedValue(new Error('offline'));
      await act(async () => void client.invalidateQueries({ queryKey: ['search'] }));
      await flush();
      expect(options()).toHaveLength(2);
      await submit(input);
      await flush();
      expect(onChoose).not.toHaveBeenCalled();
    });

    it('does not search on Enter with fewer than 3 letters', async () => {
      const { input, onChoose } = await draw();
      await type(input, 'ed');
      await submit(input);
      await wait(1000);
      expect(search).not.toHaveBeenCalled();
      expect(onChoose).not.toHaveBeenCalled();
    });
  });

  describe('clearing', () => {
    it('empties the box, puts focus back in it and tells the map', async () => {
      const onClear = jest.fn();
      const { look, options, clear, input, list, live } = await draw({ onClear });
      await look('edi');
      await press(options()[0]);
      expect(document.activeElement).not.toBe(input);
      await press(clear()!);
      expect(onClear).toHaveBeenCalledTimes(1);
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(input);
      expect(clear()).toBeNull();
      expect(list()).toBeNull();
      expect(live().textContent).toBe('');
    });

    it('works without anyone to tell', async () => {
      const { input, clear } = await draw();
      await type(input, 'ed');
      await press(clear()!);
      expect(input.value).toBe('');
    });

    it('opens the box again, so a search waiting from before Escape runs', async () => {
      const { input, focus, key, clear } = await draw();
      await focus();
      await type(input, 'edi');
      await key('Escape');
      await wait(300);
      expect(search).not.toHaveBeenCalled();
      await press(clear()!);
      await flush();
      expect(search).toHaveBeenCalledTimes(1);
    });
  });

  describe('pressing inside the box', () => {
    const mouseDown = (el: Element) => {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('keeps focus in the text box when a result or the clear button is pressed', async () => {
      const { look, options, clear, input, box } = await draw();
      await look('edi');
      expect(mouseDown(options()[0])).toBe(true);
      expect(mouseDown(clear()!)).toBe(true);
      expect(mouseDown(box)).toBe(true);
      expect(mouseDown(input)).toBe(false);
    });

    it('stops doing so once removed', async () => {
      const { box, unmount } = await draw();
      unmount();
      expect(mouseDown(box)).toBe(false);
    });

    it('leaves presses alone in the phone apps', async () => {
      setOs('ios');
      const { box } = await draw();
      expect(mouseDown(box)).toBe(false);
    });
  });
});
