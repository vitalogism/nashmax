/* NashMax Capture: the dummy Set 19 game the deck replays.

   SAMPLE DATA. A hand-authored Set 19 game arc (K/DA, a loss streak into a stage 4 rolldown), not a
   recorded match and not model output. Every odds read below is labelled "sample" in the UI.

   Round shape
     s       stage-round "2-1"          kind   carousel | pve | pvp
     hp, gold, lvl, streak (+ wins / − losses), res  "W" | "L" | "" (no fight)
     board   [[api, slot 0-27 (row 0 = front), star, [items]]] when it changed this round
     bench   [api] when it changed       rack  [item] when it changed
     aug     { pick, offers, rerolled, tier } on augment rounds
     shop    { rr: rerolls, buy: buys, spent: gold, secs: rolldown seconds }
     ev      [[pipeline cell, text]]    cells: enc shop arm item car
     probs   1st..8th % on keyframe rounds; the rounds between are interpolated */
(function (root) {
  "use strict";

  var CHAMPS = {
    DA_Lillia19: ["Lillia", 1, "K/DA · Bodyguard"],
    DA_Neeko19: ["Neeko", 1, "K/DA · Encore · Prodigy"],
    DA_Kennen19: ["Kennen", 1, "True Damage · Bodyguard"],
    DA_Gragas19: ["Gragas", 2, "K/DA · Juggernaut"],
    DA_Ezreal19: ["Ezreal", 2, "Heartsteel · Encore"],
    DA_Evelynn19: ["Evelynn", 3, "K/DA · Renegade"],
    DA_Kaisa19: ["Kai'Sa", 3, "K/DA · Trickshot"],
    DA_19_Ahri: ["Ahri", 4, "K/DA · Choreographer"],
    DA_Leona19: ["Leona", 4, "K/DA · Bodyguard · Manager"],
    DA_Alune19: ["Alune", 4, "Heartsteel · Manager · Prodigy"],
    DA_AkaliKDA19: ["Akali", 5, "K/DA"],
  };
  var ITEMS = {
    Component_TearOfTheGoddess: "Tear of the Goddess", Component_GiantsBelt: "Giant's Belt",
    Component_ChainVest: "Chain Vest", Component_NegatronCloak: "Negatron Cloak",
    Component_NeedlesslyLargeRod: "Needlessly Large Rod", Component_RecurveBow: "Recurve Bow",
    Component_SparringGloves: "Sparring Gloves", Component_BFSword: "B.F. Sword",
    BlueBuff: "Blue Buff", JeweledGauntlet: "Jeweled Gauntlet", NashorsTooth: "Nashor's Tooth",
    WarmogsArmor: "Warmog's Armor", GargoyleStoneplate: "Gargoyle Stoneplate", DragonsClaw: "Dragon's Claw",
    GiantSlayer: "Giant Slayer", GuinsoosRageblade: "Guinsoo's Rageblade", HandOfJustice: "Hand of Justice",
    SpiritVisage: "Spirit Visage", RabadonsDeathcap: "Rabadon's Deathcap",
  };

  var ENCOUNTER = "Star Attraction";

  var ROUNDS = [
    { s: "1-1", kind: "carousel", hp: 100, gold: 0, lvl: 1, streak: 0, res: "",
      board: [["DA_Lillia19", 3, 1, []]], rack: ["Component_TearOfTheGoddess"],
      probs: [12, 12, 13, 13, 13, 13, 12, 12],
      ev: [["enc", "Encounter locked: Star Attraction"], ["car", "Carousel pick: Lillia + Tear of the Goddess"]] },
    { s: "1-2", kind: "pve", hp: 100, gold: 1, lvl: 2, streak: 0, res: "",
      board: [["DA_Lillia19", 3, 1, []], ["DA_Gragas19", 2, 1, []]], rack: ["Component_TearOfTheGoddess", "Component_GiantsBelt"],
      shop: { rr: 0, buy: 1, spent: 2 },
      ev: [["shop", "Shop read: 5 slots · bought Gragas"], ["item", "PvE drop: Giant's Belt to the rack"]] },
    { s: "1-3", kind: "pve", hp: 100, gold: 2, lvl: 3, streak: 0, res: "",
      board: [["DA_Lillia19", 3, 1, []], ["DA_Gragas19", 2, 1, []], ["DA_Neeko19", 23, 1, []]],
      rack: ["Component_TearOfTheGoddess", "Component_GiantsBelt", "Component_ChainVest"],
      shop: { rr: 0, buy: 2, spent: 2 }, bench: ["DA_Lillia19"],
      ev: [["shop", "Bought Neeko and a second Lillia"], ["item", "PvE drop: Chain Vest to the rack"]] },
    { s: "1-4", kind: "pve", hp: 100, gold: 6, lvl: 3, streak: 0, res: "",
      rack: ["Component_TearOfTheGoddess", "Component_GiantsBelt", "Component_ChainVest", "Component_NegatronCloak"],
      shop: { rr: 0, buy: 1, spent: 2 }, bench: ["DA_Lillia19", "DA_Gragas19"],
      ev: [["item", "PvE drop: Negatron Cloak · rack 4 components"], ["car", "Bench read: 2 of 9 slots"]] },

    { s: "2-1", kind: "pvp", hp: 98, gold: 10, lvl: 4, streak: -1, res: "L",
      aug: { pick: "Cluttered Mind", tier: 2, offers: ["Cluttered Mind", "Backup Bows", "Rolling For Days"], rerolled: ["Called Shot"],
             avp: { "Cluttered Mind": 4.30, "Backup Bows": 4.41, "Rolling For Days": 4.52 } },
      board: [["DA_Lillia19", 3, 1, []], ["DA_Gragas19", 2, 1, []], ["DA_Neeko19", 23, 1, []], ["DA_Evelynn19", 4, 1, []]],
      shop: { rr: 1, buy: 1, spent: 9 },
      probs: [11, 13, 14, 14, 13, 13, 12, 10],
      ev: [["arm", "Augment modal: 3 offers + 1 reroll → Cluttered Mind"], ["shop", "Level 4 · bought Evelynn"], ["", "PvP lost · −2 HP"]] },
    { s: "2-2", kind: "pvp", hp: 95, gold: 14, lvl: 4, streak: -2, res: "L",
      board: [["DA_Lillia19", 3, 1, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Neeko19", 23, 1, []], ["DA_Evelynn19", 4, 1, []]],
      rack: ["Component_TearOfTheGoddess", "Component_GiantsBelt"], bench: ["DA_Lillia19"],
      shop: { rr: 0, buy: 2, spent: 4 },
      ev: [["shop", "Gragas 2★ from 2 buys"], ["item", "Slam: Gargoyle Stoneplate on Gragas · sticky lock"], ["", "PvP lost · −3 HP"]] },
    { s: "2-3", kind: "pvp", hp: 91, gold: 20, lvl: 5, streak: -3, res: "L",
      board: [["DA_Lillia19", 3, 2, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Neeko19", 23, 1, []], ["DA_Evelynn19", 4, 1, []], ["DA_Kennen19", 1, 1, []]],
      bench: [], shop: { rr: 0, buy: 2, spent: 3 },
      ev: [["shop", "Level 5 · bought Kennen · Lillia 2★"], ["", "PvP lost · −4 HP"]] },
    { s: "2-4", kind: "carousel", hp: 91, gold: 25, lvl: 5, streak: -3, res: "",
      bench: ["DA_Kaisa19"], rack: ["Component_TearOfTheGoddess", "Component_GiantsBelt", "Component_TearOfTheGoddess"],
      ev: [["car", "Carousel pick: Kai'Sa + Tear of the Goddess"]] },
    { s: "2-5", kind: "pvp", hp: 86, gold: 30, lvl: 5, streak: -4, res: "L",
      board: [["DA_Lillia19", 3, 2, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Neeko19", 23, 2, []], ["DA_Evelynn19", 4, 1, []], ["DA_Kaisa19", 25, 1, []]],
      bench: ["DA_Kennen19", "DA_Neeko19"], shop: { rr: 0, buy: 3, spent: 3 },
      ev: [["shop", "Neeko 2★ · 3 buys, 0 rerolls"], ["car", "Bench read: Kennen benched for Kai'Sa"], ["", "PvP lost · −5 HP · streak 4"]] },
    { s: "2-6", kind: "pvp", hp: 81, gold: 40, lvl: 5, streak: -5, res: "L",
      board: [["DA_Lillia19", 3, 2, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Neeko19", 23, 2, ["BlueBuff"]], ["DA_Evelynn19", 4, 1, []], ["DA_Kaisa19", 25, 1, []]],
      rack: ["Component_GiantsBelt"], shop: { rr: 0, buy: 0, spent: 0 },
      ev: [["item", "Slam: Blue Buff on Neeko · sticky lock"], ["", "PvP lost · −5 HP · 40 gold banked"]] },
    { s: "2-7", kind: "pve", hp: 81, gold: 48, lvl: 5, streak: -5, res: "",
      rack: ["Component_GiantsBelt", "Component_RecurveBow"], bench: ["DA_Kennen19", "DA_Neeko19", "DA_Ezreal19"],
      shop: { rr: 0, buy: 1, spent: 2 },
      ev: [["item", "Krugs: Recurve Bow + 3 gold"], ["car", "Bench read: 3 of 9 · Cluttered Mind counting"]] },

    { s: "3-1", kind: "pvp", hp: 75, gold: 50, lvl: 5, streak: -6, res: "L",
      probs: [9, 11, 13, 14, 15, 15, 13, 10],
      ev: [["shop", "Shop read: held 50 gold, no buys"], ["", "PvP lost · −6 HP · streak 6"]] },
    { s: "3-2", kind: "pvp", hp: 75, gold: 44, lvl: 6, streak: 1, res: "W",
      aug: { pick: "Stand United", tier: 2, offers: ["Stand United", "Big Grab Bag", "Kingslayer"], rerolled: [],
             avp: { "Stand United": 3.98, "Big Grab Bag": 4.06, "Kingslayer": 4.19 } },
      board: [["DA_Lillia19", 3, 2, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Neeko19", 23, 2, ["BlueBuff"]], ["DA_Evelynn19", 4, 1, []], ["DA_Kaisa19", 25, 2, []], ["DA_Kennen19", 1, 1, []]],
      bench: ["DA_Ezreal19"], shop: { rr: 1, buy: 2, spent: 10 },
      probs: [11, 13, 15, 15, 14, 13, 11, 8],
      ev: [["arm", "Augment modal: 3 offers, no reroll → Stand United"], ["shop", "Level 6 · Kai'Sa 2★"], ["", "PvP won · streak broken"]] },
    { s: "3-3", kind: "pvp", hp: 75, gold: 50, lvl: 6, streak: 2, res: "W",
      board: [["DA_Lillia19", 3, 2, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Neeko19", 23, 2, ["BlueBuff"]], ["DA_Evelynn19", 4, 1, []], ["DA_Kaisa19", 25, 2, ["GuinsoosRageblade"]], ["DA_Kennen19", 1, 1, []]],
      rack: ["Component_GiantsBelt"], shop: { rr: 0, buy: 0, spent: 0 },
      ev: [["item", "Slam: Guinsoo's Rageblade on Kai'Sa · sticky lock"], ["", "PvP won"]] },
    { s: "3-4", kind: "carousel", hp: 75, gold: 54, lvl: 6, streak: 2, res: "",
      bench: ["DA_Ezreal19", "DA_19_Ahri"], rack: ["Component_GiantsBelt", "Component_NeedlesslyLargeRod"],
      ev: [["car", "Carousel pick: Ahri + Needlessly Large Rod"]] },
    { s: "3-5", kind: "pvp", hp: 75, gold: 34, lvl: 7, streak: 3, res: "W",
      board: [["DA_Leona19", 3, 1, []], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Lillia19", 4, 2, []], ["DA_Evelynn19", 5, 1, []], ["DA_Neeko19", 22, 2, []], ["DA_19_Ahri", 24, 1, ["BlueBuff"]], ["DA_Kaisa19", 26, 2, ["GuinsoosRageblade"]]],
      bench: ["DA_Kennen19"], shop: { rr: 2, buy: 1, spent: 8 },
      probs: [13, 15, 16, 15, 13, 12, 9, 7],
      ev: [["shop", "Level 7 · bought Leona"], ["item", "Item move: Blue Buff from Neeko to Ahri · lock follows"], ["", "PvP won · streak 3"]] },
    { s: "3-6", kind: "pvp", hp: 68, gold: 46, lvl: 7, streak: -1, res: "L",
      shop: { rr: 2, buy: 1, spent: 6 },
      ev: [["shop", "2 rerolls, 1 buy"], ["", "PvP lost · −7 HP"]] },
    { s: "3-7", kind: "pve", hp: 68, gold: 52, lvl: 7, streak: -1, res: "",
      rack: ["Component_GiantsBelt", "Component_NeedlesslyLargeRod", "Component_SparringGloves", "Component_ChainVest"],
      probs: [14, 16, 16, 15, 13, 11, 9, 6],
      ev: [["item", "Wolves: Sparring Gloves + Chain Vest"]] },

    { s: "4-1", kind: "pvp", hp: 68, gold: 12, lvl: 8, streak: 1, res: "W",
      board: [["DA_Leona19", 3, 2, ["WarmogsArmor"]], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Lillia19", 1, 2, []], ["DA_Evelynn19", 5, 2, []], ["DA_Alune19", 22, 1, []], ["DA_Neeko19", 21, 2, []], ["DA_19_Ahri", 24, 2, ["BlueBuff", "JeweledGauntlet"]], ["DA_Kaisa19", 26, 2, ["GuinsoosRageblade"]]],
      bench: [], rack: [], shop: { rr: 8, buy: 3, spent: 28, secs: 4.2 },
      probs: [18, 19, 17, 15, 12, 9, 6, 4],
      ev: [["shop", "Fast rolldown: 8 rerolls, 3 buys in 4.2s"], ["shop", "Ahri 2★ · Leona 2★ · Evelynn 2★ · Alune"], ["item", "Slam: Jeweled Gauntlet on Ahri · Warmog's Armor on Leona"], ["", "PvP won"]] },
    { s: "4-2", kind: "pvp", hp: 68, gold: 18, lvl: 8, streak: 2, res: "W",
      aug: { pick: "Star Power", tier: 3, offers: ["Star Power", "Battle of the Bands", "Cybernetic Uplink"], rerolled: ["Capital Gains II"],
             avp: { "Star Power": 3.02, "Battle of the Bands": 3.10, "Cybernetic Uplink": 3.21 } },
      shop: { rr: 1, buy: 0, spent: 2 },
      probs: [19, 20, 17, 14, 12, 9, 6, 3],
      ev: [["arm", "Augment modal: 3 offers + 1 reroll → Star Power"], ["", "PvP won"]] },
    { s: "4-3", kind: "pvp", hp: 68, gold: 24, lvl: 8, streak: 3, res: "W",
      board: [["DA_Leona19", 3, 2, ["WarmogsArmor", "DragonsClaw"]], ["DA_Gragas19", 2, 2, ["GargoyleStoneplate"]], ["DA_Lillia19", 1, 2, []], ["DA_Evelynn19", 5, 2, []], ["DA_Alune19", 22, 1, []], ["DA_Neeko19", 21, 2, []], ["DA_19_Ahri", 24, 2, ["BlueBuff", "JeweledGauntlet", "NashorsTooth"]], ["DA_Kaisa19", 26, 2, ["GuinsoosRageblade"]]],
      shop: { rr: 0, buy: 1, spent: 4 },
      ev: [["item", "Slam: Nashor's Tooth on Ahri · Dragon's Claw on Leona"], ["", "PvP won · streak 3"]] },
    { s: "4-4", kind: "carousel", hp: 68, gold: 28, lvl: 8, streak: 3, res: "",
      bench: ["DA_Gragas19"], rack: ["Component_ChainVest"],
      ev: [["car", "Carousel pick: Gragas + Chain Vest"]] },
    { s: "4-5", kind: "pvp", hp: 68, gold: 30, lvl: 8, streak: 4, res: "W",
      shop: { rr: 2, buy: 1, spent: 6 },
      ev: [["shop", "2 rerolls, 1 buy"], ["", "PvP won · streak 4"]] },
    { s: "4-6", kind: "pvp", hp: 68, gold: 36, lvl: 8, streak: 5, res: "W",
      shop: { rr: 1, buy: 0, spent: 2 },
      ev: [["", "PvP won · streak 5"]] },
    { s: "4-7", kind: "pve", hp: 68, gold: 44, lvl: 8, streak: 5, res: "",
      rack: ["Component_ChainVest", "Component_BFSword", "Component_SparringGloves"],
      ev: [["item", "Raptors: B.F. Sword + Sparring Gloves"]] },

    { s: "5-1", kind: "pvp", hp: 68, gold: 10, lvl: 9, streak: 6, res: "W",
      board: [["DA_Leona19", 3, 2, ["WarmogsArmor", "DragonsClaw", "GargoyleStoneplate"]], ["DA_Gragas19", 2, 2, []], ["DA_Lillia19", 1, 2, []], ["DA_Evelynn19", 5, 2, []], ["DA_AkaliKDA19", 6, 1, []], ["DA_Alune19", 22, 1, []], ["DA_Neeko19", 21, 2, []], ["DA_19_Ahri", 24, 2, ["BlueBuff", "JeweledGauntlet", "NashorsTooth"]], ["DA_Kaisa19", 26, 2, ["GuinsoosRageblade"]]],
      bench: [], shop: { rr: 6, buy: 2, spent: 22 },
      probs: [23, 22, 18, 14, 10, 7, 4, 2],
      ev: [["shop", "Level 9 · 6 rerolls · bought Akali"], ["item", "Item move: Gargoyle Stoneplate from Gragas to Leona"], ["", "PvP won · streak 6"]] },
    { s: "5-2", kind: "pvp", hp: 57, gold: 16, lvl: 9, streak: -1, res: "L",
      shop: { rr: 1, buy: 0, spent: 2 },
      probs: [21, 21, 18, 15, 11, 8, 4, 2],
      ev: [["", "PvP lost · −11 HP"]] },
    { s: "5-3", kind: "pvp", hp: 57, gold: 22, lvl: 9, streak: 1, res: "W",
      shop: { rr: 2, buy: 1, spent: 9 },
      ev: [["shop", "2 rerolls, 1 buy"], ["", "PvP won"]] },
    { s: "5-4", kind: "carousel", hp: 57, gold: 26, lvl: 9, streak: 1, res: "",
      board: [["DA_Leona19", 3, 2, ["WarmogsArmor", "DragonsClaw", "GargoyleStoneplate"]], ["DA_Gragas19", 2, 2, []], ["DA_Lillia19", 1, 2, []], ["DA_Evelynn19", 5, 2, []], ["DA_AkaliKDA19", 6, 1, []], ["DA_Alune19", 22, 1, []], ["DA_Neeko19", 21, 2, []], ["DA_19_Ahri", 24, 2, ["BlueBuff", "JeweledGauntlet", "NashorsTooth"]], ["DA_Kaisa19", 26, 2, ["GuinsoosRageblade", "GiantSlayer"]]],
      bench: ["DA_Neeko19"],
      probs: [26, 24, 18, 13, 9, 6, 3, 1],
      ev: [["car", "Carousel pick: Neeko + Giant Slayer"], ["item", "Giant Slayer on Kai'Sa · sticky lock"]] },
    { s: "5-5", kind: "pvp", hp: 41, gold: 30, lvl: 9, streak: -1, res: "L",
      shop: { rr: 1, buy: 0, spent: 2 },
      probs: [22, 23, 19, 14, 10, 7, 4, 1],
      ev: [["", "PvP lost · −16 HP"]] },
    { s: "5-6", kind: "pvp", hp: 41, gold: 34, lvl: 9, streak: 1, res: "W",
      shop: { rr: 2, buy: 1, spent: 9 },
      ev: [["shop", "2 rerolls, 1 buy"], ["", "PvP won · 3 players left"]] },
    { s: "5-7", kind: "pve", hp: 41, gold: 40, lvl: 9, streak: 1, res: "",
      rack: ["Component_ChainVest", "Component_BFSword", "Component_SparringGloves", "Component_RecurveBow"],
      ev: [["item", "Elder Dragon: Recurve Bow · anvil queued"], ["", "2 players left"]] },

    { s: "6-1", kind: "pvp", hp: 0, gold: 8, lvl: 9, streak: -1, res: "L", final: 2,
      board: [["DA_Leona19", 3, 2, ["WarmogsArmor", "DragonsClaw", "GargoyleStoneplate"]], ["DA_Gragas19", 2, 2, []], ["DA_Lillia19", 1, 2, []], ["DA_Evelynn19", 5, 2, []], ["DA_AkaliKDA19", 6, 1, ["HandOfJustice"]], ["DA_Alune19", 22, 1, []], ["DA_Neeko19", 21, 2, []], ["DA_19_Ahri", 24, 2, ["BlueBuff", "JeweledGauntlet", "NashorsTooth"]], ["DA_Kaisa19", 26, 2, ["GuinsoosRageblade", "GiantSlayer"]]],
      shop: { rr: 4, buy: 0, spent: 8 },
      probs: [30, 31, 18, 10, 6, 3, 1, 1],
      ev: [["item", "Anvil: 5 completed options → Hand of Justice on Akali"], ["shop", "4 rerolls for Akali 2★, no hit"], ["", "Final fight lost · placed 2nd"]] },
  ];

  /* game clock: how long each kind of round runs in a real lobby (seconds) */
  var SECS = { carousel: 35, pve: 40, pvp: 52 };

  /* fill every round's carried state and interpolate odds between keyframes */
  (function fill() {
    var last = {}, keys = [];
    ROUNDS.forEach(function (r, i) { if (r.probs) keys.push(i); });
    var clock = 0;
    ROUNDS.forEach(function (r, i) {
      ["board", "bench", "rack"].forEach(function (k) { if (r[k]) last[k] = r[k]; else r[k] = last[k] || []; });
      if (!r.probs) {
        var a = keys.filter(function (k) { return k < i; }).pop(), b = keys.filter(function (k) { return k > i; })[0];
        var t = (i - a) / (b - a), pa = ROUNDS[a].probs, pb = ROUNDS[b].probs;
        r.probs = pa.map(function (v, j) { return v + (pb[j] - v) * t; });
        var sum = r.probs.reduce(function (x, y) { return x + y; }, 0);
        r.probs = r.probs.map(function (v) { return v * 100 / sum; });
      }
      r.avp = r.probs.reduce(function (acc, p, j) { return acc + p * (j + 1); }, 0) / 100;
      r.top4 = r.probs.slice(0, 4).reduce(function (x, y) { return x + y; }, 0);
      r.first = r.probs[0];
      r.shop = r.shop || { rr: 0, buy: 0, spent: 0 };
      r.clock = clock;
      clock += SECS[r.kind];
      r.idx = i;
      // augment reads: the pick is the round's own read; passed offers carry their sample gap to it
      if (r.aug) {
        var base = r.aug.avp[r.aug.pick], out = {};
        Object.keys(r.aug.avp).forEach(function (k) { out[k] = r.avp + (r.aug.avp[k] - base); });
        r.aug.avp = out;
      }
    });
  })();

  function find(s) { return ROUNDS.filter(function (r) { return r.s === s; })[0]; }

  /* the review, derived from the rounds so every number agrees with the replay */
  function review() {
    var last = ROUNDS[ROUNDS.length - 1], plan = find("2-1");
    var shop = ROUNDS.reduce(function (acc, r) {
      acc.rr += r.shop.rr; acc.buy += r.shop.buy; acc.spent += r.shop.spent;
      if (r.shop.secs) acc.fast = { s: r.s, rr: r.shop.rr, buy: r.shop.buy, secs: r.shop.secs };
      return acc;
    }, { rr: 0, buy: 0, spent: 0, fast: null });
    var r31 = find("3-1"), r37 = find("3-7"), r41 = find("4-1"), r53 = find("5-3"), r54 = find("5-4");
    return {
      finish: last.final, planAvp: plan.avp, planStage: plan.s, planProbs: plan.probs,
      rounds: ROUNDS.length, clock: last.clock + SECS[last.kind],
      encounter: ENCOUNTER,
      augments: ROUNDS.filter(function (r) { return r.aug; }).map(function (r) { return { s: r.s, aug: r.aug }; }),
      shop: shop,
      turning: [
        { s: "2-1 → 3-1", what: "Six-loss streak banked 50 gold for the stage 4 rolldown", d: r31.avp - plan.avp, unit: "avp" },
        { s: "4-1", what: "Rolldown at 8: " + r41.shop.rr + " rerolls hit Ahri 2★ and Leona 2★", d: r41.avp - r37.avp, unit: "avp" },
        { s: "5-4", what: "Giant Slayer from carousel onto Kai'Sa", d: r54.top4 - r53.top4, unit: "top4" },
      ],
      board: last.board,
    };
  }

  root.NMGame = { CHAMPS: CHAMPS, ITEMS: ITEMS, ENCOUNTER: ENCOUNTER, ROUNDS: ROUNDS, review: review, find: find };
})(window);
