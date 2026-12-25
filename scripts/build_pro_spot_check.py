#!/usr/bin/env python3
"""Build real Challenger/Pro "ProGuess" daily packs and spot pools from NashMax trajectories.

Reads closed Set 19 trajectory files (``*.jsonl.gz`` / ``*.jsonl``) recorded from live Challenger
and Pro Twitch streams on ``hetzner-tft`` (or archived shards), filters strictly for clean,
verified reads (``accepted=True``, ``trait_mismatches==0``, high unit confidence, valid team cap
and no uncombined triples), extracts genuinely difficult non-obvious decisions across four real
archetypes, resolves exact Twitch VOD timestamps via Twitch public GQL, and outputs:

1. A version-2 daily JSON pack (``--out-daily``) ready to serve at
   ``https://feed.nashmax.com/api/daily/latest.json`` and ``/{date}.json``.
2. An updated built-in real pro spot pool inside ``docs/assets/daily-spots.js``
   (``--update-pool-js``) so the static site works immediately offline and on GitHub Pages/Vercel.

Decision archetypes (all 100% grounded in recorded state, zero synthetic distractors):
- ``augment`` : Stage 3-2 or 4-2 augment pick (triple-verified: offer menu + confirmation + next
                HUD; board/bench/items/augs come from the preceding planning round to prevent any
                post-pick reward spoiler; zero augment AVP/win-rate statistics per Riot Red Lines).
- ``item``    : Slam vs. greed / which completed item to slam (consecutive PvP rounds with no
                carousel/PvE in between; >=2 craftable options from actual bench components; mixes
                both real slams and real greeds so players cannot metagame).
- ``econ``    : Pivotal Stage 3-2..5-1 tempo/econ call (Push Level & roll, Push Level & hold,
                Stay & roll down, or Hold interest — every distractor legally affordable given
                recorded gold, level, XP, and encounter rules).
- ``carry``   : High-stakes carry itemization or shop upgrade/pivot call (buying/fielding a key
                4/5-cost carry or star-up copy from the real recorded shop vs. passing/holding).

Daily automation on ``hetzner-tft`` (example cron / systemd timer):
    # Run daily at 00:05 UTC on hetzner-tft against the last 48h of closed trajectories:
    # python3 /srv/nashmax/publish/nashmax-site/scripts/build_pro_spot_check.py \\
    #   --trajectories-dir /srv/nashmax/data/trajectories/closed \\
    #   --out-daily /srv/nashmax/data/daily/latest.json \\
    #   --out-daily-dated-dir /srv/nashmax/data/daily
    # Serve /srv/nashmax/data/daily/latest.json (and /{YYYY-MM-DD}.json) via fight_feed.py at
    # GET /api/daily/latest.json and GET /api/daily/<date>.json, then set
    # NASHMAX_CONFIG.dailyUrl = "https://feed.nashmax.com/api/daily/{date}.json" (with fallback
    # to latest.json).
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import gzip
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SCHEMA = REPO_ROOT / "docs" / "solvers" / "data" / "set19_schema.json"
DEFAULT_DAILY_SPOTS_JS = REPO_ROOT / "docs" / "assets" / "daily-spots.js"

TWITCH_GQL_URL = "https://gql.twitch.tv/gql"
TWITCH_WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko"

# Canonical Set 19 constants matching docs/assets/daily-spots.js
XP_TO_NEXT = [0, 2, 2, 6, 10, 20, 36, 60, 68, 68]
BAG_SIZES = [30, 25, 18, 10, 9]
UNLOCK_LVL = {50: 7, 51: 7, 56: 7, 57: 7, 63: 7, 66: 7, 70: 7, 82: 7, 88: 8, 92: 9, 93: 10}
TEAM_AUGS = {339: 2}          # Cursed Crown
TEAM_ITEMS = {129: 1, 130: 1, 131: 1}  # Tactician's Cape / Crown / Shield
BENCH_SLOTS = 9
CHEAPER_LEVELS_ENCOUNTER_ID = 4

# Canonical Set 19 encounters (from twitch_bot/encounter_and_carousel.py)
SET19_ENCOUNTERS: dict[int, str] = {
    0: "Star Attraction",
    1: "Golden Gala",
    2: "Prismatic Party",
    3: "Component Anvils",
    4: "Cheaper Levels",
    5: "Completed Item Anvil",
    6: "Augment Crescendo",
    7: "Emblem Ensemble",
    8: "Golden Finale",
    9: "Golden Prelude",
    10: "Gold Subscription",
    11: "Item Forge",
    12: "Prismatic Finale",
    13: "Prismatic Opener",
    14: "Prismatic Tour",
    15: "Lucky Treasure",
    16: "Reroll Subscription",
    17: "Gwen's Gifts",
    18: "Scouting Party",
    19: "Scuttle Party",
    20: "Beat Drop",
    21: "Superstar",
    22: "Upgraded Start",
    23: "2 Cost Start",
    24: "3 Cost Start",
}

# Verified competitive pro/Challenger roster (synced from twitch_bot/data/pro_channels.json)
PRO_ROSTER: dict[str, dict[str, Any]] = {
    "dishsoap": {"name": "Dishsoap", "tier": 1, "region": "AMER", "tags": ["worlds_champ", "challenger"]},
    "setsuko": {"name": "Setsuko", "tier": 1, "region": "AMER", "tags": ["rank1", "challenger"]},
    "k3soju": {"name": "k3soju", "tier": 1, "region": "AMER", "tags": ["flagship", "challenger"]},
    "dankmemes011": {"name": "Dankmemes01", "tier": 1, "region": "AMER", "tags": ["worlds", "challenger"]},
    "darthnub": {"name": "Darth Nub", "tier": 1, "region": "AMER", "tags": ["worlds_champ", "challenger"]},
    "wasianiverson": {"name": "wasianiverson", "tier": 1, "region": "AMER", "tags": ["worlds", "challenger"]},
    "spencer_tft": {"name": "SpencerTFT", "tier": 1, "region": "AMER", "tags": ["worlds", "challenger"]},
    "prestivent": {"name": "Prestivent", "tier": 1, "region": "AMER", "tags": ["worlds", "challenger"]},
    "robinsongz": {"name": "Robinsongz", "tier": 1, "region": "AMER", "tags": ["flagship", "challenger"]},
    "kiyoon": {"name": "Kiyoon", "tier": 1, "region": "AMER", "tags": ["flagship", "challenger"]},
    "cambulee": {"name": "Cambulee", "tier": 1, "region": "AMER", "tags": ["tpc", "challenger"]},
    "milalatft": {"name": "Milala", "tier": 1, "region": "AMER", "tags": ["open_champ", "challenger"]},
    "rereplaytft": {"name": "Rereplay", "tier": 1, "region": "AMER", "tags": ["worlds_champ", "challenger"]},
    "filuptft": {"name": "Filup", "tier": 1, "region": "AMER", "tags": ["tpc", "challenger"]},
    "vclftft": {"name": "vclf", "tier": 1, "region": "AMER", "tags": ["worlds", "challenger"]},
    "sologesang": {"name": "Sologesang", "tier": 1, "region": "EMEA", "tags": ["flagship", "challenger"]},
    "imsofresh": {"name": "ImSoFresh", "tier": 1, "region": "EMEA", "tags": ["flagship", "challenger"]},
    "double61_": {"name": "Double61", "tier": 1, "region": "EMEA", "tags": ["worlds_champ", "challenger"]},
    "tomjedusor_tft": {"name": "Jedusor", "tier": 1, "region": "EMEA", "tags": ["worlds_finalist", "challenger"]},
    "pasdebol_tft": {"name": "PasDeBol", "tier": 1, "region": "EMEA", "tags": ["worlds", "challenger"]},
    "canbizz_": {"name": "Canbizz", "tier": 1, "region": "EMEA", "tags": ["worlds", "challenger"]},
    "voltariux": {"name": "Voltariux", "tier": 1, "region": "EMEA", "tags": ["worlds", "challenger"]},
    "deisik": {"name": "Deisik", "tier": 1, "region": "EMEA", "tags": ["worlds", "challenger"]},
    "skipaeus": {"name": "Skipaeus", "tier": 1, "region": "EMEA", "tags": ["worlds", "challenger"]},
    "title_tft": {"name": "Title", "tier": 1, "region": "APAC", "tags": ["worlds_champ", "challenger"]},
    "summertimerrr": {"name": "summertimer", "tier": 1, "region": "APAC", "tags": ["worlds_champ", "challenger"]},
    "withoutyou1030": {"name": "WithoutYou", "tier": 1, "region": "APAC", "tags": ["worlds_champ", "challenger"]},
    "kurumx": {"name": "Kurumx", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "souless": {"name": "Souless", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "ramblinnn": {"name": "Ramblinnn", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "milk": {"name": "Milk", "tier": 2, "region": "AMER", "tags": ["challenger", "worlds"]},
    "keanelol": {"name": "Keane", "tier": 2, "region": "AMER", "tags": ["challenger", "flagship"]},
    "frodan": {"name": "Frodan", "tier": 2, "region": "AMER", "tags": ["challenger", "analyst"]},
    "subzeroark": {"name": "Subzeroark", "tier": 2, "region": "AMER", "tags": ["challenger", "coach"]},
    "ramkevtft": {"name": "RamKev", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "dpeitft": {"name": "dpei", "tier": 2, "region": "AMER", "tags": ["challenger", "coach"]},
    "marcelp_tft": {"name": "Marcel P", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "aesahtft": {"name": "Aesah", "tier": 2, "region": "AMER", "tags": ["challenger", "coach"]},
    "brosephtft": {"name": "Broseph", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "send": {"name": "Send", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "pockygom": {"name": "Pockygom", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "dqa_tft": {"name": "DQA", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "jdzielinski222": {"name": "jdzielinski", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "kevinparkertft": {"name": "Kevin Parker", "tier": 2, "region": "AMER", "tags": ["challenger", "tpc"]},
    "shomatft": {"name": "Shoma", "tier": 2, "region": "AMER", "tags": ["challenger", "open"]},
    "lukwer": {"name": "Lukwer", "tier": 2, "region": "AMER", "tags": ["challenger", "open"]},
    "boxbox": {"name": "BoxBox", "tier": 2, "region": "AMER", "tags": ["flagship", "challenger"]},
    "shaunz": {"name": "Shaunz", "tier": 2, "region": "EMEA", "tags": ["flagship", "challenger"]},
    "leducktft": {"name": "LeDuck", "tier": 2, "region": "EMEA", "tags": ["challenger", "educational"]},
    "magarky": {"name": "Magarky", "tier": 2, "region": "EMEA", "tags": ["tpc", "challenger"]},
    "enzosx": {"name": "Enzosx", "tier": 2, "region": "EMEA", "tags": ["tpc", "challenger"]},
    "akawonder": {"name": "AKAWonder", "tier": 2, "region": "EMEA", "tags": ["challenger", "open"]},
    "opesanec": {"name": "Opesanec", "tier": 2, "region": "EMEA", "tags": ["challenger", "open"]},
    "l3scoco": {"name": "L3SCoco", "tier": 2, "region": "EMEA", "tags": ["tpc", "challenger"]},
    "wetjungler": {"name": "WetJungler", "tier": 2, "region": "EMEA", "tags": ["tpc", "challenger"]},
    "tarteman": {"name": "Tarteman", "tier": 2, "region": "EMEA", "tags": ["tpc", "challenger"]},
    "shircane": {"name": "Shircane", "tier": 2, "region": "EMEA", "tags": ["worlds", "challenger"]},
    "snoodyboo": {"name": "Snoodyboo", "tier": 2, "region": "EMEA", "tags": ["challenger"]},
    "diamondprox_lol": {"name": "Diamondprox", "tier": 2, "region": "EMEA", "tags": ["challenger"]},
    "catawin": {"name": "Catawin", "tier": 2, "region": "EMEA", "tags": ["challenger"]},
    "merci_raph": {"name": "Merci Raph", "tier": 2, "region": "EMEA", "tags": ["challenger"]},
    "escha": {"name": "Escha", "tier": 2, "region": "APAC", "tags": ["worlds", "challenger"]},
    "reunicoce": {"name": "Reunic", "tier": 2, "region": "APAC", "tags": ["tpc", "challenger"]},
    "kjaostft": {"name": "Kjaos", "tier": 2, "region": "APAC", "tags": ["tpc", "challenger"]},
    "recls_tft": {"name": "Recls", "tier": 2, "region": "APAC", "tags": ["challenger"]},
    "greentea": {"name": "GreenTea", "tier": 2, "region": "APAC", "tags": ["flagship", "challenger"]},
}

# Item role affinity for realistic plausible slam distractors (purely for realistic choices)
TANK_ITEMS = {
    "Bramble Vest", "Gargoyle Stoneplate", "Sunfire Cape", "Steadfast Heart",
    "Dragon's Claw", "Evenshroud", "Warmog's Armor", "Protector's Vow",
    "Spirit Visage", "Ionic Spark", "Crownguard", "Adaptive Helm",
}
AD_ITEMS = {
    "Deathblade", "Giant Slayer", "Edge of Night", "Bloodthirster",
    "Sterak's Gage", "Infinity Edge", "Red Buff", "Guinsoo's Rageblade",
    "Titan's Resolve", "Kraken's Fury", "Last Whisper", "Quicksilver", "Striker's Flail",
}
AP_ITEMS = {
    "Hextech Gunblade", "Spear of Shojin", "Void Staff", "Nashor's Tooth",
    "Rabadon's Deathcap", "Archangel's Staff", "Morellonomicon",
    "Jeweled Gauntlet", "Blue Buff", "Hand Of Justice",
}


class Schema:
    """Loaded Set 19 schema for item recipes, champion roles, and augment metadata."""

    def __init__(self, path: Path) -> None:
        raw = json.loads(path.read_text(encoding="utf-8"))
        self.champs: dict[int, dict[str, Any]] = {c["id"]: c for c in raw["champions"]}
        self.items: dict[int, dict[str, Any]] = {it["id"]: it for it in raw["items"]}
        self.augs: dict[int, dict[str, Any]] = {a["id"]: a for a in raw["augments"]}
        self.traits: dict[int, dict[str, Any]] = {t["id"]: t for t in raw["traits"]}
        # Track duplicate api_names (e.g. DA_GainGold appears 3x in Set 19) so refs stay unambiguous
        self._dup_champ_api = {k for k, n in collections.Counter(c["api_name"].removeprefix("DA_") for c in raw["champions"]).items() if n > 1}
        self._dup_item_api = {k for k, n in collections.Counter(it["api_name"].removeprefix("DA_") for it in raw["items"]).items() if n > 1}
        self._dup_aug_api = {k for k, n in collections.Counter(a["api_name"].removeprefix("DA_") for a in raw["augments"]).items() if n > 1}
        self.recipes: dict[tuple[int, int], int] = {}
        self.component_ids: set[int] = set()
        for it in raw["items"]:
            if it.get("is_component") and it["id"] <= 7:
                self.component_ids.add(it["id"])
            rec = it.get("recipe")
            if rec and len(rec) == 2 and all(r <= 7 for r in rec):
                self.recipes[tuple(sorted((int(rec[0]), int(rec[1]))))] = int(it["id"])

    def champ_api(self, cid: int) -> Any:
        api = self.champs[cid]["api_name"].removeprefix("DA_")
        return cid if api in self._dup_champ_api else api

    def item_api(self, iid: int) -> Any:
        api = self.items[iid]["api_name"].removeprefix("DA_")
        return iid if api in self._dup_item_api else api

    def aug_api(self, aid: int) -> Any:
        api = self.augs[aid]["api_name"].removeprefix("DA_")
        return aid if api in self._dup_aug_api else api

    def aug_summary(self, aid: int) -> str:
        """Crisp, factual, Riot-compliant 1-line description with zero @Var@ leaks."""
        a = self.augs[aid]
        tier_word = {1: "Silver", 2: "Gold", 3: "Prismatic"}.get(a.get("tier", 2), "Gold")
        eff = a.get("effects") or {}
        desc = (a.get("desc") or "").strip()
        # Drop raw localization tags like {Augment.Variant...} and collapse whitespace
        desc = re.sub(r"\{[^}]+\}", "", desc)
        desc = re.sub(r"\s+", " ", desc).strip()

        if desc:
            # Substitute exact numeric values from effects where unambiguous
            if eff.get("immediate_gold"):
                desc = re.sub(r"@(?:Num)?Gold(?:Plus)?@", str(int(eff["immediate_gold"])), desc)
            if eff.get("immediate_xp"):
                desc = re.sub(r"@(?:Num)?[Xx][Pp](?:Plus)?@", str(int(eff["immediate_xp"])), desc)
            if eff.get("immediate_rerolls"):
                desc = re.sub(r"@InitRerolls@", str(int(eff["immediate_rerolls"])), desc)
            if eff.get("free_rerolls_per_round"):
                desc = re.sub(r"@PerTurnRerolls@", str(int(eff["free_rerolls_per_round"])), desc)

            # Humanize any remaining @Var@ tokens cleanly without inventing fake numbers
            desc = re.sub(r"\+?@[^@]+@%", "bonus", desc)
            desc = re.sub(r"in @[^@]+@ rounds", "after several rounds", desc, flags=re.IGNORECASE)
            desc = re.sub(r"Every @[^@]+@ seconds", "Periodically", desc, flags=re.IGNORECASE)
            desc = re.sub(r"within @[^@]+@ hex(?:es)?", "nearby", desc, flags=re.IGNORECASE)
            desc = re.sub(r"@[^@]+@-cost", "high-cost", desc, flags=re.IGNORECASE)
            desc = re.sub(r"@[^@]+@ or more", "enough", desc, flags=re.IGNORECASE)
            desc = re.sub(r"\+?@[^@]+@", "bonus", desc)
            desc = re.sub(r"\bbonus bonus\b", "bonus", desc)
            desc = re.sub(r"\bGain bonus ([A-Z])", r"Gain \1", desc)
            desc = re.sub(r"\s+", " ", desc).strip(" .")
            if desc and "@" not in desc:
                if len(desc) > 106:
                    # Prefer ending cleanly at a sentence boundary
                    cut = desc[:106]
                    dot_pos = cut.rfind(". ")
                    desc = cut[:dot_pos] if dot_pos >= 32 else cut.rstrip(" ,;:-") + "…"
                return f"{tier_word} · {desc}"

        bits: list[str] = []
        if eff.get("immediate_gold"):
            bits.append(f"+{int(eff['immediate_gold'])} gold")
        if eff.get("immediate_xp"):
            bits.append(f"+{int(eff['immediate_xp'])} XP")
        if eff.get("immediate_components"):
            n = int(eff["immediate_components"])
            bits.append(f"+{n} component{'s' if n != 1 else ''}")
        if eff.get("immediate_rerolls"):
            bits.append(f"+{int(eff['immediate_rerolls'])} free rerolls")
        if eff.get("free_rerolls_per_round"):
            bits.append(f"+{int(eff['free_rerolls_per_round'])} free reroll/round")
        if not bits:
            bits.append("Set 19 augment")
        return f"{tier_word} · " + ", ".join(bits[:3])


def ordinal(n: int) -> str:
    return {1: "1st", 2: "2nd", 3: "3rd"}.get(n, f"{n}th")


def format_hms(seconds: int) -> str:
    s = max(0, int(seconds))
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    if h > 0:
        return f"{h}h{m:02d}m{sec:02d}s"
    return f"{m}m{sec:02d}s"


def team_cap(level: int, aug_ids: list[int], board_units: list[dict[str, Any]]) -> int:
    cap = level
    for aid in aug_ids:
        cap += TEAM_AUGS.get(aid, 0)
    for u in board_units:
        for it in u.get("items") or []:
            iid = it["id"] if isinstance(it, dict) else int(it)
            cap += TEAM_ITEMS.get(iid, 0)
    return cap


def has_uncombined_triple(board_units: list[dict[str, Any]], bench_units: list[dict[str, Any]]) -> bool:
    counts: dict[tuple[int, int], int] = collections.Counter()
    for u in list(board_units) + list(bench_units):
        star = int(u.get("star") or 1)
        if star in (1, 2):
            key = (int(u["champion_id"]), star)
            counts[key] += 1
            if counts[key] >= 3:
                return True
    return False


def copies_of(star: int) -> int:
    return 9 if star == 3 else 3 if star == 2 else 1


def bag_overflow(board: list[list[Any]], bench: list[list[Any]], shop: Optional[list[Optional[int]]], schema: Schema) -> bool:
    held: dict[int, int] = collections.Counter()
    for u in list(board) + list(bench):
        cid = int(u[0])
        held[cid] += copies_of(int(u[2]))
    for cid in shop or []:
        if cid is not None:
            held[int(cid)] += 1
    for cid, cnt in held.items():
        cost = schema.champs[cid]["cost"]
        tier = 5 if cost >= 5 else cost
        if cnt > BAG_SIZES[tier - 1]:
            return True
    return False


def clean_planning_state(ps: dict[str, Any], schema: Schema, min_conf: float = 0.90) -> Optional[dict[str, Any]]:
    """Validate and normalize a single planning_state into our clean Spot Check primitives."""
    if not ps.get("accepted"):
        return None
    if ps.get("trait_mismatches", 1) != 0:
        return None
    if float(ps.get("confidence") or 0.0) < min_conf:
        return None
    stage = ps.get("stage") or ""
    if not re.fullmatch(r"[1-7]-[1-7]", stage):
        return None
    lvl = ps.get("level")
    gold = ps.get("gold")
    hp = ps.get("hp")
    if not isinstance(lvl, int) or not (1 <= lvl <= 10):
        return None
    if not isinstance(gold, int) or not (0 <= gold <= 250):
        return None
    if hp is not None and (not isinstance(hp, int) or not (1 <= hp <= 100)):
        return None

    streak = ps.get("streak")
    if streak is not None and (not isinstance(streak, int) or abs(streak) > 15):
        streak = None

    raw_augs = ps.get("augments") or []
    aug_ids: list[int] = []
    for a in raw_augs:
        aid = a.get("id") if isinstance(a, dict) else a
        if isinstance(aid, int) and aid in schema.augs and aid not in aug_ids:
            aug_ids.append(aid)
    if len(aug_ids) > 4:
        return None

    # Validate board units strictly
    raw_board = ps.get("board") or []
    if not raw_board or len(raw_board) > 12:
        return None
    used_slots: set[int] = set()
    board_norm: list[list[Any]] = []
    board_objs: list[dict[str, Any]] = []
    for u in raw_board:
        cid = u.get("champion_id")
        slot = u.get("slot")
        star = u.get("star")
        uconf = float(u.get("confidence") if u.get("confidence") is not None else 1.0)
        if uconf < 0.80:
            return None
        if not isinstance(cid, int) or cid not in schema.champs:
            return None
        if not isinstance(slot, int) or not (0 <= slot <= 27) or slot in used_slots:
            return None
        if not isinstance(star, int) or not (1 <= star <= 3):
            return None
        items_raw = u.get("items") or []
        if len(items_raw) > 3:
            return None
        item_ids: list[int] = []
        for it in items_raw:
            iid = it.get("id") if isinstance(it, dict) else it
            if not isinstance(iid, int) or iid not in schema.items:
                return None
            item_ids.append(iid)
        used_slots.add(slot)
        board_norm.append([cid, slot, star, item_ids])
        board_objs.append({"champion_id": cid, "slot": slot, "star": star, "items": item_ids, "name": schema.champs[cid]["name"]})

    if len(board_norm) > team_cap(lvl, aug_ids, board_objs):
        return None

    # Validate champion bench
    bench_slots: set[int] = set()
    champ_bench_norm: list[list[Any]] = []
    bench_objs: list[dict[str, Any]] = []
    for u in ps.get("bench") or []:
        cid = u.get("champion_id")
        slot = u.get("slot")
        star = u.get("star")
        uconf = float(u.get("confidence") if u.get("confidence") is not None else 1.0)
        if uconf < 0.78:
            continue
        if not isinstance(cid, int) or cid not in schema.champs:
            continue
        if not isinstance(slot, int) or not (0 <= slot < BENCH_SLOTS) or slot in bench_slots:
            continue
        if not isinstance(star, int) or not (1 <= star <= 3):
            continue
        bench_slots.add(slot)
        champ_bench_norm.append([cid, slot, star, []])
        bench_objs.append({"champion_id": cid, "slot": slot, "star": star, "items": [], "name": schema.champs[cid]["name"]})

    if has_uncombined_triple(board_objs, bench_objs):
        return None

    # Validate item rack (up to 10 items)
    item_bench: list[int] = []
    for it in (ps.get("item_bench") or [])[:10]:
        iid = it.get("id") if isinstance(it, dict) else it
        if isinstance(iid, int) and iid in schema.items:
            item_bench.append(iid)

    # Validate shop (5 slots, only when all non-null slots are legal for current level)
    shop_norm: Optional[list[Optional[int]]] = None
    raw_shop = ps.get("shop")
    if isinstance(raw_shop, list) and len(raw_shop) == 5:
        tmp_shop: list[Optional[int]] = [None] * 5
        ok_shop = True
        for idx, entry in enumerate(raw_shop):
            if entry is None:
                tmp_shop[idx] = None
            elif isinstance(entry, dict):
                cid = entry.get("champion_id")
                if cid is None:
                    tmp_shop[idx] = None
                elif isinstance(cid, int) and cid in schema.champs and UNLOCK_LVL.get(cid, 1) <= lvl:
                    tmp_shop[idx] = cid
                else:
                    ok_shop = False
                    break
            else:
                ok_shop = False
                break
        if ok_shop and any(x is not None for x in tmp_shop):
            shop_norm = tmp_shop

    if bag_overflow(board_norm, champ_bench_norm, shop_norm, schema):
        # Drop shop first if shop caused bag collision; otherwise skip
        if shop_norm is not None and not bag_overflow(board_norm, champ_bench_norm, None, schema):
            shop_norm = None
        else:
            return None

    # Validate XP tuple [xp_in_level, XP_TO_NEXT[lvl]]
    xp_pair: Optional[list[int]] = None
    raw_xp = ps.get("xp")
    if lvl < 10 and isinstance(raw_xp, int):
        xp_max = XP_TO_NEXT[lvl]
        if 0 <= raw_xp < xp_max:
            xp_pair = [raw_xp, xp_max]

    # Real 8-player HP standings (anonymized for blind play!)
    standings: Optional[list[dict[str, Any]]] = None
    raw_players = ps.get("players")
    if isinstance(raw_players, list) and 2 <= len(raw_players) <= 8:
        rows: list[dict[str, Any]] = []
        self_count = 0
        for p in raw_players:
            php = p.get("hp")
            alive = bool(p.get("alive", php is None or php > 0))
            is_self = bool(p.get("is_self"))
            if is_self:
                self_count += 1
            if php is not None and (not isinstance(php, int) or not (0 <= php <= 100)):
                php = None
            rows.append({
                "hp": 0 if not alive else php,
                "alive": alive,
                "you": is_self,
            })
        if self_count == 1:
            rows.sort(key=lambda r: (1 if r["alive"] else 0, r["hp"] if r["hp"] is not None else -1), reverse=True)
            standings = []
            opp_n = 1
            for r in rows:
                if r["you"]:
                    standings.append({"name": "Pro", "hp": r["hp"], "you": True})
                else:
                    standings.append({"name": f"Player {opp_n}", "hp": r["hp"]})
                    opp_n += 1

    # Extract recorded critic evaluation (board state only, never per-augment!)
    ev = ps.get("eval")
    eval_clean: Optional[dict[str, Any]] = None
    if isinstance(ev, dict) and isinstance(ev.get("avp"), (int, float)):
        probs_raw = ev.get("placement_probs")
        probs_pct: Optional[list[int]] = None
        if isinstance(probs_raw, list) and len(probs_raw) == 8:
            scaled = [max(0, round(float(x) * 100)) for x in probs_raw]
            diff = 100 - sum(scaled)
            if abs(diff) <= 5:
                mx_i = max(range(8), key=lambda k: scaled[k])
                scaled[mx_i] = max(0, scaled[mx_i] + diff)
                if sum(scaled) == 100:
                    probs_pct = scaled
        eval_clean = {
            "avp": round(float(ev["avp"]), 2),
            "top4": round(float(ev.get("top4_pct") or 0.0)),
            "first": round(float(ev.get("win_pct") or 0.0)),
        }
        if probs_pct:
            eval_clean["probs"] = probs_pct

    return {
        "ts": float(ps.get("ts") or 0.0),
        "stage": stage,
        "stage_num": int(ps.get("stage_num") or int(stage.split("-")[0])),
        "round_num": int(ps.get("round_num") or int(stage.split("-")[1])),
        "round_index": int(ps.get("round_index") or 0),
        "confidence": float(ps.get("confidence") or 0.0),
        "hud": {"hp": hp, "gold": gold, "lvl": lvl, "streak": streak, "xp": xp_pair},
        "board": board_norm,
        "board_objs": board_objs,
        "champBench": champ_bench_norm,
        "bench_objs": bench_objs,
        "bench": item_bench,
        "augs": aug_ids,
        "shop": shop_norm,
        "standings": standings,
        "eval": eval_clean,
        "encounter_id": ps.get("encounter_id"),
    }


def load_game(path: Path, schema: Schema) -> Optional[dict[str, Any]]:
    """Load one closed trajectory file and return structured game data if Challenger/Pro & clean."""
    opener = gzip.open if path.name.endswith(".gz") else open
    events: list[dict[str, Any]] = []
    try:
        with opener(path, "rt", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    events.append(json.loads(line))
    except Exception:
        return None
    if not events:
        return None

    gs = next((e for e in events if e.get("type") == "game_start"), None)
    ge = next((e for e in events if e.get("type") == "game_end"), None)
    if not gs or not ge:
        return None

    channel = (gs.get("channel") or "").strip().lower()
    if not channel:
        return None
    streamer = gs.get("streamer") or {}
    roster_entry = PRO_ROSTER.get(channel)
    is_chall = bool(streamer.get("is_challenger") or ge.get("is_challenger") or (roster_entry and roster_entry["tier"] in (1, 2)))
    if not is_chall:
        return None

    placement = ge.get("banner_placement") or ge.get("inferred_placement")
    if not isinstance(placement, int) or not (1 <= placement <= 8):
        return None
    if int(ge.get("accepted_planning_rounds") or 0) < 10:
        return None
    if float(ge.get("duration_sec") or 0.0) < 600.0:
        return None

    # Opening encounter
    enc_id: Optional[int] = None
    enc_name: Optional[str] = None
    for e in events:
        if e.get("type") == "encounter" and e.get("encounter_id") is not None:
            eid = int(e["encounter_id"])
            if eid in SET19_ENCOUNTERS:
                enc_id = eid
                enc_name = SET19_ENCOUNTERS[eid]

    # Clean planning states (dedupe by stage keeping highest confidence / latest clean read)
    ps_clean: list[dict[str, Any]] = []
    for e in events:
        if e.get("type") == "planning_state":
            c = clean_planning_state(e, schema, min_conf=0.90)
            if c:
                if enc_id is None and isinstance(c.get("encounter_id"), int) and c["encounter_id"] in SET19_ENCOUNTERS:
                    enc_id = c["encounter_id"]
                    enc_name = SET19_ENCOUNTERS[enc_id]
                ps_clean.append(c)

    if len(ps_clean) < 6:
        return None

    # Build display metadata for the pro
    tier = roster_entry["tier"] if roster_entry else (streamer.get("tier") or 3)
    display_name = roster_entry["name"] if roster_entry else channel
    region = (roster_entry["region"] if roster_entry else streamer.get("region")) or ""
    tags = roster_entry["tags"] if roster_entry else []
    if "worlds_champ" in tags:
        tier_label = "Worlds Champion · Challenger"
    elif "open_champ" in tags:
        tier_label = "TFT Open Champ · Challenger"
    elif "rank1" in tags:
        tier_label = "Rank 1 Pro · Challenger"
    elif tier == 1:
        tier_label = "Tier 1 Pro · Challenger"
    elif tier == 2:
        tier_label = "Pro Streamer · Challenger"
    else:
        tier_label = "Challenger"

    started_at = float(gs.get("started_at") or ps_clean[0]["ts"])
    game_date = dt.datetime.fromtimestamp(started_at, tz=dt.timezone.utc).strftime("%Y-%m-%d")
    game_id = path.name.removesuffix(".jsonl.gz").removesuffix(".jsonl")

    return {
        "game_id": game_id,
        "channel": channel,
        "display_name": display_name,
        "tier": tier,
        "tier_label": tier_label,
        "region": region,
        "placement": placement,
        "started_at": started_at,
        "date": game_date,
        "patch": gs.get("patch") or "19.2b",
        "encounter": {"id": enc_id, "name": enc_name} if enc_id is not None and enc_name else None,
        "ps": ps_clean,
        "events": events,
    }


def to_spot_units(units: list[list[Any]], schema: Schema) -> list[list[Any]]:
    return [
        [schema.champ_api(u[0]), u[1], u[2], [schema.item_api(i) for i in u[3]]]
        for u in units
    ]


def best_holder_for_item(item_name: str, board_objs: list[dict[str, Any]], schema: Schema, exclude_slot: Optional[int] = None) -> Optional[dict[str, Any]]:
    """Pick the most natural unit on the board with <3 items to hold a candidate crafted item."""
    is_tank = item_name in TANK_ITEMS
    is_ap = item_name in AP_ITEMS
    is_ad = item_name in AD_ITEMS
    best = None
    best_score = -1e9
    for u in board_objs:
        if len(u["items"]) >= 3:
            continue
        if exclude_slot is not None and u["slot"] == exclude_slot:
            continue
        ch = schema.champs[u["champion_id"]]
        role = (ch.get("role") or "").lower()
        row = u["slot"] // 7
        score = u["star"] * 12 + ch["cost"] * 6 + len(u["items"]) * 5
        if is_tank:
            if "tank" in role or "fighter" in role or row <= 1:
                score += 25
            else:
                score -= 10
        elif is_ap:
            if "caster" in role or "magic" in role or row >= 2:
                score += 22
        elif is_ad:
            if "marksman" in role or "attack" in role or "assassin" in role or "fighter" in role:
                score += 22
        if score > best_score:
            best_score = score
            best = u
    return best


def build_base_spot(
    game: dict[str, Any],
    ps: dict[str, Any],
    schema: Schema,
    *,
    spot_id: str,
    arc: int,
    kind: str,
    stage: str,
    phase: str,
    q: str,
    event_ts: float,
    choices: list[dict[str, Any]],
    outcome: str,
    next_stage: Optional[str] = None,
    next_hud: Optional[dict[str, Any]] = None,
    eval_before: Optional[dict[str, Any]] = None,
    eval_after: Optional[dict[str, Any]] = None,
    think_sec: Optional[float] = None,
    difficulty: float = 50.0,
    augs_override: Optional[list[int]] = None,
) -> dict[str, Any]:
    aug_ids = augs_override if augs_override is not None else ps["augs"]
    spot: dict[str, Any] = {
        "id": spot_id,
        "arc": arc,
        "kind": kind,
        "stage": stage,
        "phase": phase,
        "q": q,
        "hud": {
            "hp": ps["hud"]["hp"],
            "gold": ps["hud"]["gold"],
            "lvl": ps["hud"]["lvl"],
            "streak": ps["hud"]["streak"],
            "xp": ps["hud"]["xp"],
        },
        "board": to_spot_units(ps["board"], schema),
        "bench": [schema.item_api(i) for i in ps["bench"]],
        "augs": [schema.aug_api(a) for a in aug_ids],
        "choices": choices,
        "pro": {
            "login": game["channel"],
            "name": game["display_name"],
            "tier": game["tier"],
            "tierLabel": game["tier_label"],
            "region": game["region"],
            "placement": game["placement"],
            "date": game["date"],
            "patch": game["patch"],
            "gameId": game["game_id"],
            "eventTs": round(event_ts, 1),
            "outcome": outcome,
        },
        "_difficulty": round(difficulty, 2),
        "_event_ts": event_ts,
        "_channel": game["channel"],
    }
    if ps["champBench"]:
        spot["champBench"] = to_spot_units(ps["champBench"], schema)
    if ps["shop"]:
        spot["shop"] = [None if cid is None else schema.champ_api(cid) for cid in ps["shop"]]
    if ps["standings"]:
        spot["standings"] = ps["standings"]
    if game.get("encounter"):
        spot["encounter"] = game["encounter"]
    if next_stage:
        spot["pro"]["nextStage"] = next_stage
    if next_hud:
        spot["pro"]["nextHud"] = next_hud
    if think_sec is not None:
        spot["pro"]["thinkSec"] = round(think_sec, 1)
    # Riot Red Lines: NEVER attach board/choice AVP stats to augment spots
    if kind != "augment":
        if eval_before:
            spot["pro"]["evalBefore"] = eval_before
        if eval_after:
            spot["pro"]["evalAfter"] = eval_after
    return spot


def make_spot_id(prefix: str, channel: str, stage: str, salt: str) -> str:
    ch = re.sub(r"[^a-z0-9]", "", channel.lower())[:10]
    st = stage.replace("-", "")
    h = hashlib.sha1(salt.encode()).hexdigest()[:5]
    return f"{prefix}-{ch}-{st}-{h}"[:40]


def extract_augment_spots(game: dict[str, Any], schema: Schema) -> list[dict[str, Any]]:
    """Extract triple-verified Stage 3-2 / 4-2 augment decisions using pre-pick board state."""
    out: list[dict[str, Any]] = []
    ps_by_stage = {p["stage"]: p for p in game["ps"]}

    for ev in game["events"]:
        if ev.get("type") != "fast_event" or ev.get("kind") != "augment_confirmed":
            continue
        d = ev.get("data") or {}
        st = d.get("stage") or ev.get("stage")
        if st not in ("3-2", "4-2"):
            continue
        if d.get("has_ambiguous_reroll"):
            continue
        pid = d.get("picked_augment_id")
        final_offers = d.get("final_offers") or []
        if not isinstance(pid, int) or pid not in schema.augs:
            continue
        if len(final_offers) != 3 or len(set(final_offers)) != 3:
            continue
        if pid not in final_offers or not all(isinstance(a, int) and a in schema.augs for a in final_offers):
            continue

        prev_st = "3-1" if st == "3-2" else "4-1"
        ps_prev = ps_by_stage.get(prev_st)
        ps_same = ps_by_stage.get(st)
        if not ps_prev or not ps_same:
            continue
        if len(ps_prev["board"]) < 4:
            continue
        # Triple-verify: picked augment was NOT present in prev round AND IS present in same round
        if pid in ps_prev["augs"] or pid not in ps_same["augs"]:
            continue

        opened = float(d.get("opened_at") or ev.get("ts") or ps_same["ts"])
        closed = float(d.get("closed_at") or ev.get("ts") or opened)
        think_sec = max(0.0, closed - opened)
        # Skip instant autopilot clicks (< 3.5s) — hard pro decisions take real thought!
        if think_sec < 3.5:
            continue

        rerolls = d.get("rerolls") or []
        tier = schema.augs[pid].get("tier", 2)

        choices: list[dict[str, Any]] = []
        for aid in final_offers:
            a = schema.augs[aid]
            ch_obj: dict[str, Any] = {
                "label": a["name"],
                "detail": schema.aug_summary(aid),
                "icon": {"t": "aug", "k": schema.aug_api(aid)},
            }
            if aid == pid:
                ch_obj["isPro"] = True
            choices.append(ch_obj)

        # Build factual outcome text
        picked_name = schema.augs[pid]["name"]
        clean_rr = [
            f"{r.get('old_name')} → {r.get('new_name')}"
            for r in rerolls
            if r.get("old_name") and r.get("new_name") and r.get("old_name") != r.get("new_name")
        ]
        next_hp = ps_same["hud"]["hp"]
        next_gold = ps_same["hud"]["gold"]
        next_lvl = ps_same["hud"]["lvl"]
        hp_txt = f" · {next_hp} HP" if next_hp is not None else ""
        if clean_rr:
            outcome = (
                f"{game['display_name']} rerolled {', '.join(clean_rr[:2])}, then locked {picked_name} ({think_sec:.0f}s decision). "
                f"Entering {st}: Lv {next_lvl} · {next_gold}g{hp_txt}. Finished {ordinal(game['placement'])}."
            )
        else:
            outcome = (
                f"{game['display_name']} locked {picked_name} after {think_sec:.0f}s. "
                f"Entering {st}: Lv {next_lvl} · {next_gold}g{hp_txt}. Finished {ordinal(game['placement'])}."
            )

        diff = 30.0
        diff += 15.0 if st == "4-2" else 10.0
        diff += min(20.0, think_sec * 1.3)
        diff += 10.0 if clean_rr else 0.0
        diff += {1: 4.0, 2: 11.0, 3: 16.0}.get(tier, 8.0)
        diff += 26.0 if game["tier"] == 1 else 16.0 if game["tier"] == 2 else 4.0
        diff += 8.0 if game["placement"] <= 4 else 0.0
        diff += 4.0 if game["placement"] == 1 else 0.0
        if ps_prev["hud"]["hp"] is not None and ps_prev["hud"]["hp"] <= 60:
            diff += 6.0

        arc = 2 if st == "3-2" else 5
        spot_id = make_spot_id("aug", game["channel"], st, f"{game['game_id']}|{st}|{pid}")
        out.append(build_base_spot(
            game, ps_prev, schema,
            spot_id=spot_id,
            arc=arc,
            kind="augment",
            stage=st,
            phase="Augment",
            q=f"Which augment at {st}?",
            event_ts=opened,
            choices=choices,
            outcome=outcome,
            next_stage=st,
            next_hud={"lvl": next_lvl, "gold": next_gold, "hp": next_hp},
            think_sec=think_sec,
            difficulty=diff,
        ))
    return out


def extract_item_spots(game: dict[str, Any], schema: Schema) -> list[dict[str, Any]]:
    """Extract verified Slam-vs-Greed / Which-Slam decisions across consecutive PvP rounds."""
    out: list[dict[str, Any]] = []
    ps_list = game["ps"]

    for i in range(len(ps_list) - 1):
        a, b = ps_list[i], ps_list[i + 1]
        if (b["round_index"] - a["round_index"]) != 1:
            continue
        # Strictly exclude carousel (x-3->x-4, x-4->x-5) and PvE (x-6->x-7, x-7->y-1) loot distortion
        if a["round_num"] not in (1, 2, 5):
            continue
        if a["stage_num"] not in (2, 3, 4):
            continue
        if len(a["board"]) < 4:
            continue

        comps_a = [iid for iid in a["bench"] if iid in schema.component_ids]
        if len(comps_a) < 2:
            continue

        # All legal craftable completed items from comps_a
        craftable: dict[int, tuple[int, int]] = {}
        for x in range(len(comps_a)):
            for y in range(x + 1, len(comps_a)):
                pair = tuple(sorted((comps_a[x], comps_a[y])))
                if pair in schema.recipes:
                    craftable[schema.recipes[pair]] = pair
        if len(craftable) < 2:
            continue

        # Diff equipped completed items on board b vs board a
        items_a = collections.Counter(iid for u in a["board_objs"] for iid in u["items"])
        new_equipped: list[tuple[int, dict[str, Any]]] = []
        for u in b["board_objs"]:
            for iid in u["items"]:
                if items_a[iid] > 0:
                    items_a[iid] -= 1
                elif iid in craftable:
                    new_equipped.append((iid, u))

        comps_a_cnt = collections.Counter(comps_a)
        comps_b_cnt = collections.Counter(iid for iid in b["bench"] if iid in schema.component_ids)

        # Case 1: Pro slammed a verified craftable item from their bench components
        slammed = None
        for iid, u_b in new_equipped:
            c1, c2 = craftable[iid]
            need = collections.Counter([c1, c2])
            # Verify both recipe components left the item bench
            if all(comps_a_cnt[c] - comps_b_cnt[c] >= cnt for c, cnt in need.items()):
                # Check if same champion existed on board a (preferred for clean visual continuity!)
                u_a = next((x for x in a["board_objs"] if x["champion_id"] == u_b["champion_id"] and len(x["items"]) < 3), None)
                if u_a:
                    slammed = (iid, (c1, c2), u_a, u_b)
                    break

        if slammed:
            slam_id, (c1, c2), u_a, u_b = slammed
            slam_name = schema.items[slam_id]["name"]
            c1_name, c2_name = schema.items[c1]["name"], schema.items[c2]["name"]

            choices: list[dict[str, Any]] = [{
                "label": f"Slam {slam_name} on {u_a['name']}",
                "detail": f"{c1_name} + {c2_name} on {u_a['star']}★ {u_a['name']}",
                "icon": {"t": "item", "k": [schema.item_api(slam_id)]},
                "isPro": True,
            }]

            # Add 1-2 competing legal craftable slams from the EXACT same bench components
            alt_added = 0
            alt_ids = sorted(
                [cid for cid in craftable if cid != slam_id],
                key=lambda cid: (0 if schema.items[cid]["name"] in (TANK_ITEMS | AD_ITEMS | AP_ITEMS) else 1, cid),
            )
            for alt_id in alt_ids:
                if alt_added >= 2:
                    break
                alt_name = schema.items[alt_id]["name"]
                holder = best_holder_for_item(alt_name, a["board_objs"], schema)
                if not holder:
                    continue
                ac1, ac2 = craftable[alt_id]
                choices.append({
                    "label": f"Slam {alt_name} on {holder['name']}",
                    "detail": f"{schema.items[ac1]['name']} + {schema.items[ac2]['name']} on {holder['star']}★ {holder['name']}",
                    "icon": {"t": "item", "k": [schema.item_api(alt_id)]},
                })
                alt_added += 1

            # Always include Hold / Greed option
            comp_names = ", ".join(schema.items[c]["name"] for c in comps_a[:3])
            if len(comps_a) > 3:
                comp_names += f" +{len(comps_a) - 3}"
            choices.append({
                "label": "Hold components",
                "detail": f"Greed {comp_names} into {b['stage']}",
                "icon": {"t": "g", "k": "hold"},
            })
            if len(choices) < 3:
                continue

            ev_a, ev_b = a.get("eval"), b.get("eval")
            avp_txt = ""
            avp_swing = 0.0
            if ev_a and ev_b:
                avp_swing = abs(ev_b["avp"] - ev_a["avp"])
                avp_txt = f" Board AVP {ev_a['avp']:.2f} → {ev_b['avp']:.2f}."
            outcome = (
                f"{game['display_name']} slammed {slam_name} ({c1_name} + {c2_name}) onto "
                f"{u_b['star']}★ {u_b['name']} before {b['stage']}.{avp_txt} Finished {ordinal(game['placement'])}."
            )

            diff = 28.0 + min(18.0, len(comps_a) * 5.0)
            diff += 15.0 if a["stage"] in ("3-2", "3-5", "4-1", "4-2", "4-5") else 9.0
            diff += 26.0 if game["tier"] == 1 else 16.0 if game["tier"] == 2 else 4.0
            diff += 10.0 if (a["hud"]["streak"] or 0) >= 3 else 0.0
            diff += 10.0 if (a["hud"]["hp"] is not None and a["hud"]["hp"] <= 60) else 0.0
            diff += min(12.0, avp_swing * 12.0)
            diff += 7.0 if game["placement"] <= 4 else 0.0

            arc = 1 if a["stage_num"] == 2 else 3
            spot_id = make_spot_id("itm", game["channel"], a["stage"], f"{game['game_id']}|{a['stage']}|{slam_id}")
            out.append(build_base_spot(
                game, a, schema,
                spot_id=spot_id,
                arc=arc,
                kind="item",
                stage=a["stage"],
                phase="Planning",
                q=f"Slam or greed at {a['stage']}?",
                event_ts=a["ts"],
                choices=choices[:4],
                outcome=outcome,
                next_stage=b["stage"],
                next_hud={"lvl": b["hud"]["lvl"], "gold": b["hud"]["gold"], "hp": b["hud"]["hp"]},
                eval_before=ev_a,
                eval_after=ev_b,
                difficulty=diff,
            ))
            continue

        # Case 2: Pro greeded / held >=3 craftable components unslammed into the next round!
        if len(comps_a) >= 3 and len(craftable) >= 3 and not new_equipped:
            if all(comps_b_cnt[c] >= cnt for c, cnt in comps_a_cnt.items()):
                # Make sure board didn't gain any other completed item either
                comp_names = ", ".join(schema.items[c]["name"] for c in comps_a[:3])
                if len(comps_a) > 3:
                    comp_names += f" +{len(comps_a) - 3}"
                choices = [{
                    "label": "Hold all components",
                    "detail": f"Greed {comp_names} unslammed into {b['stage']}",
                    "icon": {"t": "g", "k": "hold"},
                    "isPro": True,
                }]
                picked_alts = 0
                for alt_id in sorted(craftable.keys()):
                    if picked_alts >= 2:
                        break
                    alt_name = schema.items[alt_id]["name"]
                    holder = best_holder_for_item(alt_name, a["board_objs"], schema)
                    if not holder:
                        continue
                    ac1, ac2 = craftable[alt_id]
                    choices.append({
                        "label": f"Slam {alt_name} on {holder['name']}",
                        "detail": f"{schema.items[ac1]['name']} + {schema.items[ac2]['name']} on {holder['star']}★ {holder['name']}",
                        "icon": {"t": "item", "k": [schema.item_api(alt_id)]},
                    })
                    picked_alts += 1
                if len(choices) < 3:
                    continue

                ev_a, ev_b = a.get("eval"), b.get("eval")
                avp_txt = f" Board AVP {ev_a['avp']:.2f} → {ev_b['avp']:.2f}." if (ev_a and ev_b) else ""
                outcome = (
                    f"{game['display_name']} greeded all {len(comps_a)} components ({comp_names}) "
                    f"into {b['stage']} instead of slamming.{avp_txt} Finished {ordinal(game['placement'])}."
                )
                diff = 34.0 + min(16.0, len(comps_a) * 4.0)
                diff += 14.0 if a["stage"] in ("3-2", "3-5", "4-1", "4-2") else 10.0
                diff += 26.0 if game["tier"] == 1 else 16.0 if game["tier"] == 2 else 4.0
                diff += 10.0 if game["placement"] <= 4 else 0.0

                arc = 1 if a["stage_num"] == 2 else 3
                spot_id = make_spot_id("grd", game["channel"], a["stage"], f"{game['game_id']}|{a['stage']}|hold")
                out.append(build_base_spot(
                    game, a, schema,
                    spot_id=spot_id,
                    arc=arc,
                    kind="item",
                    stage=a["stage"],
                    phase="Planning",
                    q=f"Slam or greed at {a['stage']}?",
                    event_ts=a["ts"],
                    choices=choices,
                    outcome=outcome,
                    next_stage=b["stage"],
                    next_hud={"lvl": b["hud"]["lvl"], "gold": b["hud"]["gold"], "hp": b["hud"]["hp"]},
                    eval_before=ev_a,
                    eval_after=ev_b,
                    difficulty=diff,
                ))
    return out


def extract_econ_spots(game: dict[str, Any], schema: Schema) -> list[dict[str, Any]]:
    """Extract pivotal tempo/econ decisions (Push Level & Roll / Push & Hold / Stay & Roll / Hold Interest)."""
    out: list[dict[str, Any]] = []
    ps_list = game["ps"]
    enc_id = (game.get("encounter") or {}).get("id")
    reroll_ts = [
        float(e.get("ts") or 0.0)
        for e in game["events"]
        if e.get("type") == "fast_event" and e.get("kind") == "shop_reroll"
    ]

    for i in range(len(ps_list) - 1):
        a, b = ps_list[i], ps_list[i + 1]
        if (b["round_index"] - a["round_index"]) != 1:
            continue
        if a["stage"] not in ("3-2", "3-5", "4-1", "4-2", "4-5", "5-1", "5-2"):
            continue
        ga, gb = a["hud"]["gold"], b["hud"]["gold"]
        la, lb = a["hud"]["lvl"], b["hud"]["lvl"]
        xp_a = a["hud"]["xp"]
        if la not in (5, 6, 7, 8) or ga < 28 or xp_a is None:
            continue

        xp_target = XP_TO_NEXT[la] - (2 if enc_id == CHEAPER_LEVELS_ENCOUNTER_ID else 0)
        need_xp = max(0, xp_target - xp_a[0])
        lvl_cost = math.ceil(need_xp / 4) * 4 if need_xp > 0 else 4
        # Require meaningful leveling cost (>= 16g) so leveling is never a trivial 4g/8g click!
        if lvl_cost < 16:
            continue
        if lvl_cost > ga + 4:
            can_level = False
        else:
            can_level = True

        rolls = sum(1 for t in reroll_ts if a["ts"] <= t <= b["ts"])
        # Classify actual pro action cleanly
        pro_action: Optional[str] = None
        if lb == la + 1 and can_level:
            if rolls >= 3 or (ga - lvl_cost - gb >= 14 and gb <= 20):
                pro_action = "level_roll"
            elif rolls <= 1 and gb >= 18:
                pro_action = "level_hold"
        elif lb == la:
            if rolls >= 4 and gb < 28:
                pro_action = "stay_roll"
            elif rolls >= 4 and gb >= 28:
                pro_action = "slow_roll"
            elif ga - gb >= 18 and gb <= 24:
                pro_action = "stay_roll"
            elif rolls == 0 and gb >= min(50, ga) and ga >= 34 and can_level:
                pro_action = "hold_econ"

        if not pro_action:
            continue

        # Construct 100% legal competing options based on exact gold & XP
        left_after_lvl = max(0, ga - lvl_cost)
        interest_floor = min(50, (ga // 10) * 10)
        option_specs: dict[str, dict[str, Any]] = {}
        if can_level and left_after_lvl >= 12:
            option_specs["level_roll"] = {
                "label": f"Push Lv {la + 1} & roll down",
                "detail": f"Spend {lvl_cost}g for Lv {la + 1}, then roll ~{left_after_lvl}g to stabilize",
                "icon": {"t": "g", "k": "roll"},
            }
        if can_level and left_after_lvl >= 16:
            option_specs["level_hold"] = {
                "label": f"Push Lv {la + 1} & keep econ",
                "detail": f"Spend {lvl_cost}g for an extra unit, save ~{left_after_lvl}g",
                "icon": {"t": "g", "k": "level"},
            }
        if pro_action == "slow_roll":
            option_specs["slow_roll"] = {
                "label": f"Slow-roll at Lv {la}",
                "detail": f"Roll excess gold above interest at Lv {la} ({ga}g) for upgrades",
                "icon": {"t": "g", "k": "roll"},
            }
        elif ga >= 26:
            option_specs["stay_roll"] = {
                "label": f"Stay Lv {la} & roll down",
                "detail": f"Dig at Lv {la} with {ga}g to hit upgrades now",
                "icon": {"t": "g", "k": "roll"},
            }
        if ga >= 30:
            option_specs["hold_econ"] = {
                "label": f"Hold {interest_floor}g+ interest",
                "detail": f"Bank economy at {ga}g and wait for {b['stage']}",
                "icon": {"t": "g", "k": "hold"},
            }

        if pro_action not in option_specs:
            continue
        # Ensure 3 sharp, distinct choices with distinct action verbs/icons where possible
        chosen_keys = [pro_action]
        priority = ["level_hold", "hold_econ", "stay_roll", "level_roll"]
        for k in priority:
            if k not in chosen_keys and k in option_specs and len(chosen_keys) < 3:
                chosen_keys.append(k)
        if len(chosen_keys) < 3:
            continue

        choices = []
        for k in chosen_keys:
            obj = dict(option_specs[k])
            if k == pro_action:
                obj["isPro"] = True
            choices.append(obj)

        ev_a, ev_b = a.get("eval"), b.get("eval")
        avp_swing = abs(ev_b["avp"] - ev_a["avp"]) if (ev_a and ev_b) else 0.0
        avp_txt = f" Board AVP {ev_a['avp']:.2f} → {ev_b['avp']:.2f}." if (ev_a and ev_b) else ""
        roll_note = f", {rolls} rerolls" if rolls >= 2 else ""
        action_verb = {
            "level_roll": f"pushed Lv {lb} and rolled down ({ga}g → {gb}g{roll_note})",
            "level_hold": f"pushed Lv {lb} while keeping econ ({ga}g → {gb}g)",
            "stay_roll": f"stayed Lv {la} and rolled down ({ga}g → {gb}g{roll_note})",
            "slow_roll": f"slow-rolled at Lv {la} ({ga}g → {gb}g{roll_note})",
            "hold_econ": f"held interest at Lv {la} ({ga}g → {gb}g into {b['stage']})",
        }[pro_action]
        outcome = f"{game['display_name']} {action_verb}.{avp_txt} Finished {ordinal(game['placement'])}."

        diff = 34.0
        diff += 16.0 if a["stage"] in ("4-1", "4-2", "4-5", "5-1") else 11.0
        if a["hud"]["hp"] is not None and 15 <= a["hud"]["hp"] <= 62:
            diff += 15.0
        if 32 <= ga <= 66 and can_level:
            diff += 14.0
        diff += min(14.0, avp_swing * 14.0)
        diff += 26.0 if game["tier"] == 1 else 16.0 if game["tier"] == 2 else 4.0
        diff += 8.0 if game["placement"] <= 4 else 0.0
        if pro_action in ("hold_econ", "stay_roll", "slow_roll"):
            diff += 5.0

        arc = 5 if a["stage"] in ("4-5", "5-1", "5-2") else 4
        q_map = {
            "3-2": "Tempo or econ at 3-2?",
            "3-5": "Push level or hold at 3-5?",
            "4-1": "Level, roll, or hold at 4-1?",
            "4-2": "Send it or econ at 4-2?",
            "4-5": "All-in or greedy at 4-5?",
            "5-1": "Push or roll at 5-1?",
            "5-2": "Push or roll at 5-2?",
        }
        spot_id = make_spot_id("eco", game["channel"], a["stage"], f"{game['game_id']}|{a['stage']}|{pro_action}")
        out.append(build_base_spot(
            game, a, schema,
            spot_id=spot_id,
            arc=arc,
            kind="econ",
            stage=a["stage"],
            phase="Planning",
            q=q_map.get(a["stage"], f"Level, roll, or hold at {a['stage']}?"),
            event_ts=a["ts"],
            choices=choices,
            outcome=outcome,
            next_stage=b["stage"],
            next_hud={"lvl": lb, "gold": gb, "hp": b["hud"]["hp"]},
            eval_before=ev_a,
            eval_after=ev_b,
            difficulty=diff,
        ))
    return out


def extract_carry_spots(game: dict[str, Any], schema: Schema) -> list[dict[str, Any]]:
    """Extract real shop carry/pivot decisions (e.g., buy & field a 4/5-cost carry from shop vs pass)."""
    out: list[dict[str, Any]] = []
    ps_list = game["ps"]

    for i in range(len(ps_list) - 1):
        a, b = ps_list[i], ps_list[i + 1]
        if (b["round_index"] - a["round_index"]) != 1:
            continue
        if a["stage_num"] not in (3, 4, 5) or a["round_num"] not in (1, 2, 5):
            continue
        if not a["shop"]:
            continue

        ga = a["hud"]["gold"]
        owned_a = collections.Counter()
        for u in a["board_objs"] + a["bench_objs"]:
            owned_a[u["champion_id"]] += copies_of(u["star"])
        board_ids_a = {u["champion_id"] for u in a["board_objs"]}
        board_ids_b = {u["champion_id"] for u in b["board_objs"]}
        owned_b = collections.Counter()
        for u in b["board_objs"] + b["bench_objs"]:
            owned_b[u["champion_id"]] += copies_of(u["star"])

        # Look for a high-impact 4-cost or 5-cost unit in the shop that is NOT yet on board a
        candidates = []
        for cid in dict.fromkeys(c for c in a["shop"] if c is not None):
            ch = schema.champs[cid]
            if ch["cost"] >= 4 and ga >= ch["cost"] and cid not in board_ids_a:
                candidates.append(cid)
        if not candidates:
            continue

        # Check if the pro bought & fielded one of them in round b!
        bought_fielded = [cid for cid in candidates if cid in board_ids_b]
        passed_all = [cid for cid in candidates if owned_b[cid] <= owned_a[cid]]

        target_cid: Optional[int] = None
        pro_bought = False
        if len(bought_fielded) == 1:
            target_cid = bought_fielded[0]
            pro_bought = True
        elif not bought_fielded and len(passed_all) >= 1 and ga >= 20:
            # Prefer a 5-cost or trait-matching 4-cost that the pro actually passed on
            board_traits = {t for u in a["board_objs"] for t in schema.champs[u["champion_id"]]["traits"]}
            scored = sorted(
                passed_all,
                key=lambda c: (schema.champs[c]["cost"], len(set(schema.champs[c]["traits"]) & board_traits)),
                reverse=True,
            )
            best_pass = scored[0]
            if schema.champs[best_pass]["cost"] >= 5 or (set(schema.champs[best_pass]["traits"]) & board_traits):
                target_cid = best_pass
                pro_bought = False
        if target_cid is None:
            continue

        ch = schema.champs[target_cid]
        tr_names = ", ".join(schema.traits[t]["name"] for t in ch["traits"][:2] if t in schema.traits)
        lb, la, gb = b["hud"]["lvl"], a["hud"]["lvl"], b["hud"]["gold"]

        choices = [
            {
                "label": f"Buy & field {ch['name']}",
                "detail": f"{ch['cost']}-cost ({tr_names}) straight from shop onto the board",
                "icon": {"t": "champ", "k": schema.champ_api(target_cid)},
                **({"isPro": True} if pro_bought else {}),
            },
            {
                "label": f"Pass {ch['name']} & keep current board",
                "detail": f"Skip the {ch['cost']}-cost and hold gold ({ga}g) for your main line",
                "icon": {"t": "g", "k": "hold"},
                **({"isPro": True} if (not pro_bought and lb == la and gb >= ga - 10) else {}),
            },
            {
                "label": f"Skip & roll past for upgrades",
                "detail": f"Spend gold rolling past {ch['name']} for core board stars",
                "icon": {"t": "g", "k": "roll"},
                **({"isPro": True} if (not pro_bought and not (lb == la and gb >= ga - 10)) else {}),
            },
        ]
        if sum(1 for c in choices if c.get("isPro")) != 1:
            continue

        ev_a, ev_b = a.get("eval"), b.get("eval")
        avp_txt = f" Board AVP {ev_a['avp']:.2f} → {ev_b['avp']:.2f}." if (ev_a and ev_b) else ""
        if pro_bought:
            outcome = (
                f"{game['display_name']} bought {ch['name']} from shop and fielded it by {b['stage']} "
                f"(Lv {lb} · {gb}g).{avp_txt} Finished {ordinal(game['placement'])}."
            )
        else:
            verb = "rolled past" if choices[2].get("isPro") else "passed on"
            outcome = (
                f"{game['display_name']} {verb} {ch['name']} in shop, staying on their core board into {b['stage']} "
                f"(Lv {lb} · {gb}g).{avp_txt} Finished {ordinal(game['placement'])}."
            )

        # Prefer genuinely close carry spots (boost bought+fielded slightly so Buy & Pass both appear)
        diff = 38.0 + (14.0 if ch["cost"] >= 5 else 8.0) + (6.0 if pro_bought else 0.0)
        diff += 14.0 if a["stage_num"] >= 4 else 9.0
        diff += 26.0 if game["tier"] == 1 else 16.0 if game["tier"] == 2 else 4.0
        diff += 10.0 if game["placement"] <= 4 else 0.0

        arc = 3 if a["stage_num"] in (3, 4) else 5
        spot_id = make_spot_id("piv", game["channel"], a["stage"], f"{game['game_id']}|{a['stage']}|{target_cid}")
        out.append(build_base_spot(
            game, a, schema,
            spot_id=spot_id,
            arc=arc,
            kind="carry",
            stage=a["stage"],
            phase="Planning",
            q=f"Play the {ch['name']} at {a['stage']}?",
            event_ts=a["ts"],
            choices=choices,
            outcome=outcome,
            next_stage=b["stage"],
            next_hud={"lvl": lb, "gold": gb, "hp": b["hud"]["hp"]},
            eval_before=ev_a,
            eval_after=ev_b,
            difficulty=diff,
        ))
    return out


def fetch_twitch_vods(channels: list[str]) -> dict[str, list[dict[str, Any]]]:
    """Batch-query Twitch public GQL for recent ARCHIVE VODs across channels."""
    result: dict[str, list[dict[str, Any]]] = {}
    unique = sorted(set(c.lower() for c in channels if c))
    batch_size = 20
    for i in range(0, len(unique), batch_size):
        batch = unique[i : i + batch_size]
        ops = [
            {
                "query": (
                    f'query {{ user(login: "{ch}") {{ login displayName '
                    f'videos(first: 12, type: ARCHIVE) {{ edges {{ node {{ id title createdAt lengthSeconds }} }} }} }} }}'
                )
            }
            for ch in batch
        ]
        req = urllib.request.Request(
            TWITCH_GQL_URL,
            data=json.dumps(ops).encode("utf-8"),
            headers={
                "Client-ID": TWITCH_WEB_CLIENT_ID,
                "Content-Type": "application/json",
                "User-Agent": "NashMax-ProGuess/2.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            print(f"[warn] Twitch GQL batch failed: {exc}", file=sys.stderr)
            continue

        for ch, item in zip(batch, data):
            user = (item.get("data") or {}).get("user") or {}
            edges = ((user.get("videos") or {}).get("edges")) or []
            vods: list[dict[str, Any]] = []
            for ed in edges:
                node = ed.get("node") or {}
                if node.get("id") and node.get("createdAt") and node.get("lengthSeconds"):
                    try:
                        t0 = dt.datetime.fromisoformat(node["createdAt"].replace("Z", "+00:00")).timestamp()
                    except ValueError:
                        continue
                    vods.append({
                        "id": str(node["id"]),
                        "start": t0,
                        "end": t0 + float(node["lengthSeconds"]),
                        "title": node.get("title") or "",
                    })
            result[ch] = vods
    return result


def attach_vod_links(candidates: list[dict[str, Any]], vods_by_ch: dict[str, list[dict[str, Any]]]) -> None:
    """Resolve (channel, event_ts) -> exact https://www.twitch.tv/videos/<id>?t=XhYmZs or graceful fallback."""
    for s in candidates:
        ch = s["_channel"]
        ts = s["_event_ts"]
        matched = None
        for v in vods_by_ch.get(ch, []):
            if v["start"] - 60 <= ts <= v["end"] + 60:
                # Rewind 10s before the decision so the viewer sees the exact context leading up to the call
                offset = max(0, int(ts - v["start"]) - 10)
                hms = format_hms(offset)
                matched = (f"https://www.twitch.tv/videos/{v['id']}?t={hms}", hms)
                break
        if matched:
            s["pro"]["vod"] = matched[0]
            s["pro"]["vodOffset"] = matched[1]
            s["_has_vod_ts"] = True
            s["_difficulty"] += 25.0
        else:
            s["pro"]["vod"] = f"https://www.twitch.tv/{ch}/videos"
            s["_has_vod_ts"] = False


def select_diverse_spots(
    candidates: list[dict[str, Any]],
    per_arc: int = 5,
    require_vod_ts: bool = True,
) -> list[dict[str, Any]]:
    """Select top difficult, diverse spots (5 per arc, max 1 per game, spreading across channels & types)."""
    pool_cands = [c for c in candidates if (not require_vod_ts or c.get("_has_vod_ts"))]
    if len(pool_cands) < per_arc * 5:
        pool_cands = candidates

    # Sort highest difficulty first, deterministic tie-breaker on id
    pool_cands.sort(key=lambda c: (-c["_difficulty"], c["id"]))

    by_arc: dict[int, list[dict[str, Any]]] = {a: [] for a in range(1, 6)}
    used_games: set[str] = set()
    ch_counts: dict[str, int] = collections.Counter()
    ch_in_arc: dict[int, set[str]] = {a: set() for a in range(1, 6)}

    # Ensure nice balance of slam vs greed in item spots, and buy vs pass in carry spots
    def pick_pass(max_per_ch: int, strict_arc_ch: bool) -> None:
        for arc in range(1, 6):
            arc_cands = [c for c in pool_cands if c["arc"] == arc]
            for c in arc_cands:
                if len(by_arc[arc]) >= per_arc:
                    break
                gid = c["pro"]["gameId"]
                ch = c["_channel"]
                if gid in used_games:
                    continue
                if ch_counts[ch] >= max_per_ch:
                    continue
                if strict_arc_ch and ch in ch_in_arc[arc]:
                    continue
                # Ensure archetype variety inside mixed arcs (arc 3: item + carry; arc 5: augment + econ/carry)
                if arc in (3, 5) and len(by_arc[arc]) >= 2:
                    same_kind = sum(1 for s in by_arc[arc] if s["kind"] == c["kind"])
                    if same_kind >= max(3, per_arc - 2):
                        continue
                # In item arc, keep both slams and greeds represented
                if c["kind"] == "item" and len(by_arc[arc]) >= 2:
                    is_hold = any(x.get("isPro") and x["label"].startswith("Hold") for x in c["choices"])
                    same_style = sum(
                        1 for s in by_arc[arc]
                        if s["kind"] == "item" and any(x.get("isPro") and x["label"].startswith("Hold") for x in s["choices"]) == is_hold
                    )
                    if same_style >= max(2, per_arc - 2):
                        continue
                # In carry spots, keep both Buy and Pass represented (max 1 of each in a 5-spot arc)
                if c["kind"] == "carry" and len(by_arc[arc]) >= 1:
                    is_buy = any(x.get("isPro") and x["label"].startswith("Buy") for x in c["choices"])
                    same_style = sum(
                        1 for s in by_arc[arc]
                        if s["kind"] == "carry" and any(x.get("isPro") and x["label"].startswith("Buy") for x in s["choices"]) == is_buy
                    )
                    if same_style >= 1:
                        continue
                # In econ arc, diversify actual pro actions (Push&Roll / Push&Hold / Stay&Roll / Hold)
                if c["kind"] == "econ" and len(by_arc[arc]) >= 2:
                    pro_lbl = next((x["label"] for x in c["choices"] if x.get("isPro")), "")
                    act_key = "level_roll" if "roll down" in pro_lbl and "Push" in pro_lbl else "level_hold" if "keep econ" in pro_lbl else "hold" if pro_lbl.startswith("Hold") else "roll"
                    same_act = sum(
                        1 for s in by_arc[arc]
                        if s["kind"] == "econ" and (
                            "level_roll" if "roll down" in next((x["label"] for x in s["choices"] if x.get("isPro")), "") and "Push" in next((x["label"] for x in s["choices"] if x.get("isPro")), "")
                            else "level_hold" if "keep econ" in next((x["label"] for x in s["choices"] if x.get("isPro")), "")
                            else "hold" if next((x["label"] for x in s["choices"] if x.get("isPro")), "").startswith("Hold")
                            else "roll"
                        ) == act_key
                    )
                    if same_act >= 2:
                        continue
                by_arc[arc].append(c)
                used_games.add(gid)
                ch_counts[ch] += 1
                ch_in_arc[arc].add(ch)

    # First pass: at most 1 spot per streamer globally so every spot features a fresh pro!
    pick_pass(max_per_ch=1, strict_arc_ch=True)
    # Second pass: allow up to 2 spots per pro across different arcs if needed
    pick_pass(max_per_ch=2, strict_arc_ch=True)
    # Third pass: relax if small local sample
    pick_pass(max_per_ch=4, strict_arc_ch=False)

    # If any arc still short (e.g. small input dir), borrow top unused spots from adjacent arcs and reassign arc
    for arc in range(1, 6):
        while len(by_arc[arc]) < per_arc:
            donor = next(
                (c for c in pool_cands if c["pro"]["gameId"] not in used_games and c["_channel"] not in ch_in_arc[arc]),
                next((c for c in pool_cands if c["pro"]["gameId"] not in used_games), None),
            )
            if not donor:
                break
            cloned = json.loads(json.dumps(donor))
            cloned["arc"] = arc
            by_arc[arc].append(cloned)
            used_games.add(cloned["pro"]["gameId"])
            ch_counts[cloned["_channel"]] += 1
            ch_in_arc[arc].add(cloned["_channel"])

    final: list[dict[str, Any]] = []
    for arc in range(1, 6):
        final.extend(by_arc[arc])
    return final


def strip_internal(spot: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in spot.items() if not k.startswith("_")}
    if "pro" in out and isinstance(out["pro"], dict):
        out["pro"] = {k: v for k, v in out["pro"].items() if k != "eventTs"}
    return out


def build_daily_pack(pool_spots: list[dict[str, Any]], date_str: str) -> dict[str, Any]:
    """Select 5 spots (arcs 1..5, 5 distinct pros!) for a specific YYYY-MM-DD daily pack."""
    used_ch: set[str] = set()
    chosen: list[dict[str, Any]] = []
    for arc in range(1, 6):
        arc_spots = [s for s in pool_spots if s["arc"] == arc]
        pick = next((s for s in arc_spots if s["pro"]["login"] not in used_ch), arc_spots[0] if arc_spots else None)
        if pick:
            chosen.append(strip_internal(pick))
            used_ch.add(pick["pro"]["login"])
    return {
        "version": 2,
        "date": date_str,
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "spots": chosen,
    }


def pull_from_hetzner(host: str, dest: Path, days: int = 2) -> None:
    """Pull recent closed trajectories from hetzner-tft (read-only SSH/SCP)."""
    dest.mkdir(parents=True, exist_ok=True)
    cmd = (
        f"find /srv/nashmax/data/trajectories/closed -name '*.jsonl.gz' -mtime -{int(days)} -print0"
    )
    proc = subprocess.run(["ssh", host, cmd], capture_output=True, check=True)
    paths = [p.decode("utf-8") for p in proc.stdout.split(b"\0") if p]
    if not paths:
        print(f"[info] No closed trajectories found on {host} in last {days} days.", file=sys.stderr)
        return
    print(f"[info] Pulling {len(paths)} trajectories from {host}...", file=sys.stderr)
    for rp in paths:
        subprocess.run(["scp", "-q", f"{host}:{rp}", str(dest / os.path.basename(rp))], check=False)


def update_daily_spots_js(js_path: Path, spots: list[dict[str, Any]], pool_date: str) -> None:
    """Replace the POOL array (between markers) in docs/assets/daily-spots.js."""
    src = js_path.read_text(encoding="utf-8")
    start_marker = "/* __PROGUESS_POOL_START__ */"
    end_marker = "/* __PROGUESS_POOL_END__ */"
    if start_marker not in src or end_marker not in src:
        raise RuntimeError(f"Markers {start_marker} / {end_marker} not found in {js_path}")

    clean_spots = [strip_internal(s) for s in spots]
    payload_lines = [f"{start_marker}", f'  var POOL_DATE = "{pool_date}";', "  var POOL = ["]
    for s in clean_spots:
        payload_lines.append("  " + json.dumps(s, ensure_ascii=False, separators=(",", ":")) + ",")
    payload_lines.append("  ];")
    payload_lines.append(f"  {end_marker}")
    replacement = "\n".join(payload_lines)

    pattern = re.compile(re.escape(start_marker) + r".*?" + re.escape(end_marker), re.DOTALL)
    new_src = pattern.sub(lambda _: replacement, src, count=1)
    js_path.write_text(new_src, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description="Mine real Challenger/Pro TFT decisions for NashMax ProGuess.")
    ap.add_argument("--trajectories-dir", action="append", default=[], help="Directory containing *.jsonl.gz trajectories (repeatable)")
    ap.add_argument("--from-hetzner", action="store_true", help="Also pull recent closed trajectories over SSH from hetzner-tft")
    ap.add_argument("--hetzner-host", default="hetzner-tft", help="SSH host alias for hetzner-tft")
    ap.add_argument("--days", type=int, default=2, help="Days back to pull when --from-hetzner is set")
    ap.add_argument("--schema", type=Path, default=DEFAULT_SCHEMA, help="Path to set19_schema.json")
    ap.add_argument("--date", default=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"), help="Daily pack date (YYYY-MM-DD)")
    ap.add_argument("--per-arc", type=int, default=5, help="Spots per arc (1..5) for the pool (default 5 -> 25 total)")
    ap.add_argument("--no-vod-lookup", action="store_true", help="Skip Twitch public GQL VOD lookup")
    ap.add_argument("--allow-channel-fallback-vod", action="store_true", help="Allow spots without an exact timestamped VOD")
    ap.add_argument("--out-daily", type=Path, help="Write 5-spot version-2 daily pack JSON here")
    ap.add_argument("--out-daily-dated-dir", type=Path, help="Also write {date}.json inside this directory")
    ap.add_argument("--out-pool-json", type=Path, help="Write full mined pool JSON here")
    ap.add_argument("--update-pool-js", type=Path, help="Inject mined pool into docs/assets/daily-spots.js")
    args = ap.parse_args()

    schema = Schema(args.schema)
    scan_dirs: list[Path] = [Path(d) for d in args.trajectories_dir]
    tmp_ctx = None
    if args.from_hetzner:
        tmp_ctx = tempfile.TemporaryDirectory(prefix="nashmax-proguess-")
        tmp_dir = Path(tmp_ctx.name)
        pull_from_hetzner(args.hetzner_host, tmp_dir, days=args.days)
        scan_dirs.append(tmp_dir)

    if not scan_dirs:
        print("Error: pass at least one --trajectories-dir or --from-hetzner", file=sys.stderr)
        return 2

    files: list[Path] = []
    seen_names: set[str] = set()
    for d in scan_dirs:
        if not d.exists():
            continue
        for p in sorted(d.rglob("*.jsonl*")):
            if (p.name.endswith(".jsonl.gz") or p.name.endswith(".jsonl")) and p.name not in seen_names:
                seen_names.add(p.name)
                files.append(p)

    print(f"[info] Scanning {len(files)} trajectory files...", file=sys.stderr)
    games: list[dict[str, Any]] = []
    for fp in files:
        g = load_game(fp, schema)
        if g:
            games.append(g)
    print(f"[info] Clean Challenger/Pro games loaded: {len(games)}", file=sys.stderr)

    candidates: list[dict[str, Any]] = []
    kind_counts: dict[str, int] = collections.Counter()
    for g in games:
        for fn in (extract_augment_spots, extract_item_spots, extract_econ_spots, extract_carry_spots):
            found = fn(g, schema)
            for s in found:
                kind_counts[s["kind"]] += 1
            candidates.extend(found)

    print(f"[info] Raw clean candidates: {len(candidates)} {dict(kind_counts)}", file=sys.stderr)

    if not args.no_vod_lookup and candidates:
        channels = sorted({c["_channel"] for c in candidates})
        print(f"[info] Resolving Twitch VOD timestamps for {len(channels)} channels via public GQL...", file=sys.stderr)
        vods_by_ch = fetch_twitch_vods(channels)
        attach_vod_links(candidates, vods_by_ch)
        with_ts = sum(1 for c in candidates if c.get("_has_vod_ts"))
        print(f"[info] Candidates with exact timestamped VOD links: {with_ts}/{len(candidates)}", file=sys.stderr)
    else:
        for c in candidates:
            c["pro"]["vod"] = f"https://www.twitch.tv/{c['_channel']}/videos"
            c["_has_vod_ts"] = False

    selected = select_diverse_spots(
        candidates,
        per_arc=args.per_arc,
        require_vod_ts=(not args.no_vod_lookup and not args.allow_channel_fallback_vod),
    )
    print(f"\n[info] Selected {len(selected)} spots across {len({s['pro']['login'] for s in selected})} unique pros:", file=sys.stderr)
    for s in selected:
        pro_choice = next(c["label"] for c in s["choices"] if c.get("isPro"))
        ts_flag = "VOD@ts" if s.get("_has_vod_ts") else "ch-vod"
        print(
            f"  arc={s['arc']} [{s['kind']:7s}] {s['stage']} | {s['pro']['name']:15s} (T{s['pro']['tier']} {ordinal(s['pro']['placement'])}) "
            f"| diff={s['_difficulty']:5.1f} | {ts_flag} | Pro: {pro_choice}",
            file=sys.stderr,
        )

    daily_pack = build_daily_pack(selected, args.date)

    if args.out_daily:
        args.out_daily.parent.mkdir(parents=True, exist_ok=True)
        args.out_daily.write_text(json.dumps(daily_pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] Wrote daily pack ({len(daily_pack['spots'])} spots) -> {args.out_daily}", file=sys.stderr)

    if args.out_daily_dated_dir:
        args.out_daily_dated_dir.mkdir(parents=True, exist_ok=True)
        dated = args.out_daily_dated_dir / f"{args.date}.json"
        dated.write_text(json.dumps(daily_pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] Wrote dated daily pack -> {dated}", file=sys.stderr)

    if args.out_pool_json:
        args.out_pool_json.parent.mkdir(parents=True, exist_ok=True)
        pool_out = {
            "version": 2,
            "date": args.date,
            "generated_at": daily_pack["generated_at"],
            "spots": [strip_internal(s) for s in selected],
        }
        args.out_pool_json.write_text(json.dumps(pool_out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] Wrote pool JSON ({len(selected)} spots) -> {args.out_pool_json}", file=sys.stderr)

    if args.update_pool_js:
        update_daily_spots_js(args.update_pool_js, selected, args.date)
        print(f"[ok] Updated POOL ({len(selected)} real pro spots) in {args.update_pool_js}", file=sys.stderr)

    if tmp_ctx is not None:
        tmp_ctx.cleanup()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
