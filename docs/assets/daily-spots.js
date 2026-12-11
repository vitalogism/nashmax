/* NashMax Daily 5: the Set 19 spot pool, the catalog it resolves against, and the game's pure logic.

   SAMPLE DATA. Every σ* frequency and 1st-8th placement distribution below is a hand-authored sample
   for Set 19, labelled "Sample · Set 19" on the page, until the live training run publishes real
   policy spots at NASHMAX_CONFIG.dailyUrl (see validatePack: the same spot shape, nothing else changes).

   Spot shape
     id, arc (1 opener · 2 slam or greed · 3 tempo · 4 rolldown · 5 pro VOD), stage "2-1", q (the headline)
     hud     { hp (1-100 or null when unknown), gold, lvl, streak (+ wins, - losses, null unknown),
               xp (optional: [xp into this level, XP_TO_NEXT[lvl]]; null at level 10 or when unknown) }
     board   [[champion, slot 0-27 (row 0 is the front row), star 1-3, [items]], ...]
     summons [[name, trait id, slot]] optional: trait summons on the board (a preset's trait_summon_slots)
     bench   [items]: the item rack (components, completed items, consumables). The name predates the
             champion bench and stays, so every pack written before it still validates.
     champBench [[champion, bench slot 0-8, star 1-3, [items]], ...]   optional: the champion bench
     augs    [augments]
     shop    [5 champions or null for a bought slot]                     optional
     lobby   [{ name, you: true } and up to 7 opponents { name, hp (0 = eliminated, null unknown), lvl, xp,
               gold (null unknown), streak, board, summons?, champBench?, bench?, augs?, fight? }]   optional;
             listed in standings order. fight: true marks the opponent this board is fighting (arc 5 only: it
             must be the other side of the preset).
     pro     { preset (id in solvers/data/pro_presets.json), player, vod }   required on arc 5 and only there; boards
             and summons copied from the preset
     choices [{ label, detail, icon, nash (σ* %, all choices sum to 100), probs (1st..8th %, sum 100), why }]
             Lines tied for the most σ* weight are all top lines and all score Optimal. icon is { t: "item" | "champ"
             | "g", k }. Never an augment: no spot offers augments or scores them (see checkSpot), so no augment
             placement, Top 4, 1st or σ* number can appear anywhere on the site.
   Every optional field may be left out: a live pack without them plays exactly as before.
   References are schema ids or api names from solvers/data/set19_schema.json (the "DA_" prefix optional).
   AVP, Top 4 and 1st are never stored: derive() computes them from probs. */
(function (root) {
  "use strict";

  /* Set 19 catalog, generated from solvers/data/set19_schema.json (index = schema id).
     champs [api, name, cost, [trait ids]] · traits [name, [breakpoints]] · items [api, name, kind, trait?]
     (kind c component, i completed, r radiant, a artifact, e emblem, o other) · augs [api, name, tier 1-3] */
  var CATALOG = {"champs":[["DA_Elise19","Elise",1,[20,12]],["DA_Gnar19","Gnar",1,[33,45]],["DA_Katarina19","Katarina",1,[48,28]],["DA_Kayn19","Kayn",1,[16,28]],["DA_Kennen19","Kennen",1,[46,5]],["DA_Kobuko19","Kobuko",1,[14,12]],["DA_Lillia19","Lillia",1,[24,5]],["DA_Neeko19","Neeko",1,[24,11,34]],["DA_Olaf19","Olaf",1,[33,8,23]],["DA_Sett19","Sett",1,[16,12]],["DA_Taric19","Taric",1,[32,23]],["DA_Varus19","Varus",1,[8,11]],["DA_Yunara19","Yunara",1,[20,43]],["DA_Ziggs19","Ziggs",1,[14,3,43]],["DA_Zoe19","Zoe",1,[32,3]],["DA_Annie19","Annie",2,[20,3,23]],["DA_Ashe19","Ashe",2,[32,43]],["DA_Camille19","Camille",2,[8,28]],["DA_Ezreal19","Ezreal",2,[16,11]],["DA_Gragas19","Gragas",2,[24,23]],["DA_Illaoi19","Illaoi",2,[19,12]],["DA_Jax19","Jax",2,[10,5,43]],["DA_Karthus19","Karthus",2,[33,3]],["DA_Lucian19","Lucian",2,[22,18,11]],["DA_Lulu19","Lulu",2,[14,6]],["DA_Lux19","Lux",2,[20,34]],["DA_Nasus19","Nasus",2,[48,5]],["DA_Qiyana19","Qiyana",2,[46,37]],["DA_RenataGlasc19","Renata Glasc",2,[48,6]],["DA_Renekton19","Renekton",2,[32,12]],["DA_Samira19","Samira",2,[48,37,45]],["DA_Seraphine19_Indie","Seraphine",2,[39]],["DA_Tristana19","Tristana",2,[14,18]],["DA_Amumu19","Amumu",3,[2]],["DA_Bard19","Bard",3,[22,43]],["DA_Braum19","Braum",3,[19,23]],["DA_Briar19","Briar",3,[20,28]],["DA_Draven19","Draven",3,[19,45]],["DA_Ekko19","Ekko",3,[46,23,34]],["DA_Evelynn19","Evelynn",3,[24,37]],["DA_Galio19","Galio",3,[22,12]],["DA_KSante19","K'Sante",3,[16,5]],["DA_Kaisa19","Kai'Sa",3,[24,45]],["DA_Malzahar19","Malzahar",3,[25,34]],["DA_Senna19","Senna",3,[46,18]],["DA_Swain19","Swain",3,[8,3,12]],["DA_Syndra19","Syndra",3,[32,6]],["DA_Tibbers19","Tibbers",3,[20,5]],["DA_Viego19","Viego",3,[33,6,28]],["DA_19_Ahri","Ahri",4,[24,6]],["DA_Alistar19","Alistar",4,[1]],["DA_Alune19","Alune",4,[16,26,34]],["DA_Aurora19","Aurora",4,[20,37]],["DA_Garen19","Garen",4,[13,6]],["DA_Graves19","Graves",4,[32,37]],["DA_Jhin19","Jhin",4,[48,11]],["DA_Jinx19","Jinx",4,[20,18]],["DA_Kayle19","Kayle",4,[33,43]],["DA_Leona19","Leona",4,[24,5,26]],["DA_Locke19","Locke",4,[8,43]],["DA_Mel19","Mel",4,[38,3]],["DA_Shyvana19","Shyvana",4,[20,12]],["DA_Thresh19","Thresh",4,[48,12]],["DA_Vayne19","Vayne",4,[8,45]],["DA_Wukong19","Wukong",4,[17]],["DA_Xayah19","Xayah",4,[17,18]],["DA_Yasuo19","Yasuo",4,[46,28]],["DA_Yone19","Yone",4,[16,28]],["DA_Yorick19","Yorick",4,[33,23]],["DA_Yuumi19","Yuumi",4,[19,11]],["DA_Zac19","Zac",4,[32,23]],["DA_AkaliKDA19","Akali",5,[24]],["DA_Akali_TrueDamage19","Akali",5,[46,0]],["DA_Aphelios19","Aphelios",5,[16]],["DA_DrMundo19","Dr. Mundo",5,[9,26]],["DA_Gwen19","Gwen",5,[20,15]],["DA_Janna19","Janna",5,[21,17,34]],["DA_LeeSin19","Lee Sin",5,[17]],["DA_MissFortune19","Miss Fortune",5,[27,18]],["DA_Mordekaiser19","Mordekaiser",5,[33]],["DA_Nidalee19","Nidalee",5,[30,6]],["DA_Nunu19","Nunu & Willump",5,[31,12]],["DA_Pyke19","Pyke",5,[8,37]],["DA_Rell19","Rell",5,[38,36]],["DA_Taliyah19","Taliyah",5,[32,11]],["DA_Teemo19","Teemo",5,[14,44]],["DA_TwistedFate19","Twisted Fate",5,[47,45]],["DA_Vi19","Vi",5,[10,23]],["DA_Vladimir19","Vladimir",5,[48,3]],["DA_Zeri19","Zeri",5,[49,43]],["DA_BaronNashor19","Baron Nashor",7,[4]],["DA_Rakan19","Rakan",7,[35,6]],["DA_Smeech19","Smeech",7,[22,28]],["DA_Sona19","Sona",7,[42,7]]],"traits":[["Freestyle",[1]],["Country",[1]],["Emo",[1]],["Arcanist",[2,4,6]],["One Monster Band",[1]],["Bodyguard",[2,4,6]],["Choreographer",[2,3,4,5]],["Collab",[3,5]],["Rock",[3,4,5,7]],["Record Mogul",[1]],["EDM",[2]],["Encore",[2,4]],["Frontman",[2,4,6]],["Synthwave",[1]],["Hyperpop",[2,3,4,5]],["Melodic Heart",[1]],["Heartsteel",[1,3,5,7]],["Gu Feng",[2,3,4]],["Hitmaker",[2,4]],["Illbeats",[2,3,4]],["Ionic Spark",[3,5,7,10]],["Windblessed",[1]],["Jazz",[2,3,4]],["Juggernaut",[2,4,6]],["K/DA",[3,5,7,10,13,15,21]],["Composer",[1]],["Manager",[2,3,4]],["8-Bit",[1]],["Slayer",[2,4,6]],["Mystical Instrument",[5]],["Mariachi",[1]],["Disco",[1]],["Beach Pop",[3,5,7]],["Pentakill",[3,5,7]],["Prodigy",[2,3,4,5]],["Boy Band",[1]],["Beat Master",[1]],["Renegade",[2,3,4,5]],["R&B",[1,2]],["Indie",[1]],["Rising Star",[1]],["Superstar",[1]],["Producer",[1]],["Swiftstriker",[2,3,4,5]],["Hype Man",[1]],["Trickshot",[2,3,4]],["True Damage",[3,5]],["Tango",[1]],["Classical",[2,4,6]],["Goth",[1]]],"items":[["DA_Component_BFSword","B.F. Sword","c"],["DA_Component_RecurveBow","Recurve Bow","c"],["DA_Component_NeedlesslyLargeRod","Needlessly Large Rod","c"],["DA_Component_TearOfTheGoddess","Tear Of The Goddess","c"],["DA_Component_ChainVest","Chain Vest","c"],["DA_Component_NegatronCloak","Negatron Cloak","c"],["DA_Component_GiantsBelt","Giant's Belt","c"],["DA_Component_SparringGloves","Sparring Gloves","c"],["DA_Deathblade","Deathblade","i"],["DA_GiantSlayer","Giant Slayer","i"],["DA_HextechGunblade","Hextech Gunblade","i"],["DA_SpearOfShojin","Spear of Shojin","i"],["DA_EdgeOfNight","Edge of Night","i"],["DA_Bloodthirster","Bloodthirster","i"],["DA_SteraksGage","Sterak's Gage","i"],["DA_InfinityEdge","Infinity Edge","i"],["DA_RedBuff","Red Buff","i"],["DA_GuinsoosRageblade","Guinsoo's Rageblade","i"],["DA_VoidStaff","Void Staff","i"],["DA_TitansResolve","Titan's Resolve","i"],["DA_KrakensFury","Kraken's Fury","i"],["DA_NashorsTooth","Nashor's Tooth","i"],["DA_LastWhisper","Last Whisper","i"],["DA_RabadonsDeathcap","Rabadon's Deathcap","i"],["DA_ArchangelsStaff","Archangel's Staff","i"],["DA_Crownguard","Crownguard","i"],["DA_IonicSpark","Ionic Spark","i"],["DA_Morellonomicon","Morellonomicon","i"],["DA_JeweledGauntlet","Jeweled Gauntlet","i"],["DA_BlueBuff","Blue Buff","i"],["DA_ProtectorsVow","Protector's Vow","i"],["DA_AdaptiveHelm","Adaptive Helm","i"],["DA_SpiritVisage","Spirit Visage","i"],["DA_HandOfJustice","Hand Of Justice","i"],["DA_BrambleVest","Bramble Vest","i"],["DA_GargoyleStoneplate","Gargoyle Stoneplate","i"],["DA_SunfireCape","Sunfire Cape","i"],["DA_SteadfastHeart","Steadfast Heart","i"],["DA_DragonsClaw","Dragon's Claw","i"],["DA_Evenshroud","Evenshroud","i"],["DA_Quicksilver","Quicksilver","i"],["DA_WarmogsArmor","Warmog's Armor","i"],["DA_StrikersFlail","Striker's Flail","i"],["DA_ThiefsGloves","Thief's Gloves","i"],["DA_AdaptiveHelm_Radiant","Radiant Adaptive Helm","r"],["DA_Arcanist19_Emblem","Arcanist Emblem","e",3],["DA_ArchangelsStaffRadiant","Radiant Archangel's Staff","r"],["DA_Artifact_AegisOfDawn","Aegis of Dawn","a"],["DA_Artifact_AegisOfDusk","Aegis of Dusk","a"],["DA_Artifact_BlightingJewel","Blighting Jewel","a"],["DA_Artifact_CappaJuice","Cappa Juice","a"],["DA_Artifact_Dawncore","Dawncore","a"],["DA_Artifact_DeathsDefiance","Death's Defiance","a"],["DA_Artifact_EternalPact","Eternal Pact","a"],["DA_Artifact_Fishbones","Fishbones","a"],["DA_Artifact_ForbiddenIdol","Forbidden Idol","a"],["DA_Artifact_GamblersBlade","Gambler's Blade","a"],["DA_Artifact_GoldCollector","Gold Collector","a"],["DA_Artifact_HellfireHatchet","Hellfire Hatchet","a"],["DA_Artifact_HorizonFocus","Horizon Focus","a"],["DA_Artifact_Hullcrusher","Hullcrusher","a"],["DA_Artifact_InfinityForce","Infinity Force","a"],["DA_Artifact_LichBane","Lich Bane","a"],["DA_Artifact_LightshieldCrest","Lightshield Crest","a"],["DA_Artifact_LudensTempest","Luden's Tempest","a"],["DA_Artifact_Manazane","Manazane","a"],["DA_Artifact_Mittens","Mittens","a"],["DA_Artifact_MogulsMail","Mogul's Mail","a"],["DA_Artifact_NavoriFlickerblade","Flickerblades","a"],["DA_Artifact_RapidFireCannon","Rapid Firecannon","a"],["DA_Artifact_SeekersArmguard","Seeker's Armguard","a"],["DA_Artifact_SilvermereDawn","Silvermere Dawn","a"],["DA_Artifact_SnipersFocus","Sniper's Focus","a"],["DA_Artifact_StatikkShiv","Statikk Shiv","a"],["DA_Artifact_TheIndomitable","The Indomitable","a"],["DA_Artifact_TitanicHydra","Titanic Hydra","a"],["DA_Artifact_VoidGauntlet","Void Gauntlet","a"],["DA_Artifact_WitsEnd","Wit's End","a"],["DA_Artifact_ZhonyasParadox","Zhonya's Paradox","a"],["DA_BloodthirsterRadiant","Radiant Bloodthirster","r"],["DA_BlueBuffRadiant","Radiant Blue Buff","r"],["DA_Bodyguard19_Emblem","Bodyguard Emblem","e",5],["DA_BrambleVestRadiant","Radiant Bramble Vest","r"],["DA_Choreographer19_Emblem","Choreographer Emblem","e",6],["DA_CrownguardRadiant","Prismatic Crownguard","r"],["DA_DeathbladeRadiant","Radiant Deathblade","r"],["DA_DemonVision19_Emblem","Rock Emblem","e",8],["DA_DragonsClawRadiant","Radiant Dragon's Claw","r"],["DA_EdgeOfNightRadiant","Radiant Edge of Night","r"],["DA_EvenshroudRadiant","Radiant Evenshroud","r"],["DA_Frontman19_Emblem","Frontman Emblem","e",12],["DA_GargoyleStoneplate_Radiant","Radiant Gargoyle Stoneplate","r"],["DA_GiantSlayer_Radiant","Radiant Giant Slayer","r"],["DA_GlitterBomb19_Emblem","Hyperpop Emblem","e",14],["DA_GuinsoosRagebladeRadiant","Radiant Guinsoo's Rageblade","r"],["DA_HandOfJusticeRadiant","Radiant Hand of Justice","r"],["DA_Heartsteel19_Emblem","Heartsteel Emblem","e",16],["DA_HextechGunbladeRadiant","Radiant Hextech Gunblade","r"],["DA_Hitmaker19_Emblem","Hitmaker Emblem","e",18],["DA_IllBeats19_Emblem","IllBeats Emblem","e",19],["DA_InfinityEdgeRadiant","Radiant Infinity Edge","r"],["DA_IonicSpark19_Emblem","Ionic Spark Emblem","e",20],["DA_IonicSparkRadiant","Radiant Ionic Spark","r"],["DA_Item_Artifact_TalismanOfAscension","Talisman of Ascension","a"],["DA_Jazz19_Emblem","Jazz Emblem","e",22],["DA_JeweledGauntletRadiant","Radiant Jeweled Gauntlet","r"],["DA_Juggernaut19_Emblem","Juggernaut Emblem","e",23],["DA_KDA19_Emblem","K/DA Emblem","e",24],["DA_KrakensFury_Radiant","Radiant Kraken's Fury","r"],["DA_LastWhisperRadiant","Radiant Last Whisper","r"],["DA_Manager19_Emblem","Manager Emblem","e",26],["DA_MorellonomiconRadiant","Radiant Morellonomicon","r"],["DA_Mosher19_Emblem","Slayer Emblem","e",28],["DA_NashorsToothRadiant","Radiant Nashor's Tooth","r"],["DA_Oceansong19_Emblem","Beach Pop Emblem","e",32],["DA_Pentakill19_Emblem","Pentakill Emblem","e",33],["DA_ProtectorsVowRadiant","Radiant Protector's Vow","r"],["DA_QuicksilverRadiant","Radiant Quicksilver","r"],["DA_RabadonsDeathcap_Radiant","Radiant Rabadon's Deathcap","r"],["DA_RadiantLuckyItemChest","Radiant Lucky Item Chest","o"],["DA_RedBuffRadiant","Radiant Red Buff","r"],["DA_Renegade19_Emblem","Renegade Emblem","e",37],["DA_SpearOfShojinRadiant","Radiant Spear of Shojin","r"],["DA_SpiritVisage_Radiant","Radiant Spirit Visage","r"],["DA_SteadfastHeartRadiant","Radiant Steadfast Heart","r"],["DA_SteraksGageRadiant","Radiant Sterak's Gage","r"],["DA_StrikersFlailRadiant","Radiant Striker's Flail","r"],["DA_SunfireCape_Radiant","Radiant Sunfire Cape","r"],["DA_Swiftstriker19_Emblem","Swiftstriker Emblem","e",43],["DA_TacticiansCape","Tactician's Cape","o"],["DA_TacticiansCrown","Tacticians Crown","o"],["DA_TacticiansShield","Tacticians Shield","o"],["DA_ThiefsGlovesRadiant","Radiant Thief's Gloves","r"],["DA_TitansResolve_Radiant","Radiant Titan's Resolve","r"],["DA_TrueDamage19_Emblem","True Damage Emblem","e",46],["DA_Virtuosos19_Emblem","Classical Emblem","e",48],["DA_VoidStaffRadiant","Radiant Void Staff","r"],["DA_WarmogsArmorRadiant","Radiant Warmog's Armor","r"],["TFT_Emblem_CHANGEME","Prodigy Emblem","e",34],["TFT19_Heartsteel19_Selector1","Bias Selector #1","o"],["TFT19_Heartsteel19_Selector2","Bias Selector #2","o"],["DA_Component_Spatula","Spatula","c"],["DA_Component_FryingPan","Frying Pan","c"],["DA_Consumable_ItemRemover","Item Remover","o"],["DA_Consumable_GoldenItemRemover","Golden Item Remover","o"],["DA_Reforger","Reforger","o"],["DA_Consumable_ChampionDuplicator","Champion Duplicator","o"],["DA_Consumable_LesserChampionDuplicator","Lesser Champion Duplicator","o"],["TFT_Consumable_ChampionDuplicator_I","Tiny Champion Duplicator","o"],["DA_MasterworkUpgrade","Masterwork Upgrade","o"],["DA_LuckyItemChest","Lucky Item Chest","o"],["DA_ScissorSalvager","Salvager","o"],["DA_RanduinsOmen","Randuin's Omen","o"],["DA_ChaliceOfPower","Chalice of Power","o"],["DA_ZekesHerald","Zeke's Herald","o"],["DA_ZZRotPortal","Zz'Rot Portal","o"],["DA_Heavenscale19_HeavenlyPrayer","Scroll of Heavenly Prayer","o"],["DA_Heavenscale19_DangerousItem","Scroll of The Beast","o"],["DA_Bard19_UniqueItem","Bard's Horn of the Traveler","o"]],"augs":[["DA_BackupBows","Backup Bows",1],["DA_BoxingLessons","Boxing Lessons",1],["DA_CalledShot","Called Shot",1],["DA_CapitalGainsI","Capital Gains",1],["DA_CarveAPath","Carve a Path",1],["DA_CasterApprentice","Caster Apprentice",1],["DA_CelestialBlessingI","Celestial Blessing",1],["DA_CognitiveTax","Cognitive Tax",1],["DA_CognitiveTaxPlus","Cognitive Tax+",1],["DA_ComponentBuffet","Component Buffet",1],["DA_CritQuintessence","Crit Rune+",1],["DA_Elise19_HeroAugment","Bite Marks",1],["DA_ExtraBuckles","Extra Buckles",1],["DA_FeelingLucky","Feeling Lucky+",1],["DA_FlowingTears","Flowing Tears",1],["DA_FocusedFire","Focused Fire",1],["DA_ForgeAFriend","Forge A Friend",1],["DA_FourFourTime","4/4 Time",1],["DA_IronAssets","Iron Assets",1],["DA_Kennen19_HeroAugment","He's Electric",1],["DA_KickStart","Kick Start",1],["DA_Kingslayer","Kingslayer",1],["DA_KnowledgeDownload","Knowledge Download",1],["DA_Lillia19_HeroAugment","Dancin' n' Prancin'",1],["DA_MarksmanApprentice","Marksman Apprentice",1],["DA_Olaf19_HeroAugment","Axe Crescendo",1],["DA_OneTwoFive","One, Two, Five!",1],["DA_PandorasBench","Pandora's Bench",1],["DA_PandorasItemsI","Pandora's Items",1],["DA_PartialAscension","Partial Ascension",1],["DA_PatienceIsAVirtue","Patience Is A Virtue",1],["DA_QuickStreaks","Quick Streaks",1],["DA_Recombobulator","Recombobulator",1],["DA_ReunionShowI","Reunion Show",1],["DA_RollingForDays","Rolling For Days",1],["DA_Sett19_HeroAugment","Punch Line",1],["DA_SilverDestiny","Silver Destiny",1],["DA_SilverDestinyPlus","Silver Destiny+",1],["DA_SilverDestinyPlusPlus","Silver Destiny++",1],["DA_SilverSpoon","Silver Spoon",1],["DA_SmallGrabBag","Small Grab Bag",1],["DA_StandUnited","Stand United",1],["DA_TankApprentice","Tank Apprentice",1],["DA_ThreeFourTime","3/4 Time",1],["DA_VIPAccess","Blind Box",1],["DA_VIPAccessPlus","Blind Box",1],["DA_VIPAccessPlusPlus","Blind Box",1],["DA_YoungAndWildAndFree","Young and Wild and Free",1],["DA_18_FOURcing","FOURcing",2],["DA_19_RareCollection","Rare Collection",2],["DA_AdvancedLoan","Advanced Loan",2],["DA_AdvancedLoanPlus","Advanced Loan+",2],["DA_AllThatShimmers+","All That Shimmers+",2],["DA_Annie19_HeroAugment","Tibbers! I Can't See the Stage",2],["DA_ArmedAndGenerous","Armed and Generous",2],["DA_ArmorStand","Armor Stand",2],["DA_Ascension","Ascension",2],["DA_Augment19_Heartsteel_BigSolo","Big Solo",2],["DA_Augment19_Heartsteel_SmallSquad","Small Squad",2],["DA_Augment19_Manager_StakeholderMeetingLate","Stakeholder Management+",2],["DA_BattleOfTheBands","Battle of the Bands",2],["DA_BigGrabBag","Big Grab Bag",2],["DA_BirthdayReunion","Birthday Reunion",2],["DA_BodyguardTraining","Bodyguard Training",2],["DA_BoosterPack","Booster Pack",2],["DA_BoosterPackPlus","Booster Pack+",2],["DA_BoosterPackPlusPlus","Booster Pack++",2],["DA_BronzeForLifeI","Bronze For Life",2],["DA_CapitalGainsII","Capital Gains II",2],["DA_CelestialBlessingII","Celestial Blessing II",2],["DA_ChallengersGrace","Challenger's Grace",2],["DA_Classical19_CombatAugment","Immortalized in Theater",2],["DA_ClearMind","Clear Mind",2],["DA_ClockworkAccelerator","Clockwork Accelerator",2],["DA_ClutteredMind","Cluttered Mind",2],["DA_CognitiveOverload","Cognitive Overload",2],["DA_ConstructACompanion","Construct a Companion",2],["DA_CryMeARiver","Cry Me A River",2],["DA_CyberneticImplants_Gold","Cybernetic Implants",2],["DA_CyberneticUplink_Gold","Cybernetic Uplink",2],["DA_DemonVision19_Deathbringer","Deathbringer",2],["DA_DemonVision19_RockAllNite","Rock All Nite",2],["DA_DuoQueue","Duo Queue",2],["DA_EarlyLearnings","Early Learnings",2],["DA_Epoch","Epoch",2],["DA_EpochPlus","Epoch+",2],["DA_ExclusiveCustomization","Exclusive Customization",2],["DA_ExplosiveGrowth","Explosive Growth",2],["DA_ExplosiveGrowthPlus","Explosive Growth+",2],["DA_GainGold","Knowledge Download II",2],["DA_Glitterbomb19_RerollExe","reroll.exe",2],["DA_GoldDestiny","Gold Destiny",2],["DA_GoldDestinyPlus","Gold Destiny+",2],["DA_GoodFOURtune","Good FOURtune",2],["DA_HeartOfSteel","Heart of Steel",2],["DA_HeroicGrabBag","Heroic Grab Bag",2],["DA_HeroicGrabBagPlus","Heroic Grab Bag+",2],["DA_HeroicGrabBagPlusPlus","Heroic Grab Bag++",2],["DA_Hustler","Hustler",2],["DA_InfinityProtection","Infinity Protection",2],["DA_InvestmentStrategyI","Investment Strategy",2],["DA_IonicSpark19_ForeverBurningBrighter","Forever Burning Brighter",2],["DA_IonicSpark19_LightUpTheSky","Light up the Sky",2],["DA_IonicSpark19_OurHeartsAligned","Our Hearts Aligned",2],["DA_Jazz19_DigOnThis","Dig on This",2],["DA_JeweledLotus_I","Jeweled Lotus",2],["DA_KDA19_RunningWild","Running Wild",2],["DA_KDA19_StarPower","Star Power",2],["DA_KnowYourEnemy","Know Your Enemy",2],["DA_LateGameScaling","Late Game Scaling",2],["DA_LegionOfThrees","Legion Of Threes",2],["DA_MaliciousMonetization","Malicious Monetization",2],["DA_MaxBuild","Max Build",2],["DA_MoneyHungryPlus","Money Hungry+",2],["DA_MoneyHungry_NotBroken","Money Hungry",2],["DA_NoScoutNoPivot","NO SCOUT NO PIVOT",2],["DA_PandorasItemsIIMinus","Pandora's Items II",2],["DA_PandorasItemsIIPlus","Pandora's Items II+",2],["DA_PandorasItemsIIPlusPlus","Pandora's Items II++",2],["DA_Pentakill19_GatheringStorm","Gathering Storm",2],["DA_PlotArmor","Plot Armor",2],["DA_PromisedProtection","Promised Protection",2],["DA_Renegade19_HighRolling","High Rolling",2],["DA_Renekton19_HeroAugment","Lifeguard on Duty",2],["DA_ReunionShowII","Reunion Show II",2],["DA_SeraphimsStaff","Seraphim's Staff",2],["DA_Slammin","Slammin'",2],["DA_SoloLeveling","Solo Leveling",2],["DA_SoloPlate","Solo Plate",2],["DA_SpeedyDoubleKill","Speedy Double Kill",2],["DA_SpiritOfRedemption","Spirit Of Redemption",2],["DA_SubmitToThePit","Submit to the Pit",2],["DA_Swiftstriker19_DeathByAThousandCuts","Death by a Thousand Cuts",2],["DA_ThatsThatEspresso","Espresso",2],["DA_TheGoldenDragon","The Golden Dragon",2],["DA_TimeSkip","Time Skip",2],["DA_TonsOfStatsI","Tons of Stats!",2],["DA_TradeSector","Trade Sector",2],["DA_TradeSectorPlus","Trade Sector+",2],["DA_VIPAccessII","Blind Box II",2],["DA_VIPAccessIIPlus","Blind Box II",2],["DA_WovenMagic","Woven Magic",2],["DA_19_ArcanistCirclet","Arcanist Circlet",3],["DA_19_ArcanistCrown","Arcanist Crown",3],["DA_19_ChoreographerCirclet","Choreographer Circlet",3],["DA_19_ChoreographerCrown","Choreographer Crown",3],["DA_19_DemonVisionCirclet","Rock Circlet",3],["DA_19_DemonVisionCrown","Rock Crown",3],["DA_19_HeartsteelCirclet","Heartsteel Circlet",3],["DA_19_HeartsteelCrown","Heartsteel Crown",3],["DA_19_HeartsteelPrismaticTour","Heartsteel Prismatic Tour",3],["DA_19_HeartsteelPrismaticTourPlus","Heartsteel Prismatic Tour+",3],["DA_19_HitmakerCirclet","Hitmaker Circlet",3],["DA_19_HitmakerCrown","Hitmaker Crown",3],["DA_19_IllBeatsCirclet","Illbeats Circlet",3],["DA_19_IllBeatsCrown","Illbeats Crown",3],["DA_19_IonicSparkCirclet","Ionic Spark Circlet",3],["DA_19_IonicSparkCrown","Ionic Spark Crown",3],["DA_19_IonicSparkPrismaticTour","Ionic Spark Prismatic Tour",3],["DA_19_IonicSparkPrismaticTourPlus","Ionic Spark Prismatic Tour+",3],["DA_19_JazzCirclet","Jazz Circlet",3],["DA_19_JazzCrown","Jazz Crown",3],["DA_19_KDACirclet","K/DA Circlet",3],["DA_19_KDACrown","K/DA Crown",3],["DA_19_KDAPrismaticTour","K/DA Prismatic Tour",3],["DA_19_KDAPrismaticTourPlus","K/DA Prismatic Tour+",3],["DA_19_MosherCirclet","Slayer Circlet",3],["DA_19_MosherCrown","Slayer Crown",3],["DA_19_OceanSongCirclet","Beach Pop Circlet",3],["DA_19_OceanSongCrown","Beach Pop Crown",3],["DA_19_PentakillCirclet","Pentakill Circlet",3],["DA_19_PentakillCrown","Pentakill Crown",3],["DA_19_PentakillPrismaticTour","Pentakill Prismatic Tour",3],["DA_19_PentakillPrismaticTourPlus","Pentakill Prismatic Tour+",3],["DA_19_RenegadeCirclet","Renegade Circlet",3],["DA_19_RenegadeCrown","Renegade Crown",3],["DA_19_SwiftstrikerCirclet","Swiftstriker Circlet",3],["DA_19_SwiftstrikerCrown","Swiftstriker Crown",3],["DA_19_TrueDamageCirclet","True Damage Circlet",3],["DA_19_TrueDamageCrown","True Damage Crown",3],["DA_19_TrueDamagePrismaticTour","True Damage Prismatic Tour",3],["DA_19_VirtuososCirclet","Classical Circlet",3],["DA_19_VirtuososCrown","Classical Crown",3],["DA_Augment19_Manager_ManagementTrack","Management Track",3],["DA_Augment19_Manager_ManagementTrackPlus","Management Track+",3],["DA_BronzeForLifeII","Bronze For Life II",3],["DA_BuildABud","Build A Bud",3],["DA_BuriedTreasuresIII","Buried Treasures III",3],["DA_CelestialBlessingIII","Celestial Blessing III",3],["DA_ComebackStory","Comeback Story",3],["DA_CommerceCore","Commerce Core",3],["DA_ComponentQuest","Component Quest",3],["DA_DeadlierBlades","Deadlier Blades",3],["DA_DeadlierCaps","Deadlier Caps",3],["DA_Flexible","Flexible",3],["DA_GiantAndMighty","Giant and Mighty",3],["DA_GoingLong","Going Long",3],["DA_GoldenGamble","Golden Gamble",3],["DA_GoldenGamblePlus","Golden Gamble+",3],["DA_GoldenGamblePlusPlus","Golden Gamble++",3],["DA_Heavenscale19_TheImmortalJourney","The Immortal Journey",3],["DA_HedgeFund","Hedge Fund",3],["DA_InvestedPlus","Invested+",3],["DA_InvestedPlusPlus","Invested++",3],["DA_InvestmentStrategy","Investment Strategy II",3],["DA_JeweledLotus_II","Jeweled Lotus II",3],["DA_LevelUp","Level Up!",3],["DA_LuckyGloves","Lucky Gloves",3],["DA_LuxurySubscription","Luxury Subscription",3],["DA_Min_Max","Min-Max",3],["DA_MoneyMonsoon","Money Monsoon",3],["DA_Oceansong19_EconAugment","Unearthed Treasure",3],["DA_OneBuffTwoBuff","One Buff Two Buff",3],["DA_PandorasBox","Pandora's Box",3],["DA_PrismaticDestinyPlus","Prismatic Destiny+",3],["DA_RadiantRascal","Radiant Rascal",3],["DA_Royalties","Royalties",3],["DA_ShimmerscaleEssence","Shimmerscale Essence",3],["DA_ShoppingSpree","Shopping Spree",3],["DA_SoulAwakening","Soul Awakening",3],["DA_SweetTreats","Sweet Treats",3],["DA_TheTraitTree","The Trait Tree",3],["DA_ThreeStepsAhead","Three Steps Ahead",3],["DA_TonsOfStatsII","TONS of Stats!",3],["DA_TrueDamage19_PainIntoPassion","Pain into Passion",3],["DA_UrfsGrabBag","Urf's Grab Bag",3],["DA_BranchingOutPlus","Branching Out+",1],["DA_TeamBuilding","Team Building",1],["DA_18_WeightTheWorth","Weight The Worth",2],["DA_CookingPot","Cooking Pot",2],["DA_URF","U.R.F",2],["DA_TheTraitTreePlus","The Trait Tree+",3],["DA_AugmentedPower","Augmented Power",1],["DA_BandOfThieves","Band of Thieves",1],["DA_BeltSmith1","Beltsmith",1],["DA_BranchingOut","Branching Out",1],["DA_BundleOShrooms","Bundle o' Shrooms",1],["DA_CaretakersAlly","Caretaker's Ally",1],["DA_ChampDelivery","Champ Delivery",1],["DA_ChampDeliveryPlus","Champ Delivery+",1],["DA_ChampDeliveryPlusPlus","Champ Delivery++",1],["DA_CheatCode","Cheat Code",1],["DA_Corrosion","Corrosion",1],["DA_CraftedCrafting","Crafted Crafting",1],["DA_CritQuintessence","Crit Rune",1],["DA_DangerousDuet","Strange Duet",1],["DA_Dummify","Dummify",1],["DA_ElectrochargeI","Electrocharge",1],["DA_Expedition","Expedition",1],["DA_FeelingLucky","Feeling Lucky",1],["DA_FighterApprentice","Fighter Apprentice",1],["DA_FighterFlight","Fighter Flight",1],["DA_FindYourCenter","Find Your Center",1],["DA_FutureFocused","Future Focused",1],["DA_GlassCannon_Silver","Glass Cannon",1],["DA_GoodForSomethingI","Good For Something",1],["DA_GroupHugI","Group Hug",1],["DA_HealingOrbsI","Healing Orbs",1],["DA_ItemGrabBag","Item Grab Bag",1],["DA_LateGameSpecialist","Late Game Specialist",1],["DA_LatentForge","Latent Forge",1],["DA_LoadedDice","Loaded Dice",1],["DA_MakeshiftArmorI","Makeshift Armor",1],["DA_MissedConnections","Missed Connections",1],["DA_OneTwosThree","One Twos Three",1],["DA_SliceOfLife","Slice of Life",1],["DA_SlightlyMagicRoll","Slightly Magic Roll",1],["DA_StaffSmith1","Staffsmith",1],["DA_StatsOnStats","Stats On Stats",1],["DA_Steamroll","Keeping Tempo",1],["DA_SwordSmith1","Swordsmith",1],["DA_TheDrop","The Drop",1],["DA_TheTower","The Tower",1],["DA_TwinGuardians","Twin Guardians",1],["DA_VerticalityI","Verticality",1],["DA_WorldTour","World Tour",1],["DA_19_AimHigh","Aim High",2],["DA_AllThatShimmers","All That Shimmers",2],["DA_ArcaneViktory","Arcane Viktor-y",2],["DA_Augment19_Manager_StakeholderMeeting","Stakeholder Management",2],["DA_BacklineBlueprint","Backline Blueprint",2],["DA_BeltSmith2","Beltsmith II",2],["DA_BonusGift","Bonus Gifts",2],["DA_BonusGiftPlus","Bonus Gifts+",2],["DA_BundleOShrooms","Bundle o' Shrooms II",2],["DA_CalculatedLoss","Calculated Loss",2],["DA_CaretakersFavor","Caretaker's Favor",2],["DA_ChaliceOfPowerAugment","Chalice of Power",2],["DA_ChampionAirdrop","Champion Airdrop",2],["DA_CheatCodeGold","Cheat Code II",2],["DA_Choreographer19_DanceParty","Dance Party",2],["DA_DangerousDuetII","Strange Duet II",2],["DA_DoubleTrouble","Double Trouble",2],["DA_ElectrochargeII","Electrocharge II",2],["DA_EpicRolldown","Epic Rolldown",2],["DA_FighterFlightII","Fighter Flight II",2],["DA_FrontlineFoundation","Frontline Foundation",2],["DA_GainGold","Gain 21 Gold",2],["DA_GainGold","Gain 28 Gold",2],["DA_GildedSteel","Gilded Steel",2],["DA_GlassCannon_Gold","Glass Cannon II",2],["DA_GroupHugII","Group Hug II",2],["DA_HardBargain","Hard Bargain",2],["DA_HealingOrbsII","Healing Orbs II",2],["DA_ItsMeBaby","It's Me, Baby",2],["DA_MagicRoll","Magic Roll",2],["DA_MakeshiftArmorII","Makeshift Armor II",2],["DA_Omelas","Sacrificial Dummy",2],["DA_PatientStudy","Patient Study",2],["DA_Pilfer","Pilfer",2],["DA_Pinata","Piñata",2],["DA_PortableForge","Portable Forge",2],["DA_RanduinsOmenAugment","Randuin's Omen",2],["DA_Replication","Replication",2],["DA_SalvageBin","Salvage Bin",2],["DA_SalvageBinPlus","Salvage Bin+",2],["DA_SlamminPlus","Slammin'+",2],["DA_SpreadingRoots","Spreading Roots",2],["DA_SpreadingRootsPlus","Spreading Roots+",2],["DA_Staffsmith","Staffsmith II",2],["DA_StatsOnStatsII","Stats On Stats II",2],["DA_Swordsmith","Swordsmith II",2],["DA_TheDropGold","The Drop II",2],["DA_VerticalityII","Verticality II",2],["DA_Warpath","Warpath",2],["DA_WorththeWait","Worth the Wait",2],["DA_ZZRotAugment","Zz'Rot Portal",2],["DA_ZekesHeraldAugment","Zeke's Herald",2],["DA_19_PyramidScheme","Pyramid Scheme",3],["DA_BandOfThievesII","Band of Thieves II",3],["DA_BandOfThievesIIPlus","Band of Thieves II+",3],["DA_BandOfThievesIIPlusPlus","Band of Thieves II++",3],["DA_BaronsLair","Baron's Lair",3],["DA_BeltOverflow","Belt Overflow",3],["DA_BirthdayPresent","Birthday Present",3],["DA_BoosterBox","Booster Box",3],["DA_CallToChaos","Call To Chaos",3],["DA_CheatCodePrismatic","Cheat Code III",3],["DA_Cloning","Cloning",3],["DA_CursedCrown","Cursed Crown",3],["DA_DangerousDuetIII","Strange Duet III",3],["DA_DuplicatorDeal","Duplicator Deal",3],["DA_ExpectedUnexpectedness","Expected Unexpectedness",3],["DA_ForgedInStrength","Forged In Strength",3],["DA_GoldenEgg","The Golden Egg",3],["DA_HoldTheLine","Hold the Line",3],["DA_LivingForge","Living Forge",3],["DA_LuckyGlovesPlus","Lucky Gloves+",3],["DA_MadScience","Mad Science",3],["DA_NestingAnvils","Nesting Anvils",3],["DA_NestingAnvilsPlus","Nesting Anvils+",3],["DA_PandorasItemsIII","Pandora's Items III",3],["DA_PrismaticDestiny","Prismatic Destiny",3],["DA_PrismaticTicket","Prismatic Ticket",3],["DA_RadiantRelic","Radiant Relics",3],["DA_Retribution","Retribution",3],["DA_StarOfTheShow","Star of the Show",3],["DA_SwordOverflow","Sword Overflow",3],["DA_TacticiansKitchen","Tactician's Kitchen",3],["DA_TraitLadder","Trait Ladder",3],["DA_UpwardMobility","Upward Mobility",3],["DA_VerticalityIII","Verticality III",3],["DA_WandOverflow","Wand Overflow",3],["DA_WeStickTogether","We Stick Together",3],["DA_WorththeWaitII","Worth the Wait II",3]]};

  var POOL = [
  {
    id: "a1-slam-ziggs", arc: 1, stage: "2-1", q: "Slam Void Staff on Ziggs?",
    hud: {hp: 100,gold: 10,lvl: 4,streak: 0,xp: [2,10]},
    board: [["Kobuko19",2,1,[]],["Elise19",3,1,[]],["Ziggs19",22,2,[]],["Lulu19",24,1,[]]],
    champBench: [["Tristana19",0,1,[]],["Kobuko19",1,1,[]]],
    bench: ["Component_RecurveBow","Component_TearOfTheGoddess"], augs: [],
    shop: ["Ziggs19","Yunara19","Kennen19","Taric19","Zoe19"],
    choices: [
      {label: "Slam Void Staff on Ziggs",detail: "Recurve Bow and Tear; the 2★ Ziggs casts faster from 2-1",icon: {t: "item",k: ["VoidStaff"]},nash: 52,probs: [6,12,18,21,19,13,8,3],why: "A 2★ Ziggs is the strongest 2-1 board here, and an item now turns it into an early win streak."},
      {label: "Hold both components",detail: "Keep Recurve Bow and Tear open for a later carry",icon: {t: "item",k: ["Component_RecurveBow","Component_TearOfTheGoddess"]},nash: 41,probs: [7,12,17,20,18,14,8,4],why: "Holding keeps Guinsoo's and Blue Buff open, and σ* still holds often while the carry isn't settled."},
      {label: "Roll at 10 gold for Ziggs",detail: "Hunt the 3★ before stage 3",icon: {t: "champ",k: "Ziggs19"},nash: 7,probs: [4,9,15,19,20,16,11,6],why: "Rolling at 10 gold spends the interest that pays for level 5; the 3★ comes cheaper later."},
    ],
    lobby: [
      {name: "Tempo Tess",hp: 100,lvl: 3,xp: [2,6],gold: 8,streak: 0,board: [["Kayn19",10,2,[]],["Sett19",3,2,[]],["Ezreal19",27,2,[]]],champBench: [["Ezreal19",0,1,[]]],bench: ["Component_ChainVest"]},
      {name: "Gold Cup",hp: 100,lvl: 4,xp: [2,10],gold: 3,streak: 0,board: [["Kobuko19",3,1,[]],["Ziggs19",27,1,[]],["Lulu19",21,1,[]],["Tristana19",26,1,[]]],champBench: [["Ziggs19",0,1,[]]],bench: ["Component_ChainVest","Component_BFSword"]},
      {name: "Pocket Aces",hp: 100,lvl: 4,xp: [2,10],gold: 10,streak: 0,board: [["Lucian19",27,1,[]],["Ezreal19",21,1,[]],["Varus19",26,1,[]],["Neeko19",22,1,[]]],champBench: [["Lucian19",0,1,[]]],bench: ["Component_RecurveBow","Component_NegatronCloak"]},
      {name: "Treble Clef",hp: 100,lvl: 4,xp: [6,10],gold: 8,streak: 0,board: [["Taric19",3,1,[]],["Zoe19",27,1,[]],["Ashe19",21,2,[]],["Renekton19",2,1,[]]],champBench: [["Zoe19",0,1,[]]],bench: ["Component_GiantsBelt"]},
      {name: "Sixth Sense",hp: 100,lvl: 4,xp: [8,10],gold: 3,streak: 0,board: [["Elise19",3,1,[]],["Yunara19",27,2,[]],["Annie19",2,1,[]],["Lux19",21,1,[]]],champBench: [["Yunara19",0,1,[]],["Elise19",1,1,[]]],bench: ["Component_ChainVest"]},
      {name: "kitebot",hp: 100,lvl: 4,xp: [8,10],gold: 8,streak: 0,board: [["Katarina19",10,1,[]],["Nasus19",3,1,[]],["RenataGlasc19",27,1,[]],["Samira19",21,2,[]]],champBench: [["RenataGlasc19",0,1,[]]],bench: ["Component_BFSword"]},
      {name: "Cosmic Pengu",hp: 100,lvl: 4,xp: [2,10],gold: 8,streak: 0,board: [["Yunara19",27,1,[]],["Ziggs19",21,2,[]],["Ashe19",26,2,[]],["Jax19",10,1,[]]],champBench: [["Jax19",0,1,[]],["Yunara19",1,1,[]]],bench: ["Component_GiantsBelt"]},
      {name: "You",you: true},
    ],
  },
  {
    id: "a1-level-rock", arc: 1, stage: "2-1", q: "Buy XP at 9 gold?",
    hud: {hp: 100,gold: 9,lvl: 4,streak: 0,xp: [2,10]},
    board: [["Camille19",2,1,[]],["Olaf19",3,2,[]],["Varus19",23,1,[]],["Gnar19",24,1,[]]],
    champBench: [["Camille19",0,1,[]],["Varus19",1,1,[]]],
    bench: ["Component_BFSword","Component_ChainVest"], augs: [],
    shop: ["Gnar19","Kayn19","Swain19","Elise19","Karthus19"],
    choices: [
      {label: "Hold and reach 10 gold",detail: "Take interest next round, level at 2-5",icon: {t: "g",k: "hold"},nash: 55,probs: [6,11,17,20,19,14,9,4],why: "One more round of income reaches the first interest step, and level 5 still lands on time at 2-5."},
      {label: "Buy XP to level 5 now",detail: "8 gold for a fifth unit at 2-1",icon: {t: "g",k: "level"},nash: 38,probs: [7,12,17,20,18,13,9,4],why: "A fifth unit beside a 2★ Olaf wins early fights, which is worth nearly as much as the interest."},
      {label: "Buy Gnar and Kayn",detail: "Two more 1-costs on the bench",icon: {t: "champ",k: "Gnar19"},nash: 7,probs: [4,9,15,19,20,17,10,6],why: "Bench units that don't pair yet spend the gold that buys tempo or interest."},
    ],
    lobby: [
      {name: "Little Legend",hp: 100,lvl: 3,xp: [0,6],gold: 9,streak: 0,board: [["Lucian19",27,1,[]],["Ezreal19",21,1,[]],["Tristana19",26,1,[]]],champBench: [["Tristana19",0,1,[]],["Lucian19",1,1,[]]],bench: ["Component_ChainVest"]},
      {name: "hexbound",hp: 100,lvl: 4,xp: [0,10],gold: 5,streak: 0,board: [["Kayn19",10,1,[]],["Sett19",3,2,[]],["Ezreal19",27,1,[]],["Lucian19",21,1,[]]],champBench: [["Sett19",0,1,[]],["Ezreal19",1,1,[]]],bench: ["Component_ChainVest"]},
      {name: "Encore Please",hp: 100,lvl: 4,xp: [2,10],gold: 9,streak: 0,board: [["Lillia19",3,1,[]],["Neeko19",27,2,[]],["Gragas19",2,1,[]],["Lux19",21,1,[]]],champBench: [["Lux19",0,1,[]]],bench: ["Component_RecurveBow"]},
      {name: "Fast Eight",hp: 100,lvl: 4,xp: [0,10],gold: 8,streak: 0,board: [["Taric19",3,1,[]],["Zoe19",27,2,[]],["Ashe19",21,2,[]],["Renekton19",2,2,[]]],champBench: [["Taric19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod"]},
      {name: "Oxtail Soup",hp: 100,lvl: 3,xp: [4,6],gold: 3,streak: 0,board: [["Elise19",3,2,[]],["Sett19",2,1,[]],["Illaoi19",4,1,[]]],champBench: [["Illaoi19",0,1,[]],["Sett19",1,1,[]]],bench: ["Component_NeedlesslyLargeRod"]},
      {name: "Pengu Pilot",hp: 100,lvl: 3,xp: [4,6],gold: 10,streak: 0,board: [["Lulu19",27,1,[]],["RenataGlasc19",21,1,[]],["Lillia19",3,1,[]]],champBench: [["Lulu19",0,1,[]]],bench: ["Component_TearOfTheGoddess"]},
      {name: "Starlit Owl",hp: 100,lvl: 4,xp: [2,10],gold: 5,streak: 0,board: [["Camille19",10,1,[]],["Olaf19",3,1,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]]],champBench: [["Camille19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod","Component_SparringGloves"]},
      {name: "You",you: true},
    ],
  },
  {
    id: "a1-pair-beachpop", arc: 1, stage: "2-1", q: "Buy the Renekton or hold?",
    hud: {hp: 100,gold: 7,lvl: 4,streak: 0,xp: [2,10]},
    board: [["Renekton19",2,1,[]],["Taric19",3,1,[]],["Zoe19",22,1,[]],["Ashe19",24,1,[]]],
    champBench: [["Zoe19",0,1,[]],["Taric19",1,1,[]]],
    bench: ["Component_SparringGloves","Component_NegatronCloak"], augs: [],
    shop: ["Renekton19","Lillia19","Syndra19","Sett19","Varus19"],
    choices: [
      {label: "Buy Renekton",detail: "A second copy; the 2★ is one more away",icon: {t: "champ",k: "Renekton19"},nash: 47,probs: [6,11,17,20,19,14,9,4],why: "A Renekton pair is the cheapest upgrade in the shop, and it fronts the Beach Pop board."},
      {label: "Hold 7 gold",detail: "Head toward 10 for interest",icon: {t: "g",k: "hold"},nash: 45,probs: [5,11,17,21,19,14,9,4],why: "Interest at 10 compounds through stage 2; σ* takes it almost as often as the copy."},
      {label: "Roll once for Zoe",detail: "2 gold for a shot at the Zoe pair",icon: {t: "champ",k: "Zoe19"},nash: 8,probs: [4,9,15,19,20,17,10,6],why: "One roll rarely finds a single named 1-cost, and it costs the interest step."},
    ],
    lobby: [
      {name: "Tempo Tess",hp: 100,lvl: 4,xp: [8,10],gold: 4,streak: 0,board: [["Kennen19",3,2,[]],["Qiyana19",10,1,[]],["Jax19",9,1,[]],["Nasus19",2,1,[]]],champBench: [["Jax19",0,1,[]]],bench: ["Component_NegatronCloak","Component_RecurveBow"]},
      {name: "Sir Rolls",hp: 100,lvl: 4,xp: [4,10],gold: 5,streak: 0,board: [["Elise19",3,1,[]],["Sett19",2,1,[]],["Illaoi19",4,1,[]],["Annie19",1,1,[]]],champBench: [["Elise19",0,1,[]],["Sett19",1,1,[]]],bench: ["Component_RecurveBow"]},
      {name: "Oxtail Soup",hp: 100,lvl: 4,xp: [6,10],gold: 2,streak: 0,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,1,[]],["Lillia19",3,1,[]],["Nasus19",2,1,[]]],champBench: [["Lillia19",0,1,[]],["RenataGlasc19",1,1,[]]],bench: ["Component_SparringGloves"]},
      {name: "Bassline",hp: 100,lvl: 4,xp: [2,10],gold: 2,streak: 0,board: [["Kobuko19",3,2,[]],["Ziggs19",27,2,[]],["Lulu19",21,1,[]],["Tristana19",26,1,[]]],champBench: [["Kobuko19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod"]},
      {name: "kitebot",hp: 100,lvl: 3,xp: [4,6],gold: 4,streak: 0,board: [["Camille19",10,1,[]],["Olaf19",3,2,[]],["Varus19",27,2,[]]],champBench: [["Camille19",0,1,[]],["Olaf19",1,1,[]]],bench: ["Component_ChainVest"]},
      {name: "Late Lv9",hp: 100,lvl: 4,xp: [2,10],gold: 7,streak: 0,board: [["Kayn19",10,1,[]],["Sett19",3,1,[]],["Ezreal19",27,1,[]],["Lucian19",21,1,[]]],champBench: [["Sett19",0,1,[]],["Kayn19",1,1,[]]],bench: ["Component_NegatronCloak"]},
      {name: "Starlit Owl",hp: 100,lvl: 4,xp: [4,10],gold: 8,streak: 0,board: [["Elise19",3,1,[]],["Yunara19",27,1,[]],["Annie19",2,1,[]],["Lux19",21,1,[]]],champBench: [["Elise19",0,1,[]]],bench: ["Component_SparringGloves","Component_ChainVest"]},
      {name: "You",you: true},
    ],
  },
  {
    id: "a1-slam-kda", arc: 1, stage: "2-1", q: "Archangel's now on Neeko?",
    hud: {hp: 100,gold: 8,lvl: 4,streak: 0,xp: [2,10]},
    board: [["Gragas19",2,1,[]],["Lillia19",3,1,[]],["Neeko19",23,1,[]],["Lux19",24,1,[]]],
    champBench: [["Neeko19",0,1,[]],["Lillia19",1,1,[]]],
    bench: ["Component_NeedlesslyLargeRod","Component_TearOfTheGoddess"], augs: [],
    shop: ["Gragas19","Neeko19","Kennen19","Olaf19","Annie19"],
    choices: [
      {label: "Slam Archangel's Staff on Neeko",detail: "Rod and Tear; it stacks Ability Power from 2-1",icon: {t: "item",k: ["ArchangelsStaff"]},nash: 61,probs: [8,13,19,21,18,12,6,3],why: "Archangel's grows every round it's held, so on a K/DA caster the earliest slam is worth the most."},
      {label: "Hold the Rod and the Tear",detail: "Wait to see Ahri or Kai'Sa",icon: {t: "item",k: ["Component_NeedlesslyLargeRod","Component_TearOfTheGoddess"]},nash: 30,probs: [7,12,18,20,18,13,8,4],why: "Holding keeps Blue Buff and Shojin open, but every round unslammed costs Archangel's stacks."},
      {label: "Sell Lillia for gold",detail: "Bank toward 10 interest",icon: {t: "g",k: "hold"},nash: 9,probs: [4,9,15,19,20,17,10,6],why: "Selling a K/DA unit drops the trait early, and a 1-cost refunds only 1 gold."},
    ],
    lobby: [
      {name: "Sixth Sense",hp: 100,lvl: 3,xp: [0,6],gold: 6,streak: 0,board: [["Lillia19",3,1,[]],["Neeko19",27,2,[]],["Gragas19",2,1,[]]],champBench: [["Lillia19",0,1,[]],["Neeko19",1,1,[]]],bench: ["Component_SparringGloves"]},
      {name: "Late Lv9",hp: 100,lvl: 4,xp: [4,10],gold: 6,streak: 0,board: [["Kayn19",10,2,[]],["Sett19",3,1,[]],["Ezreal19",27,1,[]],["Illaoi19",2,1,[]]],champBench: [["Illaoi19",0,1,[]],["Sett19",1,1,[]]],bench: ["Component_NeedlesslyLargeRod","Component_GiantsBelt"]},
      {name: "hexbound",hp: 100,lvl: 4,xp: [4,10],gold: 2,streak: 0,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Lillia19",3,1,[]],["Nasus19",2,2,[]]],champBench: [["Lillia19",0,1,[]]],bench: ["Component_RecurveBow","Component_NegatronCloak"]},
      {name: "Treble Clef",hp: 100,lvl: 4,xp: [4,10],gold: 10,streak: 0,board: [["Yunara19",27,1,[]],["Ziggs19",21,1,[]],["Ashe19",26,1,[]],["Jax19",10,2,[]]],champBench: [["Jax19",0,1,[]],["Ashe19",1,1,[]]],bench: ["Component_TearOfTheGoddess","Component_SparringGloves"]},
      {name: "TwoStarTheo",hp: 100,lvl: 4,xp: [2,10],gold: 8,streak: 0,board: [["Lucian19",27,1,[]],["Illaoi19",3,1,[]],["Ezreal19",21,1,[]],["Sett19",2,1,[]]],champBench: [["Illaoi19",0,1,[]]],bench: ["Component_GiantsBelt"]},
      {name: "Lunar Toast",hp: 100,lvl: 4,xp: [6,10],gold: 5,streak: 0,board: [["Gnar19",27,2,[]],["Olaf19",3,2,[]],["Karthus19",21,1,[]],["Annie19",2,1,[]]],champBench: [["Olaf19",0,1,[]]],bench: ["Component_GiantsBelt"]},
      {name: "Hex Appeal",hp: 100,lvl: 4,xp: [8,10],gold: 7,streak: 0,board: [["Kennen19",3,2,[]],["Qiyana19",10,1,[]],["Jax19",9,1,[]],["Nasus19",2,1,[]]],champBench: [["Kennen19",0,1,[]],["Jax19",1,1,[]]],bench: ["Component_NeedlesslyLargeRod"]},
      {name: "You",you: true},
    ],
  },
  {
    id: "a2-winstreak", arc: 2, stage: "2-5", q: "Slam on a 4-win streak?",
    hud: {hp: 92,gold: 24,lvl: 5,streak: 4,xp: [6,20]},
    board: [["Renekton19",2,2,[]],["Taric19",3,1,[]],["Lulu19",4,1,[]],["Ashe19",23,2,[]],["Zoe19",24,2,[]]],
    champBench: [["Taric19",0,1,[]],["Syndra19",1,1,[]],["Renekton19",2,1,[]]],
    bench: ["Component_BFSword","Component_RecurveBow","Component_ChainVest","Component_GiantsBelt"], augs: ["CalledShot"],
    shop: ["Zoe19","Galio19","Ashe19","Kayn19",null],
    choices: [
      {label: "Slam Giant Slayer and Sunfire",detail: "Giant Slayer on Ashe, Sunfire Cape on Renekton",icon: {t: "item",k: ["GiantSlayer","SunfireCape"]},nash: 88,probs: [10,17,22,21,16,9,4,1],why: "On a 4-win streak every round won is gold; two items now carry the streak into 3-2."},
      {label: "Slam Giant Slayer only",detail: "Hold Chain Vest and Giant's Belt for a better tank item",icon: {t: "item",k: ["GiantSlayer"]},nash: 9,probs: [9,16,20,21,17,10,5,2],why: "Close, but an unbuilt Sunfire costs your frontline a round of tempo."},
      {label: "Hold all four components",detail: "Wait for a carry and best-in-slot items",icon: {t: "g",k: "hold"},nash: 3,probs: [6,11,16,20,19,14,9,5],why: "Holding components on a win streak hands the streak back to the lobby."},
    ],
    lobby: [
      {name: "Encore Please",hp: 94,lvl: 5,xp: [0,20],gold: 16,streak: 2,board: [["Elise19",3,2,[]],["Sett19",2,1,[]],["Illaoi19",4,1,[]],["Galio19",1,1,["SpiritVisage"]],["Swain19",5,1,[]]],champBench: [["Galio19",0,1,[]]],bench: ["Component_TearOfTheGoddess"],augs: ["SilverSpoon"]},
      {name: "You",you: true},
      {name: "gg no re",hp: 91,lvl: 5,xp: [6,20],gold: 23,streak: 3,board: [["Camille19",10,1,["Bloodthirster","Quicksilver"]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,1,[]],["Swain19",2,2,[]]],champBench: [["Olaf19",0,1,[]],["Camille19",1,1,[]]],bench: ["Component_NegatronCloak","Component_BFSword"],augs: ["GildedSteel"]},
      {name: "Cosmic Pengu",hp: 91,lvl: 5,xp: [10,20],gold: 22,streak: 2,board: [["Lulu19",27,1,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,1,["RabadonsDeathcap","BlueBuff"]],["Viego19",10,1,[]],["Lillia19",3,2,[]]],champBench: [["Syndra19",0,1,[]]],bench: ["Component_SparringGloves","Component_RecurveBow"],augs: ["Choreographer19_DanceParty"]},
      {name: "Treble Clef",hp: 90,lvl: 5,xp: [6,20],gold: 21,streak: 2,board: [["Yunara19",27,2,[]],["Ziggs19",21,1,[]],["Ashe19",26,1,[]],["Jax19",10,2,[]],["Bard19",22,1,["LastWhisper"]]],champBench: [["Ziggs19",0,1,[]],["Bard19",1,1,[]]],bench: ["Component_BFSword","Component_SparringGloves"],augs: ["Cloning"]},
      {name: "Neon Fern",hp: 85,lvl: 5,xp: [6,20],gold: 31,streak: 2,board: [["Kobuko19",3,1,[]],["Ziggs19",27,1,[]],["Lulu19",21,1,["BlueBuff","JeweledGauntlet"]],["Tristana19",26,1,[]],["Jax19",10,1,[]]],champBench: [["Jax19",0,1,[]],["Kobuko19",1,1,[]],["Tristana19",2,1,[]]],bench: ["Component_SparringGloves","Component_RecurveBow"],augs: ["UpwardMobility"]},
      {name: "Tempo Tess",hp: 74,lvl: 5,xp: [6,20],gold: 24,streak: -3,board: [["Elise19",3,1,[]],["Yunara19",27,2,[]],["Annie19",2,1,[]],["Lux19",21,1,[]],["Briar19",10,2,["Quicksilver"]]],champBench: [["Lux19",0,1,[]],["Briar19",1,1,[]],["Annie19",2,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["TeamBuilding"]},
      {name: "hexbound",hp: 72,lvl: 4,xp: [8,10],gold: 26,streak: -4,board: [["Kennen19",3,1,[]],["Qiyana19",10,1,[]],["Jax19",9,2,["Quicksilver","InfinityEdge"]],["Nasus19",2,1,[]]],champBench: [["Nasus19",0,1,[]],["Qiyana19",1,1,[]]],bench: ["Component_ChainVest"],augs: ["19_TrueDamageCrown"]},
    ],
  },
  {
    id: "a2-lossstreak", arc: 2, stage: "2-5", q: "Loss streak. Slam or hold?",
    hud: {hp: 74,gold: 38,lvl: 5,streak: -4,xp: [8,20]},
    board: [["Camille19",2,1,[]],["Olaf19",3,1,[]],["Annie19",4,1,[]],["Varus19",23,1,[]],["Gnar19",24,1,[]]],
    champBench: [["Olaf19",0,1,[]],["Gnar19",1,1,[]],["Swain19",2,1,[]],["Karthus19",3,1,[]]],
    bench: ["Component_TearOfTheGoddess","Component_NeedlesslyLargeRod","Component_NegatronCloak","Component_ChainVest"], augs: ["MoneyHungry_NotBroken"],
    shop: ["Camille19","Varus19","Viego19","Nasus19","Elise19"],
    choices: [
      {label: "Hold and keep the loss streak",detail: "Bank streak gold and take first pick at the carousel",icon: {t: "g",k: "hold"},nash: 54,probs: [6,10,15,19,19,15,10,6],why: "Loss-streak gold peaks at 3-1, and holding keeps Archangel's and Shojin both open."},
      {label: "Slam Crownguard on Olaf",detail: "Rod and Chain Vest; Tear and Cloak stay open",icon: {t: "item",k: ["Crownguard"]},nash: 41,probs: [5,10,15,19,19,16,10,6],why: "One defensive slam saves HP without breaking the streak, so σ* plays it almost as often."},
      {label: "Slam everything, level to 6",detail: "Two items and a level to try to win now",icon: {t: "g",k: "level"},nash: 5,probs: [3,7,12,17,20,18,14,9],why: "A full slam spends the streak to win one fight you'll probably still lose."},
    ],
    lobby: [
      {name: "Augment Andy",hp: 94,lvl: 5,xp: [4,20],gold: 29,streak: 2,board: [["Elise19",3,1,[]],["Yunara19",27,2,[]],["Annie19",2,1,[]],["Lux19",21,1,[]],["Briar19",10,1,["InfinityEdge","Deathblade"]]],champBench: [["Annie19",0,1,[]],["Yunara19",1,1,[]]],bench: ["Component_GiantsBelt","Component_TearOfTheGoddess"],augs: ["SpeedyDoubleKill"]},
      {name: "kitebot",hp: 89,lvl: 5,xp: [6,20],gold: 11,streak: 4,board: [["Lillia19",3,2,[]],["Neeko19",27,2,[]],["Gragas19",2,1,[]],["Evelynn19",10,1,[]],["Kaisa19",21,2,["GuinsoosRageblade"]]],champBench: [["Neeko19",0,1,[]],["Gragas19",1,1,[]]],bench: ["Component_BFSword","Component_SparringGloves","Component_TearOfTheGoddess"],augs: ["FrontlineFoundation"]},
      {name: "Treble Clef",hp: 83,lvl: 5,xp: [14,20],gold: 19,streak: 0,board: [["Taric19",3,1,[]],["Zoe19",27,2,[]],["Ashe19",21,1,[]],["Renekton19",2,2,[]],["Syndra19",26,1,["RabadonsDeathcap","JeweledGauntlet"]]],champBench: [["Zoe19",0,1,[]]],bench: ["Component_NegatronCloak"],augs: ["19_OceanSongCrown"]},
      {name: "Sixth Sense",hp: 80,lvl: 4,xp: [2,10],gold: 30,streak: 0,board: [["Katarina19",10,2,[]],["Nasus19",3,1,[]],["RenataGlasc19",27,1,[]],["Samira19",21,2,["SpearOfShojin","RabadonsDeathcap"]]],champBench: [["Samira19",0,1,[]],["Nasus19",1,1,[]]],bench: ["Component_TearOfTheGoddess"],augs: ["MarksmanApprentice"]},
      {name: "hexbound",hp: 79,lvl: 5,xp: [10,20],gold: 19,streak: 0,board: [["Lucian19",27,2,[]],["Senna19",21,1,["ArchangelsStaff","RabadonsDeathcap"]],["Galio19",3,1,[]],["Bard19",26,1,[]],["Ekko19",2,1,[]]],champBench: [["Senna19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["LivingForge"]},
      {name: "Oxtail Soup",hp: 76,lvl: 4,xp: [8,10],gold: 21,streak: -4,board: [["Kayn19",10,1,[]],["Sett19",3,2,[]],["Ezreal19",27,2,["RabadonsDeathcap"]],["Renekton19",2,1,[]]],champBench: [["Kayn19",0,1,[]],["Ezreal19",1,1,[]]],bench: ["Component_RecurveBow","Component_BFSword","Component_RecurveBow"],augs: ["Recombobulator"]},
      {name: "You",you: true},
      {name: "Mid Gold",hp: 70,lvl: 5,xp: [10,20],gold: 16,streak: -4,board: [["Lucian19",27,1,[]],["Bard19",21,2,["InfinityEdge"]],["Galio19",3,1,[]],["Braum19",2,1,[]],["Illaoi19",4,1,[]]],champBench: [["Illaoi19",0,1,[]],["Lucian19",1,1,[]]],bench: ["Component_TearOfTheGoddess","Component_NeedlesslyLargeRod"],augs: ["CryMeARiver"]},
    ],
  },
  {
    id: "a2-gloves", arc: 2, stage: "2-5", q: "Two gloves. Now or later?",
    hud: {hp: 86,gold: 28,lvl: 5,streak: 1,xp: [4,20]},
    board: [["Nasus19",2,1,[]],["Kennen19",3,2,[]],["Jax19",4,1,[]],["Qiyana19",23,1,[]],["Samira19",24,1,[]]],
    champBench: [["Qiyana19",0,1,[]],["Jax19",1,1,[]],["Senna19",2,1,[]]],
    bench: ["Component_SparringGloves","Component_SparringGloves","Component_GiantsBelt"], augs: ["IronAssets"],
    shop: ["Kennen19","Ekko19","Samira19","Lillia19","Katarina19"],
    choices: [
      {label: "Slam Thief's Gloves",detail: "Two random items every round, on Samira for now",icon: {t: "item",k: ["ThiefsGloves"]},nash: 72,probs: [8,14,19,20,18,12,6,3],why: "Thief's Gloves gives two full items every round to a board that has no clear carry yet."},
      {label: "Slam Striker's Flail on Jax",detail: "Giant's Belt plus one glove; the other stays open",icon: {t: "item",k: ["StrikersFlail"]},nash: 21,probs: [8,13,18,20,18,13,7,3],why: "Flail on Jax is a real item, but it locks a glove you'd rather keep flexible."},
      {label: "Hold for Infinity Edge or Gauntlet",detail: "Wait for a sword or a rod to pair with each glove",icon: {t: "g",k: "hold"},nash: 7,probs: [6,11,16,19,19,15,9,5],why: "Holding two gloves waits on a carry that isn't on this board."},
    ],
    lobby: [
      {name: "Gold Cup",hp: 95,lvl: 5,xp: [6,20],gold: 20,streak: 4,board: [["Kobuko19",3,2,[]],["Ziggs19",27,1,[]],["Lulu19",21,2,["BlueBuff"]],["Tristana19",26,1,[]],["Jax19",10,2,[]]],champBench: [["Jax19",0,1,[]]],bench: ["Component_ChainVest"],augs: ["19_SwiftstrikerCrown"]},
      {name: "Bassline",hp: 88,lvl: 5,xp: [6,20],gold: 7,streak: 2,board: [["Kayn19",10,2,[]],["Sett19",3,1,[]],["Ezreal19",27,1,[]],["KSante19",2,2,[]],["Briar19",9,1,["Quicksilver"]]],champBench: [["Briar19",0,1,[]]],bench: ["Component_GiantsBelt","Component_ChainVest","Component_GiantsBelt"],augs: ["SwordSmith1"]},
      {name: "Neon Fern",hp: 88,lvl: 4,xp: [8,10],gold: 24,streak: 1,board: [["Lucian19",27,1,[]],["Ezreal19",21,2,["VoidStaff"]],["Neeko19",26,1,[]],["Varus19",22,1,[]]],champBench: [["Lucian19",0,1,[]]],bench: ["Component_ChainVest","Component_RecurveBow"],augs: ["19_HitmakerCrown"]},
      {name: "You",you: true},
      {name: "Cosmic Pengu",hp: 82,lvl: 4,xp: [2,10],gold: 27,streak: -1,board: [["Kennen19",3,2,[]],["Qiyana19",10,1,["SteraksGage"]],["Jax19",9,1,[]],["Nasus19",2,1,[]]],champBench: [["Qiyana19",0,1,[]]],bench: ["Component_SparringGloves"],augs: ["19_TrueDamageCrown"]},
      {name: "Treble Clef",hp: 78,lvl: 4,xp: [6,10],gold: 25,streak: 1,board: [["Lucian19",27,1,["Morellonomicon"]],["Illaoi19",3,1,[]],["Elise19",2,2,[]],["Varus19",21,2,[]]],champBench: [["Lucian19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["Jazz19_DigOnThis"]},
      {name: "Fast Eight",hp: 74,lvl: 5,xp: [2,20],gold: 22,streak: -3,board: [["Gnar19",27,2,[]],["Olaf19",3,2,[]],["Karthus19",21,1,[]],["Viego19",10,1,["InfinityEdge"]],["Swain19",2,1,[]]],champBench: [["Karthus19",0,1,[]],["Olaf19",1,1,[]]],bench: ["Component_TearOfTheGoddess","Component_ChainVest"],augs: ["19_PentakillCrown"]},
      {name: "Augment Andy",hp: 73,lvl: 5,xp: [2,20],gold: 24,streak: -2,board: [["Lulu19",27,1,[]],["RenataGlasc19",21,1,[]],["Syndra19",26,1,["SpearOfShojin","HextechGunblade"]],["Viego19",10,1,[]],["Lillia19",3,2,[]]],champBench: [["RenataGlasc19",0,1,[]],["Viego19",1,1,[]],["Lillia19",2,1,[]]],bench: ["Component_RecurveBow","Component_BFSword"],augs: ["Warpath"]},
    ],
  },
  {
    id: "a2-tears", arc: 2, stage: "2-5", q: "Which item first?",
    hud: {hp: 80,gold: 32,lvl: 5,streak: -2,xp: [10,20]},
    board: [["Annie19",2,1,[]],["Elise19",3,1,[]],["Lux19",23,1,[]],["Yunara19",24,1,[]],["Zoe19",25,1,[]]],
    champBench: [["Lux19",0,1,[]],["Elise19",1,1,[]],["Briar19",2,1,[]]],
    bench: ["Component_TearOfTheGoddess","Component_TearOfTheGoddess","Component_NeedlesslyLargeRod","Component_BFSword"], augs: ["FlowingTears"],
    shop: ["Yunara19","Annie19","Zoe19","Swain19","Kayn19"],
    choices: [
      {label: "Slam Archangel's Staff on Lux",detail: "Rod and Tear; it starts stacking Ability Power now",icon: {t: "item",k: ["ArchangelsStaff"]},nash: 47,probs: [6,11,17,20,19,14,9,4],why: "Archangel's stacks from 2-1, and every round you hold it is free AP for an Ionic Spark caster."},
      {label: "Slam Spear of Shojin",detail: "B.F. Sword and Tear; fits any caster you find later",icon: {t: "item",k: ["SpearOfShojin"]},nash: 38,probs: [6,11,17,20,19,14,9,4],why: "Shojin fits almost any caster you find later; it's nearly as strong and more flexible."},
      {label: "Slam Blue Buff",detail: "Both Tears into one item",icon: {t: "item",k: ["BlueBuff"]},nash: 11,probs: [5,10,15,19,19,16,10,6],why: "Blue Buff locks both Tears into one carry before you know who that carry is."},
      {label: "Hold all four",detail: "Keep every recipe open",icon: {t: "g",k: "hold"},nash: 4,probs: [4,9,14,18,19,17,12,7],why: "Holding four components at 2-5 costs HP you'll want back at stage 4."},
    ],
    lobby: [
      {name: "Spatula Sam",hp: 99,lvl: 5,xp: [18,20],gold: 18,streak: 2,board: [["Lillia19",3,1,[]],["Neeko19",27,1,[]],["Gragas19",2,2,[]],["Evelynn19",10,1,["Deathblade","InfinityEdge"]],["Kaisa19",21,1,[]]],champBench: [["Evelynn19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["ItemGrabBag"]},
      {name: "Pocket Aces",hp: 93,lvl: 5,xp: [2,20],gold: 26,streak: 4,board: [["Camille19",10,2,["Deathblade"]],["Olaf19",3,1,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,1,[]]],champBench: [["Swain19",0,1,[]],["Gnar19",1,1,[]],["Camille19",2,1,[]]],bench: ["Component_NegatronCloak","Component_TearOfTheGoddess"],augs: ["19_DemonVisionCrown"]},
      {name: "hexbound",hp: 91,lvl: 5,xp: [18,20],gold: 7,streak: 0,board: [["Elise19",3,1,[]],["Sett19",2,1,[]],["Illaoi19",4,1,[]],["Galio19",1,1,["GargoyleStoneplate","WarmogsArmor"]],["Swain19",5,1,[]]],champBench: [["Sett19",0,1,[]]],bench: ["Component_RecurveBow"],augs: ["CalledShot"]},
      {name: "Late Lv9",hp: 86,lvl: 4,xp: [6,10],gold: 10,streak: -2,board: [["Lucian19",27,1,[]],["Ezreal19",21,2,["BlueBuff"]],["Varus19",26,2,[]],["Tristana19",22,1,[]]],champBench: [["Ezreal19",0,1,[]],["Lucian19",1,1,[]]],bench: ["Component_BFSword","Component_BFSword","Component_NegatronCloak"],augs: ["StaffSmith1"]},
      {name: "Oxtail Soup",hp: 83,lvl: 5,xp: [8,20],gold: 9,streak: -2,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,1,[]],["Lux19",21,2,[]],["Briar19",10,1,["InfinityEdge"]]],champBench: [["Elise19",0,1,[]],["Lux19",1,1,[]],["Briar19",2,1,[]]],bench: ["Component_RecurveBow","Component_NeedlesslyLargeRod","Component_NegatronCloak"],augs: ["SalvageBin"]},
      {name: "You",you: true},
      {name: "Sundial",hp: 74,lvl: 5,xp: [6,20],gold: 7,streak: -4,board: [["Kennen19",3,1,[]],["Qiyana19",10,2,[]],["Ekko19",2,1,[]],["Senna19",27,1,["HextechGunblade","VoidStaff"]],["Jax19",9,2,[]]],champBench: [["Kennen19",0,1,[]],["Qiyana19",1,1,[]],["Jax19",2,1,[]]],bench: ["Component_SparringGloves","Component_ChainVest","Component_NegatronCloak"],augs: ["StarOfTheShow"]},
      {name: "kitebot",hp: 70,lvl: 5,xp: [10,20],gold: 7,streak: -2,board: [["Gnar19",27,1,[]],["Olaf19",3,1,[]],["Karthus19",21,1,[]],["Viego19",10,1,["SteraksGage","HandOfJustice"]],["Swain19",2,1,[]]],champBench: [["Olaf19",0,1,[]],["Viego19",1,1,[]],["Karthus19",2,1,[]]],bench: ["Component_SparringGloves","Component_SparringGloves"],augs: ["19_PentakillCrown"]},
    ],
  },
  {
    id: "a3-jazz", arc: 3, stage: "3-2", q: "Level, roll or hold?",
    hud: {hp: 78,gold: 52,lvl: 6,streak: 2,xp: [16,36]},
    board: [["Braum19",2,1,[]],["Galio19",3,1,["SunfireCape"]],["Taric19",4,2,[]],["Bard19",22,1,[]],["Lucian19",23,2,[]],["Ashe19",24,2,["GiantSlayer","GuinsoosRageblade"]]],
    champBench: [["Bard19",0,1,[]],["Galio19",1,1,[]],["Draven19",2,1,[]]],
    bench: ["Component_TearOfTheGoddess"], augs: ["Kingslayer","Jazz19_DigOnThis"],
    shop: ["Braum19","Lucian19","Senna19","Illaoi19","Taric19"],
    choices: [
      {label: "Level to 7, stay near 30 gold",detail: "A seventh unit and better 4-cost odds",icon: {t: "g",k: "level"},nash: 63,probs: [8,15,20,22,17,11,5,2],why: "Level 7 adds a unit and better 4-cost odds, and staying near 30 gold keeps interest coming."},
      {label: "Hold 50 for one more round",detail: "Max interest, level at 3-5",icon: {t: "g",k: "hold"},nash: 31,probs: [8,14,20,21,18,11,6,2],why: "At 78 HP you can afford a round of interest, so σ* still holds 50 almost a third of the time."},
      {label: "Roll at 6 for 2★ three-costs",detail: "Chase Galio and Bard two-stars",icon: {t: "g",k: "roll"},nash: 6,probs: [6,11,17,21,19,14,8,4],why: "Rolling at 6 chases 3-cost two-stars that this board doesn't need yet."},
    ],
    lobby: [
      {name: "Pocket Aces",hp: 89,lvl: 6,xp: [16,36],gold: 34,streak: 6,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,1,[]],["Galio19",1,2,["SteadfastHeart","Crownguard"]],["Swain19",5,1,[]],["Annie19",0,2,[]]],champBench: [["Galio19",0,1,[]],["Illaoi19",1,1,[]],["Annie19",2,1,[]]],bench: ["Component_BFSword","Component_RecurveBow"],augs: ["BeltSmith1","BodyguardTraining"]},
      {name: "Hex Appeal",hp: 81,lvl: 5,xp: [10,20],gold: 9,streak: 6,board: [["Camille19",10,2,["HandOfJustice","SteraksGage"]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,1,[]]],champBench: [["Swain19",0,1,[]],["Olaf19",1,1,[]]],augs: ["SpeedyDoubleKill","19_DemonVisionCrown"]},
      {name: "You",you: true},
      {name: "Quiet Carry",hp: 77,lvl: 6,xp: [14,36],gold: 35,streak: 2,board: [["Lucian19",27,2,[]],["Bard19",21,2,["HandOfJustice","InfinityEdge"]],["Galio19",3,1,[]],["Braum19",2,1,[]],["Illaoi19",4,2,[]],["Draven19",26,1,[]]],champBench: [["Draven19",0,1,[]],["Bard19",1,1,[]],["Lucian19",2,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["Steamroll","IronAssets"]},
      {name: "Sixth Sense",hp: 74,lvl: 6,xp: [18,36],gold: 17,streak: -2,board: [["Kayn19",10,2,[]],["Sett19",3,1,[]],["Ezreal19",27,2,[]],["KSante19",2,1,["DragonsClaw"]],["Briar19",9,2,["TitansResolve","EdgeOfNight","Quicksilver"]],["Katarina19",11,1,[]]],champBench: [["Briar19",0,1,[]],["Ezreal19",1,1,[]],["KSante19",2,1,[]],["Katarina19",3,1,[]]],augs: ["BodyguardTraining","TimeSkip"]},
      {name: "Mid Gold",hp: 68,lvl: 6,xp: [18,36],gold: 35,streak: -2,board: [["Yunara19",27,2,[]],["Ziggs19",21,2,[]],["Ashe19",26,1,[]],["Jax19",10,2,[]],["Bard19",22,2,["LastWhisper","GiantSlayer"]],["Annie19",3,2,[]]],champBench: [["Jax19",0,1,[]],["Yunara19",1,1,[]]],bench: ["Component_SparringGloves"],augs: ["ThatsThatEspresso","BeltSmith1"]},
      {name: "Fast Eight",hp: 66,lvl: 5,xp: [2,20],gold: 20,streak: -5,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,2,["DragonsClaw"]],["Lux19",21,2,[]],["Briar19",10,1,["InfinityEdge","HandOfJustice","Quicksilver"]]],champBench: [["Annie19",0,1,[]],["Yunara19",1,1,[]]],bench: ["Component_BFSword","Component_TearOfTheGoddess"],augs: ["19_IonicSparkCrown","ElectrochargeII"]},
      {name: "Lunar Toast",hp: 57,lvl: 5,xp: [16,20],gold: 51,streak: -5,board: [["Kennen19",3,1,[]],["Qiyana19",10,2,[]],["Ekko19",2,1,[]],["Senna19",27,2,["VoidStaff","NashorsTooth","ArchangelsStaff"]],["Jax19",9,2,[]]],champBench: [["Kennen19",0,1,[]],["Qiyana19",1,1,[]],["Jax19",2,1,[]],["Senna19",3,1,[]]],bench: ["Component_NeedlesslyLargeRod","Component_NeedlesslyLargeRod"],augs: ["QuickStreaks","BigGrabBag"]},
    ],
  },
  {
    id: "a3-bleeding", arc: 3, stage: "3-2", q: "41 HP. What now?",
    hud: {hp: 41,gold: 46,lvl: 6,streak: -3,xp: [10,36]},
    board: [["Illaoi19",2,1,[]],["Sett19",3,2,["BrambleVest"]],["Kayn19",4,1,[]],["Ezreal19",22,1,["SpearOfShojin"]],["Varus19",23,1,[]],["Yunara19",24,1,[]]],
    champBench: [["Ezreal19",0,1,[]],["Kayn19",1,1,[]],["Varus19",2,1,[]],["KSante19",3,1,[]]],
    bench: ["Component_GiantsBelt","Component_RecurveBow"], augs: ["MoneyHungry_NotBroken","Augment19_Heartsteel_SmallSquad"],
    shop: ["Sett19","Yunara19","Illaoi19","KSante19","Draven19"],
    choices: [
      {label: "Roll to 20 for upgrades",detail: "Find Ezreal, Kayn and Varus two-stars now",icon: {t: "g",k: "roll"},nash: 84,probs: [4,7,12,17,19,18,14,9],why: "At 41 HP two more losses put you in danger; stabilize while there's still HP to econ later."},
      {label: "Level to 7, roll at 4-1",detail: "Save the rolldown for better odds",icon: {t: "g",k: "level"},nash: 12,probs: [3,6,10,16,19,19,16,11],why: "Level 7 odds are better, but you lose too much HP waiting for them."},
      {label: "Build to 50, take the losses",detail: "Reach max interest next round, keep the loss streak",icon: {t: "g",k: "hold"},nash: 4,probs: [1,3,7,13,18,21,21,16],why: "The loss streak doesn't pay enough to justify going below 30 HP by 4-1."},
    ],
    lobby: [
      {name: "Cosmic Pengu",hp: 96,lvl: 5,xp: [2,20],gold: 28,streak: 3,board: [["Gnar19",27,2,[]],["Olaf19",3,2,[]],["Karthus19",21,2,[]],["Viego19",10,1,["Deathblade","TitansResolve"]],["Swain19",2,1,[]]],champBench: [["Viego19",0,1,[]],["Karthus19",1,1,[]],["Swain19",2,1,[]]],augs: ["19_PentakillCirclet","Pentakill19_GatheringStorm"]},
      {name: "Bassline",hp: 90,lvl: 6,xp: [16,36],gold: 19,streak: 2,board: [["Taric19",3,1,[]],["Zoe19",27,2,[]],["Ashe19",21,2,[]],["Renekton19",2,2,[]],["Syndra19",26,1,["NashorsTooth","HextechGunblade","Morellonomicon"]],["Galio19",4,1,["DragonsClaw"]]],champBench: [["Ashe19",0,1,[]],["Renekton19",1,1,[]]],bench: ["Component_TearOfTheGoddess"],augs: ["PandorasBox","Oceansong19_EconAugment"]},
      {name: "kitebot",hp: 87,lvl: 6,xp: [26,36],gold: 46,streak: 0,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,1,["ArchangelsStaff","VoidStaff","HextechGunblade"]],["Viego19",10,1,[]],["Lillia19",3,2,[]],["Nasus19",2,1,[]]],champBench: [["Nasus19",0,1,[]],["Lillia19",1,1,[]],["Viego19",2,1,[]]],bench: ["Component_TearOfTheGoddess"],augs: ["EpicRolldown","19_ChoreographerCrown"]},
      {name: "Starlit Owl",hp: 83,lvl: 6,xp: [8,36],gold: 28,streak: 2,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,1,[]],["Lux19",21,2,[]],["Briar19",10,1,["SteraksGage","Deathblade"]],["Tibbers19",4,1,[]]],champBench: [["Yunara19",0,1,[]],["Lux19",1,1,[]],["Briar19",2,1,[]],["Tibbers19",3,1,[]]],augs: ["HedgeFund","StandUnited"]},
      {name: "Treble Clef",hp: 72,lvl: 6,xp: [26,36],gold: 29,streak: 2,board: [["Lillia19",3,2,[]],["Neeko19",27,2,[]],["Gragas19",2,2,[]],["Evelynn19",10,1,["InfinityEdge","Quicksilver","Deathblade"]],["Kaisa19",21,1,[]],["Lux19",26,1,[]]],champBench: [["Neeko19",0,1,[]],["Evelynn19",1,1,[]]],bench: ["Component_NegatronCloak"],augs: ["KDA19_StarPower","WandOverflow"]},
      {name: "Little Legend",hp: 47,lvl: 6,xp: [18,36],gold: 13,streak: -5,board: [["Kennen19",3,1,[]],["Qiyana19",10,1,[]],["Ekko19",2,2,[]],["Senna19",27,1,["HextechGunblade","NashorsTooth"]],["Jax19",9,2,[]],["KSante19",4,2,[]]],champBench: [["Jax19",0,1,[]],["KSante19",1,1,[]]],augs: ["PortableForge","LateGameScaling"]},
      {name: "Hex Appeal",hp: 43,lvl: 6,xp: [34,36],gold: 13,streak: -3,board: [["Camille19",10,2,["TitansResolve","HandOfJustice","SteraksGage"]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,1,[]],["Swain19",2,2,["Crownguard"]],["Karthus19",26,1,[]]],champBench: [["Varus19",0,1,[]],["Camille19",1,1,[]],["Swain19",2,1,[]],["Karthus19",3,1,[]]],augs: ["SwordOverflow","PandorasItemsI"]},
      {name: "You",you: true},
    ],
  },
  {
    id: "a3-kda", arc: 3, stage: "3-2", q: "Slow roll or all in?",
    hud: {hp: 70,gold: 54,lvl: 6,streak: 1,xp: [8,36]},
    board: [["Gragas19",2,2,[]],["Lillia19",3,2,[]],["Kennen19",4,2,[]],["Evelynn19",16,1,[]],["Neeko19",23,2,["ArchangelsStaff","JeweledGauntlet"]],["Lux19",24,1,[]]],
    champBench: [["Neeko19",0,2,[]],["Neeko19",1,1,[]],["Lux19",2,1,[]],["Kennen19",3,1,[]]],
    bench: ["Component_NegatronCloak"], augs: ["KDA19_StarPower","RollingForDays"],
    shop: ["Neeko19","Gragas19","Lillia19","Kaisa19","Ekko19"],
    choices: [
      {label: "Slow roll above 50 at level 6",detail: "Roll your excess gold every round",icon: {t: "g",k: "roll"},nash: 69,probs: [7,13,19,21,18,12,7,3],why: "Slow rolling keeps full interest while you hunt K/DA three-stars; Star Power refunds each two-star."},
      {label: "Roll to 0 for 3★ Neeko",detail: "Spend it all on the carry now",icon: {t: "g",k: "roll"},nash: 22,probs: [7,12,18,20,18,13,8,4],why: "Rolling to 0 hits Neeko sooner but leaves you with no gold for the K/DA units that follow."},
      {label: "Level to 7",detail: "Raise the board, lower your 1-cost odds",icon: {t: "g",k: "level"},nash: 9,probs: [5,10,16,20,19,15,10,5],why: "Level 7 lowers your 1-cost shop odds exactly when you need copies."},
    ],
    lobby: [
      {name: "Encore Please",hp: 87,lvl: 6,xp: [32,36],gold: 41,streak: 3,board: [["19_Ahri",27,1,["NashorsTooth","VoidStaff","ArchangelsStaff"]],["Lillia19",3,2,[]],["Neeko19",21,2,[]],["Gragas19",2,2,["SunfireCape"]],["Evelynn19",10,1,[]],["Kaisa19",26,1,[]]],champBench: [["Evelynn19",0,1,[]],["Lillia19",1,1,[]]],bench: ["Component_GiantsBelt","Component_ChainVest"],augs: ["KDA19_StarPower","BigGrabBag"]},
      {name: "You",you: true},
      {name: "Mid Gold",hp: 69,lvl: 5,xp: [8,20],gold: 30,streak: 6,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,1,[]],["Lux19",21,2,[]],["Briar19",10,1,["TitansResolve","EdgeOfNight"]]],champBench: [["Elise19",0,1,[]],["Briar19",1,1,[]],["Yunara19",2,1,[]],["Lux19",3,1,[]]],bench: ["Component_SparringGloves"],augs: ["TheTower","IonicSpark19_LightUpTheSky"]},
      {name: "Late Lv9",hp: 65,lvl: 6,xp: [2,36],gold: 44,streak: 0,board: [["Camille19",10,1,["HandOfJustice","Quicksilver","Deathblade"]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,1,["BrambleVest"]],["Karthus19",26,1,[]]],champBench: [["Varus19",0,1,[]],["Swain19",1,1,[]],["Karthus19",2,1,[]]],augs: ["PandorasItemsI","LateGameScaling"]},
      {name: "Hex Appeal",hp: 59,lvl: 6,xp: [14,36],gold: 16,streak: -1,board: [["Katarina19",10,2,[]],["Nasus19",3,1,[]],["RenataGlasc19",27,2,[]],["Samira19",21,1,[]],["Viego19",9,1,[]],["Briar19",11,2,["InfinityEdge","HandOfJustice","EdgeOfNight"]]],champBench: [["Samira19",0,1,[]],["Katarina19",1,1,[]]],bench: ["Component_BFSword","Component_SparringGloves"],augs: ["Hustler","Classical19_CombatAugment"]},
      {name: "kitebot",hp: 54,lvl: 5,xp: [12,20],gold: 12,streak: -1,board: [["Kennen19",3,2,[]],["Qiyana19",10,1,[]],["Ekko19",2,1,[]],["Senna19",27,1,["Morellonomicon","JeweledGauntlet"]],["Jax19",9,2,[]]],champBench: [["Kennen19",0,1,[]],["Ekko19",1,1,[]],["Senna19",2,1,[]]],augs: ["BodyguardTraining","HoldTheLine"]},
      {name: "Cosmic Pengu",hp: 52,lvl: 6,xp: [18,36],gold: 12,streak: -3,board: [["Yunara19",27,2,[]],["Ziggs19",21,2,[]],["Ashe19",26,2,[]],["Jax19",10,2,[]],["Bard19",22,1,["KrakensFury","HandOfJustice","GuinsoosRageblade"]],["Annie19",3,2,["DragonsClaw"]]],champBench: [["Bard19",0,1,[]],["Ashe19",1,1,[]],["Yunara19",2,1,[]],["Ziggs19",3,1,[]]],bench: ["Component_TearOfTheGoddess"],augs: ["Flexible","CryMeARiver"]},
      {name: "Sundial",hp: 45,lvl: 6,xp: [18,36],gold: 32,streak: -3,board: [["Gnar19",27,2,[]],["Olaf19",3,1,[]],["Karthus19",21,2,[]],["Viego19",10,1,[]],["Swain19",2,1,[]],["Bard19",26,2,["Deathblade","GuinsoosRageblade"]]],champBench: [["Karthus19",0,1,[]],["Olaf19",1,1,[]],["Viego19",2,1,[]]],bench: ["Component_GiantsBelt","Component_GiantsBelt"],augs: ["Slammin","HedgeFund"]},
    ],
  },
  {
    id: "a3-ionic", arc: 3, stage: "3-2", q: "Level or roll at 3-2?",
    hud: {hp: 64,gold: 30,lvl: 6,streak: -1,xp: [22,36]},
    board: [["Annie19",2,2,["Crownguard"]],["Elise19",3,2,[]],["Briar19",16,1,[]],["Lux19",23,2,["ArchangelsStaff"]],["Yunara19",24,1,[]],["Zoe19",22,1,[]]],
    champBench: [["Lux19",0,1,[]],["Yunara19",1,1,[]]],
    bench: ["Component_RecurveBow","Component_BFSword"], augs: ["FlowingTears","IonicSpark19_LightUpTheSky"],
    shop: ["Briar19","Elise19","Aurora19","Galio19","Zoe19"],
    choices: [
      {label: "Level to 7 now",detail: "Push to 7, roll at 4-1",icon: {t: "g",k: "level"},nash: 48,probs: [6,11,17,20,19,14,9,4],why: "Five Ionic Spark are already live; level 7 adds a sixth toward the 7 breakpoint and better odds on Jinx, Aurora and Shyvana before stage 4."},
      {label: "Roll 10, keep 20",detail: "A short roll for Lux and Yunara copies",icon: {t: "g",k: "roll"},nash: 44,probs: [6,11,16,20,19,15,9,4],why: "A short roll steadies a board on 64 HP, and it's worth almost exactly the same as levelling."},
      {label: "Hold and build to 50",detail: "Interest first, everything later",icon: {t: "g",k: "hold"},nash: 8,probs: [4,9,15,19,20,16,11,6],why: "Building to 50 from 30 takes two rounds of losses this board can't afford."},
    ],
    lobby: [
      {name: "Bassline",hp: 93,lvl: 6,xp: [6,36],gold: 26,streak: 2,board: [["Camille19",10,2,["TitansResolve","EdgeOfNight"]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,1,[]],["Karthus19",26,1,[]]],champBench: [["Olaf19",0,1,[]],["Gnar19",1,1,[]]],bench: ["Component_RecurveBow","Component_RecurveBow"],augs: ["BeltOverflow","SilverSpoon"]},
      {name: "Neon Fern",hp: 93,lvl: 5,xp: [8,20],gold: 8,streak: 3,board: [["Lucian19",27,2,[]],["Bard19",21,2,["LastWhisper","GuinsoosRageblade","HandOfJustice"]],["Galio19",3,1,[]],["Braum19",2,1,[]],["Illaoi19",4,1,[]]],champBench: [["Galio19",0,1,[]],["Bard19",1,1,[]],["Lucian19",2,1,[]],["Illaoi19",3,1,[]]],augs: ["Pinata","19_JazzCrown"]},
      {name: "Pocket Aces",hp: 89,lvl: 6,xp: [8,36],gold: 42,streak: -1,board: [["Kennen19",3,1,[]],["Qiyana19",10,1,[]],["Ekko19",2,1,[]],["Senna19",27,1,["JeweledGauntlet","HextechGunblade"]],["Jax19",9,2,[]],["KSante19",4,1,[]]],champBench: [["Kennen19",0,1,[]],["Ekko19",1,1,[]],["Senna19",2,1,[]],["Jax19",3,1,[]]],bench: ["Component_GiantsBelt","Component_NegatronCloak"],augs: ["19_TrueDamageCirclet","Steamroll"]},
      {name: "Late Lv9",hp: 82,lvl: 6,xp: [20,36],gold: 15,streak: 2,board: [["Kobuko19",3,2,[]],["Ziggs19",27,2,[]],["Lulu19",21,2,[]],["Tristana19",26,2,[]],["Jax19",10,1,[]],["Bard19",22,1,["GuinsoosRageblade","RedBuff"]]],champBench: [["Lulu19",0,1,[]],["Kobuko19",1,1,[]]],augs: ["19_SwiftstrikerCrown","Warpath"]},
      {name: "Sixth Sense",hp: 80,lvl: 6,xp: [4,36],gold: 46,streak: 1,board: [["Elise19",3,2,[]],["Sett19",2,1,[]],["Illaoi19",4,2,[]],["Galio19",1,1,["Evenshroud","BrambleVest"]],["Swain19",5,1,[]],["Annie19",0,1,[]]],champBench: [["Annie19",0,1,[]],["Illaoi19",1,1,[]],["Sett19",2,1,[]]],augs: ["WorldTour","TimeSkip"]},
      {name: "Starlit Owl",hp: 73,lvl: 5,xp: [6,20],gold: 18,streak: -3,board: [["Lillia19",3,1,[]],["Neeko19",27,1,[]],["Gragas19",2,2,[]],["Evelynn19",10,1,["InfinityEdge","SteraksGage"]],["Kaisa19",21,1,[]]],champBench: [["Evelynn19",0,1,[]],["Gragas19",1,1,[]],["Kaisa19",2,1,[]]],augs: ["KDA19_RunningWild","MoneyHungry_NotBroken"]},
      {name: "Fast Eight",hp: 72,lvl: 5,xp: [8,20],gold: 32,streak: -4,board: [["Kayn19",10,2,[]],["Sett19",3,2,[]],["Ezreal19",27,2,[]],["KSante19",2,1,["Crownguard"]],["Viego19",9,2,["TitansResolve","HandOfJustice","Bloodthirster"]]],champBench: [["Ezreal19",0,1,[]],["Kayn19",1,1,[]]],bench: ["Component_ChainVest","Component_BFSword"],augs: ["Swordsmith","19_HeartsteelCrown"]},
      {name: "You",you: true},
    ],
  },
  {
    id: "a4-send", arc: 4, stage: "4-1", q: "Send it at 4-1?",
    hud: {hp: 52,gold: 62,lvl: 7,streak: -2,xp: [36,60]},
    board: [["Swain19",2,2,["GargoyleStoneplate"]],["Olaf19",3,2,[]],["Camille19",4,2,[]],["Yorick19",5,1,["WarmogsArmor"]],["Gnar19",22,2,[]],["Varus19",23,2,[]],["Vayne19",27,1,["GuinsoosRageblade","InfinityEdge"]]],
    champBench: [["Vayne19",0,1,[]],["Locke19",1,1,[]],["Swain19",2,1,[]]],
    bench: ["Component_SparringGloves"], augs: ["DemonVision19_RockAllNite","BigGrabBag"],
    shop: ["Yorick19","Camille19","Draven19","19_Ahri","Varus19"],
    choices: [
      {label: "Level 8 and roll to 10",detail: "Find Vayne 2★ and a second 4-cost",icon: {t: "g",k: "roll"},nash: 77,probs: [8,14,19,20,18,12,6,3],why: "At 52 HP on a loss streak, 4-1 at level 8 is the last cheap spike before stage 5."},
      {label: "Greed: level 8, roll at 4-2",detail: "One more round of interest",icon: {t: "g",k: "hold"},nash: 15,probs: [6,12,17,20,19,14,8,4],why: "One more round of interest costs around 10 HP that this board can't spare."},
      {label: "Roll at 7 for Vayne 2★",detail: "Stay at 7 and dig for the carry",icon: {t: "champ",k: "Vayne19"},nash: 6,probs: [5,10,15,19,19,16,10,6],why: "Level 7 odds for a 4-cost two-star are thin; you spend the same gold and find less."},
      {label: "Pivot the items to Draven",detail: "Move Guinsoo's and Infinity Edge off Vayne",icon: {t: "champ",k: "Draven19"},nash: 2,probs: [3,7,12,17,20,18,14,9],why: "Pivoting throws away five Rock and a finished Vayne item set."},
    ],
    lobby: [
      {name: "Cosmic Pengu",hp: 74,lvl: 7,xp: [58,60],gold: 39,streak: 4,board: [["Locke19",10,1,["SteraksGage","Quicksilver","InfinityEdge"]],["Camille19",9,2,[]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,1,[]],["Yorick19",4,1,["GargoyleStoneplate"]]],champBench: [["Olaf19",0,1,[]],["Swain19",1,1,[]],["Gnar19",2,1,[]],["Yorick19",3,1,[]]],bench: ["Component_NeedlesslyLargeRod","Component_SparringGloves"],augs: ["DemonVision19_RockAllNite","TradeSector"]},
      {name: "Little Legend",hp: 74,lvl: 6,xp: [10,36],gold: 45,streak: 3,board: [["Lillia19",3,1,[]],["Neeko19",27,2,[]],["Gragas19",2,1,["AdaptiveHelm","SunfireCape"]],["Evelynn19",10,2,["TitansResolve","Quicksilver","InfinityEdge"]],["Kaisa19",21,1,[]],["Lux19",26,2,[]]],champBench: [["Neeko19",0,1,[]],["Evelynn19",1,1,[]],["Lillia19",2,1,[]]],bench: ["Component_SparringGloves","Consumable_ChampionDuplicator"],augs: ["BacklineBlueprint","KDA19_RunningWild"]},
      {name: "Encore Please",hp: 56,lvl: 7,xp: [18,60],gold: 33,streak: -2,board: [["Lucian19",27,2,[]],["Bard19",21,1,[]],["Galio19",3,1,[]],["Braum19",2,2,["SpiritVisage"]],["Illaoi19",4,1,[]],["Draven19",26,2,[]],["Yuumi19",22,1,["ArchangelsStaff","VoidStaff","Morellonomicon"]]],champBench: [["Braum19",0,1,[]],["Lucian19",1,1,[]],["Galio19",2,1,[]]],bench: ["Component_ChainVest","Component_RecurveBow"],augs: ["TankApprentice","Jazz19_DigOnThis"]},
      {name: "Hex Appeal",hp: 55,lvl: 8,xp: [24,68],gold: 8,streak: 2,board: [["Yunara19",27,2,[]],["Ziggs19",21,1,[]],["Ashe19",26,2,[]],["Jax19",10,2,[]],["Bard19",22,1,[]],["Kayle19",25,2,["RedBuff"]],["Locke19",9,1,[]],["Zeri19",23,1,["Morellonomicon","ArchangelsStaff","JeweledGauntlet"]]],champBench: [["Bard19",0,1,[]],["Jax19",1,1,[]],["Ashe19",2,1,[]]],bench: ["Component_BFSword"],augs: ["19_SwiftstrikerCirclet","Corrosion"]},
      {name: "You",you: true},
      {name: "Treble Clef",hp: 51,lvl: 7,xp: [2,60],gold: 48,streak: -2,board: [["Katarina19",10,2,[]],["Nasus19",3,2,[]],["RenataGlasc19",27,2,[]],["Samira19",21,2,[]],["Thresh19",2,1,["WarmogsArmor"]],["Jhin19",26,1,["HandOfJustice","InfinityEdge","GuinsoosRageblade"]],["Viego19",9,2,[]]],champBench: [["Nasus19",0,1,[]],["Jhin19",1,1,[]],["RenataGlasc19",2,1,[]],["Katarina19",3,1,[]],["Samira19",4,1,[]]],bench: ["Component_SparringGloves","Component_BFSword","Consumable_ItemRemover"],augs: ["TimeSkip","FrontlineFoundation"]},
      {name: "Quiet Carry",hp: 33,lvl: 7,xp: [28,60],gold: 31,streak: -2,board: [["Lucian19",27,1,[]],["Senna19",21,1,[]],["Wukong19",3,2,["Evenshroud"]],["Xayah19",26,1,["RabadonsDeathcap","Morellonomicon","NashorsTooth"]],["Galio19",2,2,[]],["Jinx19",22,1,[]],["Tristana19",25,2,[]]],champBench: [["Galio19",0,1,[]],["Senna19",1,1,[]],["Jinx19",2,1,[]],["Wukong19",3,1,[]]],bench: ["Component_NegatronCloak","Component_GiantsBelt","Consumable_ChampionDuplicator"],augs: ["19_HitmakerCirclet","MarksmanApprentice"]},
      {name: "Augment Andy",hp: 28,lvl: 7,xp: [2,60],gold: 11,streak: -5,board: [["Gnar19",27,2,[]],["Olaf19",3,2,[]],["Karthus19",21,2,[]],["Viego19",10,1,[]],["Yorick19",2,1,["DragonsClaw"]],["Kayle19",26,1,["InfinityEdge","LastWhisper","GiantSlayer"]],["Swain19",4,1,[]]],champBench: [["Gnar19",0,1,[]],["Yorick19",1,1,[]]],bench: ["Component_SparringGloves","Component_NeedlesslyLargeRod"],augs: ["MarksmanApprentice","19_PentakillCrown"]},
    ],
  },
  {
    id: "a4-greed", arc: 4, stage: "4-1", q: "Greed one more round?",
    hud: {hp: 70,gold: 58,lvl: 7,streak: 3,xp: [40,60]},
    board: [["Swain19",1,2,[]],["Galio19",2,2,["SunfireCape","Crownguard"]],["Braum19",3,2,[]],["Thresh19",4,1,["WarmogsArmor"]],["Bard19",22,2,[]],["Lucian19",23,2,[]],["Mel19",25,1,["SpearOfShojin","VoidStaff"]]],
    champBench: [["Mel19",0,1,[]],["Bard19",1,1,[]],["Yuumi19",2,1,[]]],
    bench: ["Component_ChainVest","Component_NeedlesslyLargeRod"], augs: ["ThatsThatEspresso","ExclusiveCustomization"],
    shop: ["Galio19","Lucian19","Thresh19","Braum19","Shyvana19"],
    choices: [
      {label: "Greed one round, level at 4-2",detail: "Take interest while the streak holds",icon: {t: "g",k: "hold"},nash: 51,probs: [10,17,22,21,16,9,4,1],why: "A 3-win streak on 70 HP can afford a round of interest before going to 8."},
      {label: "Level 8 and roll now",detail: "Push the streak with a 2★ Mel",icon: {t: "g",k: "roll"},nash: 45,probs: [10,17,21,21,16,9,4,2],why: "Rolling now protects the streak; the two lines are within a few hundredths of AVP."},
      {label: "Roll at 7 for Bard 3★",detail: "Spend down at 7 for a three-star",icon: {t: "champ",k: "Bard19"},nash: 4,probs: [6,11,16,20,19,15,9,4],why: "A Bard three-star at 7 costs the level 8 you need for Mel."},
    ],
    lobby: [
      {name: "Pengu Pilot",hp: 87,lvl: 7,xp: [58,60],gold: 36,streak: 4,board: [["Lillia19",3,2,[]],["Neeko19",27,2,[]],["Gragas19",2,2,[]],["Evelynn19",10,2,[]],["Kaisa19",21,1,[]],["19_Ahri",26,2,["RabadonsDeathcap","BlueBuff","SpearOfShojin"]],["Leona19",4,1,["SpiritVisage"]]],champBench: [["Evelynn19",0,1,[]],["Neeko19",1,1,[]],["Kaisa19",2,1,[]],["Lillia19",3,1,[]],["19_Ahri",4,1,[]]],bench: ["Consumable_ChampionDuplicator"],augs: ["KDA19_StarPower","KDA19_RunningWild"]},
      {name: "You",you: true},
      {name: "Sir Rolls",hp: 69,lvl: 6,xp: [22,36],gold: 55,streak: 3,board: [["Taric19",3,2,[]],["Zoe19",27,2,[]],["Ashe19",21,2,[]],["Renekton19",2,2,[]],["Syndra19",26,2,["Morellonomicon","ArchangelsStaff","HextechGunblade"]],["Galio19",4,2,["ProtectorsVow","SunfireCape"]]],champBench: [["Taric19",0,1,[]],["Renekton19",1,1,[]],["Ashe19",2,1,[]],["Galio19",3,1,[]],["Syndra19",4,1,[]]],bench: ["Component_BFSword"],augs: ["CalledShot","BacklineBlueprint"]},
      {name: "Sixth Sense",hp: 59,lvl: 7,xp: [20,60],gold: 19,streak: 1,board: [["Elise19",3,2,[]],["Sett19",2,1,[]],["Illaoi19",4,2,[]],["Galio19",1,2,[]],["Swain19",5,1,[]],["Mel19",27,1,["Morellonomicon","ArchangelsStaff","JeweledGauntlet"]],["Shyvana19",0,1,["WarmogsArmor"]]],champBench: [["Elise19",0,1,[]],["Swain19",1,1,[]],["Galio19",2,1,[]],["Mel19",3,1,[]],["Shyvana19",4,1,[]]],bench: ["Component_SparringGloves"],augs: ["MagicRoll","19_ArcanistCirclet"]},
      {name: "Starlit Owl",hp: 57,lvl: 7,xp: [0,60],gold: 22,streak: -2,board: [["Camille19",10,1,[]],["Olaf19",3,2,[]],["Varus19",27,1,[]],["Gnar19",21,2,[]],["Swain19",2,1,[]],["Yorick19",4,1,["WarmogsArmor"]],["Vayne19",26,2,["LastWhisper","GuinsoosRageblade","InfinityEdge"]]],champBench: [["Olaf19",0,1,[]],["Vayne19",1,1,[]],["Yorick19",2,1,[]]],bench: ["Consumable_ItemRemover"],augs: ["BacklineBlueprint","TheTower"]},
      {name: "Blue Buff Bandit",hp: 51,lvl: 6,xp: [14,36],gold: 29,streak: -2,board: [["Elise19",3,1,[]],["Yunara19",27,1,[]],["Annie19",2,2,[]],["Lux19",21,1,[]],["Briar19",10,2,["Deathblade","InfinityEdge","EdgeOfNight"]],["Tibbers19",4,2,["BrambleVest","SunfireCape","SpiritVisage"]]],champBench: [["Briar19",0,1,[]],["Lux19",1,1,[]],["Yunara19",2,1,[]],["Tibbers19",3,1,[]],["Elise19",4,1,[]]],bench: ["Component_NegatronCloak"],augs: ["IonicSpark19_LightUpTheSky","Slammin"]},
      {name: "Gold Cup",hp: 44,lvl: 7,xp: [42,60],gold: 21,streak: -5,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,2,[]],["Viego19",10,2,[]],["19_Ahri",22,1,["RabadonsDeathcap","SpearOfShojin","NashorsTooth"]],["Garen19",3,1,["Crownguard","WarmogsArmor","SunfireCape"]],["Lillia19",2,2,[]]],champBench: [["Syndra19",0,1,[]],["RenataGlasc19",1,1,[]],["19_Ahri",2,1,[]],["Lillia19",3,1,[]],["Garen19",4,1,[]]],bench: ["Component_BFSword","Component_GiantsBelt"],augs: ["Swordsmith","BodyguardTraining"]},
      {name: "Spatula Sam",hp: 27,lvl: 6,xp: [20,36],gold: 48,streak: -4,board: [["Katarina19",10,2,[]],["Nasus19",3,2,["SpiritVisage","DragonsClaw"]],["RenataGlasc19",27,2,[]],["Samira19",21,2,[]],["Viego19",9,2,["EdgeOfNight","SteraksGage","TitansResolve"]],["Briar19",11,2,[]]],champBench: [["Katarina19",0,1,[]],["Viego19",1,1,[]],["Samira19",2,1,[]]],bench: ["Component_BFSword"],augs: ["19_VirtuososCrown","Classical19_CombatAugment"]},
    ],
  },
  {
    id: "a4-pivot", arc: 4, stage: "4-1", q: "Kayle is contested. Your call?",
    hud: {hp: 38,gold: 44,lvl: 7,streak: -2,xp: [28,60]},
    board: [["Yorick19",2,1,["GargoyleStoneplate"]],["Olaf19",3,2,[]],["Swain19",4,2,[]],["Karthus19",22,2,[]],["Gnar19",23,2,[]],["Varus19",24,1,[]],["Kayle19",27,1,["GuinsoosRageblade","JeweledGauntlet"]]],
    champBench: [["Vayne19",0,1,[]],["Viego19",1,1,[]],["Karthus19",2,1,[]]],
    bench: ["Component_RecurveBow"], augs: ["Pentakill19_GatheringStorm","Corrosion"],
    shop: ["Gnar19","Olaf19","Swain19","Yorick19","Senna19"],
    choices: [
      {label: "Roll for Kayle 2★",detail: "Two other players hold Kayle copies",icon: {t: "champ",k: "Kayle19"},nash: 58,probs: [5,9,14,18,19,16,12,7],why: "Five Pentakill is worth a contested roll; Kayle's items are already built."},
      {label: "Move the items to Vayne",detail: "Guinsoo's and Gauntlet off Kayle, keep Pentakill",icon: {t: "champ",k: "Vayne19"},nash: 29,probs: [5,9,13,18,19,17,12,7],why: "Vayne is uncontested and fits Rock, so σ* pivots almost a third of the time."},
      {label: "Level 8 first",detail: "Better odds, less gold to roll",icon: {t: "g",k: "level"},nash: 13,probs: [3,7,11,16,19,19,15,10],why: "At 38 HP the level costs the rolls you need to stay alive."},
    ],
    lobby: [
      {name: "Cosmic Pengu",hp: 86,lvl: 7,xp: [16,60],gold: 9,streak: 6,board: [["Kayle19",27,2,["InfinityEdge","RedBuff","LastWhisper"]],["Yunara19",21,2,[]],["Ziggs19",26,2,[]],["Ashe19",22,1,[]],["Jax19",10,1,[]],["Bard19",25,1,[]],["Locke19",9,2,["Bloodthirster"]]],champBench: [["Locke19",0,1,[]],["Bard19",1,1,[]],["Yunara19",2,1,[]],["Ashe19",3,1,[]]],bench: ["Component_SparringGloves","Component_SparringGloves"],augs: ["ThatsThatEspresso","Swiftstriker19_DeathByAThousandCuts"]},
      {name: "Quiet Carry",hp: 81,lvl: 6,xp: [16,36],gold: 10,streak: 3,board: [["Kayle19",27,1,["RedBuff","Deathblade","InfinityEdge"]],["Gnar19",21,1,[]],["Olaf19",3,1,[]],["Karthus19",26,2,[]],["Viego19",10,1,[]],["Swain19",2,1,["ProtectorsVow","BrambleVest"]]],champBench: [["Kayle19",0,1,[]],["Gnar19",1,1,[]],["Olaf19",2,1,[]],["Viego19",3,1,[]],["Karthus19",4,1,[]],["Swain19",5,1,[]]],bench: ["Consumable_ItemRemover"],augs: ["SpiritOfRedemption","19_PentakillCrown"]},
      {name: "Augment Andy",hp: 73,lvl: 7,xp: [22,60],gold: 49,streak: -1,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,2,[]],["Galio19",1,1,[]],["Swain19",5,1,[]],["Mel19",27,1,["ArchangelsStaff","SpearOfShojin","NashorsTooth"]],["Shyvana19",0,1,["WarmogsArmor"]]],champBench: [["Mel19",0,1,[]],["Galio19",1,1,[]],["Elise19",2,1,[]],["Illaoi19",3,1,[]],["Shyvana19",4,1,[]]],augs: ["19_ArcanistCirclet","ExclusiveCustomization"]},
      {name: "gg no re",hp: 71,lvl: 7,xp: [54,60],gold: 12,streak: -2,board: [["Kobuko19",3,1,[]],["Ziggs19",27,2,[]],["Lulu19",21,3,[]],["Tristana19",26,3,[]],["Jax19",10,3,[]],["Bard19",22,2,["LastWhisper","InfinityEdge","GiantSlayer"]],["Annie19",2,3,["WarmogsArmor","GargoyleStoneplate"]]],champBench: [["Ziggs19",0,1,[]],["Bard19",1,1,[]]],bench: ["Component_RecurveBow","Component_SparringGloves","Consumable_ChampionDuplicator"],augs: ["Recombobulator","Glitterbomb19_RerollExe"]},
      {name: "hexbound",hp: 50,lvl: 7,xp: [12,60],gold: 6,streak: -2,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,2,[]],["Lux19",21,1,[]],["Briar19",10,1,[]],["Aurora19",26,1,["JeweledGauntlet","BlueBuff","HextechGunblade"]],["Shyvana19",4,2,["BrambleVest"]]],champBench: [["Shyvana19",0,1,[]],["Lux19",1,1,[]],["Yunara19",2,1,[]],["Briar19",3,1,[]],["Annie19",4,1,[]]],bench: ["Component_GiantsBelt","Component_GiantsBelt"],augs: ["MarksmanApprentice","GildedSteel"]},
      {name: "Lunar Toast",hp: 49,lvl: 7,xp: [54,60],gold: 37,streak: -3,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,2,[]],["Viego19",10,1,[]],["19_Ahri",22,1,["JeweledGauntlet","ArchangelsStaff","SpearOfShojin"]],["Garen19",3,1,["ProtectorsVow","Evenshroud"]],["Lillia19",2,2,[]]],champBench: [["RenataGlasc19",0,1,[]],["Garen19",1,1,[]],["Lulu19",2,1,[]],["Syndra19",3,1,[]]],bench: ["Component_ChainVest"],augs: ["Choreographer19_DanceParty","Slammin"]},
      {name: "You",you: true},
      {name: "Encore Please",hp: 27,lvl: 8,xp: [44,68],gold: 7,streak: -2,board: [["Katarina19",10,2,[]],["Nasus19",3,2,[]],["RenataGlasc19",27,1,[]],["Samira19",21,1,[]],["Thresh19",2,1,["SunfireCape","WarmogsArmor"]],["Jhin19",26,2,["HandOfJustice","Deathblade","LastWhisper"]],["Viego19",9,1,[]],["Yone19",11,1,[]]],champBench: [["Viego19",0,1,[]],["Jhin19",1,1,[]],["Nasus19",2,1,[]],["Thresh19",3,1,[]]],bench: ["Component_ChainVest","Component_BFSword"],augs: ["BacklineBlueprint","ThatsThatEspresso"]},
    ],
  },
  {
    id: "a4-allin", arc: 4, stage: "4-1", q: "24 HP. Last stand?",
    hud: {hp: 24,gold: 50,lvl: 7,streak: -3,xp: [34,60]},
    board: [["Leona19",2,1,["ProtectorsVow"]],["Nasus19",3,2,[]],["KSante19",4,2,[]],["Kayn19",16,2,[]],["Lux19",22,2,[]],["Alune19",23,1,["SpearOfShojin"]],["Ezreal19",24,2,["BlueBuff"]]],
    champBench: [["Leona19",0,1,[]],["Alune19",1,1,[]],["Kayn19",2,1,[]]],
    bench: ["Component_GiantsBelt"], augs: ["BodyguardTraining","PlotArmor"],
    shop: ["Ezreal19","Nasus19","KSante19","Lux19","Yone19"],
    choices: [
      {label: "Roll to 0 at level 7",detail: "Every gold into two-stars now",icon: {t: "g",k: "roll"},nash: 91,probs: [2,3,7,11,16,20,21,20],why: "At 24 HP you won't get another stage; the strongest board now is the only line that reaches top 4."},
      {label: "Level 8, then roll",detail: "Better odds, half the rolls",icon: {t: "g",k: "level"},nash: 7,probs: [1,2,5,9,14,20,24,25],why: "Level 8 odds help, but half the rolls at 24 HP finds too little."},
      {label: "Hold for one more round",detail: "Keep 50 and hope to win",icon: {t: "g",k: "hold"},nash: 2,probs: [1,1,1,3,7,16,29,42],why: "Holding 50 on 24 HP mostly ends with that gold unspent."},
    ],
    lobby: [
      {name: "Quiet Carry",hp: 80,lvl: 7,xp: [4,60],gold: 15,streak: 6,board: [["Camille19",10,2,[]],["Olaf19",3,2,[]],["Varus19",27,1,[]],["Gnar19",21,2,[]],["Swain19",2,2,[]],["Yorick19",4,2,["AdaptiveHelm","Crownguard"]],["Vayne19",26,1,["InfinityEdge","LastWhisper","GuinsoosRageblade"]]],champBench: [["Gnar19",0,1,[]],["Camille19",1,1,[]],["Swain19",2,1,[]],["Olaf19",3,1,[]],["Vayne19",4,1,[]]],bench: ["Component_GiantsBelt","Consumable_ItemRemover"],augs: ["SalvageBin","StaffSmith1"]},
      {name: "Starlit Owl",hp: 75,lvl: 6,xp: [8,36],gold: 10,streak: 5,board: [["Yunara19",27,2,[]],["Ziggs19",21,1,[]],["Ashe19",26,1,[]],["Jax19",10,2,[]],["Bard19",22,2,["KrakensFury","GuinsoosRageblade","HandOfJustice"]],["Annie19",3,2,["Crownguard","WarmogsArmor","GargoyleStoneplate"]]],champBench: [["Annie19",0,1,[]],["Ziggs19",1,1,[]]],augs: ["19_SwiftstrikerCrown","Recombobulator"]},
      {name: "Lunar Toast",hp: 69,lvl: 7,xp: [20,60],gold: 31,streak: 1,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,2,[]],["Galio19",1,2,[]],["Swain19",5,1,[]],["Mel19",27,1,["VoidStaff","RabadonsDeathcap","HextechGunblade"]],["Shyvana19",0,1,["SpiritVisage","DragonsClaw"]]],champBench: [["Galio19",0,1,[]],["Swain19",1,1,[]]],bench: ["Consumable_ChampionDuplicator"],augs: ["ClearMind","19_ArcanistCrown"]},
      {name: "Sundial",hp: 64,lvl: 7,xp: [48,60],gold: 59,streak: -1,board: [["Lillia19",3,2,[]],["Neeko19",27,1,[]],["Gragas19",2,1,[]],["Evelynn19",10,1,[]],["Kaisa19",21,2,[]],["19_Ahri",26,1,["JeweledGauntlet","ArchangelsStaff","SpearOfShojin"]],["Leona19",4,1,["GargoyleStoneplate"]]],champBench: [["Lillia19",0,1,[]],["Neeko19",1,1,[]],["Kaisa19",2,1,[]],["Evelynn19",3,1,[]]],augs: ["19_KDACrown","ElectrochargeII"]},
      {name: "Pocket Aces",hp: 52,lvl: 6,xp: [12,36],gold: 37,streak: -1,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,2,[]],["Lux19",21,1,[]],["Briar19",10,1,["HandOfJustice","TitansResolve","Deathblade"]],["Tibbers19",4,2,["WarmogsArmor"]]],champBench: [["Tibbers19",0,1,[]],["Annie19",1,1,[]]],augs: ["FrontlineFoundation","SpeedyDoubleKill"]},
      {name: "You",you: true},
      {name: "gg no re",hp: 19,lvl: 7,xp: [28,60],gold: 0,streak: -4,board: [["Kobuko19",3,2,[]],["Ziggs19",27,3,[]],["Lulu19",21,2,[]],["Tristana19",26,2,[]],["Jax19",10,3,[]],["Bard19",22,2,["RedBuff","InfinityEdge","GuinsoosRageblade"]],["Annie19",2,1,["SpiritVisage","AdaptiveHelm"]]],champBench: [["Annie19",0,1,[]],["Kobuko19",1,1,[]],["Lulu19",2,1,[]],["Tristana19",3,1,[]],["Bard19",4,1,[]]],bench: ["Component_GiantsBelt","Component_TearOfTheGoddess"],augs: ["Warpath","LivingForge"]},
      {name: "Late Lv9",hp: 19,lvl: 7,xp: [28,60],gold: 25,streak: -2,board: [["Katarina19",10,2,[]],["Nasus19",3,2,[]],["RenataGlasc19",27,2,[]],["Samira19",21,1,[]],["Thresh19",2,1,["Crownguard","BrambleVest"]],["Jhin19",26,1,["Deathblade","HandOfJustice","GiantSlayer"]],["Viego19",9,1,[]]],champBench: [["Viego19",0,1,[]],["Samira19",1,1,[]],["Thresh19",2,1,[]],["RenataGlasc19",3,1,[]]],bench: ["Component_BFSword"],augs: ["SalvageBin","PortableForge"]},
    ],
  },
  {
    id: "p-dishsoap-5-5", arc: 5, stage: "5-5", q: "58 gold at 5-5. Roll?",
    hud: {hp: 40,gold: 58,lvl: 9,streak: null,xp: [40,68]},
    board: [["Zac19",2,2,["Crownguard","ProtectorsVow","IonicSpark"]],["Galio19",3,2,["Component_ChainVest"]],["Graves19",8,2,["GiantSlayer","HandOfJustice","Deathblade"]],["Renekton19",10,2,[]],["Smeech19",14,1,["Quicksilver"]],["Taric19",17,2,[]],["Taliyah19",21,1,["BlueBuff","SpearOfShojin"]],["Pyke19",22,1,[]],["Lucian19",27,1,[]]],
    summons: [["Rainstick",32,9],["Ukelele",32,15]],
    champBench: [["Pyke19",0,1,[]],["Lucian19",1,1,[]]],
    bench: [], augs: ["TimeSkip","Kingslayer","ElectrochargeII"],
    shop: ["Taliyah19","Galio19","Zac19","Graves19","Lucian19"],
    pro: {preset: "g01_5-5_dishsoap_vs_skiing",player: "ACAD Dishsoap",vod: "https://www.twitch.tv/videos/2950783381?t=1h57m0s"},
    choices: [
      {label: "Roll down now",detail: "Hunt 2★ Smeech, Taliyah, Pyke and Lucian",icon: {t: "g",k: "roll"},nash: 71,probs: [12,19,23,21,14,7,3,1],why: "Four 1★ units at level 9 is the most strength left on the table, and Dishsoap's 6-1 board has all four at 2★."},
      {label: "Hold 50, roll at 6-1",detail: "One more round of interest first",icon: {t: "g",k: "hold"},nash: 22,probs: [11,17,21,21,15,9,4,2],why: "Waiting keeps interest, but this 5-5 fight cost 15 HP: more than the gold earns."},
      {label: "Push level 10",detail: "A tenth slot instead of upgrades",icon: {t: "g",k: "level"},nash: 7,probs: [7,13,19,21,18,12,7,3],why: "Level 10 adds a slot but no two-stars; this board is short on stars, not units."},
    ],
    lobby: [
      {name: "Bassline",hp: 53,lvl: 8,xp: [2,68],gold: 3,streak: 2,board: [["Camille19",10,2,[]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,1,[]],["Yorick19",4,2,["Crownguard","ProtectorsVow","WarmogsArmor"]],["Vayne19",26,1,["LastWhisper","KrakensFury","Deathblade"]],["Locke19",9,1,["Deathblade"]]],champBench: [["Yorick19",0,1,[]]],bench: ["Component_GiantsBelt","Consumable_LesserChampionDuplicator"],augs: ["19_DemonVisionCrown","SalvageBin","AllThatShimmers"]},
      {name: "Treble Clef",hp: 51,lvl: 9,xp: [46,68],gold: 5,streak: 5,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,2,[]],["Lux19",21,2,[]],["Briar19",10,2,[]],["Aurora19",26,2,[]],["Shyvana19",4,2,["WarmogsArmor","GargoyleStoneplate","DragonsClaw"]],["Jinx19",22,1,[]],["Gwen19",9,1,["Artifact_InfinityForce","Quicksilver","SteraksGage"]]],champBench: [["Lux19",0,1,[]]],augs: ["IonicSpark19_OurHeartsAligned","TeamBuilding","GildedSteel"]},
      {name: "Neon Fern",hp: 50,lvl: 8,xp: [40,68],gold: 40,streak: -2,board: [["Kayn19",10,2,[]],["Sett19",3,2,[]],["Ezreal19",27,2,[]],["KSante19",2,2,[]],["Alune19",21,1,["BlueBuff"]],["Yone19",9,2,["Bloodthirster","SteraksGage","Deathblade"]],["Leona19",4,1,["SteadfastHeart","Evenshroud","ProtectorsVow"]],["Lillia19",1,2,[]]],champBench: [["Alune19",0,1,[]],["Sett19",1,1,[]]],bench: ["Component_RecurveBow"],augs: ["Augment19_Heartsteel_SmallSquad","LevelUp","GildedSteel"]},
      {name: "ACAD Dishsoap",you: true},
      {name: "TwoStarTheo",hp: 20,lvl: 8,xp: [36,68],gold: 8,streak: -2,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,1,[]],["Viego19",10,2,[]],["19_Ahri",22,1,["SpearOfShojin","ArchangelsStaff","RabadonsDeathcap"]],["Garen19",3,1,["SunfireCape","Evenshroud","SpiritVisage"]],["Lillia19",2,2,[]],["Leona19",4,1,[]]],champBench: [["Lillia19",0,1,[]]],bench: ["Reforger"],augs: ["DeadlierCaps","StaffSmith1","19_ChoreographerCrown"]},
      {name: "SkiingStarfruit",hp: null,lvl: 8,xp: null,gold: null,streak: null,board: [["Olaf19",2,2,[]],["Zac19",3,2,["Crownguard"]],["Braum19",4,2,["ProtectorsVow","WarmogsArmor","Artifact_ForbiddenIdol"]],["Yorick19",5,2,["GargoyleStoneplate","ProtectorsVow","SpiritVisage"]],["Draven19",24,2,["Component_SparringGloves","LastWhisper","KrakensFury"]],["Gnar19",25,2,[]],["TwistedFate19",26,1,[]],["Vayne19",27,2,["GiantSlayer","InfinityEdge","GuinsoosRageblade"]]],augs: ["PortableForge","AugmentedPower","BaronsLair"],fight: true},
      {name: "Sundial",hp: 13,lvl: 9,xp: [64,68],gold: 0,streak: -5,board: [["Kobuko19",3,2,[]],["Ziggs19",27,2,[]],["Lulu19",21,1,[]],["Tristana19",26,2,[]],["Jax19",10,2,[]],["Bard19",22,2,[]],["Teemo19",25,1,["Artifact_Fishbones","SpearOfShojin","Morellonomicon"]],["Annie19",2,2,["AdaptiveHelm","SpiritVisage","SteadfastHeart"]],["Yunara19",23,2,[]]],champBench: [["Yunara19",0,1,[]]],bench: ["Component_NegatronCloak"],augs: ["Staffsmith","Glitterbomb19_RerollExe","SpeedyDoubleKill"]},
      {name: "Pocket Aces",hp: 8,lvl: 9,xp: [18,68],gold: 0,streak: -3,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,2,[]],["Galio19",1,2,[]],["Swain19",5,2,[]],["Mel19",27,1,["JeweledGauntletRadiant","VoidStaff","HextechGunblade"]],["Shyvana19",0,1,["AdaptiveHelm"]],["Rell19",6,1,["Evenshroud","SpiritVisage","Crownguard"]],["Annie19",10,2,[]]],champBench: [["Annie19",0,1,[]],["Elise19",1,1,[]]],augs: ["19_ArcanistCirclet","ArmedAndGenerous","DeadlierCaps"]},
    ],
  },
  {
    id: "p-frodan-5-5", arc: 5, stage: "5-5", q: "Roll or level 10?",
    hud: {hp: 41,gold: 43,lvl: 9,streak: null,xp: [44,68]},
    board: [["Galio19",2,2,[]],["Swain19",3,1,[]],["Vi19",4,2,[]],["KSante19",5,2,["SpiritVisage","SpiritVisage","Evenshroud"]],["Jax19",21,1,[]],["Bard19",22,2,[]],["Mel19",24,1,["JeweledGauntlet","VoidStaff"]],["Smeech19",25,1,["Artifact_GamblersBlade","Bloodthirster","EdgeOfNight"]],["Zeri19",27,2,["SpearOfShojin","StrikersFlail","InfinityEdge"]]],
    champBench: [["Mel19",0,1,[]],["Jax19",1,1,[]]],
    bench: [], augs: ["AllThatShimmers","SpiritOfRedemption","SalvageBinPlus"],
    shop: ["Mel19","KSante19","Zeri19","Bard19","Swain19"],
    pro: {preset: "g17_5-5_frodan_vs_friday",player: "ACAD Frodan",vod: "https://www.twitch.tv/videos/2949978928?t=5h23m20s"},
    choices: [
      {label: "Roll for 2★ Mel and Smeech",detail: "Spend at level 9 on the carries",icon: {t: "champ",k: "Mel19"},nash: 55,probs: [8,14,20,21,18,11,6,2],why: "Mel and Smeech at 1★ cap this board, and a roll at 9 finds them about as often as level 10 finds a new unit."},
      {label: "Level to 10 first",detail: "Add a tenth unit, roll after",icon: {t: "g",k: "level"},nash: 39,probs: [8,14,19,21,18,12,6,2],why: "Frodan's 6-3 board is level 10 with a 2★ Mel, so both lines got played over two rounds."},
      {label: "Hold for one more round",detail: "Interest at 43 gold",icon: {t: "g",k: "hold"},nash: 6,probs: [5,9,15,20,20,16,10,5],why: "This 5-5 fight went 0–9 and cost 19 HP; interest at 43 gold doesn't cover that."},
    ],
    lobby: [
      {name: "Encore Please",hp: 65,lvl: 9,xp: [10,68],gold: 17,streak: 2,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,2,[]],["Galio19",1,3,[]],["Swain19",5,1,[]],["Mel19",27,2,["Artifact_StatikkShiv","ArchangelsStaff","RabadonsDeathcap"]],["Shyvana19",0,2,["AdaptiveHelm","ProtectorsVow"]],["Rell19",6,1,["Evenshroud","WarmogsArmor","ProtectorsVow"]],["Annie19",10,2,[]]],champBench: [["Shyvana19",0,1,[]]],bench: ["Component_BFSword"],augs: ["19_ArcanistCirclet","SalvageBin","StaffSmith1"]},
      {name: "ACAD Frodan",you: true},
      {name: "Spatula Sam",hp: 31,lvl: 8,xp: [24,68],gold: 39,streak: 4,board: [["Gnar19",27,2,[]],["Olaf19",3,2,[]],["Karthus19",21,2,[]],["Viego19",10,2,[]],["Yorick19",2,2,["ProtectorsVow","WarmogsArmor","DragonsClaw"]],["Kayle19",26,2,["WarmogsArmorRadiant","GiantSlayer","HandOfJustice"]],["Swain19",4,2,[]],["Bard19",22,3,[]]],champBench: [["Karthus19",0,1,[]],["Swain19",1,1,[]],["Kayle19",2,1,[]]],bench: ["Component_GiantsBelt"],augs: ["Pentakill19_GatheringStorm","TeamBuilding","FocusedFire"]},
      {name: "See You Friday",hp: null,lvl: 10,xp: null,gold: null,streak: null,board: [["Taric19",1,2,[]],["Zac19",2,2,["Evenshroud","ProtectorsVow","SpiritVisage"]],["Yorick19",3,2,[]],["Graves19",9,2,["GiantSlayer","HandOfJustice","SteraksGage"]],["Olaf19",10,2,[]],["Pyke19",11,2,["TitansResolve"]],["Vayne19",21,2,["InfinityEdge","KrakensFury","GuinsoosRageblade"]],["TwistedFate19",23,2,[]],["Samira19",26,2,[]],["Gnar19",27,2,[]]],summons: [["Infernal Idol",8,5]],augs: ["BonusGift","MakeshiftArmorII","BigGrabBag"],fight: true},
      {name: "Bassline",hp: 30,lvl: 8,xp: [64,68],gold: 32,streak: 2,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,2,[]],["Lux19",21,2,[]],["Briar19",10,2,[]],["Aurora19",26,1,["BlueBuff","VoidStaff","RabadonsDeathcap"]],["Shyvana19",4,1,["SunfireCape","BrambleVest","WarmogsArmor"]],["Jinx19",22,1,["KrakensFury"]]],champBench: [["Annie19",0,1,[]],["Elise19",1,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["19_IonicSparkCrown","CursedCrown","IonicSpark19_OurHeartsAligned"]},
      {name: "Treble Clef",hp: 18,lvl: 8,xp: [44,68],gold: 0,streak: -2,board: [["Lucian19",27,2,[]],["Senna19",21,2,[]],["Wukong19",3,2,["WarmogsArmor","AdaptiveHelm","Crownguard"]],["Xayah19",26,1,["BlueBuff","SpearOfShojin","Morellonomicon"]],["Galio19",2,2,[]],["Jinx19",22,1,[]],["Tristana19",25,2,[]],["Shyvana19",4,2,[]]],champBench: [["Lucian19",0,1,[]]],augs: ["SwordSmith1","Slammin","StandUnited"]},
      {name: "hexbound",hp: 16,lvl: 8,xp: [64,68],gold: 7,streak: -4,board: [["Yunara19",27,2,[]],["Ziggs19",21,2,[]],["Ashe19",26,2,[]],["Jax19",10,2,[]],["Bard19",22,2,[]],["Kayle19",25,2,["GuinsoosRageblade","LastWhisper","Deathblade"]],["Locke19",9,2,["InfinityEdge","TitansResolve"]],["Annie19",3,2,["GargoyleStoneplate","ProtectorsVow","Evenshroud"]]],champBench: [["Ashe19",0,1,[]],["Bard19",1,1,[]]],bench: ["Consumable_LesserChampionDuplicator"],augs: ["ItemGrabBag","EpicRolldown","ThatsThatEspresso"]},
      {name: "Cosmic Pengu",hp: 15,lvl: 8,xp: [58,68],gold: 16,streak: -4,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,2,[]],["Viego19",10,2,[]],["19_Ahri",22,2,[]],["Garen19",3,2,["Crownguard","Evenshroud","SteadfastHeart"]],["Nidalee19",25,1,["Morellonomicon","ArchangelsStaff","JeweledGauntlet"]],["Lillia19",2,2,[]]],champBench: [["Viego19",0,1,[]],["Garen19",1,1,[]],["Lillia19",2,1,[]]],augs: ["StandUnited","FocusedFire","Choreographer19_DanceParty"]},
    ],
  },
  {
    id: "p-robinsongz-5-1", arc: 5, stage: "5-1", q: "Keep the pairs?",
    hud: {hp: null,gold: 18,lvl: 7,streak: null,xp: [48,60]},
    board: [["Amumu19",3,3,["SpiritVisage","WarmogsArmor","ProtectorsVow"]],["Amumu19",14,2,[]],["Kayn19",23,3,[]],["Viego19",24,2,[]],["Yone19",25,2,["TitansResolve","RedBuff"]],["Briar19",26,2,[]],["Briar19",27,3,["Deathblade","InfinityEdge","LastWhisper"]]],
    champBench: [["Yone19",0,1,[]],["Viego19",1,1,[]]],
    bench: [], augs: ["DoubleTrouble","PrismaticTicket","FocusedFire"],
    shop: ["Aphelios19","Kayn19","Briar19","Amumu19","Jinx19"],
    pro: {preset: "g05_5-1_robin_vs_tooold",player: "robinsongz",vod: "https://www.twitch.tv/videos/2948330210?t=1h11m40s"},
    choices: [
      {label: "Keep both pairs, level to 8",detail: "Two Briars and two Amumus stay on board",icon: {t: "champ",k: "Briar19"},nash: 82,probs: [13,21,24,20,13,6,2,1],why: "Double Trouble only pays for exactly two copies, and robinsongz still fields both pairs at 6-2."},
      {label: "Roll 18 at level 7 for Yone",detail: "Chase a stronger Yone",icon: {t: "champ",k: "Yone19"},nash: 14,probs: [12,18,22,21,15,8,3,1],why: "Yone is already 2★; 18 gold at level 7 does more as XP."},
      {label: "Sell the 2★ Briar for Aphelios",detail: "Trade a pair for a 5-cost",icon: {t: "champ",k: "Aphelios19"},nash: 4,probs: [6,12,18,20,19,14,8,3],why: "Selling a Briar breaks a Double Trouble pair and turns off the bonus on two units."},
    ],
    lobby: [
      {name: "Pengu Pilot",hp: 68,lvl: 8,xp: [60,68],gold: 3,streak: 5,board: [["Yunara19",27,2,[]],["Ziggs19",21,2,[]],["Ashe19",26,2,[]],["Jax19",10,2,[]],["Bard19",22,2,[]],["Kayle19",25,2,["HandOfJustice","GiantSlayer","GuinsoosRageblade"]],["Locke19",9,1,[]],["Zeri19",23,1,["SpearOfShojin","HextechGunblade","VoidStaff"]]],champBench: [["Bard19",0,1,[]],["Locke19",1,1,[]],["Kayle19",2,1,[]]],augs: ["SalvageBin","EpicRolldown","FrontlineFoundation"]},
      {name: "Sir Rolls",hp: 67,lvl: 8,xp: [44,68],gold: 26,streak: 6,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,2,[]],["Galio19",1,2,[]],["Swain19",5,2,[]],["Mel19",27,1,["BlueBuff","JeweledGauntlet","Morellonomicon"]],["Shyvana19",0,1,[]],["Rell19",6,1,["AdaptiveHelm","Evenshroud"]]],champBench: [["Shyvana19",0,1,[]],["Mel19",1,1,[]]],bench: ["Component_SparringGloves","Consumable_ChampionDuplicator"],augs: ["CursedCrown","RadiantRelic","ExclusiveCustomization"]},
      {name: "Neon Fern",hp: 58,lvl: 8,xp: [52,68],gold: 35,streak: 2,board: [["Lillia19",3,2,[]],["Neeko19",27,2,[]],["Gragas19",2,2,[]],["Evelynn19",10,2,[]],["Kaisa19",21,2,[]],["19_Ahri",26,2,["VoidStaff","BlueBuff","SpearOfShojin"]],["Leona19",4,1,["BrambleVest","ProtectorsVow"]],["Lux19",22,2,[]]],champBench: [["Gragas19",0,1,[]],["Lux19",1,1,[]],["Neeko19",2,1,[]]],bench: ["Component_ChainVest"],augs: ["KDA19_RunningWild","QuickStreaks","ComponentQuest"]},
      {name: "robinsongz",you: true},
      {name: "Spatula Sam",hp: 45,lvl: 7,xp: [30,60],gold: 22,streak: 1,board: [["Lucian19",27,2,[]],["Senna19",21,2,[]],["Wukong19",3,2,["BrambleVest","DragonsClaw"]],["Xayah19",26,2,["JeweledGauntlet","Morellonomicon","ArchangelsStaff"]],["Galio19",2,1,[]],["Jinx19",22,1,[]],["Tristana19",25,1,[]]],champBench: [["Lucian19",0,1,[]],["Galio19",1,1,[]]],augs: ["CasterApprentice","ClearMind","HoldTheLine"]},
      {name: "TooOldF0rThis",hp: null,lvl: 8,xp: null,gold: null,streak: null,board: [["KSante19",1,2,["Crownguard"]],["Yone19",2,1,[]],["Garen19",3,1,[]],["Viego19",4,1,[]],["Leona19",5,2,["WarmogsArmor","Crownguard"]],["Malzahar19",21,2,[]],["Alune19",24,1,["RedBuff"]],["19_Ahri",27,2,["SpearOfShojin","VoidStaff","RabadonsDeathcap"]]],augs: ["BodyguardTraining","JeweledLotus_II",13],spotlight: 27,fight: true},
      {name: "Gold Cup",hp: 31,lvl: 8,xp: [0,68],gold: 38,streak: -5,board: [["Elise19",3,2,[]],["Yunara19",27,2,[]],["Annie19",2,2,[]],["Lux19",21,2,[]],["Briar19",10,2,[]],["Aurora19",26,1,["BlueBuff"]],["Shyvana19",4,1,["DragonsClaw","Crownguard","WarmogsArmor"]],["Jinx19",22,2,["InfinityEdge","HandOfJustice","KrakensFury"]]],champBench: [["Elise19",0,1,[]],["Aurora19",1,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["StaffSmith1","TimeSkip","IonicSpark19_OurHeartsAligned"]},
      {name: "gg no re",hp: 29,lvl: 8,xp: [32,68],gold: 1,streak: -3,board: [["Camille19",10,2,[]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,2,[]],["Yorick19",4,1,["BrambleVest","SpiritVisage"]],["Vayne19",26,2,["InfinityEdge","GuinsoosRageblade","KrakensFury"]],["Locke19",9,2,[]]],champBench: [["Olaf19",0,1,[]],["Locke19",1,1,[]],["Yorick19",2,1,[]],["Varus19",3,1,[]]],bench: ["Component_RecurveBow"],augs: ["19_DemonVisionCirclet","Recombobulator","BodyguardTraining"]},
    ],
  },
  {
    id: "p-k3soju-5-5", arc: 5, stage: "5-5", q: "Level 10 or roll?",
    hud: {hp: null,gold: 15,lvl: 9,streak: null,xp: [56,68]},
    board: [["Ekko19",0,2,[]],["Shyvana19",1,1,[]],["Vi19",2,2,[]],["Wukong19",4,2,["AdaptiveHelm","GargoyleStoneplate","SpiritVisage"]],["Nunu19",16,1,[]],["LeeSin19",18,2,["Heavenscale19_DangerousItem","Bloodthirster"]],["MissFortune19",21,1,[]],["Janna19",26,2,["Heavenscale19_HeavenlyPrayer","SpearOfShojin","Artifact_GamblersBlade"]],["Xayah19",27,2,["LastWhisper","GuinsoosRageblade","KrakensFury"]]],
    champBench: [["Rell19",0,1,[]],["Shyvana19",1,1,[]]],
    bench: [], augs: ["AllThatShimmers","18_FOURcing","Ascension"],
    shop: ["Nunu19","Shyvana19","Wukong19","Xayah19","Ekko19"],
    pro: {preset: "g08_5-5_soju_vs_cheche",player: "VIT k3soju",vod: "https://www.twitch.tv/videos/2949325636?t=1h48m20s"},
    choices: [
      {label: "Level to 10 next round",detail: "Room for Rell before the final fights",icon: {t: "g",k: "level"},nash: 57,probs: [14,22,23,20,12,6,2,1],why: "A tenth slot fits Rell without selling a 2★, and k3soju's 6-2 board is level 10 with Rell added and Shyvana and Nunu at 2★."},
      {label: "Roll 15 for Shyvana and Nunu",detail: "Two 1★ frontliners to fix",icon: {t: "champ",k: "Shyvana19"},nash: 37,probs: [14,21,23,20,13,6,2,1],why: "15 gold at level 9 can find one upgrade; σ* takes it over a third of the time when the board must win now."},
      {label: "Hold and build interest",detail: "Bank toward 50",icon: {t: "g",k: "hold"},nash: 6,probs: [10,16,21,21,16,10,4,2],why: "Interest at 15 gold is small in a lobby that's eliminating players."},
    ],
    lobby: [
      {name: "gg no re",hp: 50,lvl: 8,xp: [2,68],gold: 31,streak: 3,board: [["Lulu19",27,2,[]],["RenataGlasc19",21,2,[]],["Syndra19",26,2,[]],["Viego19",10,2,[]],["19_Ahri",22,1,[]],["Garen19",3,2,["AdaptiveHelm","SpiritVisage","WarmogsArmor"]],["Nidalee19",25,1,["SpearOfShojin","BlueBuff","Morellonomicon"]],["Lillia19",2,2,[]]],champBench: [["19_Ahri",0,1,[]]],bench: ["Consumable_ChampionDuplicator"],augs: ["Choreographer19_DanceParty","WorldTour","StandUnited"]},
      {name: "Starlit Owl",hp: 37,lvl: 9,xp: [50,68],gold: 43,streak: 6,board: [["Lillia19",3,2,[]],["Neeko19",27,2,[]],["Gragas19",2,2,[]],["Evelynn19",10,2,[]],["Kaisa19",21,2,[]],["19_Ahri",26,2,[]],["Leona19",4,1,["AdaptiveHelm","ProtectorsVow","Crownguard"]],["AkaliKDA19",9,1,["JeweledGauntletRadiant","TitansResolve","Bloodthirster"]],["Lux19",22,2,[]]],champBench: [["Evelynn19",0,1,[]],["Gragas19",1,1,[]],["Leona19",2,1,[]]],augs: ["KDA19_RunningWild","19_KDACrown","SalvageBin"]},
      {name: "Quiet Carry",hp: 31,lvl: 9,xp: [54,68],gold: 29,streak: 1,board: [["Camille19",10,2,[]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,2,[]],["Yorick19",4,2,["AdaptiveHelm","WarmogsArmor","DragonsClaw"]],["Vayne19",26,1,[]],["Locke19",9,2,["Bloodthirster"]],["Pyke19",11,2,["Artifact_RapidFireCannon","Quicksilver","Deathblade"]]],champBench: [["Gnar19",0,1,[]]],augs: ["DemonVision19_RockAllNite","TimeSkip","PandorasItemsI"]},
      {name: "VIT k3soju",you: true},
      {name: "Treble Clef",hp: 21,lvl: 9,xp: [56,68],gold: 0,streak: -2,board: [["Elise19",3,2,[]],["Sett19",2,2,[]],["Illaoi19",4,1,[]],["Galio19",1,2,[]],["Swain19",5,2,[]],["Mel19",27,2,["VoidStaff","SpearOfShojin","RabadonsDeathcap"]],["Shyvana19",0,2,["Crownguard"]],["Rell19",6,1,["SpiritVisage","BrambleVest","DragonsClaw"]],["Annie19",10,2,[]]],champBench: [["Swain19",0,1,[]]],bench: ["Component_TearOfTheGoddess","Consumable_ChampionDuplicator"],augs: ["19_ArcanistCrown","Staffsmith","FocusedFire"]},
      {name: "Cheche",hp: null,lvl: 8,xp: null,gold: null,streak: null,board: [["KSante19",8,2,[]],["Nasus19",10,2,["GargoyleStoneplate","SpiritVisage","ProtectorsVow"]],["Galio19",11,2,[]],["Thresh19",17,2,["Quicksilver"]],["Vladimir19",18,2,[]],["Lucian19",21,2,[]],["Mel19",24,2,["BlueBuff","VoidStaff","GiantSlayer"]],["Jhin19",27,2,["InfinityEdge","KrakensFury","HextechGunblade"]]],augs: ["AllThatShimmers","ExclusiveCustomization","HealingOrbsII"],fight: true},
      {name: "Neon Fern",hp: 18,lvl: 8,xp: [56,68],gold: 22,streak: -2,board: [["Katarina19",10,2,[]],["Nasus19",3,2,[]],["RenataGlasc19",27,2,[]],["Samira19",21,2,[]],["Thresh19",2,1,["GargoyleStoneplate","Crownguard","BrambleVest"]],["Jhin19",26,1,["Artifact_StatikkShiv","HandOfJustice","InfinityEdge"]],["Viego19",9,2,[]],["Yone19",11,1,[]]],champBench: [["RenataGlasc19",0,1,[]]],bench: ["Component_RecurveBow"],augs: ["19_VirtuososCrown","19_VirtuososCirclet","Classical19_CombatAugment"]},
      {name: "Pocket Aces",hp: 12,lvl: 9,xp: [60,68],gold: 5,streak: -2,board: [["Yunara19",27,2,[]],["Ziggs19",21,2,[]],["Ashe19",26,2,[]],["Jax19",10,2,[]],["Bard19",22,2,[]],["Kayle19",25,1,[]],["Locke19",9,2,["HandOfJustice"]],["Zeri19",23,1,["SpearOfShojin","BlueBuff","JeweledGauntlet"]],["Vi19",11,1,["Deathblade","Bloodthirster","SteraksGage"]]],champBench: [["Kayle19",0,1,[]],["Jax19",1,1,[]],["Bard19",2,1,[]]],bench: ["Consumable_ItemRemover"],augs: ["19_SwiftstrikerCrown","SwordOverflow","TradeSector"]},
    ],
  },
  {
    id: "p-setsuko-6-5", arc: 5, stage: "6-5", q: "Where do the Vaynes go?",
    hud: {hp: null,gold: 4,lvl: 9,streak: null,xp: [20,68]},
    board: [["Zac19",1,2,["Crownguard","GargoyleStoneplate","SpiritVisage"]],["Yorick19",2,2,["Evenshroud","ProtectorsVow","WarmogsArmor"]],["Gnar19",3,2,[]],["Olaf19",4,2,[]],["Braum19",5,2,[]],["Vayne19",21,2,["InfinityEdge","LastWhisper","IllBeats19_Emblem"]],["Vayne19",22,2,["GuinsoosRageblade","HextechGunblade","InfinityEdge"]],["TwistedFate19",23,2,[]],["Draven19",24,2,["SpearOfShojin"]]],
    champBench: [["Vayne19",0,1,[]],["Locke19",1,1,[]]],
    bench: [], augs: ["GoldDestiny","SoloPlate","TheDropGold","HoldTheLine"],
    shop: ["Yorick19","Braum19","Draven19","Gnar19","TwistedFate19"],
    pro: {preset: "g03_6-5_setsuko_vs_maestro",player: "VIT setsuko",vod: "https://www.twitch.tv/videos/2949972026?t=8h3m20s"},
    choices: [
      {label: "Both Vaynes in the left corner",detail: "Behind the Zac and Yorick wall, as fought",icon: {t: "champ",k: "Vayne19"},nash: 48,probs: [16,23,24,19,11,5,1,1],why: "Stacked Vaynes share one Zac and Yorick wall, so neither faces divers alone; this is setsuko's board as fought."},
      {label: "Split them to opposite corners",detail: "One Vayne each side of Draven and Twisted Fate",icon: {t: "g",k: "position"},nash: 44,probs: [16,23,23,19,11,5,2,1],why: "Split corners dodge a single area hit; against this lobby it's worth almost the same."},
      {label: "Move Draven up to screen",detail: "Draven into the second row",icon: {t: "champ",k: "Draven19"},nash: 8,probs: [11,17,22,21,15,9,4,1],why: "Hold the Line rewards back-row units behind frontliners; moving Draven forward wastes it."},
    ],
    lobby: [
      {name: "Hex Appeal",hp: 32,lvl: 9,xp: [8,68],gold: 24,streak: 2,board: [["Camille19",10,2,[]],["Olaf19",3,2,[]],["Varus19",27,2,[]],["Gnar19",21,2,[]],["Swain19",2,3,[]],["Yorick19",4,2,["BrambleVest","WarmogsArmor","ProtectorsVow"]],["Vayne19",26,2,["LastWhisper","GiantSlayer","KrakensFury"]],["Locke19",9,2,[]],["Pyke19",11,1,["Artifact_InfinityForce","InfinityEdge","EdgeOfNight"]]],champBench: [["Camille19",0,1,[]],["Locke19",1,1,[]]],augs: ["19_DemonVisionCrown","DeadlierCaps","LivingForge"]},
      {name: "Sixth Sense",hp: 27,lvl: 9,xp: [22,68],gold: 10,streak: 5,board: [["Lucian19",27,2,[]],["Bard19",21,2,[]],["Galio19",3,2,["Evenshroud","SpiritVisage","ProtectorsVow"]],["Braum19",2,1,[]],["Illaoi19",4,2,[]],["Draven19",26,2,[]],["Yuumi19",22,1,["RabadonsDeathcap","SpearOfShojin","BlueBuff"]],["Senna19",25,2,[]],["MissFortune19",23,2,["Morellonomicon","VoidStaff","NashorsTooth"]]],augs: ["ComponentQuest","WorldTour","TheTower"]},
      {name: "VIT setsuko",you: true},
      {name: "Fast Eight",hp: 25,lvl: 10,xp: null,gold: 4,streak: -5,board: [["Taric19",3,2,[]],["Zoe19",27,2,[]],["Ashe19",21,2,[]],["Renekton19",2,2,[]],["Syndra19",26,2,[]],["Zac19",4,1,["Evenshroud","Crownguard","AdaptiveHelm"]],["Graves19",10,1,["SteraksGage","TitansResolve"]],["Taliyah19",22,1,["Artifact_LichBane","BlueBuff","NashorsTooth"]],["Galio19",1,2,[]],["Swain19",5,2,[]]],bench: ["Component_GiantsBelt"],augs: ["PlotArmor","FrontlineFoundation","MagicRoll"]},
      {name: "maestropical",hp: null,lvl: 9,xp: null,gold: null,streak: null,board: [["Leona19",1,2,["ProtectorsVow","IonicSpark"]],["Vi19",2,2,[]],["KSante19",3,2,[]],["Lillia19",4,2,[]],["Jax19",5,3,["Bloodthirster","SpearOfShojin","Quicksilver"]],["Nasus19",6,3,["Crownguard","GargoyleStoneplate","SpiritVisage"]],["Nidalee19",25,2,["Swiftstriker19_Emblem","Bloodthirster"]],["Kennen19",26,2,[]],["RenataGlasc19",27,3,["HextechGunblade","Morellonomicon","RabadonsDeathcap"]]],augs: ["ChampionAirdrop","CelestialBlessingII","WandOverflow"],fight: true},
      {name: "Lunar Toast",hp: 21,lvl: 8,xp: [32,68],gold: 6,streak: -3,board: [["Kayn19",10,2,[]],["Sett19",3,2,[]],["Ezreal19",27,2,[]],["KSante19",2,2,[]],["Alune19",21,2,["Artifact_InfinityForce","ArchangelsStaff","Morellonomicon"]],["Yone19",9,2,["TitansResolve","Bloodthirster","SteraksGage"]],["Leona19",4,1,["AdaptiveHelm","ProtectorsVow","Crownguard"]],["Lillia19",1,2,[]]],champBench: [["Lillia19",0,1,[]]],bench: ["Component_NeedlesslyLargeRod"],augs: ["19_HeartsteelCrown","Augment19_Heartsteel_BigSolo","TankApprentice"]},
      {name: "Cosmic Pengu",hp: 0,lvl: 7,xp: null,gold: 0,streak: null,board: []},
      {name: "Little Legend",hp: 0,lvl: 7,xp: null,gold: 0,streak: null,board: []},
    ],
  },
  ];

  /* ---------------------------------------------------------------------------------------------
     Pure logic below: no DOM. Shared by daily.js in the browser and by Node checks.
     --------------------------------------------------------------------------------------------- */

  var EPOCH = [2026, 11, 10];                 // local date of DAILY #001 (month is 0-based)
  var GLYPHS = ["roll", "level", "hold", "position"];
  var REF_RE = /^[A-Za-z0-9_+\-]{1,80}$/;
  /* Set 19 progression, from solvers/data/set19_schema.json */
  var XP_TO_NEXT = [0, 2, 2, 6, 10, 20, 36, 60, 68, 68];   // index = current level; level 10 is the cap
  var SHOP_ODDS = [[100, 0, 0, 0, 0], [100, 0, 0, 0, 0], [75, 25, 0, 0, 0], [55, 30, 15, 0, 0], [45, 33, 20, 2, 0],
    [30, 40, 25, 5, 0], [16, 30, 43, 10, 1], [15, 20, 32, 30, 3], [10, 17, 25, 33, 15], [5, 10, 20, 40, 25]];   // index = level - 1
  var BAG = [30, 25, 18, 10, 9];              // copies of each champion in the shared pool, by shop tier (bag_sizes)
  var BENCH_SLOTS = 9;
  var NAME_RE = /^[^\u0000-\u001f<>]{1,24}$/;
  /* traits with count_star_levels: K/DA counts the star levels of its distinct champions, not the champions */
  var STAR_TRAITS = { 24: 1 };
  /* level-gated unlocks (unlock_rule.threshold): the champion never shows in a shop below this level */
  var UNLOCK_LVL = { 50: 7, 51: 7, 56: 7, 57: 7, 63: 7, 66: 7, 70: 7, 82: 7, 88: 8, 92: 9, 93: 10 };
  /* team size: Cursed Crown (max_team_size_bonus 2); Tactician's Cape, Crown and Shield (bonus_team_size 1) on a fielded unit */
  var TEAM_AUGS = { 339: 2 };
  var TEAM_ITEMS = { 129: 1, 130: 1, 131: 1 };
  /* Spot Check never offers or scores augments (Riot's Red Lines): a question or line that names one is refused */
  var AUG_WORDS = /\baugment|\bprismatic\b|\bsilver augment|\bgold augment/i;
  /* keys that would reach Object.prototype if a pack were ever copied into a plain object */
  var RESERVED = ["__proto__", "constructor", "prototype"];

  function pad(n, w) { n = String(n); while (n.length < w) n = "0" + n; return n; }

  /* ---- catalog lookups: a reference is a schema id (number) or an api name, with or without DA_ ---- */
  function index(list) {
    var map = Object.create(null), dup = Object.create(null);
    list.forEach(function (row, id) {
      [row[0], row[0].replace(/^DA_/, "")].forEach(function (k) {
        if (k in map && map[k] !== id) dup[k] = true; else map[k] = id;
      });
    });
    return { map: map, dup: dup };
  }
  var IDX = { champs: index(CATALOG.champs), items: index(CATALOG.items), augs: index(CATALOG.augs) };

  /* -> id, -1 when unknown, -2 when the api name is ambiguous in the schema */
  function ref(kind, r) {
    var list = CATALOG[kind];
    if (typeof r === "number") return r === Math.floor(r) && r >= 0 && r < list.length ? r : -1;
    if (typeof r !== "string" || !REF_RE.test(r)) return -1;
    if (IDX[kind].dup[r]) return -2;
    return r in IDX[kind].map ? IDX[kind].map[r] : -1;
  }
  function champ(r) {
    var id = ref("champs", r); if (id < 0) return null;
    var c = CATALOG.champs[id];
    return { id: id, api: c[0], name: c[1], cost: c[2], traits: c[3], tier: shopTier(c[2]), unlock: UNLOCK_LVL[id] || 1,
      icon: "icons/champs/" + pad(id, 2) + "_" + c[0] + ".webp" };
  }
  /* shop_tier: the 7-cost headliners roll in the 5-cost tier and share its bag size */
  function shopTier(cost) { return cost >= 5 ? 5 : cost; }
  function item(r) {
    var id = ref("items", r); if (id < 0) return null;
    var c = CATALOG.items[id];
    return { id: id, api: c[0], name: c[1], kind: c[2], trait: c.length > 3 ? c[3] : -1, icon: "icons/items/" + pad(id, 3) + "_" + c[0] + ".webp" };
  }
  function aug(r) {
    var id = ref("augs", r); if (id < 0) return null;
    var c = CATALOG.augs[id];
    return { id: id, api: c[0], name: c[1], tier: c[2] };
  }

  /* ---- numbers: probabilities are integer percents, so AVP is exact in hundredths ---- */
  function stats(probs) {
    var avp100 = 0, top4 = 0;
    for (var i = 0; i < 8; i++) { avp100 += (i + 1) * probs[i]; if (i < 4) top4 += probs[i]; }
    return { avp100: avp100, avp: avp100 / 100, top4: top4, first: probs[0] };
  }
  function isInt(n) { return typeof n === "number" && isFinite(n) && Math.floor(n) === n; }
  function sum(a) { return a.reduce(function (s, v) { return s + v; }, 0); }

  /* ---- validation: returns a list of problems (empty = valid). Used on the pool, on live packs and on
     saved model runs, so it never throws: a field of the wrong type is a problem, not a crash.
     ctx.presets (optional): the solver's pro_presets.json list; a pro spot must then name a preset in it
     and show one side of that fight exactly (see presetMismatch). ---- */
  function validateSpot(s, ctx) {
    try { return checkSpot(s, ctx); } catch (err) { return [((s && typeof s.id === "string" && s.id) || "?") + ": malformed (" + (err && err.message) + ")"]; }
  }
  function arr(x) { return Array.isArray(x) ? x : []; }
  /* the path of the first own key named __proto__, constructor or prototype anywhere inside x, or "" */
  function reservedPath(x, path, depth) {
    if (!x || typeof x !== "object") return "";
    if ((depth || 0) > 12) return (path || "$") + " (nested too deep)";
    var keys = Object.keys(x);
    // JSON.parse makes "__proto__" an own key, but Object.keys may still skip it on some engines
    if (Object.prototype.hasOwnProperty.call(x, "__proto__") && keys.indexOf("__proto__") < 0) keys.push("__proto__");
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], at = (path || "$") + (Array.isArray(x) ? "[" + k + "]" : "." + k);
      if (RESERVED.indexOf(k) >= 0) return at;
      var deeper = reservedPath(x[k], at, (depth || 0) + 1);
      if (deeper) return deeper;
    }
    return "";
  }
  function checkSpot(s, ctx) {
    if (!s || typeof s !== "object" || Array.isArray(s)) return ["spot is not an object"];
    var e = [], where = typeof s.id === "string" && RESERVED.indexOf(s.id) < 0 ? s.id : "?";
    function bad(m) { e.push(where + ": " + m); }
    var rk = reservedPath(s);
    if (rk) { bad("reserved key " + rk); return e; }
    if (typeof s.id !== "string" || !/^[a-z0-9-]{2,40}$/.test(s.id) || RESERVED.indexOf(s.id) >= 0) bad("id");
    if (s.arc === "augment") bad("arc: augment spots are not allowed");
    else if (!isInt(s.arc) || s.arc < 1 || s.arc > 5) bad("arc");
    if (typeof s.q === "string" && AUG_WORDS.test(s.q)) bad("question: augment choices are not allowed");
    if (typeof s.stage !== "string" || !/^[1-7]-[1-7]$/.test(s.stage)) bad("stage");
    if (typeof s.q !== "string" || !s.q.trim() || s.q.length > 48) bad("question");
    var h = s.hud && typeof s.hud === "object" ? s.hud : {};
    if (!(h.hp === null || (isInt(h.hp) && h.hp >= 1 && h.hp <= 100))) bad("hud.hp");
    if (!isInt(h.gold) || h.gold < 0 || h.gold > 300) bad("hud.gold");
    if (!isInt(h.lvl) || h.lvl < 1 || h.lvl > 10) bad("hud.lvl");
    if (!(h.streak === null || (isInt(h.streak) && Math.abs(h.streak) <= 15))) bad("hud.streak");
    if (!Array.isArray(s.board) || !s.board.length || s.board.length > 12) bad("board size");
    var slots = checkUnits(s.board, "unit ", 27, bad);
    checkSummons(s.summons, slots, "", bad);
    checkXp(h.xp, h.lvl, "hud.", bad);
    if (s.champBench != null) {
      if (!Array.isArray(s.champBench) || s.champBench.length > BENCH_SLOTS) bad("champBench");
      else checkUnits(s.champBench, "bench unit ", BENCH_SLOTS - 1, bad);
    }
    checkCap(s.board, h.lvl, s.augs, "", bad);
    checkTriples(s.board, s.champBench, "", bad);
    if (!Array.isArray(s.bench) || s.bench.length > 10) bad("bench");
    else s.bench.forEach(function (it) { if (!item(it)) bad("bench item " + String(it)); });
    if (!Array.isArray(s.augs) || s.augs.length > 4) bad("augments");
    else s.augs.forEach(function (a) { if (!aug(a)) bad("augment " + String(a)); });
    if (s.shop != null) {
      if (!Array.isArray(s.shop) || s.shop.length !== 5) bad("shop");
      else s.shop.forEach(function (r, i) {
        if (r === null) return;
        var c = champ(r);
        if (!c) bad("shop " + i + " champion " + String(r));
        else if (isInt(h.lvl) && c.unlock > h.lvl) bad("shop " + i + " " + c.name + " unlocks at level " + c.unlock);
      });
    }
    if (s.lobby != null) checkLobby(s.lobby, s, bad);
    checkBag(s, bad);
    var c = s.choices;
    if (!Array.isArray(c) || c.length < 2 || c.length > 4) { bad("choices"); return e; }
    var nash = [];
    c.forEach(function (ch, i) {
      var w = "choice " + i + " ";
      if (!ch || typeof ch !== "object" || Array.isArray(ch)) { bad(w + "shape"); return; }
      ["label", "detail", "why"].forEach(function (k) { if (typeof ch[k] !== "string" || !ch[k].trim() || ch[k].length > 160) bad(w + k); });
      if ((typeof ch.label === "string" && AUG_WORDS.test(ch.label)) || (typeof ch.detail === "string" && AUG_WORDS.test(ch.detail)) || ch.augment != null || ch.aug != null)
        bad(w + "is an augment: augment choices are not allowed");
      if (!isInt(ch.nash) || ch.nash < 0 || ch.nash > 100) bad(w + "nash");
      nash.push(ch.nash);
      if (!Array.isArray(ch.probs) || ch.probs.length !== 8 || !ch.probs.every(function (p) { return isInt(p) && p >= 0 && p <= 100; })) bad(w + "probs");
      else if (sum(ch.probs) !== 100) bad(w + "probs sum " + sum(ch.probs));
      var ic = ch.icon;
      if (ic != null) {
        if (typeof ic !== "object") bad(w + "icon");
        else if (ic.t === "aug") bad(w + "icon is an augment: augment choices are not allowed");
        else if (ic.t === "item") { if (!Array.isArray(ic.k) || !ic.k.length || ic.k.length > 2 || !ic.k.every(function (k) { return item(k); })) bad(w + "icon items"); }
        else if (ic.t === "champ") { if (!champ(ic.k)) bad(w + "icon champion " + ic.k); }
        else if (ic.t === "g") { if (GLYPHS.indexOf(ic.k) < 0) bad(w + "icon glyph " + ic.k); }
        else bad(w + "icon type");
      }
    });
    if (nash.every(isInt) && sum(nash) !== 100) bad("σ* sums to " + sum(nash));
    // lines tied for the top weight are allowed: σ* plays each of them and each scores Optimal
    if ((s.arc === 5) !== (s.pro != null)) bad(s.arc === 5 ? "pro: an arc 5 spot needs its VOD preset" : "pro: only arc 5 spots come from a VOD");
    if (s.pro != null) {
      var p = s.pro;
      if (!p || typeof p !== "object") { bad("pro"); return e; }
      if (typeof p.preset !== "string" || !/^[A-Za-z0-9_.-]{1,80}$/.test(p.preset)) bad("pro.preset");
      else if (ctx && ctx.presets) {
        var pre = presetById(ctx.presets, p.preset);
        if (!pre) bad("pro.preset " + p.preset + " is not in pro_presets.json");
        else if (!e.length) {
          // "Inspect in Solvers" opens the preset's fight, so the board shown must be one side of it
          var why = presetMismatch(s, pre);
          if (why) bad("pro.preset " + p.preset + ": " + why);
        }
      }
      if (typeof p.player !== "string" || !p.player.trim() || p.player.length > 40) bad("pro.player");
      if (p.vod != null && (typeof p.vod !== "string" || !/^https:\/\/www\.twitch\.tv\/videos\/\d+(\?t=[0-9hms]+)?$/.test(p.vod))) bad("pro.vod");
    }
    return e;
  }

  /* A list of [champion, slot 0-maxSlot, star, [items]] (a board or a champion bench); returns the slots used. */
  function checkUnits(list, w, maxSlot, bad) {
    var slots = {};
    arr(list).forEach(function (u, i) {
      if (!Array.isArray(u) || u.length !== 4) { bad(w + i + " shape"); return; }
      if (!champ(u[0])) bad(w + i + " champion " + String(u[0]));
      if (!isInt(u[1]) || u[1] < 0 || u[1] > maxSlot || slots[u[1]]) bad(w + i + " slot " + String(u[1]));
      slots[u[1]] = 1;
      if (!isInt(u[2]) || u[2] < 1 || u[2] > 3) bad(w + i + " star");
      if (!Array.isArray(u[3]) || u[3].length > 3) bad(w + i + " items");
      else u[3].forEach(function (it) { if (!item(it)) bad(w + i + " item " + String(it)); });
    });
    return slots;
  }
  /* the board fits the player's team size: level plus Cursed Crown and fielded Tactician's items */
  function checkCap(board, lvl, augs, w, bad) {
    if (!Array.isArray(board) || !isInt(lvl)) return;
    var cap = teamCap(lvl, augs, board);
    if (board.length > cap) bad(w + "board has " + board.length + " units, over the team size of " + cap);
  }
  /* three copies of one champion at one star level always combine, wherever they sit (board or bench) */
  function checkTriples(board, bench, w, bad) {
    var n = Object.create(null);
    arr(board).concat(arr(bench)).forEach(function (u) {
      if (!Array.isArray(u) || !isInt(u[2]) || u[2] < 1 || u[2] > 2) return;
      var c = champ(u[0]); if (!c) return;
      var k = c.id + "@" + u[2];
      n[k] = (n[k] || 0) + 1;
      if (n[k] === 3) bad(w + "three " + u[2] + "★ " + c.name + " would have combined");
    });
  }
  /* copies one unit holds out of the shared pool */
  function copiesOf(star) { return star === 3 ? 9 : star === 2 ? 3 : 1; }
  /* every copy held by anyone in the lobby, plus the five in your shop, comes out of one bag per champion */
  function checkBag(s, bad) {
    var held = Object.create(null);
    var add = function (list) { arr(list).forEach(function (u) { if (!Array.isArray(u) || !isInt(u[2]) || u[2] < 1 || u[2] > 3) return; var c = champ(u[0]); if (c) held[c.id] = (held[c.id] || 0) + copiesOf(u[2]); }); };
    add(s.board); add(s.champBench);
    arr(s.shop).forEach(function (r) { var c = r === null ? null : champ(r); if (c) held[c.id] = (held[c.id] || 0) + 1; });
    arr(s.lobby).forEach(function (p) { if (p && typeof p === "object" && p.you !== true) { add(p.board); add(p.champBench); } });
    Object.keys(held).forEach(function (id) {
      var c = champ(+id), size = BAG[c.tier - 1];
      if (held[id] > size) bad("the lobby holds " + held[id] + " copies of " + c.name + ", but the bag has " + size);
    });
  }
  function checkSummons(list, slots, w, bad) {
    if (list == null) return;
    if (!Array.isArray(list) || list.length > 6) { bad(w + "summons"); return; }
    list.forEach(function (m, i) {
      if (!Array.isArray(m) || m.length !== 3 || typeof m[0] !== "string" || !/^[A-Za-z0-9 '&.-]{1,24}$/.test(m[0])) { bad(w + "summon " + i + " shape"); return; }
      if (!isInt(m[1]) || m[1] < 0 || m[1] >= CATALOG.traits.length) bad(w + "summon " + i + " trait");
      if (!isInt(m[2]) || m[2] < 0 || m[2] > 27 || slots[m[2]]) bad(w + "summon " + i + " slot " + String(m[2]));
      slots[m[2]] = 1;
    });
  }
  /* xp is [xp into this level, XP_TO_NEXT[lvl]]; null when unknown, and always null at level 10. Left out is fine. */
  function checkXp(xp, lvl, w, bad) {
    if (xp === undefined) return;
    if (lvl === 10) { if (xp !== null) bad(w + "xp: level 10 has no XP bar"); return; }
    if (xp === null) return;
    if (!Array.isArray(xp) || xp.length !== 2 || !isInt(xp[0]) || !isInt(xp[1]) || !isInt(lvl) || lvl < 1 || lvl > 9 ||
      xp[1] !== XP_TO_NEXT[lvl] || xp[0] < 0 || xp[0] >= xp[1]) bad(w + "xp " + JSON.stringify(xp) + " at level " + lvl);
  }
  /* The 8-player scoreboard: the player once (you: true, everything else read from the spot), then opponents. */
  function checkLobby(list, s, bad) {
    if (!Array.isArray(list) || list.length < 2 || list.length > 8) { bad("lobby size"); return; }
    var names = Object.create(null), yous = 0, fights = 0;
    list.forEach(function (p, i) {
      var w = "lobby " + i + " ";
      if (!p || typeof p !== "object" || Array.isArray(p)) { bad(w + "shape"); return; }
      if (typeof p.name !== "string" || !p.name.trim() || !NAME_RE.test(p.name)) bad(w + "name");
      else if (names[p.name.toLowerCase()]) bad(w + "duplicate name"); else names[p.name.toLowerCase()] = 1;
      if (p.you != null && p.you !== true) bad(w + "you");
      if (p.fight != null && p.fight !== true) bad(w + "fight");
      if (p.you === true) { yous++; if (p.fight === true) bad(w + "you can't fight yourself"); if (p.spotlight != null) bad(w + "spotlight"); return; }
      if (p.fight === true) fights++;
      if (!(p.hp === null || (isInt(p.hp) && p.hp >= 0 && p.hp <= 100))) bad(w + "hp");
      if (!isInt(p.lvl) || p.lvl < 1 || p.lvl > 10) bad(w + "lvl");
      checkXp(p.xp, p.lvl, w, bad);
      if (!(p.gold == null || (isInt(p.gold) && p.gold >= 0 && p.gold <= 300))) bad(w + "gold");
      if (!(p.streak == null || (isInt(p.streak) && Math.abs(p.streak) <= 15))) bad(w + "streak");
      var out = p.hp === 0;
      if (!Array.isArray(p.board) || p.board.length > 12 || (!out && !p.board.length) || (out && p.board.length)) bad(w + "board size");
      var slots = checkUnits(p.board, w + "unit ", 27, bad);
      checkSummons(p.summons, slots, w, bad);
      // spotlight: the board slot of the unit the preset puts in the spotlight (preset choices.spotlight_slot)
      if (p.spotlight != null && (!isInt(p.spotlight) || !arr(p.board).some(function (u) { return Array.isArray(u) && u[1] === p.spotlight; })))
        bad(w + "spotlight " + String(p.spotlight) + " is not one of its units");
      if (p.champBench != null) {
        if (!Array.isArray(p.champBench) || p.champBench.length > BENCH_SLOTS) bad(w + "champBench");
        else checkUnits(p.champBench, w + "bench unit ", BENCH_SLOTS - 1, bad);
      }
      checkCap(p.board, p.lvl, p.augs, w, bad);
      checkTriples(p.board, p.champBench, w, bad);
      if (p.bench != null) {
        if (!Array.isArray(p.bench) || p.bench.length > 10) bad(w + "bench");
        else p.bench.forEach(function (it) { if (!item(it)) bad(w + "bench item " + String(it)); });
      }
      if (p.augs != null) {
        if (!Array.isArray(p.augs) || p.augs.length > 4) bad(w + "augments");
        else p.augs.forEach(function (a) { if (!aug(a)) bad(w + "augment " + String(a)); });
      }
    });
    if (yous !== 1) bad("lobby needs the player exactly once");
    if (fights > 1) bad("lobby has more than one fight opponent");
    if (fights && s.pro == null) bad("lobby: only a VOD spot knows who it is fighting");
  }

  /* Why a (structurally valid) spot isn't one side of preset pre, or "" when it is: the same units
     (champion, slot, star, items in order), the same augments, the same trait summons and the same level.
     A spot with a lobby must then mark the other side as its fight opponent: the same name, units, augments,
     summons and level, and the same spotlight unit when the preset records one. A spot without a lobby (a
     pack written before lobbies) only has to match its own side. */
  function presetMismatch(s, pre) {
    var sides = [pre.board_a, pre.board_b];
    if (!sides.some(function (b) { return b && typeof b === "object"; })) return "preset has no boards";
    var mine = sideOf(s.board, s.augs, s.summons, s.hud.lvl), best = "";
    for (var i = 0; i < 2; i++) {
      if (!sides[i] || typeof sides[i] !== "object") continue;
      var why = sideDiff(mine, sides[i]);
      if (why === "units") { best = best || "units differ from both sides"; continue; }
      if (why) return why + " differ from the matching side";
      if (s.lobby == null) return "";
      var fight = null;
      arr(s.lobby).forEach(function (p) { if (p && p.fight === true) fight = p; });
      var otherSide = sides[1 - i], otherName = i === 0 ? pre.team_b_name : pre.team_a_name;
      if (!otherSide || typeof otherSide !== "object") return "the preset has no other side for the lobby's fight";
      if (!fight) return "the lobby has no fight opponent (the preset's other side" + (typeof otherName === "string" ? ", " + otherName : "") + ")";
      if (typeof otherName === "string" && fight.name !== otherName) return "the fight opponent is " + fight.name + ", not " + otherName;
      var other = sideDiff(sideOf(fight.board, arr(fight.augs), fight.summons, fight.lvl), otherSide);
      if (other) return "the fight opponent's " + other + " differ from the other side";
      var ch = otherSide.choices && typeof otherSide.choices === "object" ? otherSide.choices : {};
      var want = isInt(ch.spotlight_slot) ? ch.spotlight_slot : null, got = fight.spotlight == null ? null : fight.spotlight;
      if (want !== got) return "the fight opponent's spotlight is " + (got == null ? "missing" : "slot " + got) + ", the preset has " + (want == null ? "none" : "slot " + want);
      return "";
    }
    return best;
  }
  var setKey = function (list) { return list.map(function (x) { return JSON.stringify(x); }).sort().join("|"); };
  function sideOf(board, augs, summons, lvl) {
    return {
      units: setKey(board.map(function (u) { return [champ(u[0]).id, u[1], u[2], u[3].map(function (r) { return item(r).id; })]; })),
      augs: setKey(augs.map(function (a) { return aug(a).id; })),
      summ: setKey(arr(summons).map(function (m) { return [m[0], m[1], m[2]]; })),
      lvl: lvl,
    };
  }
  /* "" when the side matches, else which part differs */
  function sideDiff(mine, b) {
    var bu = setKey(arr(b.units).map(function (u) { return u && typeof u === "object" ? [u.champion_id, u.slot, u.star, arr(u.items)] : null; }));
    if (bu !== mine.units) return "units";
    if (setKey(arr(b.augments)) !== mine.augs) return "augments";
    if (setKey(arr(b.trait_summon_slots).map(function (t) { return t && typeof t === "object" ? [t.name, t.trait_id, t.slot] : null; })) !== mine.summ) return "summons";
    if (isInt(b.level) && b.level !== mine.lvl) return "levels";
    return "";
  }

  function presetById(list, id) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  /* A spot with everything the UI needs resolved and derived. Call only on a valid spot. */
  function derive(s) {
    var choices = s.choices.map(function (ch, i) {
      var st = stats(ch.probs);
      return { i: i, label: ch.label, detail: ch.detail, why: ch.why, icon: ch.icon || null, nash: ch.nash, probs: ch.probs.slice(),
        avp100: st.avp100, avp: st.avp, top4: st.top4, first: st.first };
    });
    var maxNash = Math.max.apply(null, choices.map(function (c) { return c.nash; })), best100 = Infinity, top = -1;
    choices.forEach(function (c, i) {
      if (c.avp100 < best100) best100 = c.avp100;
      // every line tied for the most σ* weight is a top line; the chart's reference is the best-placing one
      if (c.nash === maxNash && (top < 0 || c.avp100 < choices[top].avp100)) top = i;
    });
    choices.forEach(function (c) {
      c.delta100 = c.avp100 - best100;
      c.isTop = c.nash === maxNash;
      c.isOptimal = c.isTop || (c.delta100 <= 6 && c.nash >= 25);
    });
    var mixed = choices.filter(function (c) { return c.isOptimal; }).length > 1;
    // the equilibrium's own placement distribution: each line weighted by how often σ* plays it
    var mix = [0, 0, 0, 0, 0, 0, 0, 0];
    choices.forEach(function (c) { for (var k = 0; k < 8; k++) mix[k] += c.probs[k] * c.nash / 100; });
    var me = player({ name: s.pro ? s.pro.player : "You", you: true, hp: s.hud.hp, lvl: s.hud.lvl, xp: s.hud.xp, gold: s.hud.gold,
      streak: s.hud.streak, board: s.board, summons: s.summons, champBench: s.champBench, bench: s.bench, augs: s.augs });
    var lobby = s.lobby ? s.lobby.map(function (p) { return p.you === true ? Object.assign({}, me, { name: p.name }) : player(p); }) : null;
    return {
      id: s.id, arc: s.arc, stage: s.stage, q: s.q, hud: s.hud, pro: s.pro || null,
      board: me.board, summons: me.summons, champBench: me.champBench, bench: me.bench, augs: me.augs, traits: me.traits,
      xp: me.xp, odds: me.odds, shop: s.shop ? s.shop.map(function (r) { return r === null ? null : champ(r); }) : null,
      me: me, lobby: lobby, fight: lobby ? lobby.filter(function (p) { return p.fight; })[0] || null : null,
      choices: choices, top: top, best100: best100, mixed: mixed, mix: mix,
    };
  }
  function unitOf(u) { return { champ: champ(u[0]), slot: u[1], star: u[2], items: u[3].map(item) }; }
  /* One player's resolved board, bench, rack, augments, traits and level readout. Call only on valid data. */
  function player(p) {
    var lvl = p.lvl, board = arr(p.board);
    return {
      name: p.name, you: p.you === true, fight: p.fight === true, out: p.hp === 0, spotlight: isInt(p.spotlight) ? p.spotlight : null,
      hp: p.hp === undefined ? null : p.hp, gold: p.gold == null ? null : p.gold, streak: p.streak == null ? null : p.streak,
      lvl: lvl, cap: teamCap(lvl, p.augs, board), xp: lvl === 10 ? null : p.xp == null ? null : p.xp.slice(), odds: SHOP_ODDS[lvl - 1].slice(),
      board: board.map(unitOf),
      summons: arr(p.summons).map(function (m) { return { name: m[0], trait: CATALOG.traits[m[1]][0], slot: m[2] }; }),
      champBench: arr(p.champBench).map(unitOf).sort(function (a, b) { return a.slot - b.slot; }),
      bench: arr(p.bench).map(item), augs: arr(p.augs).map(aug), traits: traits(board), strip: traitStrip(board),
    };
  }
  /* XP still needed for the next level and what buying it costs (4 gold buys 4 XP); null at level 10 or unknown. */
  function levelCost(lvl, xp) {
    if (lvl >= 10 || !xp) return null;
    var need = XP_TO_NEXT[lvl] - xp[0];
    return { need: need, gold: Math.ceil(need / 4) * 4 };
  }

  /* Team size: the level, plus Cursed Crown and each Tactician's Cape, Crown or Shield held by a fielded unit. */
  function teamCap(lvl, augs, board) {
    var cap = isInt(lvl) ? lvl : 0;
    arr(augs).forEach(function (r) { var a = aug(r); if (a && TEAM_AUGS[a.id]) cap += TEAM_AUGS[a.id]; });
    arr(board).forEach(function (u) { if (Array.isArray(u)) arr(u[3]).forEach(function (r) { var it = item(r); if (it && TEAM_ITEMS[it.id]) cap += TEAM_ITEMS[it.id]; }); });
    return cap;
  }

  /* The one trait counter (own boards, scouted boards and the Sandbox all use it). Only fielded units count,
     never the bench. Each distinct champion counts once per trait it has, naturally or from an emblem on any
     of its copies (an emblem for a trait the wearer already has adds nothing). A count_star_levels trait
     (K/DA) adds that champion's star level instead of 1: its best star among the copies carrying the trait.
     -> { trait id: count } */
  function traitCount(board) {
    var per = Object.create(null);
    arr(board).forEach(function (u) {
      if (!Array.isArray(u)) return;
      var c = champ(u[0]); if (!c) return;
      var star = isInt(u[2]) && u[2] >= 1 && u[2] <= 3 ? u[2] : 1;
      var m = per[c.id] || (per[c.id] = Object.create(null));
      var give = function (t) { if (!(t in m) || m[t] < star) m[t] = star; };
      c.traits.forEach(give);
      arr(u[3]).forEach(function (r) { var it = item(r); if (it && it.trait >= 0) give(it.trait); });
    });
    var count = Object.create(null);
    Object.keys(per).forEach(function (cid) {
      var m = per[cid];
      Object.keys(m).forEach(function (t) { count[t] = (count[t] || 0) + (STAR_TRAITS[t] ? m[t] : 1); });
    });
    return count;
  }
  /* Active traits against each trait's breakpoints. */
  function traits(board) {
    var count = traitCount(board);
    var out = [];
    Object.keys(count).forEach(function (k) {
      var t = CATALOG.traits[k], bp = t[1], n = count[k], tier = 0;
      if (bp.length < 2) return;                       // unique one-unit traits stay off the strip
      for (var j = 0; j < bp.length; j++) if (n >= bp[j]) tier = j + 1;
      if (tier) out.push({ id: +k, name: t[0], n: n, tier: tier, of: bp.length, bp: bp.slice() });
    });
    return out.sort(function (a, b) { return b.tier / b.of - a.tier / a.of || b.n - a.n; });
  }

  /* The in-game trait column: every trait the board touches, active ones first (tier 1+, highest share of
     its breakpoints first), then the inactive ones (tier 0) by how close they are. Unique one-unit traits
     are listed too, as the game does. next is the breakpoint still to reach (null at the top tier). */
  function traitStrip(board) {
    var count = traitCount(board);
    var out = [];
    Object.keys(count).forEach(function (k) {
      var t = CATALOG.traits[k]; if (!t) return;
      var bp = t[1], n = count[k], tier = 0;
      for (var j = 0; j < bp.length; j++) if (n >= bp[j]) tier = j + 1;
      out.push({ id: +k, name: t[0], n: n, tier: tier, of: bp.length, bp: bp.slice(), next: tier < bp.length ? bp[tier] : null });
    });
    return out.sort(function (a, b) {
      if (!!a.tier !== !!b.tier) return a.tier ? -1 : 1;
      if (a.tier) return b.tier / b.of - a.tier / a.of || b.n - a.n || (a.name < b.name ? -1 : 1);
      return b.n / b.bp[0] - a.n / a.bp[0] || b.n - a.n || (a.name < b.name ? -1 : 1);
    });
  }

  /* ---- the shop, buying and selling (the Sandbox plays these like the client) ---- */
  /* Five shop slots at this level's odds. Each slot rolls a shop tier, then draws a champion of that tier
     (the 7-cost headliners roll in tier 5) unlocked at this level, weighted by the copies still in its bag:
     bag size minus held[id] (copies already out of the pool) minus earlier slots of this shop. A tier with
     nothing left falls back to the nearest cheaper tier this level can roll; null when nothing can. */
  function rollShop(lvl, held, rnd) {
    rnd = rnd || Math.random;
    held = held || {};
    lvl = isInt(lvl) ? Math.max(1, Math.min(10, lvl)) : 1;
    var odds = SHOP_ODDS[lvl - 1], out = [], taken = Object.create(null);
    for (var i = 0; i < 5; i++) {
      var r = rnd() * 100, acc = 0, tier = 1;
      for (var k = 0; k < 5; k++) { acc += odds[k]; if (r < acc) { tier = k + 1; break; } }
      var got = null;
      for (var t = tier; t >= 1 && got == null; t--) {
        if (!odds[t - 1]) continue;
        var cands = [], total = 0;
        CATALOG.champs.forEach(function (row, id) {
          if (shopTier(row[2]) !== t || (UNLOCK_LVL[id] || 1) > lvl) return;
          var left = BAG[t - 1] - (+held[id] || 0) - (taken[id] || 0);
          if (left > 0) { cands.push([id, left]); total += left; }
        });
        if (!total) continue;
        var x = rnd() * total;
        for (var j = 0; j < cands.length; j++) { x -= cands[j][1]; if (x < 0 || j === cands.length - 1) { got = cands[j][0]; break; } }
      }
      if (got != null) taken[got] = (taken[got] || 0) + 1;
      out.push(got == null ? null : champ(got));
    }
    return out;
  }
  /* copies held of each champion across units [[ref, slot, star, items]] -> { id: copies } */
  function heldCopies() {
    var held = Object.create(null);
    Array.prototype.slice.call(arguments).forEach(function (list) {
      arr(list).forEach(function (u) { var c = Array.isArray(u) ? champ(u[0]) : null; if (c) held[c.id] = (held[c.id] || 0) + copiesOf(u[2]); });
    });
    return held;
  }
  /* Set 19 sell value: a 1★ sells for its cost; 2★ and 3★ for the copies inside less 1 gold, except 1-costs, which refund in full */
  function sellValue(cost, star) {
    if (star === 3) return cost === 1 ? 9 : cost * 9 - 1;
    if (star === 2) return cost === 1 ? 3 : cost * 3 - 1;
    return cost;
  }
  /* Buy one copy of champion ref into st = { board, bench, summons } ([ref, slot, star, [items]] lists; summons
     [[name, trait, slot]]). Three copies of one star combine at once, across board and bench, before a bench
     tile is needed, and chain (3 1★ -> 2★, then 3 2★ -> 3★): so a buy that combines works on a full bench.
     The combined unit takes a fielded copy's hex when any copy was fielded, else the leftmost bench tile of
     its copies, and keeps up to 3 of the copies' items (its own first); the rest come back as `returned`.
     Pure: -> { ok: true, state, at: "b<slot>" | "n<slot>", star, merges: [new stars], returned: [items] }
     or { ok: false, why: "bench" | "champion" }. Gold is the caller's: charge it only when ok. */
  function buyChampion(st, ref) {
    var c = champ(ref);
    if (!c) return { ok: false, why: "champion" };
    var units = [];
    var take = function (list, loc) {
      arr(list).forEach(function (u) {
        var uc = Array.isArray(u) ? champ(u[0]) : null;
        if (uc) units.push({ id: uc.id, loc: loc, slot: u[1], star: Math.max(1, Math.min(3, u[2] | 0)), items: arr(u[3]).slice(), fresh: false });
      });
    };
    take(st.board, "b"); take(st.bench, "n");
    var mine = { id: c.id, loc: "", slot: -1, star: 1, items: [], fresh: true };
    units.push(mine);
    var rank = function (u) { return u.fresh ? 0 : u.loc === "b" ? 1 : 2; };
    var merges = [], returned = [];
    for (var star = 1; star <= 2; star++) {
      for (;;) {
        var same = units.filter(function (u) { return u.id === c.id && u.star === star; });
        if (same.length < 3 || !same.some(function (u) { return u.fresh; })) break;
        same.sort(function (a, b) { return rank(a) - rank(b) || a.slot - b.slot; });
        var trio = same.slice(0, 3);
        var dest = trio.filter(function (u) { return u.loc === "b"; })[0] ||
          trio.filter(function (u) { return u.loc === "n"; }).sort(function (a, b) { return a.slot - b.slot; })[0] || trio[0];
        var pool = dest.items.slice();
        trio.forEach(function (u) { if (u !== dest) pool = pool.concat(u.items); });
        units = units.filter(function (u) { return trio.indexOf(u) < 0; });
        var up = { id: c.id, loc: dest.loc, slot: dest.slot, star: star + 1, items: pool.slice(0, 3), fresh: true };
        returned = returned.concat(pool.slice(3));
        units.push(up);
        merges.push(star + 1);
      }
    }
    var landed = units.filter(function (u) { return u.fresh; })[0];
    if (!landed.loc) {
      var used = Object.create(null);
      units.forEach(function (u) { if (u.loc === "n") used[u.slot] = 1; });
      var free = -1;
      for (var n = 0; n < BENCH_SLOTS; n++) if (!used[n]) { free = n; break; }
      if (free < 0) return { ok: false, why: "bench" };
      landed.loc = "n"; landed.slot = free;
    }
    var back = function (loc) {
      return units.filter(function (u) { return u.loc === loc; }).sort(function (a, b) { return a.slot - b.slot; })
        .map(function (u) { return [u.id, u.slot, u.star, u.items.slice()]; });
    };
    return { ok: true, state: { board: back("b"), bench: back("n"), summons: arr(st.summons).slice() },
      at: landed.loc + landed.slot, star: landed.star, merges: merges, returned: returned };
  }

  /* ---- verdicts ---- */
  var VERDICTS = {
    opt: { word: "Optimal", sq: "🟨" },
    mix: { word: "Playable mix", sq: "🟦" },
    inacc: { word: "Inaccuracy", sq: "🟧" },
    blunder: { word: "Blunder", sq: "🟥" },
  };
  function verdict(d, i) {
    var c = d.choices[i];
    if (c.isTop) return "opt";
    if (c.isOptimal) return "mix";
    return c.delta100 <= 20 ? "inacc" : "blunder";
  }

  /* ---- seeded selection ---- */
  function hash(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }
  function rng(key) {
    var a = hash(String(key));
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(list, rnd) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function arcs(pool) {
    var by = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    pool.forEach(function (s) { by[s.arc].push(s.id); });
    for (var k in by) by[k].sort();
    return by;
  }

  /* Days since the epoch in the visitor's own calendar; #001 is the epoch. */
  function dayNumber(date) {
    var d = date || new Date();
    var n = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(EPOCH[0], EPOCH[1], EPOCH[2])) / 864e5) + 1;
    return n < 1 ? 1 : n;
  }

  function dailyIds(n, pool) {
    var by = arcs(pool || POOL), out = [];
    for (var arc = 1; arc <= 5; arc++) {
      var list = by[arc], L = list.length, k = n - 1, cycle = Math.floor(k / L), at = k % L;
      var perm = shuffle(list, rng("nm-daily|" + arc + "|" + cycle));
      if (cycle > 0) {   // never the same spot two days running across a cycle seam
        var prev = shuffle(list, rng("nm-daily|" + arc + "|" + (cycle - 1)));
        if (perm[0] === prev[L - 1] && L > 1) { var t = perm[0]; perm[0] = perm[1]; perm[1] = t; }
      }
      out.push(perm[at]);
    }
    return out;
  }
  function seedIds(seed, pool) {
    var by = arcs(pool || POOL), out = [];
    for (var arc = 1; arc <= 5; arc++) { var list = by[arc]; out.push(list[Math.floor(rng("nm-seed|" + seed + "|" + arc)() * list.length)]); }
    return out;
  }
  function parseSeed(raw) {
    var v = String(raw == null ? "" : raw).trim().toLowerCase();
    return /^[a-z0-9-]{1,24}$/.test(v) ? v : null;
  }
  /* seed "d12" is daily #012; anything else is a free seed. */
  function runFor(seed, pool) {
    var m = /^d(\d{1,5})$/.exec(seed);
    if (m && +m[1] >= 1) return { mode: "daily", n: +m[1], ids: dailyIds(+m[1], pool) };
    return { mode: "seed", n: 0, ids: seedIds(seed, pool) };
  }
  function choiceOrder(seed, spot) {
    var idx = spot.choices.map(function (c, i) { return i; });
    return shuffle(idx, rng("nm-order|" + seed + "|" + spot.id));
  }
  /* A practice seed whose five spots avoid today's daily, so practice is always fresh. */
  function practiceSeed(avoid, random, pool) {
    var rnd = random || Math.random, seed = "";
    for (var tries = 0; tries < 64; tries++) {
      seed = "p" + Math.floor(rnd() * 2176782336).toString(36);
      var ids = seedIds(seed, pool);
      if (!ids.some(function (id) { return avoid.indexOf(id) >= 0; })) return seed;
    }
    return seed;
  }

  /* ---- head-to-head: ?vs=<five verdict letters><AVP lost in hundredths> ---- */
  var LETTER = { opt: "o", mix: "m", inacc: "i", blunder: "b" };
  function encodeVs(verdicts, loss100) { return verdicts.map(function (v) { return LETTER[v]; }).join("") + Math.max(0, Math.min(9999, loss100 | 0)); }
  function parseVs(raw) {
    var m = /^([omib]{5})(\d{1,4})$/.exec(String(raw || ""));
    if (!m) return null;
    var back = { o: "opt", m: "mix", i: "inacc", b: "blunder" };
    return { verdicts: m[1].split("").map(function (c) { return back[c]; }), loss100: +m[2] };
  }

  /* ---- saved state: anything malformed falls back to defaults, field by field ---- */
  /* runs is a prototype-free map: a seed such as "constructor" can never match an inherited property */
  /* rev counts committed writes, so the newer of two copies (IndexedDB and localStorage) can be told apart */
  function freshStore() { return { v: 1, rev: 0, runs: Object.create(null), streak: { last: 0, count: 0, best: 0 } }; }
  /* the answers that can still be trusted: everything up to the first invalid one, never a filtered list
     (filtering would slide a later answer onto an earlier spot) */
  function pickPrefix(picks, sizes) {
    var out = [];
    if (!Array.isArray(picks)) return out;
    for (var i = 0; i < picks.length && i < 5; i++) {
      var p = picks[i];
      if (!isInt(p) || p < 0 || p >= (sizes ? sizes[i] : 4)) break;
      out.push(p);
    }
    return out;
  }
  function parseStore(raw) {
    var out = freshStore(), j;
    try { j = JSON.parse(raw); } catch (e) { return out; }
    if (!j || typeof j !== "object" || Array.isArray(j)) return out;
    var st = j.streak;
    if (st && typeof st === "object" && isInt(st.last) && isInt(st.count) && isInt(st.best) && st.last >= 0 && st.count >= 0 && st.best >= st.count)
      out.streak = { last: st.last, count: st.count, best: st.best };
    if (isInt(j.rev) && j.rev >= 0) out.rev = j.rev;
    if (j.runs && typeof j.runs === "object" && !Array.isArray(j.runs)) {
      var keep = [];
      var keepRun = function (k) {
        if (!Object.prototype.hasOwnProperty.call(j.runs, k)) return;
        var r = j.runs[k];
        if (!parseSeed(k) || !r || typeof r !== "object") return;
        if (!Array.isArray(r.ids) || r.ids.length !== 5 || !r.ids.every(function (x) { return typeof x === "string" && x.length < 41; })) return;
        if (!Array.isArray(r.picks)) return;
        if (["daily", "practice", "seed"].indexOf(r.mode) < 0) return;
        var pk = r.pk == null ? SAMPLE_PK : parsePk(r.pk);
        if (!pk) return;
        var run = { ids: r.ids.slice(), picks: pickPrefix(r.picks), mode: r.mode, n: isInt(r.n) ? r.n : 0, t: isInt(r.t) ? r.t : 0, pk: pk,
          at: isInt(r.at) && r.at >= 0 && r.at < 5 ? r.at : null, end: r.end === true, credit: isInt(r.credit) && r.credit > 0 ? r.credit : 0,
          // the calendar day of the first answer: a Daily earns its streak day only when that day is its own
          start: isInt(r.start) && r.start > 0 ? r.start : 0 };
        if (pk !== SAMPLE_PK) {
          // a model run keeps its own five spots, so it never depends on the feed again (or falls back to samples)
          if (!Array.isArray(r.raw) || r.raw.length !== 5 || validateSpots(r.raw).length || packDigest(r.raw) !== pk ||
            r.raw.map(function (x) { return x.id; }).join() !== r.ids.join()) return;
          run.raw = r.raw;
        }
        keep.push([k, run]);
      };
      Object.keys(j.runs).forEach(function (k) { try { keepRun(k); } catch (e) { /* one bad run never costs the rest */ } });
      keep.sort(function (a, b) { return b[1].t - a[1].t; }).slice(0, 30).forEach(function (kv) { out.runs[kv[0]] = kv[1]; });
    }
    return out;
  }
  /* A finished Daily counts toward the streak when its first answer came on its own calendar day,
     wherever it is finished: the same tab after midnight, or reopened from its seed the next day.
     (credit === n covers runs credited before "start" was saved.) */
  function streakEligible(rec) { return !!rec && rec.mode === "daily" && rec.n >= 1 && (rec.start === rec.n || rec.credit === rec.n); }
  /* Streak after finishing daily n. */
  function bumpStreak(st, n) {
    if (!isInt(n) || n <= st.last) return st;          // already credited, or a later day already counts
    var count = st.last === n - 1 ? st.count + 1 : 1;
    return { last: n, count: count, best: Math.max(st.best, count) };
  }

  /* ---- live packs from NASHMAX_CONFIG.dailyUrl: { version: 1, spots: [5 spots, arcs 1..5] } ---- */
  function validatePack(j, ctx) {
    try {
      if (!j || typeof j !== "object" || j.version !== 1 || !Array.isArray(j.spots) || j.spots.length !== 5) return ["pack shape"];
      var rk = reservedPath(j);
      if (rk) return ["pack: reserved key " + rk];
      var e = validateSpots(j.spots, ctx);
      j.spots.forEach(function (s, i) { if (s && s.arc !== i + 1) e.push("spot " + i + " arc out of order"); });
      return e;
    } catch (err) { return ["pack malformed (" + (err && err.message) + ")"]; }
  }
  /* Every spot valid, and no id twice: ids key saved runs, so a repeat would cross two spots' answers. */
  function validateSpots(list, ctx) {
    if (!Array.isArray(list)) return ["spots is not a list"];
    var e = [], seen = Object.create(null);
    list.forEach(function (s) {
      e = e.concat(validateSpot(s, ctx));
      if (s && typeof s.id === "string" && RESERVED.indexOf(s.id) < 0) { if (seen[s.id]) e.push(s.id + ": duplicate id"); seen[s.id] = 1; }
    });
    return e;
  }

  /* Which spots a run played: the sample pool, or a model pack named by a hash of everything a player
     sees and is scored on. Saved runs and challenge links (&p=) carry it, so two different packs are
     never compared or mixed. References are resolved to schema ids first, so "Kobuko19", "DA_Kobuko19"
     and 5 name the same pack; any change to a question, board, kit, line or odds names a new one.
     Call only on valid spots. */
  var SAMPLE_PK = "sample-v2";   // v2: arc 1 openers replaced the augment spots; v1 runs no longer resolve
  function canonSpot(s) {
    var ids = function (list, fn) { return list.map(function (r) { return fn(r).id; }); };
    var h = s.hud, ic = function (c) {
      var i = c.icon;
      if (!i) return null;
      return [i.t, i.t === "item" ? ids(i.k, item) : i.t === "champ" ? champ(i.k).id : i.k];
    };
    var units = function (list) { return arr(list).map(function (u) { return [champ(u[0]).id, u[1], u[2], ids(u[3], item)]; }); };
    var summ = function (list) { return arr(list).map(function (m) { return [m[0], m[1], m[2]]; }); };
    var out = [s.id, s.arc, s.stage, s.q, [h.hp, h.gold, h.lvl, h.streak],
      units(s.board), summ(s.summons),
      ids(s.bench, item), ids(s.augs, aug),
      s.pro ? [s.pro.preset, s.pro.player, s.pro.vod == null ? null : s.pro.vod] : null,
      s.choices.map(function (c) { return [c.label, c.detail, ic(c), c.nash, c.probs, c.why]; })];
    // the full-board fields join the digest only when present, so a pack written before them keeps its name
    if (h.xp !== undefined || s.champBench != null || s.shop != null || s.lobby != null) {
      out.push([h.xp === undefined ? "-" : h.xp, s.champBench == null ? "-" : units(s.champBench),
        s.shop == null ? "-" : s.shop.map(function (r) { return r === null ? null : champ(r).id; }),
        s.lobby == null ? "-" : s.lobby.map(function (p) {
          if (p.you === true) return [p.name, 1];
          var row = [p.name, 0, p.fight === true ? 1 : 0, p.hp, p.lvl, p.xp === undefined ? "-" : p.xp,
            p.gold == null ? null : p.gold, p.streak == null ? null : p.streak, units(p.board), summ(p.summons),
            p.champBench == null ? "-" : units(p.champBench), ids(arr(p.bench), item), ids(arr(p.augs), aug)];
          if (p.spotlight != null) row.push(["spotlight", p.spotlight]);   // only when present: older packs keep their names
          return row;
        })]);
    }
    return out;
  }
  function packDigest(spots) {
    if (!spots) return SAMPLE_PK;
    var str = JSON.stringify(spots.map(canonSpot));
    // two independent 32-bit hashes, so an accidental collision between packs is out of reach
    return "m" + hash(str).toString(36) + hash("nm-pack|" + str).toString(36);
  }
  function parsePk(raw) { var v = String(raw == null ? "" : raw); return v === SAMPLE_PK || /^m[0-9a-z]{2,14}$/.test(v) ? v : null; }

  /* ---- the share text ---- */
  function receiptText(o) {
    var lines = ["NASHMAX " + o.title + " · SET 19 · " + (o.source === "model" ? "MODEL" : "SAMPLE"), o.verdicts.map(function (v) { return VERDICTS[v].sq; }).join("")];
    var score = o.verdicts.filter(function (v) { return v === "opt" || v === "mix"; }).length;
    lines.push(score + "/5 · " + (o.loss100 > 0 ? "+" : "") + (o.loss100 / 100).toFixed(2) + " AVP vs best line");
    lines.push(o.url);
    return lines.join("\n");
  }

  var api = {
    CATALOG: CATALOG, POOL: POOL, EPOCH: EPOCH, GLYPHS: GLYPHS, VERDICTS: VERDICTS,
    XP_TO_NEXT: XP_TO_NEXT, SHOP_ODDS: SHOP_ODDS, BAG: BAG, BENCH_SLOTS: BENCH_SLOTS, levelCost: levelCost, player: player,
    STAR_TRAITS: STAR_TRAITS, UNLOCK_LVL: UNLOCK_LVL, TEAM_AUGS: TEAM_AUGS, TEAM_ITEMS: TEAM_ITEMS,
    traitCount: traitCount, teamCap: teamCap, shopTier: shopTier, rollShop: rollShop, heldCopies: heldCopies, copiesOf: copiesOf,
    sellValue: sellValue, buyChampion: buyChampion, reservedPath: reservedPath,
    ref: ref, champ: champ, item: item, aug: aug, stats: stats, validateSpot: validateSpot, validateSpots: validateSpots, validatePack: validatePack,
    presetById: presetById, presetMismatch: presetMismatch, SAMPLE_PK: SAMPLE_PK, packDigest: packDigest, parsePk: parsePk, pickPrefix: pickPrefix,
    derive: derive, traits: traits, traitStrip: traitStrip, verdict: verdict, rng: rng, hash: hash, shuffle: shuffle,
    dayNumber: dayNumber, dailyIds: dailyIds, seedIds: seedIds, parseSeed: parseSeed, runFor: runFor, choiceOrder: choiceOrder,
    practiceSeed: practiceSeed, encodeVs: encodeVs, parseVs: parseVs, freshStore: freshStore, parseStore: parseStore,
    bumpStreak: bumpStreak, streakEligible: streakEligible, receiptText: receiptText,
  };
  root.NM_DAILY = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
