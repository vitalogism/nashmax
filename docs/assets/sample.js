/* One sample game, three moments. Sample data for demonstrations, not a real lobby or a real stream.
   probs are placement odds in percent, 1st..8th. units feed the LED board (r, c on a 4 x 7 board;
   t is the cost tier 1-5, s the star level). */
window.NM_SAMPLE = [
  { stage: "3-2", avp: 4.62, delta: null, top4: 47, first: 9,
    probs: [9, 11, 13, 14, 15, 15, 13, 10],
    units: [
      { r: 0, c: 2, t: 2, s: 2 }, { r: 0, c: 4, t: 3, s: 1 }, { r: 1, c: 3, t: 1, s: 2 },
      { r: 3, c: 2, t: 1, s: 2 }, { r: 3, c: 3, t: 2, s: 1 }, { r: 3, c: 4, t: 1, s: 1 } ] },
  { stage: "4-2", avp: 3.4, delta: -1.22, top4: 70, first: 22,
    probs: [22, 21, 15, 12, 11, 9, 6, 4],
    units: [
      { r: 0, c: 1, t: 4, s: 2 }, { r: 0, c: 3, t: 3, s: 2 }, { r: 0, c: 5, t: 3, s: 1 },
      { r: 1, c: 2, t: 2, s: 3 }, { r: 2, c: 4, t: 4, s: 1 },
      { r: 3, c: 1, t: 1, s: 3 }, { r: 3, c: 3, t: 2, s: 2 }, { r: 3, c: 5, t: 2, s: 2 } ] },
  { stage: "5-1", avp: 2.18, delta: -1.22, top4: 88, first: 41,
    probs: [41, 22, 14, 11, 6, 3, 2, 1],
    units: [
      { r: 0, c: 1, t: 4, s: 2 }, { r: 0, c: 3, t: 5, s: 1 }, { r: 0, c: 5, t: 4, s: 2 },
      { r: 1, c: 2, t: 3, s: 3 }, { r: 1, c: 4, t: 5, s: 1 }, { r: 2, c: 4, t: 4, s: 2 },
      { r: 3, c: 1, t: 2, s: 3 }, { r: 3, c: 3, t: 3, s: 2 }, { r: 3, c: 5, t: 2, s: 3 } ] },
];
