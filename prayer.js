'use strict';
// Prayer time calculation (astronomical method, after PrayTimes.org).
// Defaults follow Qatar: Fajr at 18°, Isha 90 minutes after Maghrib, standard (Shafi'i) Asr.
const PrayerCalc = (() => {
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const sin = d => Math.sin(rad(d)), cos = d => Math.cos(rad(d)), tan = d => Math.tan(rad(d));
  const asin = x => deg(Math.asin(x)), acos = x => deg(Math.acos(Math.max(-1, Math.min(1, x))));
  const atan2 = (y, x) => deg(Math.atan2(y, x)), acot = x => deg(Math.atan(1 / x));
  const fix = (a, b) => { a = a - b * Math.floor(a / b); return a < 0 ? a + b : a; };

  function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }
  function sunPos(jd) {
    const D = jd - 2451545.0;
    const g = fix(357.529 + 0.98560028 * D, 360);
    const q = fix(280.459 + 0.98564736 * D, 360);
    const L = fix(q + 1.915 * sin(g) + 0.020 * sin(2 * g), 360);
    const e = 23.439 - 0.00000036 * D;
    const RA = atan2(cos(e) * sin(L), cos(L)) / 15;
    return { decl: asin(sin(e) * sin(L)), eqt: q / 15 - fix(RA, 24) };
  }
  // Returns hours (local) for each time on the given date.
  function times(date, lat, lng, tz, asrFactor = 1, fajrAngle = 18, ishaMinutes = 90) {
    const jd = julian(date.getFullYear(), date.getMonth() + 1, date.getDate()) - lng / (15 * 24);
    const mid = t => fix(12 - sunPos(jd + t).eqt, 24);
    const angleT = (a, t, ccw) => {
      const dec = sunPos(jd + t).decl;
      const T = acos((-sin(a) - sin(dec) * sin(lat)) / (cos(dec) * cos(lat))) / 15;
      return mid(t) + (ccw ? -T : T);
    };
    const asrT = (f, t) => {
      const dec = sunPos(jd + t).decl;
      return angleT(-acot(f + tan(Math.abs(lat - dec))), t);
    };
    const adj = h => h + tz - lng / 15;
    const maghrib = adj(angleT(0.833, 18 / 24, false));
    return {
      fajr: adj(angleT(fajrAngle, 5 / 24, true)),
      sunrise: adj(angleT(0.833, 6 / 24, true)),
      dhuhr: adj(mid(12 / 24)),
      asr: adj(asrT(asrFactor, 13 / 24)),
      maghrib,
      isha: maghrib + ishaMinutes / 60,
    };
  }
  return { times };
})();
