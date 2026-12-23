import { act } from 'react';

import { FilterBar } from '@/components/FilterBar';
import { type Filters, NO_FILTERS } from '@/lib/filters';
import { cleanup, press, render } from '@/testing/web';

const ALL = ['Lit tonight', 'Top rated', 'Drive-by', 'Walk-through', 'Synced to music', 'Photo spot', 'Free', 'Ticketed', 'Has photos', 'New this week', 'Owner-listed', 'City contest', 'Accessible'];
const SHADOW = '0 2px 8px rgba(0, 0, 0, 0.45)';

async function show(filters: Filters = NO_FILTERS, floating?: boolean) {
  const onChange = jest.fn();
  const out = await render(<FilterBar filters={filters} onChange={onChange} floating={floating} />);
  const bar = out.container.querySelector<HTMLElement>('[data-testid="filter-bar"]')!;
  const chips = () => [...bar.querySelectorAll<HTMLElement>('[role="button"]')];
  const labels = () => chips().map((chip) => chip.textContent);
  const named = (name: string) => chips().find((chip) => chip.getAttribute('aria-label') === name)!;
  return { ...out, onChange, bar, chips, labels, named, show: (next: Filters) => out.rerender(<FilterBar filters={next} onChange={onChange} floating={floating} />) };
}

afterEach(cleanup);

describe('FilterBar', () => {
  it('shows the season chip, then every filter in its usual order, and no Clear while nothing is on', async () => {
    const { bar, labels, chips, named } = await show();
    expect(bar.getAttribute('aria-label')).toBe('Filters');
    expect(labels()).toEqual(['Christmas ▾', ...ALL]);
    const season = named('Season: Christmas');
    expect(season).toBe(chips()[0]);
    expect(season.getAttribute('aria-expanded')).toBe('false');
    expect(season.firstElementChild!.getAttribute('style')).toBe('color: rgb(238, 242, 255); font-weight: 500; font-size: 14px;');
    expect(chips().slice(1).map((chip) => chip.getAttribute('aria-pressed'))).toEqual(ALL.map(() => 'false'));
    expect(chips().map((chip) => chip.style.boxShadow)).toEqual(labels().map(() => ''));
  });

  it('names its scroll arrows for the filters', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1024 });
    await act(async () => void window.dispatchEvent(new Event('resize')));
    jest.useFakeTimers();
    const { bar, container } = await show();
    bar.scrollLeft = 40;
    await act(async () => {
      bar.dispatchEvent(new Event('scroll', { bubbles: true }));
      jest.advanceTimersByTime(150);
    });
    jest.useRealTimers();
    expect(container.querySelector('[tabindex="-1"]')!.getAttribute('aria-label')).toBe('Scroll filters left');
  });

  it('marks a season other than Christmas as on', async () => {
    const { chips, labels } = await show({ ...NO_FILTERS, season: 'july4' });
    expect(labels()[0]).toBe('Fourth of July ▾');
    expect(chips()[0].getAttribute('aria-label')).toBe('Season: Fourth of July');
    expect(chips()[0].firstElementChild!.getAttribute('style')).toBe('color: rgb(26, 19, 0); font-weight: 700; font-size: 14px;');
  });

  it('puts the filters a shared link turned on first, and never moves a chip after that', async () => {
    const { labels, chips, show: showWith } = await show({ season: 'christmas', flags: ['photos'], tags: ['free'] });
    const order = ['Christmas ▾', 'Free', 'Has photos', ...ALL.filter((label) => label !== 'Free' && label !== 'Has photos'), 'Clear (2)'];
    expect(labels()).toEqual(order);
    expect(chips().slice(1, 4).map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false']);
    await showWith({ season: 'christmas', flags: ['lit'], tags: ['accessible'] });
    expect(labels()).toEqual(order);
    expect(chips().filter((chip) => chip.getAttribute('aria-pressed') === 'true').map((chip) => chip.textContent)).toEqual(['Lit tonight', 'Accessible']);
  });

  it('turns a filter on or off when its chip is pressed', async () => {
    const filters: Filters = { season: 'halloween', flags: ['lit'], tags: ['free'] };
    const { named, onChange } = await show(filters);
    await press(named('Ticketed'));
    expect(onChange.mock.calls).toEqual([[{ season: 'halloween', flags: ['lit'], tags: ['ticketed'] }]]);
    await press(named('Lit tonight'));
    expect(onChange.mock.calls[1]).toEqual([{ season: 'halloween', flags: [], tags: ['free'] }]);
  });

  it('swaps the row for the four seasons when the season chip is pressed', async () => {
    const { bar, chips, labels, named } = await show({ season: 'easter', flags: ['lit'], tags: [] });
    await press(named('Season: Easter'));
    expect(bar.getAttribute('aria-label')).toBe('Seasons');
    expect(labels()).toEqual(['Easter ▾', 'Christmas', 'Halloween', 'Easter', 'Fourth of July']);
    expect(chips().map((chip) => chip.getAttribute('aria-expanded'))).toEqual(['true', null, null, null, null]);
    expect(chips().slice(1).map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false']);
    await press(named('Season: Easter'));
    expect(bar.getAttribute('aria-label')).toBe('Filters');
    expect(labels()).toEqual(['Easter ▾', 'Lit tonight', ...ALL.slice(1), 'Clear (2)']);
  });

  it('changes only the season when one is picked, and goes back to the filters', async () => {
    const { bar, chips, named, onChange } = await show({ season: 'christmas', flags: ['top'], tags: ['free'] });
    await press(named('Season: Christmas'));
    await press(named('Halloween'));
    expect(onChange.mock.calls).toEqual([[{ season: 'halloween', flags: ['top'], tags: ['free'] }]]);
    expect(bar.getAttribute('aria-label')).toBe('Filters');
    expect(chips()[0].getAttribute('aria-expanded')).toBe('false');
    expect(chips()).toHaveLength(15);
  });

  it('ends with a Clear chip that counts one filter, and clears them all', async () => {
    const { chips, onChange } = await show({ season: 'christmas', flags: ['lit'], tags: [] });
    const clear = chips().at(-1)!;
    expect(clear.textContent).toBe('Clear (1)');
    expect(clear.getAttribute('aria-label')).toBe('Clear 1 filter');
    expect(clear.hasAttribute('aria-pressed')).toBe(false);
    await press(clear);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe(NO_FILTERS);
  });

  it('counts a season with the filters on the Clear chip', async () => {
    const { chips } = await show({ season: 'halloween', flags: ['lit'], tags: [] });
    expect(chips().at(-1)!.textContent).toBe('Clear (2)');
    expect(chips().at(-1)!.getAttribute('aria-label')).toBe('Clear 2 filters');
  });

  it('gives every chip a shadow over the map: the season, the seasons, the filters and Clear', async () => {
    const { chips, labels, named } = await show({ season: 'christmas', flags: ['lit'], tags: [] }, true);
    expect(labels()).toHaveLength(15);
    expect(chips().map((chip) => chip.style.boxShadow)).toEqual(labels().map(() => SHADOW));
    await press(named('Season: Christmas'));
    expect(labels()).toHaveLength(5);
    expect(chips().map((chip) => chip.style.boxShadow)).toEqual(labels().map(() => SHADOW));
  });
});
