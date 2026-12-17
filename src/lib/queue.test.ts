import { REASON_WORDS, reportCard } from './queue';

describe('report cards', () => {
  it('names the reason in words', () => {
    expect(REASON_WORDS.wrong_address).toBe('Wrong address');
    expect(REASON_WORDS.my_home_remove).toBe('Homeowner asks to remove their home');
  });

  it('says what was reported, and keeps the reporter\'s note apart', () => {
    expect(reportCard('display', 'display: Maple Street Lights\nWe moved')).toEqual({ what: 'Listing: Maple Street Lights', name: 'Maple Street Lights', note: 'We moved', handle: null });
    expect(reportCard('photo', 'photo: Maple Street Lights')).toEqual({ what: 'Photo on Maple Street Lights', name: 'Maple Street Lights', note: null, handle: null });
    expect(reportCard('user', 'user: jingle_jo')).toEqual({ what: 'Person: jingle_jo', name: 'jingle_jo', note: null, handle: 'jingle_jo' });
  });

  it('says when what was reported is gone', () => {
    expect(reportCard('tour', 'tour')).toEqual({ what: 'Tour, no longer there', name: null, note: null, handle: null });
    expect(reportCard('photo', 'photo\nblurry')).toEqual({ what: 'Photo, no longer there', name: null, note: 'blurry', handle: null });
  });
});
