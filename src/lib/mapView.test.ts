import { formatAt, nextSnap, paddedBox, parseAt, routeFitPadding, settleSnap, snapHeights, TONIGHT_PEEK } from './mapView';

describe('parseAt', () => {
  it('reads lat,lng,zoom', () => {
    expect(parseAt('44.97,-93.2,12.5')).toEqual({ lat: 44.97, lng: -93.2, zoom: 12.5 });
  });

  it('takes the first value of a repeated param', () => {
    expect(parseAt(['45,-93,10', '1,1,1'])).toEqual({ lat: 45, lng: -93, zoom: 10 });
  });

  it.each([undefined, '', '44.97,-93.2', '44.97,-93.2,12,1', 'a,b,c', '91,0,3', '0,181,3', '0,0,23', '0,0,-1', '1e3,0,1', ' ,0,1'])(
    'ignores %p',
    (raw) => expect(parseAt(raw)).toBeNull(),
  );

  it('round-trips through formatAt', () => {
    const v = { lat: 44.976543, lng: -93.265432, zoom: 13.456 };
    expect(formatAt(v)).toBe('44.97654,-93.26543,13.46');
    expect(parseAt(formatAt(v))).toEqual({ lat: 44.97654, lng: -93.26543, zoom: 13.46 });
  });
});

describe('paddedBox', () => {
  const bounds = { minLng: -93.31, minLat: 44.93, maxLng: -93.19, maxLat: 45.01 };

  it('contains the visible bounds with a cell of margin', () => {
    const box = paddedBox(bounds, 12);
    const step = 360 / 2 ** 12 / 4;
    expect(box.minLng).toBeLessThanOrEqual(bounds.minLng - step + 1e-9);
    expect(box.minLat).toBeLessThanOrEqual(bounds.minLat - step + 1e-9);
    expect(box.maxLng).toBeGreaterThanOrEqual(bounds.maxLng + step - 1e-9);
    expect(box.maxLat).toBeGreaterThanOrEqual(bounds.maxLat + step - 1e-9);
  });

  it('gives the same box for a small pan, so the cached pins are reused', () => {
    const nudged = { minLng: bounds.minLng + 0.001, minLat: bounds.minLat + 0.001, maxLng: bounds.maxLng + 0.001, maxLat: bounds.maxLat + 0.001 };
    expect(paddedBox(nudged, 12)).toEqual(paddedBox(bounds, 12));
  });

  it('stays inside the world at low zoom', () => {
    expect(paddedBox({ minLng: -179, minLat: -80, maxLng: 179, maxLat: 80 }, 0)).toEqual({ minLng: -180, minLat: -90, maxLng: 180, maxLat: 90 });
  });
});

describe('bottom sheet stops', () => {
  const h = snapHeights(844);

  it('peeks, fills half, and leaves the top of the map showing when full', () => {
    expect(h).toEqual({ peek: 148, half: 422, full: 724 });
  });

  it('peeks taller to hold the Tonight card, never past full', () => {
    expect(snapHeights(844, TONIGHT_PEEK).peek).toBe(300);
    expect(snapHeights(300, TONIGHT_PEEK).peek).toBe(150);
    expect(snapHeights(560, TONIGHT_PEEK).peek).toBe(280);
  });

  it('never makes a stop taller than full on a short window', () => {
    const short = snapHeights(240);
    expect(short.peek).toBeLessThanOrEqual(short.full);
    expect(short.half).toBeLessThanOrEqual(short.full);
  });

  it('a slow drag settles on the nearest stop', () => {
    expect(settleSnap(200, 0, h)).toBe('peek');
    expect(settleSnap(380, 0.2, h)).toBe('half');
    expect(settleSnap(700, -0.2, h)).toBe('full');
  });

  it('a fast flick moves one stop in its direction', () => {
    expect(settleSnap(430, -1, h)).toBe('full');
    expect(settleSnap(410, 1, h)).toBe('peek');
    expect(settleSnap(715, 1.2, h)).toBe('half');
  });

  it('a flick past the end stays at the end', () => {
    expect(settleSnap(800, -2, h)).toBe('full');
    expect(settleSnap(100, 2, h)).toBe('peek');
  });

  it('a tap on the handle steps up and wraps from full to peek', () => {
    expect(nextSnap('peek')).toBe('half');
    expect(nextSnap('half')).toBe('full');
    expect(nextSnap('full')).toBe('peek');
  });
});

// A numbered stop is a 12 px circle with a 2 px ring, so its edge sits 14 px out from the fitted point.
const STOP = 14;

describe('routeFitPadding', () => {
  it('keeps a phone route clear of the floating search, chips and map buttons', () => {
    const p = routeFitPadding(true);
    expect(p.top).toBeGreaterThanOrEqual(116 + 20);
    expect(p.right).toBeGreaterThanOrEqual(10 + 44 + STOP + 10);
    expect(p.bottom).toBe(40);
  });

  it('keeps a desktop route clear of the map buttons', () => {
    const p = routeFitPadding(false);
    expect(p.top).toBeGreaterThanOrEqual(10 + 20);
    expect(p.right).toBeGreaterThanOrEqual(10 + 44 + STOP + 10);
    expect(p.bottom).toBe(40);
  });
});
