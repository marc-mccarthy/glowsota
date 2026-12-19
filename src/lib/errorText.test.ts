import { errorText } from './errorText';

describe('errorText', () => {
  it('says plainly when there is no signal, on web and on phones', () => {
    for (const raw of ['TypeError: Failed to fetch', 'Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Network request failed'])
      expect(errorText(new Error(raw))).toBe('No signal here, so that did not send. Try again in a moment.');
  });

  it('keeps any other message, from an Error or a Supabase error object', () => {
    expect(errorText(new Error('You already checked in here in the last 6 hours.'))).toBe('You already checked in here in the last 6 hours.');
    expect(errorText({ message: 'comment limit reached, try again later' })).toBe('comment limit reached, try again later');
    expect(errorText('plain')).toBe('plain');
    expect(errorText(null)).toBe('null');
    expect(errorText(undefined)).toBe('undefined');
  });
});
