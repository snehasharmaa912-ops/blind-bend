/* SYNTHETIC road for demonstration and tests. It is not a real place. */
(function (root) {
  function demoRoad() {
    const pts = [], lat0 = 30.0, lon0 = 78.0, mLat = 111195, mLon = mLat * Math.cos(lat0 * Math.PI / 180);
    let x = 0, y = 0, h = 0;
    const push = () => pts.push([lat0 + y / mLat, lon0 + x / mLon]);
    const straight = len => { for (let d = 0; d < len; d += 10) { x += 10 * Math.cos(h); y += 10 * Math.sin(h); push(); } };
    const arc = (R, deg) => {
      const total = R * Math.abs(deg) * Math.PI / 180, n = Math.ceil(total / 5), ds = total / n, dh = deg * Math.PI / 180 / n;
      for (let i = 0; i < n; i++) { h += dh / 2; x += ds * Math.cos(h); y += ds * Math.sin(h); h += dh / 2; push(); }
    };
    push();
    straight(500); arc(40, 90);    // sharp bend after a long straight
    straight(120); arc(200, -40);  // gentle bend
    straight(300); arc(25, -150);  // hairpin
    straight(60);  arc(60, 70);
    straight(400);
    return pts;
  }
  if (typeof module !== 'undefined') module.exports = demoRoad; else root.demoRoad = demoRoad;
})(this);
