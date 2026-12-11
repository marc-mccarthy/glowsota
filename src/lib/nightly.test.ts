import { clockMinutes, duskMinutes, isOn } from '@/lib/nightly';

const CST = -360;
const minneapolis = { lng: -93.27, lat: 44.98 };

describe('duskMinutes', () => {
  it('puts civil dusk in Minneapolis on the shortest day at about 5:06 p.m.', () => {
    const dusk = duskMinutes(new Date(2026, 11, 21, 12), minneapolis, CST);
    expect(dusk).toBeGreaterThanOrEqual(17 * 60);
    expect(dusk).toBeLessThanOrEqual(17 * 60 + 12);
  });

  it('is later in early July, the Fourth of July season', () => {
    const dusk = duskMinutes(new Date(2026, 6, 4, 12), minneapolis, -300);
    expect(dusk).toBeGreaterThanOrEqual(21 * 60 + 25);
    expect(dusk).toBeLessThanOrEqual(21 * 60 + 50);
  });

  it('falls back to 5 p.m. where the sun never sets or rises far enough', () => {
    expect(duskMinutes(new Date(2026, 11, 21, 12), { lng: 15, lat: 78 }, 60)).toBe(17 * 60);
  });
});

describe('isOn', () => {
  const dusk = 17 * 60;
  it('counts unknown hours as dusk to 10 p.m.', () => {
    expect(isOn({}, 16 * 60 + 59, dusk)).toBe(false);
    expect(isOn({}, 17 * 60, dusk)).toBe(true);
    expect(isOn({ lights_on: null, lights_off: null }, 22 * 60, dusk)).toBe(true);
    expect(isOn({}, 22 * 60 + 1, dusk)).toBe(false);
  });

  it('uses the set times, and an off time after midnight', () => {
    const late = { lights_on: '18:00', lights_off: '00:30' };
    expect(isOn(late, 17 * 60 + 30, dusk)).toBe(false);
    expect(isOn(late, 23 * 60 + 50, dusk)).toBe(true);
    expect(isOn(late, 24 * 60 + 15, dusk)).toBe(true);
    expect(isOn(late, 15, dusk)).toBe(true);
    expect(isOn(late, 45, dusk)).toBe(false);
  });

  it('mixes a set off time with an unknown on time', () => {
    expect(isOn({ lights_off: '21:00' }, 21 * 60 + 30, dusk)).toBe(false);
    expect(isOn({ lights_off: '21:00' }, 18 * 60, dusk)).toBe(true);
  });

  it('reads clock times', () => {
    expect(clockMinutes('07:05')).toBe(425);
  });
});
