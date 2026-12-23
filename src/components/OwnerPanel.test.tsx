import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { Text, View } from 'react-native';

import type { Note } from '@/components/ActionNote';
import { OwnerPanel } from '@/components/OwnerPanel';
import { removeMyListing, setHours, setLightsTimes, switchTonight } from '@/lib/claims';
import { supabase } from '@/lib/supabase';
import { s } from '@/lib/theme';
import type { DisplayDetail } from '@/lib/types';
import { cleanup, press, render, type } from '@/testing/web';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('@/lib/claims', () => ({
  ...jest.requireActual('@/lib/claims'),
  removeMyListing: jest.fn(),
  setHours: jest.fn(),
  setLightsTimes: jest.fn(),
  switchTonight: jest.fn(),
}));

const from = supabase.from as jest.Mock;
const select = jest.fn();
const eq = jest.fn();
const single = jest.fn();

type Display = Pick<DisplayDetail, 'id' | 'status' | 'hours' | 'lit_state'>;
const LIVE: Display = { id: 'd-1', status: 'live', hours: '5 to 10 pm', lit_state: 'unknown' };

const sheet = (el: Element) => [...el.classList].filter((name) => name.startsWith('r-'));

async function probe(style: object, As: typeof Text | typeof View = Text) {
  const { container } = await render(<As style={style} />);
  return sheet(container.firstElementChild!);
}

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function show(display: Display = LIVE, busy: string | null = null, note: Note | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const run = jest.fn();
  const out = await render(<QueryClientProvider client={client}><OwnerPanel display={display} run={run} busy={busy} note={note} /></QueryClientProvider>);
  await tick();
  const panel = out.container.querySelector('[data-testid="owner-panel"]')!;
  const buttons = () => [...panel.querySelectorAll('[role="button"]')];
  const named = (name: string) => buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
  const pressed = () => buttons().filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('aria-label'));
  const texts = () => [...panel.children].map((el) => el.textContent);
  return { ...out, client, run, panel, buttons, named, pressed, texts };
}

/** Presses a button and runs the write it hands to `run`, as the display panel would. */
async function ran(view: Awaited<ReturnType<typeof show>>, name: string) {
  await press(view.named(name));
  expect(view.run).toHaveBeenCalledTimes(1);
  const [action, write] = view.run.mock.calls[0];
  return { action, result: await write() };
}

beforeEach(() => {
  jest.clearAllMocks();
  from.mockReturnValue({ select });
  select.mockReturnValue({ eq });
  eq.mockReturnValue({ single });
  single.mockResolvedValue({ data: { lights_on: '17:30:00', lights_off: null }, error: null });
  (switchTonight as jest.Mock).mockResolvedValue('switched');
  (setHours as jest.Mock).mockResolvedValue('hours saved');
  (setLightsTimes as jest.Mock).mockResolvedValue('times saved');
  (removeMyListing as jest.Mock).mockResolvedValue('removed');
});

afterEach(cleanup);

describe('OwnerPanel', () => {
  it('is a card with everything the owner of a live listing runs, in order', async () => {
    const { container, panel, texts, client } = await show();
    expect(container.firstElementChild).toBe(panel);
    expect(sheet(panel)).toEqual(await probe(s.card, View));
    expect(texts()).toEqual([
      'Your listing',
      'Tonight',
      'On tonightOff tonight',
      'Hours',
      '',
      'Save hours',
      "Tonight's routes skip your lights when they are off. Not sure counts as dusk to 10 pm.",
      'Lights onAt dusk4 pm4:30 pm5 pm5:30 pm6 pm7 pmLights offNot sure8 pm9 pm10 pm11 pmMidnight1 amAll night',
      'Save times',
      'Remove my listing',
    ]);
    const [heading, tonight, , hours, , , about] = [...panel.children];
    expect(heading.getAttribute('role')).toBe('heading');
    expect(sheet(heading)).toEqual(await probe(s.h2));
    expect(sheet(tonight)).toEqual(await probe(s.dim));
    expect(hours.getAttribute('id')).toBe('owner-hours');
    expect(sheet(hours)).toEqual(await probe(s.dim));
    expect(sheet(about)).toEqual(await probe(s.dim));
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(from.mock.calls).toEqual([['displays']]);
    expect(select.mock.calls).toEqual([['lights_on, lights_off']]);
    expect(eq.mock.calls).toEqual([['id', 'd-1']]);
    expect(single).toHaveBeenCalledTimes(1);
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([['lights-times', 'd-1']]);
  });

  it('leaves tonight’s switch out until the listing is live', async () => {
    const { texts, named } = await show({ ...LIVE, status: 'pending' });
    expect(texts().slice(0, 3)).toEqual(['Your listing', 'Hours', '']);
    expect(texts()).toHaveLength(8);
    expect(named('Lights on tonight')).toBeUndefined();
    expect(named('Lights off tonight')).toBeUndefined();
  });

  it('shows tonight’s two ghost buttons side by side, neither pressed while nobody knows', async () => {
    const { named, pressed } = await show();
    const on = named('Lights on tonight');
    const off = named('Lights off tonight');
    expect([on.textContent, off.textContent]).toEqual(['On tonight', 'Off tonight']);
    expect([on.getAttribute('aria-pressed'), off.getAttribute('aria-pressed')]).toEqual(['false', 'false']);
    expect([on.getAttribute('style'), off.getAttribute('style')]).toEqual(['flex: 1 1 0%;', 'flex: 1 1 0%;']);
    expect(sheet(on)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(sheet(off)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    const row = on.parentElement!;
    expect(row).toBe(off.parentElement);
    expect(sheet(row)).toEqual(await probe([s.row, { flexWrap: 'nowrap' }], View));
    expect(row.getAttribute('style')).toBe('flex-wrap: nowrap;');
    expect(pressed().filter((name) => name?.includes('tonight'))).toEqual([]);
  });

  it.each([
    ['lit', 'Lights on tonight'],
    ['dark', 'Lights off tonight'],
  ] as const)('shows a %s listing with "%s" pressed', async (lit_state, name) => {
    const { pressed } = await show({ ...LIVE, lit_state });
    expect(pressed().filter((label) => label?.includes('tonight'))).toEqual([name]);
  });

  it.each([
    ['Lights on tonight', 'on', true],
    ['Lights off tonight', 'off', false],
  ])('"%s" runs the "%s" write, which switches tonight', async (name, action, on) => {
    const view = await show();
    expect(await ran(view, name)).toEqual({ action, result: 'switched' });
    expect((switchTonight as jest.Mock).mock.calls).toEqual([[supabase, 'd-1', on]]);
  });

  it('starts the hours box with the saved hours, named and limited to what the database keeps', async () => {
    const { panel } = await show();
    const input = panel.querySelector('input')!;
    expect(input.value).toBe('5 to 10 pm');
    expect(input.getAttribute('aria-label')).toBe('Hours');
    expect(input.getAttribute('aria-labelledby')).toBe('owner-hours');
    expect(input.getAttribute('placeholder')).toBe('For example: 5 to 10 pm nightly');
    expect(input.getAttribute('maxlength')).toBe('100');
    expect(input.style.minHeight).toBe('44px');
    expect(sheet(input)).toEqual(expect.arrayContaining(await probe(s.input)));
  });

  it('starts the hours box empty when no hours are saved', async () => {
    const { panel } = await show({ ...LIVE, hours: null });
    expect(panel.querySelector('input')!.value).toBe('');
  });

  it('"Save hours" runs the "hours" write with what was typed', async () => {
    const view = await show();
    await type(view.panel.querySelector('input')!, 'Dusk to midnight');
    const save = view.named('Save hours');
    expect(save.getAttribute('style')).toBe('align-self: flex-start;');
    expect(sheet(save)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(await ran(view, 'Save hours')).toEqual({ action: 'hours', result: 'hours saved' });
    expect((setHours as jest.Mock).mock.calls).toEqual([[supabase, 'd-1', 'Dusk to midnight']]);
  });

  it('shows the saved times, without seconds, as the chosen chips', async () => {
    const { pressed } = await show();
    expect(pressed()).toEqual(['Lights on: 5:30 pm', 'Lights off: Not sure']);
  });

  it('"Save times" runs the "times" write with the saved times until one is picked', async () => {
    const view = await show();
    const save = view.named('Save times');
    expect(save.getAttribute('style')).toBe('align-self: flex-start;');
    expect(sheet(save)).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(await ran(view, 'Save times')).toEqual({ action: 'times', result: 'times saved' });
    expect((setLightsTimes as jest.Mock).mock.calls).toEqual([[supabase, 'd-1', '17:30', null]]);
  });

  it('"Save times" saves a time the owner picked over the saved one', async () => {
    single.mockResolvedValue({ data: { lights_on: null, lights_off: '23:00:00' }, error: null });
    const view = await show();
    expect(view.pressed()).toEqual(['Lights on: At dusk', 'Lights off: 11 pm']);
    await press(view.named('Lights off: 10 pm'));
    await press(view.named('Lights on: 4 pm'));
    expect(view.pressed()).toEqual(['Lights on: 4 pm', 'Lights off: 10 pm']);
    await ran(view, 'Save times');
    expect((setLightsTimes as jest.Mock).mock.calls).toEqual([[supabase, 'd-1', '16:00', '22:00']]);
  });

  it('shows no times and no message while the saved times load', async () => {
    single.mockReturnValue(new Promise(() => {}));
    const { texts, panel, named } = await show();
    expect(texts()).toHaveLength(8);
    expect(named('Save times')).toBeUndefined();
    expect(panel.querySelector('[role="alert"]')).toBeNull();
  });

  it('says so when the saved times cannot be loaded, and loads them on Try again', async () => {
    single.mockResolvedValue({ data: null, error: new Error('down') });
    const { panel, named, pressed, texts } = await show();
    expect(texts()).toHaveLength(9);
    const alert = panel.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Could not load your lights times.');
    expect(alert.getAttribute('style')).toBe('flex-shrink: 1;');
    expect(sheet(alert)).toEqual(await probe(s.error));
    const row = alert.parentElement!;
    expect(panel.children[7]).toBe(row);
    expect(sheet(row)).toEqual(await probe([s.row, { flexWrap: 'nowrap' }], View));
    expect(row.getAttribute('style')).toBe('flex-wrap: nowrap;');
    expect(row.lastElementChild).toBe(named('Try again'));
    expect(sheet(named('Try again'))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(named('Save times')).toBeUndefined();
    single.mockResolvedValue({ data: { lights_on: '18:00:00', lights_off: '07:00:00' }, error: null });
    await press(named('Try again'));
    await tick();
    expect(single).toHaveBeenCalledTimes(2);
    expect(pressed()).toEqual(['Lights on: 6 pm', 'Lights off: All night']);
    expect(panel.querySelector('[role="alert"]')).toBeNull();
  });

  it('ends with a quiet underlined link to remove the listing', async () => {
    const { panel, named } = await show();
    const link = named('Remove my listing');
    expect(panel.lastElementChild).toBe(link);
    expect(link.getAttribute('style')).toBe('min-height: 44px; justify-content: center; align-self: flex-start;');
    expect(link.firstElementChild!.getAttribute('style')).toBe('text-decoration: underline;');
    expect(sheet(link.firstElementChild!)).toEqual(await probe(s.dim));
  });

  it('asks before removing, and "Keep it" goes back to the link', async () => {
    const { panel, named, run } = await show();
    await press(named('Remove my listing'));
    const box = panel.lastElementChild!;
    expect(box.getAttribute('style')).toBe('gap: 8px;');
    expect(box.children).toHaveLength(2);
    expect(box.firstElementChild!.textContent).toBe('This takes it off the map now. A moderator then removes it for good, with its photos, within 24 hours.');
    expect(sheet(box.firstElementChild!)).toEqual(await probe(s.text));
    const row = box.lastElementChild!;
    expect(sheet(row)).toEqual(await probe(s.row, View));
    expect([...row.children]).toEqual([named('Remove it'), named('Keep it')]);
    expect(sheet(named('Remove it'))).not.toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(sheet(named('Keep it'))).toEqual(expect.arrayContaining(await probe(s.btnGhost, View)));
    expect(named('Remove my listing')).toBeUndefined();
    await press(named('Keep it'));
    expect(panel.lastElementChild).toBe(named('Remove my listing'));
    expect(named('Remove it')).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });

  it('"Remove it" runs the "remove" write, which takes the listing off the map', async () => {
    const view = await show();
    await press(view.named('Remove my listing'));
    expect(await ran(view, 'Remove it')).toEqual({ action: 'remove', result: 'removed' });
    expect((removeMyListing as jest.Mock).mock.calls).toEqual([[supabase, 'd-1']]);
  });

  it.each([
    [null, []],
    ['on', ['Lights on tonight']],
    ['off', ['Lights off tonight']],
    ['hours', ['Save hours']],
    ['times', ['Save times']],
    ['remove', ['Remove it']],
  ])('while the "%s" write runs, the busy buttons are %j', async (busy, names) => {
    const { buttons, named } = await show(LIVE, busy);
    await press(named('Remove my listing'));
    expect(buttons().filter((b) => b.getAttribute('aria-busy') === 'true').map((b) => b.getAttribute('aria-label'))).toEqual(names);
  });

  it.each([
    ['tonight', 2],
    ['hours', 5],
    ['times', 8],
  ] as const)('shows a note for "%s" right under its own buttons', async (spot, at) => {
    const { panel, texts } = await show(LIVE, null, { text: 'All done here.', spot, error: false });
    expect(texts().filter((text) => text?.includes('All done here.'))).toHaveLength(1);
    expect(panel.children[at].lastElementChild!.textContent).toBe('All done here.');
    expect(panel.children[at].children).toHaveLength(2);
  });
});
