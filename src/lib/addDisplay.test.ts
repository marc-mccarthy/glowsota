import type { SupabaseClient } from '@supabase/supabase-js';

import { type AddForm, missing, placeFields, postDisplay, postError, snapToAddress } from './addDisplay';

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

  it('takes a blank ZIP or 5 digits', () => {
    expect(missing({ ...form, zip: ' ' })).toBeNull();
    expect(missing({ ...form, zip: '5540' })).toBe('The ZIP is 5 digits.');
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
    expect(snapToAddress(undefined)).toBeNull();
  });
});

describe('a searched address', () => {
  it('fills the street and the town from the search row', () => {
    expect(placeFields({ kind: 'address', label: '123 Maple St', detail: 'Minneapolis, Minnesota', lng: 1, lat: 2, zoom: 17 }))
      .toEqual({ address: '123 Maple St', city: 'Minneapolis' });
  });

  it('leaves the town blank when the row has none', () => {
    expect(placeFields({ kind: 'address', label: 'Maple St', detail: '', lng: 1, lat: 2, zoom: 16 })).toEqual({ address: 'Maple St', city: '' });
  });
});

describe('posting', () => {
  it('sends the form, trimmed, with no owner flag', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 'maple-street-lights-a1b2c3', status: 'pending' }], error: null });
    await expect(postDisplay({ rpc } as unknown as SupabaseClient, form)).resolves.toEqual({ id: 'd1', slug: 'maple-street-lights-a1b2c3', status: 'pending' });
    expect(rpc).toHaveBeenCalledWith('create_display', {
      p_title: 'Maple Street Lights', p_description: 'Synced to 99.1 FM', p_lng: -93.2, p_lat: 44.97,
      p_address: '123 Maple St', p_city: 'Minneapolis', p_zip: '55401', p_tags: ['drive_by'], p_hours: '5 to 10 pm',
      p_address_source: 'metrogis',
    });
  });

  it('sends a blank ZIP and blank hours as none', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ id: 'd1', slug: 's', status: 'live' }], error: null });
    await postDisplay({ rpc } as unknown as SupabaseClient, { ...form, zip: ' ', hours: '' });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_zip: null, p_hours: null });
  });

  it('turns a duplicate into the slug of the display already on the map', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { message: 'duplicate:maple-street-lights' } });
    await expect(postDisplay({ rpc } as unknown as SupabaseClient, form)).rejects.toMatchObject({ duplicate: 'maple-street-lights' });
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
  });
});
