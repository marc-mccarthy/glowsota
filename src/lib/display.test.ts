import type { SupabaseClient } from '@supabase/supabase-js';
import { Share } from 'react-native';

import { commentNoteSpot, directionsUrl, type NoteSpot, displayLink, fmText, litLine, noteSpot, shareLink, shareNav, siteOrigin, stepPhoto, swipeStep, toggleSave } from './display';
import { SITE } from './outside';

const NOW = new Date('2026-12-09T21:00:00-06:00').getTime();
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe('litLine', () => {
  it('says when someone last saw it lit tonight', () => {
    expect(litLine('lit', minutesAgo(0.5), NOW)).toBe('Lit tonight · seen just now');
    expect(litLine('lit', minutesAgo(25), NOW)).toBe('Lit tonight · seen 25 min ago');
    expect(litLine('lit', minutesAgo(190), NOW)).toBe('Lit tonight · seen 3 h ago');
  });
  it('turns minutes into hours from the hour on', () => {
    expect(litLine('lit', minutesAgo(1), NOW)).toBe('Lit tonight · seen 1 min ago');
    expect(litLine('lit', minutesAgo(59), NOW)).toBe('Lit tonight · seen 59 min ago');
    expect(litLine('lit', minutesAgo(60), NOW)).toBe('Lit tonight · seen 1 h ago');
  });
  it('says lit tonight without a time when no check-in time is known', () => {
    expect(litLine('lit', null, NOW)).toBe('Lit tonight');
  });
  it('says dark when it was reported dark', () => {
    expect(litLine('dark', minutesAgo(25), NOW)).toBe('Reported dark tonight');
  });
  it('without a check-in tonight, says when it was last seen lit', () => {
    expect(litLine('unknown', '2026-12-03T12:00:00-06:00', NOW)).toMatch(/^No check-in tonight · last seen lit Dec 3$/);
    expect(litLine('unknown', null, NOW)).toBe('No check-in tonight');
    expect(litLine('unknown', '2025-12-20T12:00:00-06:00', NOW)).toBe('No check-in tonight · last seen lit Dec 20, 2025');
  });
  it('says when it was not seen lit yet this season', () => {
    expect(litLine('unknown', '2025-12-20T12:00:00-06:00', NOW, false)).toBe('Not seen lit yet this season · last seen lit Dec 20, 2025');
    expect(litLine('unknown', null, NOW, false)).toBe('Not seen lit yet this season');
    expect(litLine('unknown', '2026-01-03T20:00:00-06:00', NOW, false)).toBe('Not seen lit yet this season · last seen lit Jan 3, 2026');
  });
});

describe('fmText', () => {
  it('tells drivers which station to tune to', () => {
    expect(fmText('99.1')).toBe('Tune to 99.1 FM');
    expect(fmText(' 88.5 fm ')).toBe('Tune to 88.5 FM');
    expect(fmText('101.3 FM')).toBe('Tune to 101.3 FM');
    expect(fmText('88.5fm')).toBe('Tune to 88.5 FM');
    expect(fmText('88.5  FM')).toBe('Tune to 88.5 FM');
    expect(fmText('KFMX 99.1')).toBe('Tune to KFMX 99.1 FM');
  });
  it('shows nothing without a station', () => {
    expect(fmText(null)).toBeNull();
    expect(fmText('  ')).toBeNull();
  });
});

describe('links', () => {
  it('points directions at the display', () => {
    expect(directionsUrl(44.97, -93.2)).toBe('https://www.google.com/maps/dir/?api=1&destination=44.97%2C-93.2');
  });
  it('builds the public page link from the site origin', () => {
    expect(displayLink('maple st', 'https://glowsota.com')).toBe('https://glowsota.com/d/maple%20st');
  });
});

describe('swipeStep', () => {
  it('moves to the next photo on a swipe left and back on a swipe right', () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(80, -10)).toBe(-1);
    expect(swipeStep(-50, 0)).toBe(1);
  });

  it('ignores a short drag and a mostly up-and-down one', () => {
    expect(swipeStep(-30, 0)).toBe(0);
    expect(swipeStep(-80, 120)).toBe(0);
    expect(swipeStep(-80, 80)).toBe(0);
  });
});

describe('stepPhoto', () => {
  it('moves through the photos and wraps at the ends', () => {
    expect(stepPhoto(0, 1, 3)).toBe(1);
    expect(stepPhoto(2, 1, 3)).toBe(0);
    expect(stepPhoto(0, -1, 3)).toBe(2);
    expect(stepPhoto(0, 1, 1)).toBe(0);
  });
});

describe('shareLink', () => {
  const item = { title: 'Maple Street Lights', url: 'https://glowsota.com/d/maple' };
  it('uses the phone share sheet when there is one', async () => {
    const share = jest.fn().mockResolvedValue(undefined);
    await expect(shareLink(item, { share })).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith(item);
  });
  it('counts closing the share sheet as nothing done', async () => {
    const share = jest.fn().mockRejectedValue(Object.assign(new Error('closed'), { name: 'AbortError' }));
    await expect(shareLink(item, { share })).resolves.toBe('cancelled');
  });
  it('copies the link when the browser cannot share', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    await expect(shareLink(item, { clipboard: { writeText } })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(item.url);
  });
  it('falls back to copying when sharing fails for another reason', async () => {
    const share = jest.fn().mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    const writeText = jest.fn().mockResolvedValue(undefined);
    await expect(shareLink(item, { share, clipboard: { writeText } })).resolves.toBe('copied');
  });
  it('says so when neither works', async () => {
    await expect(shareLink(item, {})).rejects.toThrow('Could not share. The link is https://glowsota.com/d/maple');
  });
});

describe('sharing from the apps', () => {
  afterEach(() => jest.restoreAllMocks());
  it('links to the public site, since an app has no page address', () => {
    expect(siteOrigin('android')).toBe(SITE);
    expect(siteOrigin('ios')).toBe(SITE);
  });
  it('links to the page it is on in a browser', () => {
    expect(siteOrigin('web')).toBe(globalThis.location.origin);
  });
  it('uses the browser share sheet in a browser', () => {
    expect(shareNav('web')).toBe(navigator);
  });
  it('opens the phone share sheet with the link as the message', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    const item = { title: 'Maple Street Lights', url: `${SITE}/d/maple` };
    await expect(shareLink(item, shareNav('android'))).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: item.title, message: item.url, url: item.url });
  });
});

describe('toggleSave', () => {
  function client(error: object | null = null) {
    const insert = jest.fn().mockResolvedValue({ error });
    const match = jest.fn().mockResolvedValue({ error });
    const del = jest.fn(() => ({ match }));
    const from = jest.fn(() => ({ insert, delete: del }));
    return { c: { from } as unknown as SupabaseClient, from, insert, match };
  }
  it('saves a display the person has not saved', async () => {
    const m = client();
    await toggleSave('d1', 'u1', false, m.c);
    expect(m.from).toHaveBeenCalledWith('saves');
    expect(m.insert).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1' });
  });
  it('removes a saved display', async () => {
    const m = client();
    await toggleSave('d1', 'u1', true, m.c);
    expect(m.from).toHaveBeenCalledWith('saves');
    expect(m.match).toHaveBeenCalledWith({ display_id: 'd1', user_id: 'u1' });
  });
  it('counts a save already there as done, and raises other errors', async () => {
    await expect(toggleSave('d1', 'u1', false, client({ code: '23505' }).c)).resolves.toBeUndefined();
    await expect(toggleSave('d1', 'u1', false, client({ code: '42501', message: 'denied' }).c)).rejects.toEqual({ code: '42501', message: 'denied' });
  });
});

describe('noteSpot', () => {
  it('puts each message next to the button that was tapped', () => {
    expect(['star', 'save', 'share'].map(noteSpot)).toEqual(Array(3).fill('actions'));
    expect(['on', 'off'].map(noteSpot)).toEqual(['tonight', 'tonight']);
    expect(['hours', 'times', 'remove'].map(noteSpot)).toEqual(['hours', 'times', 'owner']);
    expect(['lit', 'dark'].map(noteSpot)).toEqual(['checkin', 'checkin']);
    expect(noteSpot('comment')).toBe('comment');
    expect(noteSpot('reply-c1')).toBe('reply-c1');
    expect(['delete-c1', 'block-c1', 'report-c1'].map(noteSpot)).toEqual(Array(3).fill('comment-c1'));
    expect(noteSpot('photo-report')).toBe('photo');
    expect(['photo', 'follow', 'claim', 'report'].map(noteSpot)).toEqual(['photo', 'follow', 'claim', 'report']);
  });
  it('keeps the message by the buttons for an action that only looks like a comment one', () => {
    expect(noteSpot('undelete-c1')).toBe('actions');
    expect(noteSpot('delete-c1\nx')).toBe('actions');
  });
});

describe('commentNoteSpot', () => {
  it("keeps a message in its comment's card while the comment is shown", () => {
    expect(commentNoteSpot('comment-c1', ['c1', 'c2'])).toBe('comment-c1');
  });
  it('moves the message under the Post row once the comment is gone', () => {
    expect(commentNoteSpot('comment-c1', ['c2'])).toBe('comment');
    expect(commentNoteSpot('reply-c1', ['c2'])).toBe('comment');
    expect(commentNoteSpot('reply-c1', ['c1'])).toBe('reply-c1');
  });
  it('leaves other spots alone', () => {
    expect(commentNoteSpot('follow', [])).toBe('follow');
    expect(commentNoteSpot('comment', [])).toBe('comment');
    expect(commentNoteSpot('xcomment-c1' as NoteSpot, [])).toBe('xcomment-c1');
    expect(commentNoteSpot('comment-c1\nx', [])).toBe('comment-c1\nx');
  });
});
