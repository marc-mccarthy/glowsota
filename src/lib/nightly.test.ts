import { OFF_TIMES, ON_TIMES, clockMinutes, duskMinutes, isOn, minutesOf, shortTime, timesLine } from '@/lib/nightly';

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

  it('falls back to 5 p.m. in the white nights, when the sun never sinks 6° below the horizon', () => {
    expect(duskMinutes(new Date(2026, 5, 21, 12), { lng: 18.96, lat: 69.65 }, 120)).toBe(17 * 60);
  });

  it('gives the almanac minute through the year, north and south of the equator', () => {
    const sydney = { lng: 151.21, lat: -33.87 };
    expect(duskMinutes(new Date(2026, 11, 21, 12), minneapolis, CST)).toBe(17 * 60 + 8);
    expect(duskMinutes(new Date(2026, 10, 15, 12), minneapolis, CST)).toBe(17 * 60 + 16);
    expect(duskMinutes(new Date(2026, 2, 20, 12), minneapolis, -300)).toBe(19 * 60 + 55);
    expect(duskMinutes(new Date(2026, 3, 15, 12), minneapolis, -300)).toBe(20 * 60 + 29);
    expect(duskMinutes(new Date(2026, 6, 4, 12), minneapolis, -300)).toBe(21 * 60 + 40);
    expect(duskMinutes(new Date(2026, 9, 1, 12), minneapolis, -300)).toBe(19 * 60 + 23);
    expect(duskMinutes(new Date(2026, 11, 21, 12), sydney, 660)).toBe(20 * 60 + 34);
    expect(duskMinutes(new Date(2026, 5, 21, 12), sydney, 600)).toBe(17 * 60 + 21);
  });

  it('uses the device time zone when none is given', () => {
    expect(duskMinutes(new Date(2026, 11, 21, 12), minneapolis)).toBe(17 * 60 + 8);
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
    expect(isOn(late, 30, dusk)).toBe(true);
    expect(isOn(late, 31, dusk)).toBe(false);
    expect(isOn(late, 45, dusk)).toBe(false);
  });

  it('mixes a set off time with an unknown on time', () => {
    expect(isOn({ lights_off: '21:00' }, 21 * 60 + 30, dusk)).toBe(false);
    expect(isOn({ lights_off: '21:00' }, 18 * 60, dusk)).toBe(true);
  });

  it('keeps lights on around the clock when the off time equals the on time', () => {
    const same = { lights_on: '18:00', lights_off: '18:00' };
    expect(isOn(same, 12 * 60, dusk)).toBe(true);
    expect(isOn(same, 3 * 60, dusk)).toBe(true);
  });

  it('reads clock times', () => {
    expect(clockMinutes('07:05')).toBe(425);
  });
});

describe('minutesOf', () => {
  it('counts the minutes and seconds since local midnight', () => {
    expect(minutesOf(new Date(2026, 11, 21, 17, 30, 30))).toBe(17 * 60 + 30.5);
  });
});

describe('time choices', () => {
  it('offers the common on and off times', () => {
    expect(ON_TIMES).toEqual([
      { value: null, label: 'At dusk' }, { value: '16:00', label: '4 pm' }, { value: '16:30', label: '4:30 pm' },
      { value: '17:00', label: '5 pm' }, { value: '17:30', label: '5:30 pm' }, { value: '18:00', label: '6 pm' },
      { value: '19:00', label: '7 pm' },
    ]);
    expect(OFF_TIMES).toEqual([
      { value: null, label: 'Not sure' }, { value: '20:00', label: '8 pm' }, { value: '21:00', label: '9 pm' },
      { value: '22:00', label: '10 pm' }, { value: '23:00', label: '11 pm' }, { value: '00:00', label: 'Midnight' },
      { value: '01:00', label: '1 am' }, { value: '07:00', label: 'All night' },
    ]);
  });

  it('keeps all night lit until morning', () => {
    const allNight = OFF_TIMES.find((t) => t.label === 'All night')!.value;
    const times = { lights_on: '17:00', lights_off: allNight };
    expect(isOn(times, 3 * 60, 17 * 60)).toBe(true);
    expect(isOn(times, 5 * 60 + 30, 17 * 60)).toBe(true);
    expect(isOn(times, 12 * 60, 17 * 60)).toBe(false);
  });
});

describe('timesLine', () => {
  it('says nothing when no time is set', () => {
    expect(timesLine({ on: null, off: null })).toBeNull();
  });

  it('reads the set times in plain words', () => {
    expect(timesLine({ on: '17:30', off: '00:00' })).toBe('5:30 pm to midnight');
    expect(timesLine({ on: null, off: '22:00' })).toBe('Dusk to 10 pm');
    expect(timesLine({ on: '17:00', off: null })).toBe('From 5 pm');
    expect(timesLine({ on: '16:00', off: '07:00' })).toBe('4 pm until morning');
    expect(timesLine({ on: '19:15', off: '01:00' })).toBe('7:15 pm to 1 am');
    expect(timesLine({ on: '12:00', off: '00:30' })).toBe('12 pm to 12:30 am');
    expect(timesLine({ on: '17:05', off: null })).toBe('From 5:05 pm');
  });
});

describe('shortTime', () => {
  it("drops the database's seconds", () => {
    expect(shortTime('17:30:00')).toBe('17:30');
    expect(shortTime(null)).toBeNull();
    expect(shortTime(undefined)).toBeNull();
  });
});
