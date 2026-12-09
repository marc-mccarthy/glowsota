import { checkInError, checkInMessage } from './checkin';

describe('checkInMessage', () => {
  it('thanks the visitor for what counted', () => {
    expect(checkInMessage('lit')).toBe('Thanks: marked lit tonight.');
    expect(checkInMessage('dark')).toBe('Thanks: marked dark tonight.');
  });
  it('says a lone dark report waits for others', () => {
    expect(checkInMessage('dark_pending')).toBe('Thanks. It shows as dark once more people say so.');
  });
  it('says the owner switched the lights off tonight', () => {
    expect(checkInMessage('owner_off')).toBe('Thanks. The owner switched these lights off tonight, so it shows as dark.');
  });
});

describe('checkInError', () => {
  it('explains the rules in plain words', () => {
    expect(checkInError('too far from display')).toBe('Check in when you are at the display. Your location shows you more than 500 feet away; if you are there, wait a moment for it to settle and try again.');
    expect(checkInError('already checked in')).toBe('You already checked in here in the last 6 hours.');
  });
  it('passes other errors through', () => {
    expect(checkInError('network down')).toBe('network down');
  });
});
