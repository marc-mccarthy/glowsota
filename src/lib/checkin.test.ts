import * as Location from 'expo-location';

import { supabase } from '@/lib/supabase';
import { track } from '@/lib/telemetry';

import { checkInError, checkInMessage, sendCheckIn } from './checkin';

jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn() }));

const phone = Location as jest.Mocked<typeof Location>;
const rpc = supabase.rpc as jest.Mock;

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

describe('sendCheckIn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as never);
    phone.getCurrentPositionAsync.mockResolvedValue({ coords: { longitude: -93.2, latitude: 44.97 } } as never);
  });

  it('sends where the phone is, precisely, and thanks the visitor', async () => {
    rpc.mockResolvedValue({ data: 'dark_pending', error: null });
    await expect(sendCheckIn('d1', 'dark')).resolves.toBe('Thanks. It shows as dark once more people say so.');
    expect(phone.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: Location.Accuracy.High });
    expect(rpc).toHaveBeenCalledWith('check_in', { p_display: 'd1', p_lng: -93.2, p_lat: 44.97, p_state: 'dark' });
    expect(track).toHaveBeenCalledWith('checked_in', { state: 'dark' });
  });

  it('asks for location first and sends nothing without it', async () => {
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false } as never);
    await expect(sendCheckIn('d1', 'lit')).rejects.toThrow('Location is needed to check in: you have to be at the display.');
    expect(phone.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('turns a refusal into plain words and counts nothing', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'already checked in' } });
    await expect(sendCheckIn('d1', 'lit')).rejects.toThrow('You already checked in here in the last 6 hours.');
    expect(track).not.toHaveBeenCalled();
  });
});
