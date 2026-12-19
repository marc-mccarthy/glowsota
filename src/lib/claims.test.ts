import type { SupabaseClient } from '@supabase/supabase-js';

import {
  claimCode, claimError, claimListing, claimState, HOURS_MAX, hoursProblem, removeMyListing, setHours, setLightsTimes, switchTonight, tonightMessage,
} from './claims';

const client = (result: { data?: unknown; error?: { message: string } | null }) => {
  const rpc = jest.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  return { db: { rpc } as unknown as SupabaseClient, rpc };
};

describe('who may claim', () => {
  const base = { status: 'live' as const, owner_listed: false, owner: false, claim: null, claimable: true };

  it('offers a claim on a live listing nobody owns', () => {
    expect(claimState(base)).toEqual({ canClaim: true, text: null });
  });

  it("offers no claim on someone else's own \"My house\" post, which the database says they cannot claim", () => {
    expect(claimState({ ...base, claimable: false })).toEqual({ canClaim: false, text: null });
  });

  it('offers nothing on an owned or unreviewed listing', () => {
    expect(claimState({ ...base, owner_listed: true })).toEqual({ canClaim: false, text: null });
    expect(claimState({ ...base, status: 'pending' })).toEqual({ canClaim: false, text: null });
  });

  it('says a claim is waiting, and offers no second one', () => {
    expect(claimState({ ...base, claim: 'pending' })).toEqual({ canClaim: false, text: 'Your claim is waiting for review. We check claims within 24 hours.' });
  });

  it('says a claim was turned down, and lets the person try again', () => {
    expect(claimState({ ...base, claim: 'rejected' })).toEqual({ canClaim: true, text: 'Your last claim was not approved. You can send a new one with a clearer photo.' });
  });
});

describe('claiming', () => {
  it('gets the code the photo must show', async () => {
    const { db, rpc } = client({ data: 'A1B2C3' });
    await expect(claimCode(db, 'd1')).resolves.toBe('A1B2C3');
    expect(rpc).toHaveBeenCalledWith('claim_code', { p_display: 'd1' });
  });

  it('sends the photo path and the trimmed note', async () => {
    const { db, rpc } = client({ data: 7 });
    await claimListing(db, 'd1', 'u1/d1/1.jpg', '  I live here  ');
    expect(rpc).toHaveBeenCalledWith('request_claim', { p_display: 'd1', p_photo_path: 'u1/d1/1.jpg', p_note: 'I live here' });
  });

  it('sends no note when it is blank', async () => {
    const { db, rpc } = client({ data: 7 });
    await claimListing(db, 'd1', 'u1/d1/1.jpg', '   ');
    expect(rpc).toHaveBeenCalledWith('request_claim', { p_display: 'd1', p_photo_path: 'u1/d1/1.jpg', p_note: null });
  });

  it('explains a refusal in plain words', async () => {
    const { db } = client({ error: { message: 'claim limit reached: 3 per day' } });
    await expect(claimListing(db, 'd1', 'u1/d1/1.jpg', '')).rejects.toThrow('You can send 3 claims a day. Try again tomorrow.');
    expect(claimError('This listing cannot be claimed')).toMatch(/If it is your home, choose Report this listing, then This is my home, remove it\./);
    expect(claimError('something else')).toBe('something else');
  });
});

describe('the owner switch', () => {
  it('switches the lights on or off for tonight', async () => {
    const { db, rpc } = client({ data: 'dark' });
    await expect(switchTonight(db, 'd1', false)).resolves.toBe('Marked off tonight. Visitors see it as dark.');
    expect(rpc).toHaveBeenCalledWith('set_display_tonight', { p_display: 'd1', p_on: false });
    expect(tonightMessage(true)).toBe('Marked on tonight. Visitors see it as lit.');
  });

  it('passes a database error on', async () => {
    const { db } = client({ error: { message: 'owners only' } });
    await expect(switchTonight(db, 'd1', true)).rejects.toThrow('owners only');
  });
});

describe('removing', () => {
  it('takes the owner\'s listing off the map', async () => {
    const { db, rpc } = client({});
    await expect(removeMyListing(db, 'd1')).resolves.toMatch(/^Done: your listing is off the map\./);
    expect(rpc).toHaveBeenCalledWith('remove_my_listing', { p_display: 'd1' });
  });
});

describe('lights times', () => {
  it('saves the on and off times, or clears them', async () => {
    const { db, rpc } = client({ data: null });
    await expect(setLightsTimes(db, 'd1', '17:00', '00:00')).resolves.toBe('Times saved.');
    expect(rpc).toHaveBeenCalledWith('set_lights_times', { p_display: 'd1', p_on: '17:00', p_off: '00:00' });
    await setLightsTimes(db, 'd1', null, null);
    expect(rpc).toHaveBeenLastCalledWith('set_lights_times', { p_display: 'd1', p_on: null, p_off: null });
  });

  it('throws when the database refuses', async () => {
    const { db } = client({ error: { message: 'owners only' } });
    await expect(setLightsTimes(db, 'd1', '17:00', null)).rejects.toThrow('owners only');
  });
});

describe('hours', () => {
  it('accepts up to the database limit after trimming', () => {
    expect(hoursProblem(`  ${'x'.repeat(HOURS_MAX)}  `)).toBeNull();
    expect(hoursProblem('x'.repeat(HOURS_MAX + 1))).toBe(`Keep the hours under ${HOURS_MAX} letters.`);
  });

  it('saves the hours and returns what was stored', async () => {
    const { db, rpc } = client({ data: '5 to 10 pm' });
    await expect(setHours(db, 'd1', ' 5 to 10 pm ')).resolves.toBe('Hours saved.');
    expect(rpc).toHaveBeenCalledWith('set_display_hours', { p_display: 'd1', p_hours: '5 to 10 pm' });
  });

  it('clears the hours when left empty', async () => {
    const { db } = client({ data: null });
    await expect(setHours(db, 'd1', '')).resolves.toBe('Hours cleared.');
  });

  it('refuses long hours before calling the database', async () => {
    const { db, rpc } = client({});
    await expect(setHours(db, 'd1', 'x'.repeat(HOURS_MAX + 1))).rejects.toThrow(/under 100/);
    expect(rpc).not.toHaveBeenCalled();
  });
});
