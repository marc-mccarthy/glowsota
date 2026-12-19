import type { SupabaseClient } from '@supabase/supabase-js';

import { type AddForm, afterLookup, missing, placeFields, postDisplay, postError, searchedChoice, snapToAddress } from './addDisplay';
import { meters } from './router';
import { track } from './telemetry';

jest.mock('./telemetry', () => ({ track: jest.fn() }));
jest.mock('./router', () => {
  const actual = jest.requireActual('./router');
  return { ...actual, meters: jest.fn(actual.meters) };
});

const form: AddForm = {
  spot: { lng: -93.2, lat: 44.97 },
  title: 'Maple Street Lights',
  description: '  Synced to 99.1 FM  ',
  address: '123 Maple St',
  city: 'Minneapolis',
  zip: '55401',
  source: 'metrogis',
  tags: ['drive_by'],
  hours: ' 5 to 10 pm ',
  times: { on: '17:00', off: null },
  typed: false,
};

describe('what the form still needs', () => {
  it('is ready when the pin, name, address and city are in', () => {
    expect(missing(form)).toBeNull();
  });

  it('names the first thing missing, in the order the form asks', () => {
    expect(missing({ ...form, spot: null })).toBe('Place the pin on the house.');
    expect(missing({ ...form, title: ' Ma ' })).toBe('Give it a name of at least 3 letters.');
    expect(missing({ ...form, address: '  ' })).toBe('Add the street address.');
    expect(missing({ ...form, city: 'M' })).toBe('Add the city.');
  });

  it('takes a name and street address of exactly 3 letters and a city of 2', () => {
    expect(missing({ ...form, title: 'Abc', address: '1 A', city: 'Ed' })).toBeNull();
  });

  it('counts letters without the spaces around them', () => {
    expect(missing({ ...form, address: '  1  ' })).toBe('Add the street address.');
    expect(missing({ ...form, city: '  E  ' })).toBe('Add the city.');
    expect(missing({ ...form, zip: ' 55401 ' })).toBeNull();
  });

  it('takes a blank ZIP or 5 digits', () => {
    expect(missing({ ...form, zip: ' ' })).toBeNull();
    expect(missing({ ...form, zip: '5540' })).toBe('The ZIP is 5 digits.');
    expect(missing({ ...form, zip: '554011' })).toBe('The ZIP is 5 digits.');
    expect(missing({ ...form, zip: 'x55401' })).toBe('The ZIP is 5 digits.');
  });

  it('refuses hours longer than the database keeps', () => {
    expect(missing({ ...form, hours: 'x'.repeat(101) })).toBe('Keep the hours under 100 letters.');
    expect(missing({ ...form, hours: ` ${'x'.repeat(100)} ` })).toBeNull();
  });
});

describe('snapping the pin to an address', () => {
  const hit = { full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', lng: -93.2001, lat: 44.9701, meters: 12 };

  it('moves the pin onto a known address close by and fills the form from it', () => {
    expect(snapToAddress(hit)).toEqual({
      spot: { lng: -93.2001, lat: 44.9701 }, address: '123 Maple St', city: 'Minneapolis', zip: '55401', source: 'metrogis',
    });
  });

  it('keeps blanks for a missing city or ZIP', () => {
    expect(snapToAddress({ ...hit, city: null, zip: null })).toMatchObject({ city: '', zip: '' });
  });

  it('leaves the pin where it was when the nearest address is too far or unknown', () => {
    expect(snapToAddress({ ...hit, meters: 41 })).toBeNull();
    expect(snapToAddress({ ...hit, meters: 40 })).not.toBeNull();
    expect(snapToAddress(undefined)).toBeNull();
  });
});

describe('a searched address', () => {
  const house = { kind: 'address' as const, id: 'a', label: '123 Maple St', detail: 'Minneapolis 55401', lng: 1, lat: 2, zoom: 17, city: 'Minneapolis', zip: '55401' };

  it('fills the street, the town and the ZIP, each apart', () => {
    expect(placeFields(house)).toEqual({ address: '123 Maple St', city: 'Minneapolis', zip: '55401', typed: false });
  });

  it('clears a ZIP and town left from before when the row has none', () => {
    expect(placeFields({ kind: 'address', label: '9 Elm St', detail: 'Somewhere', lng: 1, lat: 2, zoom: 17 })).toEqual({ address: '9 Elm St', city: '', zip: '', typed: false });
  });

  it('fills the form and puts the pin on a house', () => {
    expect(searchedChoice(house)).toEqual({ fill: { address: '123 Maple St', city: 'Minneapolis', zip: '55401', typed: false }, at: { lng: 1, lat: 2 } });
  });

  it('only moves the map for a street, a city or a display', () => {
    expect(searchedChoice({ kind: 'place', id: 'p', label: 'Maple St', detail: 'Minneapolis', lng: 3, lat: 4, zoom: 16 })).toEqual({ focus: { lng: 3, lat: 4, zoom: 16 } });
    expect(searchedChoice({ kind: 'display', id: 'd', slug: 's', label: 'Glow', detail: 'Edina', lng: 5, lat: 6, zoom: 16 })).toEqual({ focus: { lng: 5, lat: 6, zoom: 16 } });
  });
});

describe('after the pin lands', () => {
  const hit = { full_address: '200 Oak Ave', city: 'Edina', zip: '55424', lng: -93.3001, lat: 44.9001, meters: 10 };
  const at = { lng: -93.3, lat: 44.9 };
  const blank: AddForm = { ...form, spot: null, address: '', city: '', zip: '', source: 'pin' };

  it('a tap keeps the pin where it was put and fills an empty address from the nearest one', () => {
    expect(afterLookup(blank, at, hit, false)).toMatchObject({ spot: at, address: '200 Oak Ave', city: 'Edina', zip: '55424', source: 'metrogis', typed: false });
  });

  it('a search or GPS at home moves the pin onto the address', () => {
    expect(afterLookup(blank, at, hit, true).spot).toEqual({ lng: -93.3001, lat: 44.9001 });
  });

  it('replaces an address that came from an earlier lookup', () => {
    expect(afterLookup({ ...form, typed: false }, at, hit, false)).toMatchObject({ address: '200 Oak Ave', zip: '55424' });
  });

  it('never replaces an address the person typed', () => {
    const typed = { ...form, typed: true, source: 'pin' as const };
    expect(afterLookup(typed, at, hit, false)).toEqual({ ...typed, spot: at, source: 'pin' });
    expect(afterLookup(typed, at, hit, true)).toEqual({ ...typed, spot: { lng: -93.3001, lat: 44.9001 }, source: 'pin' });
  });

  it('clears a found address when a tap with no address close moves the pin far from it, and keeps it for a short move', () => {
    const found = { ...form, typed: false, address: '123 Maple St', city: 'Minneapolis', zip: '55401', addressAt: at };
    // 0.003° of latitude is about 330 m; 0.0005° about 56 m.
    expect(afterLookup(found, { lng: -93.3, lat: 44.903 }, undefined, false)).toMatchObject({ address: '', city: '', zip: '', source: 'pin' });
    expect(afterLookup(found, { lng: -93.3, lat: 44.9005 }, undefined, false)).toMatchObject({ address: '123 Maple St', zip: '55401' });
  });

  it('keeps a found address when the pin moves exactly 100 m', () => {
    jest.mocked(meters).mockReturnValueOnce(100);
    const found = { ...form, typed: false, addressAt: at };
    expect(afterLookup(found, { lng: -93.3, lat: 44.9009 }, undefined, false)).toMatchObject({ address: '123 Maple St', zip: '55401' });
  });

  it('keeps a typed address even when the pin moves far from where a found one was', () => {
    const typed = { ...form, typed: true, addressAt: at };
    expect(afterLookup(typed, { lng: -93.3, lat: 44.903 }, undefined, false)).toMatchObject({ address: '123 Maple St', city: 'Minneapolis', zip: '55401' });
  });

  it('keeps the form and marks the pin as placed by hand when no address is close', () => {
    expect(afterLookup(form, at, { ...hit, meters: 80 }, true)).toEqual({ ...form, spot: at, source: 'pin' });
    expect(afterLookup(form, at, undefined, false)).toEqual({ ...form, spot: at, source: 'pin' });
  });
});

describe('posting', () => {
  it('sends the form, trimmed, as a place the person saw', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 'maple-street-lights-a1b2c3', status: 'pending' }], error: null });
    await expect(postDisplay({ rpc } as unknown as SupabaseClient, { ...form, title: ' Maple Street Lights ', address: ' 123 Maple St ', city: ' Minneapolis ' }, false))
      .resolves.toEqual({ id: 'd1', slug: 'maple-street-lights-a1b2c3', status: 'pending' });
    expect(rpc).toHaveBeenCalledWith('post_display', {
      p_title: 'Maple Street Lights', p_description: 'Synced to 99.1 FM', p_lng: -93.2, p_lat: 44.97,
      p_address: '123 Maple St', p_city: 'Minneapolis', p_zip: '55401', p_tags: ['drive_by'], p_hours: '5 to 10 pm',
      p_address_source: 'metrogis', p_self: false, p_lights_on: '17:00', p_lights_off: null,
    });
  });

  it('counts a posted display once it is saved', async () => {
    jest.mocked(track).mockClear();
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 's', status: 'live' }], error: null });
    await postDisplay({ rpc } as unknown as SupabaseClient, form, false);
    expect(track).toHaveBeenCalledWith('display_posted');
  });

  it('leaves the spot out, rather than failing, when the pin is missing', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 's', status: 'live' }], error: null });
    await postDisplay({ rpc } as unknown as SupabaseClient, { ...form, spot: null }, false);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_lng: undefined, p_lat: undefined });
  });

  it('says when the display is the poster\'s own house, so it never names them', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 's', status: 'live' }], error: null });
    await postDisplay({ rpc } as unknown as SupabaseClient, form, true);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_self: true });
  });

  it('sends a blank ZIP and blank hours as none', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 's', status: 'live' }], error: null });
    await postDisplay({ rpc } as unknown as SupabaseClient, { ...form, zip: ' ', hours: '' }, false);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_zip: null, p_hours: null });
  });

  it('turns a duplicate into the slug of the display already on the map', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { message: 'duplicate:maple-street-lights' } });
    await expect(postDisplay({ rpc } as unknown as SupabaseClient, form, false)).rejects.toMatchObject({ duplicate: 'maple-street-lights' });
  });
});

describe('error messages', () => {
  it('says the database limits in plain words', () => {
    expect(postError('daily limit reached: 5 displays per day')).toEqual({ message: 'You can post 5 displays a day. Try again tomorrow.' });
    expect(postError('this address has asked not to be listed')).toEqual({ message: 'The people who live here have asked not to be listed.' });
    expect(postError('this address cannot be listed right now')).toEqual({ message: 'This address cannot be added right now.' });
    expect(postError('duplicate pending')).toEqual({ message: 'Someone already posted this display. It shows on the map once it is reviewed.' });
  });

  it('finds the duplicate slug', () => {
    expect(postError('duplicate:maple-street-lights')).toEqual({ message: 'This display is already on the map.', duplicate: 'maple-street-lights' });
  });

  it('passes other messages through', () => {
    expect(postError('Keep the hours under 100 letters')).toEqual({ message: 'Keep the hours under 100 letters' });
    expect(postError('not a duplicate:x')).toEqual({ message: 'not a duplicate:x' });
    expect(postError('duplicate:x\nmore')).toEqual({ message: 'duplicate:x\nmore' });
  });
});
