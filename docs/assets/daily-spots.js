/* NashMax ProGuess ("What did the Pro do?"): real recorded Set 19 Challenger & Pro spots,
   the Set 19 catalog it resolves against, and the game's pure logic.

   REAL PRO DATA. Every spot in POOL is mined from recorded Challenger/Pro games via
   scripts/build_pro_spot_check.py (verified clean board reads, trait_mismatches === 0, real
   offered choices, actual pro decision, final game placement, and Twitch VOD link).
   With NASHMAX_CONFIG.dailyUrl set, today's five spots load from that live JSON pack
   ({ version: 2, date: "YYYY-MM-DD", spots: [5 spots] }), falling back cleanly to POOL.

   Riot Red Lines compliance:
   - Only finished, historical recorded games are used (never live in-progress advice).
   - Augment spots NEVER carry per-augment or board AVP / Top 4 / 1st placement statistics;
     they only reveal which offered augment the pro chose in that recorded game. */
(function (root) {
  "use strict";

  /* Set 19 catalog, generated from solvers/data/set19_schema.json (index = schema id).
     champs [api, name, cost, [trait ids]] · traits [name, [breakpoints]] · items [api, name, kind, trait?]
     (kind c component, i completed, r radiant, a artifact, e emblem, o other) · augs [api, name, tier 1-3] */
  var CATALOG = {"champs":[["DA_Elise19","Elise",1,[20,12]],["DA_Gnar19","Gnar",1,[33,45]],["DA_Katarina19","Katarina",1,[48,28]],["DA_Kayn19","Kayn",1,[16,28]],["DA_Kennen19","Kennen",1,[46,5]],["DA_Kobuko19","Kobuko",1,[14,12]],["DA_Lillia19","Lillia",1,[24,5]],["DA_Neeko19","Neeko",1,[24,11,34]],["DA_Olaf19","Olaf",1,[33,8,23]],["DA_Sett19","Sett",1,[16,12]],["DA_Taric19","Taric",1,[32,23]],["DA_Varus19","Varus",1,[8,11]],["DA_Yunara19","Yunara",1,[20,43]],["DA_Ziggs19","Ziggs",1,[14,3,43]],["DA_Zoe19","Zoe",1,[32,3]],["DA_Annie19","Annie",2,[20,3,23]],["DA_Ashe19","Ashe",2,[32,43]],["DA_Camille19","Camille",2,[8,28]],["DA_Ezreal19","Ezreal",2,[16,11]],["DA_Gragas19","Gragas",2,[24,23]],["DA_Illaoi19","Illaoi",2,[19,12]],["DA_Jax19","Jax",2,[10,5,43]],["DA_Karthus19","Karthus",2,[33,3]],["DA_Lucian19","Lucian",2,[22,18,11]],["DA_Lulu19","Lulu",2,[14,6]],["DA_Lux19","Lux",2,[20,34]],["DA_Nasus19","Nasus",2,[48,5]],["DA_Qiyana19","Qiyana",2,[46,37]],["DA_RenataGlasc19","Renata Glasc",2,[48,6]],["DA_Renekton19","Renekton",2,[32,12]],["DA_Samira19","Samira",2,[48,37,45]],["DA_Seraphine19_Indie","Seraphine",2,[39]],["DA_Tristana19","Tristana",2,[14,18]],["DA_Amumu19","Amumu",3,[2]],["DA_Bard19","Bard",3,[22,43]],["DA_Braum19","Braum",3,[19,23]],["DA_Briar19","Briar",3,[20,28]],["DA_Draven19","Draven",3,[19,45]],["DA_Ekko19","Ekko",3,[46,23,34]],["DA_Evelynn19","Evelynn",3,[24,37]],["DA_Galio19","Galio",3,[22,12]],["DA_KSante19","K'Sante",3,[16,5]],["DA_Kaisa19","Kai'Sa",3,[24,45]],["DA_Malzahar19","Malzahar",3,[25,34]],["DA_Senna19","Senna",3,[46,18]],["DA_Swain19","Swain",3,[8,3,12]],["DA_Syndra19","Syndra",3,[32,6]],["DA_Tibbers19","Tibbers",3,[20,5]],["DA_Viego19","Viego",3,[33,6,28]],["DA_19_Ahri","Ahri",4,[24,6]],["DA_Alistar19","Alistar",4,[1]],["DA_Alune19","Alune",4,[16,26,34]],["DA_Aurora19","Aurora",4,[20,37]],["DA_Garen19","Garen",4,[13,6]],["DA_Graves19","Graves",4,[32,37]],["DA_Jhin19","Jhin",4,[48,11]],["DA_Jinx19","Jinx",4,[20,18]],["DA_Kayle19","Kayle",4,[33,43]],["DA_Leona19","Leona",4,[24,5,26]],["DA_Locke19","Locke",4,[8,43]],["DA_Mel19","Mel",4,[38,3]],["DA_Shyvana19","Shyvana",4,[20,12]],["DA_Thresh19","Thresh",4,[48,12]],["DA_Vayne19","Vayne",4,[8,45]],["DA_Wukong19","Wukong",4,[17]],["DA_Xayah19","Xayah",4,[17,18]],["DA_Yasuo19","Yasuo",4,[46,28]],["DA_Yone19","Yone",4,[16,28]],["DA_Yorick19","Yorick",4,[33,23]],["DA_Yuumi19","Yuumi",4,[19,11]],["DA_Zac19","Zac",4,[32,23]],["DA_AkaliKDA19","Akali",5,[24]],["DA_Akali_TrueDamage19","Akali",5,[46,0]],["DA_Aphelios19","Aphelios",5,[16]],["DA_DrMundo19","Dr. Mundo",5,[9,26]],["DA_Gwen19","Gwen",5,[20,15]],["DA_Janna19","Janna",5,[21,17,34]],["DA_LeeSin19","Lee Sin",5,[17]],["DA_MissFortune19","Miss Fortune",5,[27,18]],["DA_Mordekaiser19","Mordekaiser",5,[33]],["DA_Nidalee19","Nidalee",5,[30,6]],["DA_Nunu19","Nunu & Willump",5,[31,12]],["DA_Pyke19","Pyke",5,[8,37]],["DA_Rell19","Rell",5,[38,36]],["DA_Taliyah19","Taliyah",5,[32,11]],["DA_Teemo19","Teemo",5,[14,44]],["DA_TwistedFate19","Twisted Fate",5,[47,45]],["DA_Vi19","Vi",5,[10,23]],["DA_Vladimir19","Vladimir",5,[48,3]],["DA_Zeri19","Zeri",5,[49,43]],["DA_BaronNashor19","Baron Nashor",7,[4]],["DA_Rakan19","Rakan",7,[35,6]],["DA_Smeech19","Smeech",7,[22,28]],["DA_Sona19","Sona",7,[42,7]]],"traits":[["Freestyle",[1]],["Country",[1]],["Emo",[1]],["Arcanist",[2,4,6]],["One Monster Band",[1]],["Bodyguard",[2,4,6]],["Choreographer",[2,3,4,5]],["Collab",[3,5]],["Rock",[3,4,5,7]],["Record Mogul",[1]],["EDM",[2]],["Encore",[2,4]],["Frontman",[2,4,6]],["Synthwave",[1]],["Hyperpop",[2,3,4,5]],["Melodic Heart",[1]],["Heartsteel",[1,3,5,7]],["Gu Feng",[2,3,4]],["Hitmaker",[2,4]],["Illbeats",[2,3,4]],["Ionic Spark",[3,5,7,10]],["Windblessed",[1]],["Jazz",[2,3,4]],["Juggernaut",[2,4,6]],["K/DA",[3,5,7,10,13,15,21]],["Composer",[1]],["Manager",[2,3,4]],["8-Bit",[1]],["Slayer",[2,4,6]],["Mystical Instrument",[5]],["Mariachi",[1]],["Disco",[1]],["Beach Pop",[3,5,7]],["Pentakill",[3,5,7]],["Prodigy",[2,3,4,5]],["Boy Band",[1]],["Beat Master",[1]],["Renegade",[2,3,4,5]],["R&B",[1,2]],["Indie",[1]],["Rising Star",[1]],["Superstar",[1]],["Producer",[1]],["Swiftstriker",[2,3,4,5]],["Hype Man",[1]],["Trickshot",[2,3,4]],["True Damage",[3,5]],["Tango",[1]],["Classical",[2,4,6]],["Goth",[1]]],"items":[["DA_Component_BFSword","B.F. Sword","c"],["DA_Component_RecurveBow","Recurve Bow","c"],["DA_Component_NeedlesslyLargeRod","Needlessly Large Rod","c"],["DA_Component_TearOfTheGoddess","Tear Of The Goddess","c"],["DA_Component_ChainVest","Chain Vest","c"],["DA_Component_NegatronCloak","Negatron Cloak","c"],["DA_Component_GiantsBelt","Giant's Belt","c"],["DA_Component_SparringGloves","Sparring Gloves","c"],["DA_Deathblade","Deathblade","i"],["DA_GiantSlayer","Giant Slayer","i"],["DA_HextechGunblade","Hextech Gunblade","i"],["DA_SpearOfShojin","Spear of Shojin","i"],["DA_EdgeOfNight","Edge of Night","i"],["DA_Bloodthirster","Bloodthirster","i"],["DA_SteraksGage","Sterak's Gage","i"],["DA_InfinityEdge","Infinity Edge","i"],["DA_RedBuff","Red Buff","i"],["DA_GuinsoosRageblade","Guinsoo's Rageblade","i"],["DA_VoidStaff","Void Staff","i"],["DA_TitansResolve","Titan's Resolve","i"],["DA_KrakensFury","Kraken's Fury","i"],["DA_NashorsTooth","Nashor's Tooth","i"],["DA_LastWhisper","Last Whisper","i"],["DA_RabadonsDeathcap","Rabadon's Deathcap","i"],["DA_ArchangelsStaff","Archangel's Staff","i"],["DA_Crownguard","Crownguard","i"],["DA_IonicSpark","Ionic Spark","i"],["DA_Morellonomicon","Morellonomicon","i"],["DA_JeweledGauntlet","Jeweled Gauntlet","i"],["DA_BlueBuff","Blue Buff","i"],["DA_ProtectorsVow","Protector's Vow","i"],["DA_AdaptiveHelm","Adaptive Helm","i"],["DA_SpiritVisage","Spirit Visage","i"],["DA_HandOfJustice","Hand Of Justice","i"],["DA_BrambleVest","Bramble Vest","i"],["DA_GargoyleStoneplate","Gargoyle Stoneplate","i"],["DA_SunfireCape","Sunfire Cape","i"],["DA_SteadfastHeart","Steadfast Heart","i"],["DA_DragonsClaw","Dragon's Claw","i"],["DA_Evenshroud","Evenshroud","i"],["DA_Quicksilver","Quicksilver","i"],["DA_WarmogsArmor","Warmog's Armor","i"],["DA_StrikersFlail","Striker's Flail","i"],["DA_ThiefsGloves","Thief's Gloves","i"],["DA_AdaptiveHelm_Radiant","Radiant Adaptive Helm","r"],["DA_Arcanist19_Emblem","Arcanist Emblem","e",3],["DA_ArchangelsStaffRadiant","Radiant Archangel's Staff","r"],["DA_Artifact_AegisOfDawn","Aegis of Dawn","a"],["DA_Artifact_AegisOfDusk","Aegis of Dusk","a"],["DA_Artifact_BlightingJewel","Blighting Jewel","a"],["DA_Artifact_CappaJuice","Cappa Juice","a"],["DA_Artifact_Dawncore","Dawncore","a"],["DA_Artifact_DeathsDefiance","Death's Defiance","a"],["DA_Artifact_EternalPact","Eternal Pact","a"],["DA_Artifact_Fishbones","Fishbones","a"],["DA_Artifact_ForbiddenIdol","Forbidden Idol","a"],["DA_Artifact_GamblersBlade","Gambler's Blade","a"],["DA_Artifact_GoldCollector","Gold Collector","a"],["DA_Artifact_HellfireHatchet","Hellfire Hatchet","a"],["DA_Artifact_HorizonFocus","Horizon Focus","a"],["DA_Artifact_Hullcrusher","Hullcrusher","a"],["DA_Artifact_InfinityForce","Infinity Force","a"],["DA_Artifact_LichBane","Lich Bane","a"],["DA_Artifact_LightshieldCrest","Lightshield Crest","a"],["DA_Artifact_LudensTempest","Luden's Tempest","a"],["DA_Artifact_Manazane","Manazane","a"],["DA_Artifact_Mittens","Mittens","a"],["DA_Artifact_MogulsMail","Mogul's Mail","a"],["DA_Artifact_NavoriFlickerblade","Flickerblades","a"],["DA_Artifact_RapidFireCannon","Rapid Firecannon","a"],["DA_Artifact_SeekersArmguard","Seeker's Armguard","a"],["DA_Artifact_SilvermereDawn","Silvermere Dawn","a"],["DA_Artifact_SnipersFocus","Sniper's Focus","a"],["DA_Artifact_StatikkShiv","Statikk Shiv","a"],["DA_Artifact_TheIndomitable","The Indomitable","a"],["DA_Artifact_TitanicHydra","Titanic Hydra","a"],["DA_Artifact_VoidGauntlet","Void Gauntlet","a"],["DA_Artifact_WitsEnd","Wit's End","a"],["DA_Artifact_ZhonyasParadox","Zhonya's Paradox","a"],["DA_BloodthirsterRadiant","Radiant Bloodthirster","r"],["DA_BlueBuffRadiant","Radiant Blue Buff","r"],["DA_Bodyguard19_Emblem","Bodyguard Emblem","e",5],["DA_BrambleVestRadiant","Radiant Bramble Vest","r"],["DA_Choreographer19_Emblem","Choreographer Emblem","e",6],["DA_CrownguardRadiant","Prismatic Crownguard","r"],["DA_DeathbladeRadiant","Radiant Deathblade","r"],["DA_DemonVision19_Emblem","Rock Emblem","e",8],["DA_DragonsClawRadiant","Radiant Dragon's Claw","r"],["DA_EdgeOfNightRadiant","Radiant Edge of Night","r"],["DA_EvenshroudRadiant","Radiant Evenshroud","r"],["DA_Frontman19_Emblem","Frontman Emblem","e",12],["DA_GargoyleStoneplate_Radiant","Radiant Gargoyle Stoneplate","r"],["DA_GiantSlayer_Radiant","Radiant Giant Slayer","r"],["DA_GlitterBomb19_Emblem","Hyperpop Emblem","e",14],["DA_GuinsoosRagebladeRadiant","Radiant Guinsoo's Rageblade","r"],["DA_HandOfJusticeRadiant","Radiant Hand of Justice","r"],["DA_Heartsteel19_Emblem","Heartsteel Emblem","e",16],["DA_HextechGunbladeRadiant","Radiant Hextech Gunblade","r"],["DA_Hitmaker19_Emblem","Hitmaker Emblem","e",18],["DA_IllBeats19_Emblem","IllBeats Emblem","e",19],["DA_InfinityEdgeRadiant","Radiant Infinity Edge","r"],["DA_IonicSpark19_Emblem","Ionic Spark Emblem","e",20],["DA_IonicSparkRadiant","Radiant Ionic Spark","r"],["DA_Item_Artifact_TalismanOfAscension","Talisman of Ascension","a"],["DA_Jazz19_Emblem","Jazz Emblem","e",22],["DA_JeweledGauntletRadiant","Radiant Jeweled Gauntlet","r"],["DA_Juggernaut19_Emblem","Juggernaut Emblem","e",23],["DA_KDA19_Emblem","K/DA Emblem","e",24],["DA_KrakensFury_Radiant","Radiant Kraken's Fury","r"],["DA_LastWhisperRadiant","Radiant Last Whisper","r"],["DA_Manager19_Emblem","Manager Emblem","e",26],["DA_MorellonomiconRadiant","Radiant Morellonomicon","r"],["DA_Mosher19_Emblem","Slayer Emblem","e",28],["DA_NashorsToothRadiant","Radiant Nashor's Tooth","r"],["DA_Oceansong19_Emblem","Beach Pop Emblem","e",32],["DA_Pentakill19_Emblem","Pentakill Emblem","e",33],["DA_ProtectorsVowRadiant","Radiant Protector's Vow","r"],["DA_QuicksilverRadiant","Radiant Quicksilver","r"],["DA_RabadonsDeathcap_Radiant","Radiant Rabadon's Deathcap","r"],["DA_RadiantLuckyItemChest","Radiant Lucky Item Chest","o"],["DA_RedBuffRadiant","Radiant Red Buff","r"],["DA_Renegade19_Emblem","Renegade Emblem","e",37],["DA_SpearOfShojinRadiant","Radiant Spear of Shojin","r"],["DA_SpiritVisage_Radiant","Radiant Spirit Visage","r"],["DA_SteadfastHeartRadiant","Radiant Steadfast Heart","r"],["DA_SteraksGageRadiant","Radiant Sterak's Gage","r"],["DA_StrikersFlailRadiant","Radiant Striker's Flail","r"],["DA_SunfireCape_Radiant","Radiant Sunfire Cape","r"],["DA_Swiftstriker19_Emblem","Swiftstriker Emblem","e",43],["DA_TacticiansCape","Tactician's Cape","o"],["DA_TacticiansCrown","Tacticians Crown","o"],["DA_TacticiansShield","Tacticians Shield","o"],["DA_ThiefsGlovesRadiant","Radiant Thief's Gloves","r"],["DA_TitansResolve_Radiant","Radiant Titan's Resolve","r"],["DA_TrueDamage19_Emblem","True Damage Emblem","e",46],["DA_Virtuosos19_Emblem","Classical Emblem","e",48],["DA_VoidStaffRadiant","Radiant Void Staff","r"],["DA_WarmogsArmorRadiant","Radiant Warmog's Armor","r"],["TFT_Emblem_CHANGEME","Prodigy Emblem","e",34],["TFT19_Heartsteel19_Selector1","Bias Selector #1","o"],["TFT19_Heartsteel19_Selector2","Bias Selector #2","o"],["DA_Component_Spatula","Spatula","c"],["DA_Component_FryingPan","Frying Pan","c"],["DA_Consumable_ItemRemover","Item Remover","o"],["DA_Consumable_GoldenItemRemover","Golden Item Remover","o"],["DA_Reforger","Reforger","o"],["DA_Consumable_ChampionDuplicator","Champion Duplicator","o"],["DA_Consumable_LesserChampionDuplicator","Lesser Champion Duplicator","o"],["TFT_Consumable_ChampionDuplicator_I","Tiny Champion Duplicator","o"],["DA_MasterworkUpgrade","Masterwork Upgrade","o"],["DA_LuckyItemChest","Lucky Item Chest","o"],["DA_ScissorSalvager","Salvager","o"],["DA_RanduinsOmen","Randuin's Omen","o"],["DA_ChaliceOfPower","Chalice of Power","o"],["DA_ZekesHerald","Zeke's Herald","o"],["DA_ZZRotPortal","Zz'Rot Portal","o"],["DA_Heavenscale19_HeavenlyPrayer","Scroll of Heavenly Prayer","o"],["DA_Heavenscale19_DangerousItem","Scroll of The Beast","o"],["DA_Bard19_UniqueItem","Bard's Horn of the Traveler","o"]],"augs":[["DA_BackupBows","Backup Bows",1],["DA_BoxingLessons","Boxing Lessons",1],["DA_CalledShot","Called Shot",1],["DA_CapitalGainsI","Capital Gains",1],["DA_CarveAPath","Carve a Path",1],["DA_CasterApprentice","Caster Apprentice",1],["DA_CelestialBlessingI","Celestial Blessing",1],["DA_CognitiveTax","Cognitive Tax",1],["DA_CognitiveTaxPlus","Cognitive Tax+",1],["DA_ComponentBuffet","Component Buffet",1],["DA_CritQuintessence","Crit Rune+",1],["DA_Elise19_HeroAugment","Bite Marks",1],["DA_ExtraBuckles","Extra Buckles",1],["DA_FeelingLucky","Feeling Lucky+",1],["DA_FlowingTears","Flowing Tears",1],["DA_FocusedFire","Focused Fire",1],["DA_ForgeAFriend","Forge A Friend",1],["DA_FourFourTime","4/4 Time",1],["DA_IronAssets","Iron Assets",1],["DA_Kennen19_HeroAugment","He's Electric",1],["DA_KickStart","Kick Start",1],["DA_Kingslayer","Kingslayer",1],["DA_KnowledgeDownload","Knowledge Download",1],["DA_Lillia19_HeroAugment","Dancin' n' Prancin'",1],["DA_MarksmanApprentice","Marksman Apprentice",1],["DA_Olaf19_HeroAugment","Axe Crescendo",1],["DA_OneTwoFive","One, Two, Five!",1],["DA_PandorasBench","Pandora's Bench",1],["DA_PandorasItemsI","Pandora's Items",1],["DA_PartialAscension","Partial Ascension",1],["DA_PatienceIsAVirtue","Patience Is A Virtue",1],["DA_QuickStreaks","Quick Streaks",1],["DA_Recombobulator","Recombobulator",1],["DA_ReunionShowI","Reunion Show",1],["DA_RollingForDays","Rolling For Days",1],["DA_Sett19_HeroAugment","Punch Line",1],["DA_SilverDestiny","Silver Destiny",1],["DA_SilverDestinyPlus","Silver Destiny+",1],["DA_SilverDestinyPlusPlus","Silver Destiny++",1],["DA_SilverSpoon","Silver Spoon",1],["DA_SmallGrabBag","Small Grab Bag",1],["DA_StandUnited","Stand United",1],["DA_TankApprentice","Tank Apprentice",1],["DA_ThreeFourTime","3/4 Time",1],["DA_VIPAccess","Blind Box",1],["DA_VIPAccessPlus","Blind Box",1],["DA_VIPAccessPlusPlus","Blind Box",1],["DA_YoungAndWildAndFree","Young and Wild and Free",1],["DA_18_FOURcing","FOURcing",2],["DA_19_RareCollection","Rare Collection",2],["DA_AdvancedLoan","Advanced Loan",2],["DA_AdvancedLoanPlus","Advanced Loan+",2],["DA_AllThatShimmers+","All That Shimmers+",2],["DA_Annie19_HeroAugment","Tibbers! I Can't See the Stage",2],["DA_ArmedAndGenerous","Armed and Generous",2],["DA_ArmorStand","Armor Stand",2],["DA_Ascension","Ascension",2],["DA_Augment19_Heartsteel_BigSolo","Big Solo",2],["DA_Augment19_Heartsteel_SmallSquad","Small Squad",2],["DA_Augment19_Manager_StakeholderMeetingLate","Stakeholder Management+",2],["DA_BattleOfTheBands","Battle of the Bands",2],["DA_BigGrabBag","Big Grab Bag",2],["DA_BirthdayReunion","Birthday Reunion",2],["DA_BodyguardTraining","Bodyguard Training",2],["DA_BoosterPack","Booster Pack",2],["DA_BoosterPackPlus","Booster Pack+",2],["DA_BoosterPackPlusPlus","Booster Pack++",2],["DA_BronzeForLifeI","Bronze For Life",2],["DA_CapitalGainsII","Capital Gains II",2],["DA_CelestialBlessingII","Celestial Blessing II",2],["DA_ChallengersGrace","Challenger's Grace",2],["DA_Classical19_CombatAugment","Immortalized in Theater",2],["DA_ClearMind","Clear Mind",2],["DA_ClockworkAccelerator","Clockwork Accelerator",2],["DA_ClutteredMind","Cluttered Mind",2],["DA_CognitiveOverload","Cognitive Overload",2],["DA_ConstructACompanion","Construct a Companion",2],["DA_CryMeARiver","Cry Me A River",2],["DA_CyberneticImplants_Gold","Cybernetic Implants",2],["DA_CyberneticUplink_Gold","Cybernetic Uplink",2],["DA_DemonVision19_Deathbringer","Deathbringer",2],["DA_DemonVision19_RockAllNite","Rock All Nite",2],["DA_DuoQueue","Duo Queue",2],["DA_EarlyLearnings","Early Learnings",2],["DA_Epoch","Epoch",2],["DA_EpochPlus","Epoch+",2],["DA_ExclusiveCustomization","Exclusive Customization",2],["DA_ExplosiveGrowth","Explosive Growth",2],["DA_ExplosiveGrowthPlus","Explosive Growth+",2],["DA_GainGold","Knowledge Download II",2],["DA_Glitterbomb19_RerollExe","reroll.exe",2],["DA_GoldDestiny","Gold Destiny",2],["DA_GoldDestinyPlus","Gold Destiny+",2],["DA_GoodFOURtune","Good FOURtune",2],["DA_HeartOfSteel","Heart of Steel",2],["DA_HeroicGrabBag","Heroic Grab Bag",2],["DA_HeroicGrabBagPlus","Heroic Grab Bag+",2],["DA_HeroicGrabBagPlusPlus","Heroic Grab Bag++",2],["DA_Hustler","Hustler",2],["DA_InfinityProtection","Infinity Protection",2],["DA_InvestmentStrategyI","Investment Strategy",2],["DA_IonicSpark19_ForeverBurningBrighter","Forever Burning Brighter",2],["DA_IonicSpark19_LightUpTheSky","Light up the Sky",2],["DA_IonicSpark19_OurHeartsAligned","Our Hearts Aligned",2],["DA_Jazz19_DigOnThis","Dig on This",2],["DA_JeweledLotus_I","Jeweled Lotus",2],["DA_KDA19_RunningWild","Running Wild",2],["DA_KDA19_StarPower","Star Power",2],["DA_KnowYourEnemy","Know Your Enemy",2],["DA_LateGameScaling","Late Game Scaling",2],["DA_LegionOfThrees","Legion Of Threes",2],["DA_MaliciousMonetization","Malicious Monetization",2],["DA_MaxBuild","Max Build",2],["DA_MoneyHungryPlus","Money Hungry+",2],["DA_MoneyHungry_NotBroken","Money Hungry",2],["DA_NoScoutNoPivot","NO SCOUT NO PIVOT",2],["DA_PandorasItemsIIMinus","Pandora's Items II",2],["DA_PandorasItemsIIPlus","Pandora's Items II+",2],["DA_PandorasItemsIIPlusPlus","Pandora's Items II++",2],["DA_Pentakill19_GatheringStorm","Gathering Storm",2],["DA_PlotArmor","Plot Armor",2],["DA_PromisedProtection","Promised Protection",2],["DA_Renegade19_HighRolling","High Rolling",2],["DA_Renekton19_HeroAugment","Lifeguard on Duty",2],["DA_ReunionShowII","Reunion Show II",2],["DA_SeraphimsStaff","Seraphim's Staff",2],["DA_Slammin","Slammin'",2],["DA_SoloLeveling","Solo Leveling",2],["DA_SoloPlate","Solo Plate",2],["DA_SpeedyDoubleKill","Speedy Double Kill",2],["DA_SpiritOfRedemption","Spirit Of Redemption",2],["DA_SubmitToThePit","Submit to the Pit",2],["DA_Swiftstriker19_DeathByAThousandCuts","Death by a Thousand Cuts",2],["DA_ThatsThatEspresso","Espresso",2],["DA_TheGoldenDragon","The Golden Dragon",2],["DA_TimeSkip","Time Skip",2],["DA_TonsOfStatsI","Tons of Stats!",2],["DA_TradeSector","Trade Sector",2],["DA_TradeSectorPlus","Trade Sector+",2],["DA_VIPAccessII","Blind Box II",2],["DA_VIPAccessIIPlus","Blind Box II",2],["DA_WovenMagic","Woven Magic",2],["DA_19_ArcanistCirclet","Arcanist Circlet",3],["DA_19_ArcanistCrown","Arcanist Crown",3],["DA_19_ChoreographerCirclet","Choreographer Circlet",3],["DA_19_ChoreographerCrown","Choreographer Crown",3],["DA_19_DemonVisionCirclet","Rock Circlet",3],["DA_19_DemonVisionCrown","Rock Crown",3],["DA_19_HeartsteelCirclet","Heartsteel Circlet",3],["DA_19_HeartsteelCrown","Heartsteel Crown",3],["DA_19_HeartsteelPrismaticTour","Heartsteel Prismatic Tour",3],["DA_19_HeartsteelPrismaticTourPlus","Heartsteel Prismatic Tour+",3],["DA_19_HitmakerCirclet","Hitmaker Circlet",3],["DA_19_HitmakerCrown","Hitmaker Crown",3],["DA_19_IllBeatsCirclet","Illbeats Circlet",3],["DA_19_IllBeatsCrown","Illbeats Crown",3],["DA_19_IonicSparkCirclet","Ionic Spark Circlet",3],["DA_19_IonicSparkCrown","Ionic Spark Crown",3],["DA_19_IonicSparkPrismaticTour","Ionic Spark Prismatic Tour",3],["DA_19_IonicSparkPrismaticTourPlus","Ionic Spark Prismatic Tour+",3],["DA_19_JazzCirclet","Jazz Circlet",3],["DA_19_JazzCrown","Jazz Crown",3],["DA_19_KDACirclet","K/DA Circlet",3],["DA_19_KDACrown","K/DA Crown",3],["DA_19_KDAPrismaticTour","K/DA Prismatic Tour",3],["DA_19_KDAPrismaticTourPlus","K/DA Prismatic Tour+",3],["DA_19_MosherCirclet","Slayer Circlet",3],["DA_19_MosherCrown","Slayer Crown",3],["DA_19_OceanSongCirclet","Beach Pop Circlet",3],["DA_19_OceanSongCrown","Beach Pop Crown",3],["DA_19_PentakillCirclet","Pentakill Circlet",3],["DA_19_PentakillCrown","Pentakill Crown",3],["DA_19_PentakillPrismaticTour","Pentakill Prismatic Tour",3],["DA_19_PentakillPrismaticTourPlus","Pentakill Prismatic Tour+",3],["DA_19_RenegadeCirclet","Renegade Circlet",3],["DA_19_RenegadeCrown","Renegade Crown",3],["DA_19_SwiftstrikerCirclet","Swiftstriker Circlet",3],["DA_19_SwiftstrikerCrown","Swiftstriker Crown",3],["DA_19_TrueDamageCirclet","True Damage Circlet",3],["DA_19_TrueDamageCrown","True Damage Crown",3],["DA_19_TrueDamagePrismaticTour","True Damage Prismatic Tour",3],["DA_19_VirtuososCirclet","Classical Circlet",3],["DA_19_VirtuososCrown","Classical Crown",3],["DA_Augment19_Manager_ManagementTrack","Management Track",3],["DA_Augment19_Manager_ManagementTrackPlus","Management Track+",3],["DA_BronzeForLifeII","Bronze For Life II",3],["DA_BuildABud","Build A Bud",3],["DA_BuriedTreasuresIII","Buried Treasures III",3],["DA_CelestialBlessingIII","Celestial Blessing III",3],["DA_ComebackStory","Comeback Story",3],["DA_CommerceCore","Commerce Core",3],["DA_ComponentQuest","Component Quest",3],["DA_DeadlierBlades","Deadlier Blades",3],["DA_DeadlierCaps","Deadlier Caps",3],["DA_Flexible","Flexible",3],["DA_GiantAndMighty","Giant and Mighty",3],["DA_GoingLong","Going Long",3],["DA_GoldenGamble","Golden Gamble",3],["DA_GoldenGamblePlus","Golden Gamble+",3],["DA_GoldenGamblePlusPlus","Golden Gamble++",3],["DA_Heavenscale19_TheImmortalJourney","The Immortal Journey",3],["DA_HedgeFund","Hedge Fund",3],["DA_InvestedPlus","Invested+",3],["DA_InvestedPlusPlus","Invested++",3],["DA_InvestmentStrategy","Investment Strategy II",3],["DA_JeweledLotus_II","Jeweled Lotus II",3],["DA_LevelUp","Level Up!",3],["DA_LuckyGloves","Lucky Gloves",3],["DA_LuxurySubscription","Luxury Subscription",3],["DA_Min_Max","Min-Max",3],["DA_MoneyMonsoon","Money Monsoon",3],["DA_Oceansong19_EconAugment","Unearthed Treasure",3],["DA_OneBuffTwoBuff","One Buff Two Buff",3],["DA_PandorasBox","Pandora's Box",3],["DA_PrismaticDestinyPlus","Prismatic Destiny+",3],["DA_RadiantRascal","Radiant Rascal",3],["DA_Royalties","Royalties",3],["DA_ShimmerscaleEssence","Shimmerscale Essence",3],["DA_ShoppingSpree","Shopping Spree",3],["DA_SoulAwakening","Soul Awakening",3],["DA_SweetTreats","Sweet Treats",3],["DA_TheTraitTree","The Trait Tree",3],["DA_ThreeStepsAhead","Three Steps Ahead",3],["DA_TonsOfStatsII","TONS of Stats!",3],["DA_TrueDamage19_PainIntoPassion","Pain into Passion",3],["DA_UrfsGrabBag","Urf's Grab Bag",3],["DA_BranchingOutPlus","Branching Out+",1],["DA_TeamBuilding","Team Building",1],["DA_18_WeightTheWorth","Weight The Worth",2],["DA_CookingPot","Cooking Pot",2],["DA_URF","U.R.F",2],["DA_TheTraitTreePlus","The Trait Tree+",3],["DA_AugmentedPower","Augmented Power",1],["DA_BandOfThieves","Band of Thieves",1],["DA_BeltSmith1","Beltsmith",1],["DA_BranchingOut","Branching Out",1],["DA_BundleOShrooms","Bundle o' Shrooms",1],["DA_CaretakersAlly","Caretaker's Ally",1],["DA_ChampDelivery","Champ Delivery",1],["DA_ChampDeliveryPlus","Champ Delivery+",1],["DA_ChampDeliveryPlusPlus","Champ Delivery++",1],["DA_CheatCode","Cheat Code",1],["DA_Corrosion","Corrosion",1],["DA_CraftedCrafting","Crafted Crafting",1],["DA_CritQuintessence","Crit Rune",1],["DA_DangerousDuet","Strange Duet",1],["DA_Dummify","Dummify",1],["DA_ElectrochargeI","Electrocharge",1],["DA_Expedition","Expedition",1],["DA_FeelingLucky","Feeling Lucky",1],["DA_FighterApprentice","Fighter Apprentice",1],["DA_FighterFlight","Fighter Flight",1],["DA_FindYourCenter","Find Your Center",1],["DA_FutureFocused","Future Focused",1],["DA_GlassCannon_Silver","Glass Cannon",1],["DA_GoodForSomethingI","Good For Something",1],["DA_GroupHugI","Group Hug",1],["DA_HealingOrbsI","Healing Orbs",1],["DA_ItemGrabBag","Item Grab Bag",1],["DA_LateGameSpecialist","Late Game Specialist",1],["DA_LatentForge","Latent Forge",1],["DA_LoadedDice","Loaded Dice",1],["DA_MakeshiftArmorI","Makeshift Armor",1],["DA_MissedConnections","Missed Connections",1],["DA_OneTwosThree","One Twos Three",1],["DA_SliceOfLife","Slice of Life",1],["DA_SlightlyMagicRoll","Slightly Magic Roll",1],["DA_StaffSmith1","Staffsmith",1],["DA_StatsOnStats","Stats On Stats",1],["DA_Steamroll","Keeping Tempo",1],["DA_SwordSmith1","Swordsmith",1],["DA_TheDrop","The Drop",1],["DA_TheTower","The Tower",1],["DA_TwinGuardians","Twin Guardians",1],["DA_VerticalityI","Verticality",1],["DA_WorldTour","World Tour",1],["DA_19_AimHigh","Aim High",2],["DA_AllThatShimmers","All That Shimmers",2],["DA_ArcaneViktory","Arcane Viktor-y",2],["DA_Augment19_Manager_StakeholderMeeting","Stakeholder Management",2],["DA_BacklineBlueprint","Backline Blueprint",2],["DA_BeltSmith2","Beltsmith II",2],["DA_BonusGift","Bonus Gifts",2],["DA_BonusGiftPlus","Bonus Gifts+",2],["DA_BundleOShrooms","Bundle o' Shrooms II",2],["DA_CalculatedLoss","Calculated Loss",2],["DA_CaretakersFavor","Caretaker's Favor",2],["DA_ChaliceOfPowerAugment","Chalice of Power",2],["DA_ChampionAirdrop","Champion Airdrop",2],["DA_CheatCodeGold","Cheat Code II",2],["DA_Choreographer19_DanceParty","Dance Party",2],["DA_DangerousDuetII","Strange Duet II",2],["DA_DoubleTrouble","Double Trouble",2],["DA_ElectrochargeII","Electrocharge II",2],["DA_EpicRolldown","Epic Rolldown",2],["DA_FighterFlightII","Fighter Flight II",2],["DA_FrontlineFoundation","Frontline Foundation",2],["DA_GainGold","Gain 21 Gold",2],["DA_GainGold","Gain 28 Gold",2],["DA_GildedSteel","Gilded Steel",2],["DA_GlassCannon_Gold","Glass Cannon II",2],["DA_GroupHugII","Group Hug II",2],["DA_HardBargain","Hard Bargain",2],["DA_HealingOrbsII","Healing Orbs II",2],["DA_ItsMeBaby","It's Me, Baby",2],["DA_MagicRoll","Magic Roll",2],["DA_MakeshiftArmorII","Makeshift Armor II",2],["DA_Omelas","Sacrificial Dummy",2],["DA_PatientStudy","Patient Study",2],["DA_Pilfer","Pilfer",2],["DA_Pinata","Piñata",2],["DA_PortableForge","Portable Forge",2],["DA_RanduinsOmenAugment","Randuin's Omen",2],["DA_Replication","Replication",2],["DA_SalvageBin","Salvage Bin",2],["DA_SalvageBinPlus","Salvage Bin+",2],["DA_SlamminPlus","Slammin'+",2],["DA_SpreadingRoots","Spreading Roots",2],["DA_SpreadingRootsPlus","Spreading Roots+",2],["DA_Staffsmith","Staffsmith II",2],["DA_StatsOnStatsII","Stats On Stats II",2],["DA_Swordsmith","Swordsmith II",2],["DA_TheDropGold","The Drop II",2],["DA_VerticalityII","Verticality II",2],["DA_Warpath","Warpath",2],["DA_WorththeWait","Worth the Wait",2],["DA_ZZRotAugment","Zz'Rot Portal",2],["DA_ZekesHeraldAugment","Zeke's Herald",2],["DA_19_PyramidScheme","Pyramid Scheme",3],["DA_BandOfThievesII","Band of Thieves II",3],["DA_BandOfThievesIIPlus","Band of Thieves II+",3],["DA_BandOfThievesIIPlusPlus","Band of Thieves II++",3],["DA_BaronsLair","Baron's Lair",3],["DA_BeltOverflow","Belt Overflow",3],["DA_BirthdayPresent","Birthday Present",3],["DA_BoosterBox","Booster Box",3],["DA_CallToChaos","Call To Chaos",3],["DA_CheatCodePrismatic","Cheat Code III",3],["DA_Cloning","Cloning",3],["DA_CursedCrown","Cursed Crown",3],["DA_DangerousDuetIII","Strange Duet III",3],["DA_DuplicatorDeal","Duplicator Deal",3],["DA_ExpectedUnexpectedness","Expected Unexpectedness",3],["DA_ForgedInStrength","Forged In Strength",3],["DA_GoldenEgg","The Golden Egg",3],["DA_HoldTheLine","Hold the Line",3],["DA_LivingForge","Living Forge",3],["DA_LuckyGlovesPlus","Lucky Gloves+",3],["DA_MadScience","Mad Science",3],["DA_NestingAnvils","Nesting Anvils",3],["DA_NestingAnvilsPlus","Nesting Anvils+",3],["DA_PandorasItemsIII","Pandora's Items III",3],["DA_PrismaticDestiny","Prismatic Destiny",3],["DA_PrismaticTicket","Prismatic Ticket",3],["DA_RadiantRelic","Radiant Relics",3],["DA_Retribution","Retribution",3],["DA_StarOfTheShow","Star of the Show",3],["DA_SwordOverflow","Sword Overflow",3],["DA_TacticiansKitchen","Tactician's Kitchen",3],["DA_TraitLadder","Trait Ladder",3],["DA_UpwardMobility","Upward Mobility",3],["DA_VerticalityIII","Verticality III",3],["DA_WandOverflow","Wand Overflow",3],["DA_WeStickTogether","We Stick Together",3],["DA_WorththeWaitII","Worth the Wait II",3]]};

  /* __PROGUESS_POOL_START__ */
  var POOL_DATE = "2026-12-25";
  var POOL = [
  {"id":"itm-lukwer-25-8efdb","arc":1,"kind":"item","stage":"2-5","phase":"Planning","q":"Slam or greed at 2-5?","hud":{"hp":100,"gold":30,"lvl":4,"streak":3,"xp":[2,10]},"board":[["Olaf19",4,1,[]],["Taric19",5,2,[]],["Katarina19",13,2,[]],["Karthus19",27,1,[]]],"bench":["Component_SparringGloves","Consumable_ItemRemover","Reforger","Component_TearOfTheGoddess","Component_NeedlesslyLargeRod","Component_BFSword"],"augs":["Kingslayer"],"choices":[{"label":"Slam Jeweled Gauntlet on Karthus","detail":"Needlessly Large Rod + Sparring Gloves on 1★ Karthus","icon":{"t":"item","k":["JeweledGauntlet"]},"isPro":true},{"label":"Slam Hextech Gunblade on Karthus","detail":"B.F. Sword + Needlessly Large Rod on 1★ Karthus","icon":{"t":"item","k":["HextechGunblade"]}},{"label":"Slam Spear of Shojin on Karthus","detail":"B.F. Sword + Tear Of The Goddess on 1★ Karthus","icon":{"t":"item","k":["SpearOfShojin"]}},{"label":"Hold components","detail":"Greed Sparring Gloves, Tear Of The Goddess, Needlessly Large Rod +1 into 2-6","icon":{"t":"g","k":"hold"}}],"pro":{"login":"lukwer","name":"Lukwer","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"AMER","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_lukwer_g8_1798081763576_p1","outcome":"Lukwer slammed Jeweled Gauntlet (Needlessly Large Rod + Sparring Gloves) onto 1★ Karthus before 2-6. Board AVP 5.05 → 2.30. Finished 1st.","nextStage":"2-6","nextHud":{"lvl":5,"gold":25,"hp":100},"evalBefore":{"avp":5.05,"top4":36,"first":8,"probs":[8,8,10,11,14,19,19,11]},"evalAfter":{"avp":2.3,"top4":92,"first":37,"probs":[37,27,18,10,5,2,1,0]},"vod":"https://www.twitch.tv/videos/2967161968?t=4h34m06s","vodOffset":"4h34m06s"},"champBench":[["Ziggs19",0,1,[]],["Kayn19",1,1,[]],["Renekton19",2,1,[]]],"shop":["Jax19","Elise19","Amumu19","Ezreal19","Swain19"],"standings":[{"name":"Pro","hp":100,"you":true},{"name":"Player 1","hp":97},{"name":"Player 2","hp":97},{"name":"Player 3","hp":95},{"name":"Player 4","hp":93},{"name":"Player 5","hp":92},{"name":"Player 6","hp":92},{"name":"Player 7","hp":84}],"encounter":{"id":15,"name":"Lucky Treasure"}},
  {"id":"itm-imsofresh-25-5514d","arc":1,"kind":"item","stage":"2-5","phase":"Planning","q":"Slam or greed at 2-5?","hud":{"hp":89,"gold":27,"lvl":4,"streak":1,"xp":[2,10]},"board":[["Olaf19",4,2,[]],["Annie19",5,1,[]],["Gnar19",26,1,[]],["Karthus19",27,1,[]]],"bench":["Consumable_ItemRemover","Component_NeedlesslyLargeRod","Component_ChainVest","Component_SparringGloves","Component_RecurveBow"],"augs":["GoodForSomethingI"],"choices":[{"label":"Slam Jeweled Gauntlet on Karthus","detail":"Needlessly Large Rod + Sparring Gloves on 1★ Karthus","icon":{"t":"item","k":["JeweledGauntlet"]},"isPro":true},{"label":"Slam Guinsoo's Rageblade on Olaf","detail":"Recurve Bow + Needlessly Large Rod on 2★ Olaf","icon":{"t":"item","k":["GuinsoosRageblade"]}},{"label":"Slam Titan's Resolve on Olaf","detail":"Recurve Bow + Chain Vest on 2★ Olaf","icon":{"t":"item","k":["TitansResolve"]}},{"label":"Hold components","detail":"Greed Needlessly Large Rod, Chain Vest, Sparring Gloves +1 into 2-6","icon":{"t":"g","k":"hold"}}],"pro":{"login":"imsofresh","name":"ImSoFresh","tier":1,"tierLabel":"Tier 1 Pro · Challenger","region":"EMEA","placement":4,"date":"2026-12-24","patch":"19.2b","gameId":"chall_imsofresh_g7_1798117894638_p4","outcome":"ImSoFresh slammed Jeweled Gauntlet (Needlessly Large Rod + Sparring Gloves) onto 1★ Karthus before 2-6. Board AVP 4.87 → 4.08. Finished 4th.","nextStage":"2-6","nextHud":{"lvl":4,"gold":40,"hp":89},"evalBefore":{"avp":4.87,"top4":41,"first":9,"probs":[9,10,11,12,14,16,17,11]},"evalAfter":{"avp":4.08,"top4":56,"first":14,"probs":[14,14,14,15,15,14,10,4]},"vod":"https://www.twitch.tv/videos/2967552803?t=3h38m35s","vodOffset":"3h38m35s"},"champBench":[["Varus19",0,1,[]],["Galio19",1,1,[]]],"shop":["Nasus19","Yunara19","Ekko19","Yunara19","Briar19"],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":96},{"name":"Player 3","hp":96},{"name":"Player 4","hp":96},{"name":"Player 5","hp":90},{"name":"Player 6","hp":90},{"name":"Pro","hp":89,"you":true},{"name":"Player 7","hp":84}],"encounter":{"id":16,"name":"Reroll Subscription"}},
  {"id":"itm-boxbox-25-38f4e","arc":1,"kind":"item","stage":"2-5","phase":"Planning","q":"Slam or greed at 2-5?","hud":{"hp":100,"gold":21,"lvl":5,"streak":3,"xp":[0,20]},"board":[["Gragas19",4,1,[]],["Taric19",5,2,[]],["Gnar19",26,1,[]],["Kaisa19",27,1,[]]],"bench":["Consumable_ItemRemover","Component_TearOfTheGoddess","Component_BFSword","GuinsoosRageblade","Artifact_GamblersBlade","ScissorSalvager","Component_SparringGloves"],"augs":["AllThatShimmers"],"choices":[{"label":"Slam Spear of Shojin on Kai'Sa","detail":"B.F. Sword + Tear Of The Goddess on 1★ Kai'Sa","icon":{"t":"item","k":["SpearOfShojin"]},"isPro":true},{"label":"Slam Infinity Edge on Kai'Sa","detail":"B.F. Sword + Sparring Gloves on 1★ Kai'Sa","icon":{"t":"item","k":["InfinityEdge"]}},{"label":"Slam Hand Of Justice on Kai'Sa","detail":"Tear Of The Goddess + Sparring Gloves on 1★ Kai'Sa","icon":{"t":"item","k":["HandOfJustice"]}},{"label":"Hold components","detail":"Greed Tear Of The Goddess, B.F. Sword, Sparring Gloves into 2-6","icon":{"t":"g","k":"hold"}}],"pro":{"login":"boxbox","name":"BoxBox","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"AMER","placement":3,"date":"2026-12-24","patch":"19.2b","gameId":"chall_boxbox_g14_1798101603972_p3","outcome":"BoxBox slammed Spear of Shojin (B.F. Sword + Tear Of The Goddess) onto 1★ Kai'Sa before 2-6. Board AVP 5.13 → 2.64. Finished 3rd.","nextStage":"2-6","nextHud":{"lvl":5,"gold":26,"hp":100},"evalBefore":{"avp":5.13,"top4":36,"first":8,"probs":[8,8,9,11,13,18,20,13]},"evalAfter":{"avp":2.64,"top4":86,"first":30,"probs":[31,24,19,13,8,4,1,0]},"vod":"https://www.twitch.tv/videos/2967263197?t=7h52m51s","vodOffset":"7h52m51s"},"champBench":[["Illaoi19",0,1,[]],["Olaf19",2,1,[]],["Annie19",3,1,[]]],"shop":["Illaoi19","Kennen19","Swain19","Zoe19","Qiyana19"],"standings":[{"name":"Pro","hp":100,"you":true},{"name":"Player 1","hp":100},{"name":"Player 2","hp":95},{"name":"Player 3","hp":95},{"name":"Player 4","hp":89},{"name":"Player 5","hp":88},{"name":"Player 6","hp":88},{"name":"Player 7","hp":83}],"encounter":{"id":17,"name":"Gwen's Gifts"}},
  {"id":"grd-pasdeboltf-25-8df70","arc":1,"kind":"item","stage":"2-5","phase":"Planning","q":"Slam or greed at 2-5?","hud":{"hp":86,"gold":28,"lvl":4,"streak":-3,"xp":[4,10]},"board":[["Renekton19",19,1,[]],["Swain19",25,1,[]],["Taric19",26,1,[]],["Zoe19",27,1,[]]],"bench":["Consumable_ItemRemover","Component_SparringGloves","Component_NegatronCloak","Component_ChainVest","Component_TearOfTheGoddess"],"augs":["Pinata"],"choices":[{"label":"Hold all components","detail":"Greed Sparring Gloves, Negatron Cloak, Chain Vest +1 unslammed into 2-6","icon":{"t":"g","k":"hold"},"isPro":true},{"label":"Slam Protector's Vow on Swain","detail":"Tear Of The Goddess + Chain Vest on 1★ Swain","icon":{"t":"item","k":["ProtectorsVow"]}},{"label":"Slam Adaptive Helm on Swain","detail":"Tear Of The Goddess + Negatron Cloak on 1★ Swain","icon":{"t":"item","k":["AdaptiveHelm"]}}],"pro":{"login":"pasdebol_tft","name":"PasDeBol","tier":1,"tierLabel":"Tier 1 Pro · Challenger","region":"EMEA","placement":7,"date":"2026-12-24","patch":"19.2b","gameId":"chall_pasdebol_tft_g7_1798121046420_p7","outcome":"PasDeBol greeded all 4 components (Sparring Gloves, Negatron Cloak, Chain Vest +1) into 2-6 instead of slamming. Board AVP 4.46 → 4.29. Finished 7th.","nextStage":"2-6","nextHud":{"lvl":4,"gold":39,"hp":79},"evalBefore":{"avp":4.46,"top4":49,"first":12,"probs":[12,12,12,13,14,16,14,7]},"evalAfter":{"avp":4.29,"top4":52,"first":11,"probs":[11,12,14,16,16,16,11,4]},"vod":"https://www.twitch.tv/videos/2967574131?t=3h38m45s","vodOffset":"3h38m45s"},"champBench":[["Illaoi19",4,1,[]],["Zoe19",8,1,[]]],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":100},{"name":"Player 3","hp":97},{"name":"Player 4","hp":96},{"name":"Player 5","hp":93},{"name":"Pro","hp":86,"you":true},{"name":"Player 6","hp":85},{"name":"Player 7","hp":83}],"encounter":{"id":4,"name":"Cheaper Levels"}},
  {"id":"grd-reunicoce-25-857c4","arc":1,"kind":"item","stage":"2-5","phase":"Planning","q":"Slam or greed at 2-5?","hud":{"hp":82,"gold":42,"lvl":4,"streak":-3,"xp":[2,10]},"board":[["Olaf19",1,1,[]],["Karthus19",21,1,[]],["Gnar19",22,1,[]],["Gnar19",23,1,[]]],"bench":["Consumable_ItemRemover","Component_RecurveBow","Component_ChainVest","Component_TearOfTheGoddess","Component_NeedlesslyLargeRod"],"augs":["CapitalGainsII"],"choices":[{"label":"Hold all components","detail":"Greed Recurve Bow, Chain Vest, Tear Of The Goddess +1 unslammed into 2-6","icon":{"t":"g","k":"hold"},"isPro":true},{"label":"Slam Guinsoo's Rageblade on Karthus","detail":"Recurve Bow + Needlessly Large Rod on 1★ Karthus","icon":{"t":"item","k":["GuinsoosRageblade"]}},{"label":"Slam Void Staff on Karthus","detail":"Recurve Bow + Tear Of The Goddess on 1★ Karthus","icon":{"t":"item","k":["VoidStaff"]}}],"pro":{"login":"reunicoce","name":"Reunic","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"APAC","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_reunicoce_g6_1798108506860_p1","outcome":"Reunic greeded all 4 components (Recurve Bow, Chain Vest, Tear Of The Goddess +1) into 2-6 instead of slamming. Board AVP 6.60 → 6.43. Finished 1st.","nextStage":"2-6","nextHud":{"lvl":4,"gold":52,"hp":75},"evalBefore":{"avp":6.6,"top4":16,"first":3,"probs":[3,4,4,5,7,9,17,51]},"evalAfter":{"avp":6.43,"top4":19,"first":3,"probs":[3,4,5,6,7,10,16,49]},"vod":"https://www.twitch.tv/videos/2967499364?t=3h23m30s","vodOffset":"3h23m30s"},"shop":["Nasus19","Katarina19","Lux19","Sett19","Elise19"],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":95},{"name":"Player 3","hp":94},{"name":"Player 4","hp":92},{"name":"Player 5","hp":90},{"name":"Player 6","hp":84},{"name":"Pro","hp":82,"you":true},{"name":"Player 7","hp":null}]},
  {"id":"aug-cambulee-32-9a0df","arc":2,"kind":"augment","stage":"3-2","phase":"Augment","q":"Which augment at 3-2?","hud":{"hp":91,"gold":30,"lvl":6,"streak":-1,"xp":[0,36]},"board":[["Kayn19",0,2,["InfinityEdge"]],["Sett19",2,2,["SpiritVisage"]],["Ezreal19",21,1,[]],["Swain19",22,1,[]],["Camille19",23,1,[]],["Varus19",24,1,[]]],"bench":["Consumable_ItemRemover","TFT19_Heartsteel19_Selector1","Component_NegatronCloak","Component_ChainVest","Component_RecurveBow"],"augs":["Slammin"],"choices":[{"label":"Booster Pack+","detail":"Gold · Gain bonus gold of random champions. (At least one high-cost guaranteed!)","icon":{"t":"aug","k":"BoosterPackPlus"}},{"label":"Battle of the Bands","detail":"Gold · If you have enough active Bands, your team gains bonus Attack Damage and Ability Power","icon":{"t":"aug","k":"BattleOfTheBands"}},{"label":"Armor Stand","detail":"Gold · Gain a Training Dummy with a Thief's Gloves. It always rolls Tank items","icon":{"t":"aug","k":"ArmorStand"},"isPro":true}],"pro":{"login":"cambulee","name":"Cambulee","tier":1,"tierLabel":"Tier 1 Pro · Challenger","region":"AMER","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_cambulee_g5_1798105057663_p1","outcome":"Cambulee rerolled Jeweled Lotus → Booster Pack+, then locked Armor Stand (18s decision). Entering 3-2: Lv 6 · 39g · 91 HP. Finished 1st.","nextStage":"3-2","nextHud":{"lvl":6,"gold":39,"hp":91},"thinkSec":17.9,"vod":"https://www.twitch.tv/videos/2967498466?t=2h34m35s","vodOffset":"2h34m35s"},"champBench":[["Camille19",0,1,[]],["Ezreal19",1,1,[]],["Swain19",3,1,[]],["KSante19",7,1,[]],["Katarina19",8,1,[]]],"shop":["Braum19","Senna19","Gnar19","Kayn19","Elise19"],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":94},{"name":"Pro","hp":91,"you":true},{"name":"Player 3","hp":90},{"name":"Player 4","hp":90},{"name":"Player 5","hp":83},{"name":"Player 6","hp":71},{"name":"Player 7","hp":70}],"encounter":{"id":8,"name":"Golden Finale"}},
  {"id":"aug-voltariux-32-63cbe","arc":2,"kind":"augment","stage":"3-2","phase":"Augment","q":"Which augment at 3-2?","hud":{"hp":92,"gold":37,"lvl":5,"streak":2,"xp":[2,20]},"board":[["Illaoi19",2,2,["Component_GiantsBelt"]],["Elise19",8,2,[]],["Illaoi19",9,2,[]],["Kaisa19",21,2,["Artifact_GamblersBlade","KrakensFury"]],["Gnar19",22,2,[]]],"bench":["Consumable_ItemRemover","Component_BFSword","Component_ChainVest","Component_GiantsBelt"],"augs":["AllThatShimmers"],"choices":[{"label":"Gain 21 Gold","detail":"Gold · Gain 21 gold","icon":{"t":"aug","k":297}},{"label":"Gold Destiny+","detail":"Gold · Gain a random Gold Augment and 5 gold","icon":{"t":"aug","k":"GoldDestinyPlus"}},{"label":"Spirit Of Redemption","detail":"Gold · Gain a Spirit Visage. Periodically, Spirit Visage heals allies nearby for bonus of their missing Health","icon":{"t":"aug","k":"SpiritOfRedemption"},"isPro":true}],"pro":{"login":"voltariux","name":"Voltariux","tier":1,"tierLabel":"Tier 1 Pro · Challenger","region":"EMEA","placement":2,"date":"2026-12-24","patch":"19.2b","gameId":"chall_voltariux_g2_1798121513551_p2","outcome":"Voltariux rerolled Double Trouble → Gold Destiny+, then locked Spirit Of Redemption (16s decision). Entering 3-2: Lv 5 · 50g · 92 HP. Finished 2nd.","nextStage":"3-2","nextHud":{"lvl":5,"gold":50,"hp":92},"thinkSec":15.8,"vod":"https://www.twitch.tv/videos/2967665449?t=44m41s","vodOffset":"44m41s"},"shop":[null,null,"Yorick19","Jax19","Annie19"],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":100},{"name":"Pro","hp":92,"you":true},{"name":"Player 3","hp":89},{"name":"Player 4","hp":84},{"name":"Player 5","hp":78},{"name":"Player 6","hp":77},{"name":"Player 7","hp":75}],"encounter":{"id":1,"name":"Golden Gala"}},
  {"id":"aug-snoodyboo-32-d43a9","arc":2,"kind":"augment","stage":"3-2","phase":"Augment","q":"Which augment at 3-2?","hud":{"hp":72,"gold":51,"lvl":5,"streak":-5,"xp":[6,20]},"board":[["Olaf19",3,2,["KDA19_Emblem"]],["Viego19",24,1,[]],["Seraphine19_Indie",25,1,[]],["Ziggs19",26,1,[]],["Gnar19",27,2,["Choreographer19_Emblem","GuinsoosRageblade","Swiftstriker19_Emblem"]]],"bench":["Consumable_ItemRemover","Component_ChainVest","Component_TearOfTheGoddess","Component_NegatronCloak","Component_ChainVest"],"augs":["Epoch"],"choices":[{"label":"The Immortal Journey","detail":"Prismatic · Gain a Xayah, a Spear of Shojin and bonus gold","icon":{"t":"aug","k":"Heavenscale19_TheImmortalJourney"}},{"label":"Prismatic Destiny+","detail":"Prismatic · Gain a random Prismatic Augment and 7 gold","icon":{"t":"aug","k":"PrismaticDestinyPlus"},"isPro":true},{"label":"Golden Gamble+","detail":"Prismatic · Gain 3 gold and flip a coin. If heads, gain a Radiant Lucky Item Chest","icon":{"t":"aug","k":"GoldenGamblePlus"}}],"pro":{"login":"snoodyboo","name":"Snoodyboo","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"EMEA","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_snoodyboo_g8_1798112538561_p1","outcome":"Snoodyboo rerolled Min-Max → Golden Gamble+, Nesting Anvils → The Immortal Journey, then locked Prismatic Destiny+ (28s decision). Entering 3-2: Lv 7 · 18g · 72 HP. Finished 1st.","nextStage":"3-2","nextHud":{"lvl":7,"gold":18,"hp":72},"thinkSec":28.0,"vod":"https://www.twitch.tv/videos/2967536434?t=2h55m10s","vodOffset":"2h55m10s"},"champBench":[["Swain19",6,1,[]],["Karthus19",7,1,[]],["Karthus19",8,1,[]]],"shop":["Elise19","Illaoi19","Camille19","Lillia19",null],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":94},{"name":"Player 3","hp":94},{"name":"Player 4","hp":91},{"name":"Player 5","hp":88},{"name":"Player 6","hp":75},{"name":"Player 7","hp":74},{"name":"Pro","hp":72,"you":true}],"encounter":{"id":7,"name":"Emblem Ensemble"}},
  {"id":"aug-spencertft-32-157c9","arc":2,"kind":"augment","stage":"3-2","phase":"Augment","q":"Which augment at 3-2?","hud":{"hp":86,"gold":60,"lvl":5,"streak":1,"xp":[2,20]},"board":[["Swain19",4,1,[]],["Galio19",5,1,[]],["Seraphine19_Indie",25,1,[]],["Ziggs19",26,1,[]],["Bard19",27,1,["Bard19_UniqueItem"]]],"bench":["Consumable_LesserChampionDuplicator","Consumable_ItemRemover","Component_SparringGloves","Component_TearOfTheGoddess","Component_NegatronCloak","Component_GiantsBelt","Component_NeedlesslyLargeRod"],"augs":[],"choices":[{"label":"Prismatic Destiny+","detail":"Prismatic · Gain a random Prismatic Augment and 7 gold","icon":{"t":"aug","k":"PrismaticDestinyPlus"}},{"label":"Wand Overflow","detail":"Prismatic · Gain Needlessly Large Rods. Your Needlessly Large Rods grant bonus Attack Speed","icon":{"t":"aug","k":"WandOverflow"},"isPro":true},{"label":"Pandora's Box","detail":"Prismatic · Champions on your board permanently transform into random champions 1 cost tier higher (max 5)","icon":{"t":"aug","k":"PandorasBox"}}],"pro":{"login":"spencer_tft","name":"SpencerTFT","tier":1,"tierLabel":"Tier 1 Pro · Challenger","region":"AMER","placement":6,"date":"2026-12-24","patch":"19.2b","gameId":"chall_spencer_tft_g9_1798127119353_p6","outcome":"SpencerTFT rerolled Belt Overflow → Prismatic Destiny+, then locked Wand Overflow (24s decision). Entering 3-2: Lv 6 · 49g · 78 HP. Finished 6th.","nextStage":"3-2","nextHud":{"lvl":6,"gold":49,"hp":78},"thinkSec":23.7,"vod":"https://www.twitch.tv/videos/2967577731?t=5h13m33s","vodOffset":"5h13m33s"},"champBench":[["Amumu19",6,1,[]],["Seraphine19_Indie",8,1,[]]],"shop":["Qiyana19","Nasus19","Ezreal19","Illaoi19","Elise19"],"standings":[{"name":"Player 1","hp":97},{"name":"Player 2","hp":96},{"name":"Player 3","hp":93},{"name":"Player 4","hp":92},{"name":"Player 5","hp":89},{"name":"Pro","hp":86,"you":true},{"name":"Player 6","hp":74},{"name":"Player 7","hp":72}]},
  {"id":"aug-magarky-32-06ea8","arc":2,"kind":"augment","stage":"3-2","phase":"Augment","q":"Which augment at 3-2?","hud":{"hp":null,"gold":94,"lvl":5,"streak":2,"xp":[6,20]},"board":[["Annie19",3,2,["GargoyleStoneplate"]],["Olaf19",9,1,[]],["Braum19",10,1,[]],["Gnar19",21,1,["LastWhisper"]],["Karthus19",22,2,[]]],"bench":["Consumable_ItemRemover","AdaptiveHelm","Reforger"],"augs":["HedgeFund"],"choices":[{"label":"One Buff Two Buff","detail":"Prismatic · Gain a Red Buff, a Blue Buff, and a Champion Duplicator","icon":{"t":"aug","k":"OneBuffTwoBuff"},"isPro":true},{"label":"Golden Gamble+","detail":"Prismatic · Gain 3 gold and flip a coin. If heads, gain a Radiant Lucky Item Chest","icon":{"t":"aug","k":"GoldenGamblePlus"}},{"label":"Nesting Anvils","detail":"Prismatic · Gain an Artifact Anvil. After you open it, gain a Component Anvil. After you open that, gain bonus gold","icon":{"t":"aug","k":"NestingAnvils"}}],"pro":{"login":"magarky","name":"Magarky","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"EMEA","placement":3,"date":"2026-12-23","patch":"19.2b","gameId":"chall_magarky_g2_1798063599973_p3","outcome":"Magarky rerolled Giant and Mighty → Nesting Anvils, Soul Awakening → Golden Gamble+, then locked One Buff Two Buff (39s decision). Entering 3-2: Lv 6 · 95g · 83 HP. Finished 3rd.","nextStage":"3-2","nextHud":{"lvl":6,"gold":95,"hp":83},"thinkSec":39.0,"vod":"https://www.twitch.tv/videos/2967101865?t=51m26s","vodOffset":"51m26s"},"champBench":[["Olaf19",4,1,[]],["Taric19",8,1,[]]],"shop":["Lillia19",null,"Katarina19","Lillia19","Katarina19"],"encounter":{"id":14,"name":"Prismatic Tour"}},
  {"id":"itm-reclstft-41-24635","arc":3,"kind":"item","stage":"4-1","phase":"Planning","q":"Slam or greed at 4-1?","hud":{"hp":43,"gold":54,"lvl":7,"streak":-3,"xp":[2,60]},"board":[["Illaoi19",4,2,[]],["Amumu19",8,2,[]],["Braum19",23,1,[]],["Draven19",24,2,[]],["Gnar19",25,1,[]],["Kaisa19",26,1,[]]],"bench":["Consumable_ItemRemover","Consumable_LesserChampionDuplicator","Consumable_LesserChampionDuplicator","Component_RecurveBow","Component_SparringGloves","Component_BFSword","Component_GiantsBelt","GuinsoosRageblade","StrikersFlail","InfinityEdge"],"augs":["Swiftstriker19_DeathByAThousandCuts","HeroicGrabBagPlus"],"choices":[{"label":"Slam Last Whisper on Draven","detail":"Recurve Bow + Sparring Gloves on 2★ Draven","icon":{"t":"item","k":["LastWhisper"]},"isPro":true},{"label":"Slam Giant Slayer on Kai'Sa","detail":"B.F. Sword + Recurve Bow on 1★ Kai'Sa","icon":{"t":"item","k":["GiantSlayer"]}},{"label":"Slam Sterak's Gage on Kai'Sa","detail":"B.F. Sword + Giant's Belt on 1★ Kai'Sa","icon":{"t":"item","k":["SteraksGage"]}},{"label":"Hold components","detail":"Greed Recurve Bow, Sparring Gloves, B.F. Sword +1 into 4-2","icon":{"t":"g","k":"hold"}}],"pro":{"login":"recls_tft","name":"Recls","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"APAC","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_recls_tft_g3_1798110912029_p1","outcome":"Recls slammed Last Whisper (Recurve Bow + Sparring Gloves) onto 2★ Draven before 4-2. Board AVP 6.08 → 1.57. Finished 1st.","nextStage":"4-2","nextHud":{"lvl":7,"gold":15,"hp":43},"evalBefore":{"avp":6.08,"top4":6,"first":0,"probs":[0,1,1,4,13,49,28,4]},"evalAfter":{"avp":1.57,"top4":100,"first":57,"probs":[57,32,10,1,0,0,0,0]},"vod":"https://www.twitch.tv/videos/2967557200?t=1h41m29s","vodOffset":"1h41m29s"},"champBench":[["Gragas19",0,1,[]],["Swain19",1,1,[]],["Gnar19",3,1,[]],["Illaoi19",7,1,[]],["Kaisa19",8,1,[]]],"shop":["Viego19",null,null,"Malzahar19","Malzahar19"],"standings":[{"name":"Player 1","hp":79},{"name":"Player 2","hp":73},{"name":"Player 3","hp":67},{"name":"Player 4","hp":64},{"name":"Player 5","hp":62},{"name":"Player 6","hp":62},{"name":"Player 7","hp":61},{"name":"Pro","hp":43,"you":true}],"encounter":{"id":7,"name":"Emblem Ensemble"}},
  {"id":"itm-shomatft-41-ce21b","arc":3,"kind":"item","stage":"4-1","phase":"Planning","q":"Slam or greed at 4-1?","hud":{"hp":54,"gold":59,"lvl":7,"streak":-2,"xp":[6,60]},"board":[["Annie19",3,1,["Frontman19_Emblem","Bodyguard19_Emblem"]],["KSante19",16,1,["IonicSpark19_Emblem"]],["Briar19",17,1,["Hitmaker19_Emblem"]],["Elise19",18,1,[]],["Jinx19",21,1,["LastWhisper","GuinsoosRageblade","InfinityEdge"]],["Aurora19",22,1,[]],["Lux19",23,1,[]]],"bench":["Component_NeedlesslyLargeRod","Component_TearOfTheGoddess","Component_RecurveBow","Consumable_ItemRemover","Reforger","Component_BFSword","Component_ChainVest"],"augs":["VIPAccessII","Flexible","BranchingOutPlus"],"choices":[{"label":"Slam Crownguard on Annie","detail":"Needlessly Large Rod + Chain Vest on 1★ Annie","icon":{"t":"item","k":["Crownguard"]},"isPro":true},{"label":"Slam Giant Slayer on Briar","detail":"B.F. Sword + Recurve Bow on 1★ Briar","icon":{"t":"item","k":["GiantSlayer"]}},{"label":"Slam Hextech Gunblade on Aurora","detail":"B.F. Sword + Needlessly Large Rod on 1★ Aurora","icon":{"t":"item","k":["HextechGunblade"]}},{"label":"Hold components","detail":"Greed Needlessly Large Rod, Tear Of The Goddess, Recurve Bow +2 into 4-2","icon":{"t":"g","k":"hold"}}],"pro":{"login":"shomatft","name":"Shoma","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"AMER","placement":2,"date":"2026-12-24","patch":"19.2b","gameId":"chall_shomatft_g17_1798105400612_p2","outcome":"Shoma slammed Crownguard (Needlessly Large Rod + Chain Vest) onto 1★ Annie before 4-2. Board AVP 3.64 → 2.49. Finished 2nd.","nextStage":"4-2","nextHud":{"lvl":8,"gold":3,"hp":54},"evalBefore":{"avp":3.64,"top4":74,"first":8,"probs":[8,12,19,35,21,5,0,0]},"evalAfter":{"avp":2.49,"top4":91,"first":30,"probs":[29,26,21,15,7,2,0,0]},"vod":"https://www.twitch.tv/videos/2967201382?t=10h26m21s","vodOffset":"10h26m21s"},"champBench":[["Yunara19",6,1,[]],["Briar19",7,1,[]],["Elise19",8,1,[]]],"shop":["Kayn19","Swain19",null,null,"Gnar19"],"standings":[{"name":"Player 1","hp":92},{"name":"Player 2","hp":92},{"name":"Player 3","hp":69},{"name":"Player 4","hp":64},{"name":"Player 5","hp":63},{"name":"Pro","hp":54,"you":true},{"name":"Player 6","hp":45},{"name":"Player 7","hp":23}]},
  {"id":"itm-tftoddy-41-95f68","arc":3,"kind":"item","stage":"4-1","phase":"Planning","q":"Slam or greed at 4-1?","hud":{"hp":53,"gold":22,"lvl":8,"streak":3,"xp":[1,68]},"board":[["Garen19",3,2,["GargoyleStoneplate","GargoyleStoneplate"]],["Galio19",9,1,[]],["KSante19",10,1,[]],["Yuumi19",21,1,["SpearOfShojin","Arcanist19_Emblem"]],["Bard19",22,1,["IllBeats19_Emblem","Bard19_UniqueItem"]],["Lucian19",23,2,[]],["Mel19",24,1,[]]],"bench":["Consumable_ItemRemover","Component_RecurveBow","Component_TearOfTheGoddess","Component_SparringGloves","Component_NegatronCloak","Component_NegatronCloak","Component_GiantsBelt","Component_GiantsBelt","Reforger"],"augs":["SpreadingRoots","SoloPlate"],"choices":[{"label":"Slam Warmog's Armor on Garen","detail":"Giant's Belt + Giant's Belt on 2★ Garen","icon":{"t":"item","k":["WarmogsArmor"]},"isPro":true},{"label":"Slam Void Staff on Yuumi","detail":"Recurve Bow + Tear Of The Goddess on 1★ Yuumi","icon":{"t":"item","k":["VoidStaff"]}},{"label":"Slam Kraken's Fury on Bard","detail":"Recurve Bow + Negatron Cloak on 1★ Bard","icon":{"t":"item","k":["KrakensFury"]}},{"label":"Hold components","detail":"Greed Recurve Bow, Tear Of The Goddess, Sparring Gloves +4 into 4-2","icon":{"t":"g","k":"hold"}}],"pro":{"login":"tftoddy","name":"tftoddy","tier":3,"tierLabel":"Challenger","region":"","placement":3,"date":"2026-12-24","patch":"19.2b","gameId":"chall_tftoddy_g7_1798079054191_p3","outcome":"tftoddy slammed Warmog's Armor (Giant's Belt + Giant's Belt) onto 2★ Garen before 4-2. Board AVP 3.15 → 1.54. Finished 3rd.","nextStage":"4-2","nextHud":{"lvl":8,"gold":7,"hp":53},"evalBefore":{"avp":3.15,"top4":90,"first":9,"probs":[9,16,37,28,9,1,0,0]},"evalAfter":{"avp":1.54,"top4":100,"first":60,"probs":[59,29,10,2,0,0,0,0]},"vod":"https://www.twitch.tv/videos/2967130640?t=4h39m03s","vodOffset":"4h39m03s"},"champBench":[["Garen19",1,1,[]]],"shop":[null,"Sett19","Lux19","KSante19","Illaoi19"],"standings":[{"name":"Player 1","hp":89},{"name":"Player 2","hp":88},{"name":"Player 3","hp":77},{"name":"Player 4","hp":58},{"name":"Pro","hp":53,"you":true},{"name":"Player 5","hp":52},{"name":"Player 6","hp":45},{"name":"Player 7","hp":27}],"encounter":{"id":16,"name":"Reroll Subscription"}},
  {"id":"piv-frodan-42-7a377","arc":3,"kind":"carry","stage":"4-2","phase":"Planning","q":"Play the Mel at 4-2?","hud":{"hp":65,"gold":27,"lvl":8,"streak":4,"xp":[0,68]},"board":[["Shyvana19",4,1,["Component_ChainVest","GargoyleStoneplate","SunfireCape"]],["Elise19",18,2,[]],["Briar19",19,2,["Component_SparringGloves","InfinityEdge"]],["Annie19",20,1,[]],["Lux19",25,2,[]],["Yunara19",26,2,[]],["Jinx19",27,1,["Component_BFSword","GuinsoosRageblade","InfinityEdge"]]],"bench":["Consumable_ItemRemover","Reforger"],"augs":["CheatCode","GoldDestinyPlus","BoosterPackPlus","ThreeStepsAhead"],"choices":[{"label":"Buy & field Mel","detail":"4-cost (R&B, Arcanist) straight from shop onto the board","icon":{"t":"champ","k":"Mel19"},"isPro":true},{"label":"Pass Mel & keep current board","detail":"Skip the 4-cost and hold gold (27g) for your main line","icon":{"t":"g","k":"hold"}},{"label":"Skip & roll past for upgrades","detail":"Spend gold rolling past Mel for core board stars","icon":{"t":"g","k":"roll"}}],"pro":{"login":"frodan","name":"Frodan","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"AMER","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_frodan_g6_1798140520558_p1","outcome":"Frodan bought Mel from shop and fielded it by 4-3 (Lv 8 · 10g). Board AVP 2.27 → 1.48. Finished 1st.","nextStage":"4-3","nextHud":{"lvl":8,"gold":10,"hp":52},"evalBefore":{"avp":2.27,"top4":98,"first":28,"probs":[28,34,25,11,2,0,0,0]},"evalAfter":{"avp":1.48,"top4":100,"first":63,"probs":[63,27,8,2,0,0,0,0]},"vod":"https://www.twitch.tv/videos/2967767882?t=3h22m51s","vodOffset":"3h22m51s"},"champBench":[["Annie19",0,1,[]],["Jinx19",1,1,[]],["Briar19",2,1,[]],["Aurora19",3,1,[]],["Mel19",4,1,[]],["Graves19",6,1,[]],["Garen19",7,1,[]]],"shop":["Senna19",null,null,"Renekton19","Mel19"],"standings":[{"name":"Player 1","hp":79},{"name":"Player 2","hp":78},{"name":"Player 3","hp":73},{"name":"Player 4","hp":70},{"name":"Player 5","hp":68},{"name":"Pro","hp":65,"you":true},{"name":"Player 6","hp":21},{"name":"Player 7","hp":14}],"encounter":{"id":6,"name":"Augment Crescendo"}},
  {"id":"piv-opesanec-45-6562e","arc":3,"kind":"carry","stage":"4-5","phase":"Planning","q":"Play the Miss Fortune at 4-5?","hud":{"hp":66,"gold":51,"lvl":7,"streak":-2,"xp":[4,60]},"board":[["Qiyana19",0,2,["HandOfJustice","EdgeOfNight","BlueBuffRadiant"]],["Ekko19",1,2,["Evenshroud"]],["Evelynn19",2,2,["NashorsTooth","Morellonomicon"]],["Kennen19",3,2,[]],["Gragas19",4,2,[]],["Leona19",5,1,[]],["TwistedFate19",21,1,[]]],"bench":["Consumable_ItemRemover","Component_ChainVest","Component_TearOfTheGoddess","Component_NegatronCloak"],"augs":["CheatCode","CelestialBlessingII","RadiantRelic"],"choices":[{"label":"Buy & field Miss Fortune","detail":"5-cost (8-Bit, Hitmaker) straight from shop onto the board","icon":{"t":"champ","k":"MissFortune19"}},{"label":"Pass Miss Fortune & keep current board","detail":"Skip the 5-cost and hold gold (51g) for your main line","icon":{"t":"g","k":"hold"},"isPro":true},{"label":"Skip & roll past for upgrades","detail":"Spend gold rolling past Miss Fortune for core board stars","icon":{"t":"g","k":"roll"}}],"pro":{"login":"opesanec","name":"Opesanec","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"EMEA","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_opesanec_g14_1798148581293_p1","outcome":"Opesanec passed on Miss Fortune in shop, staying on their core board into 4-6 (Lv 7 · 45g). Board AVP 2.01 → 1.29. Finished 1st.","nextStage":"4-6","nextHud":{"lvl":7,"gold":45,"hp":55},"evalBefore":{"avp":2.01,"top4":98,"first":39,"probs":[39,33,18,8,2,0,0,0]},"evalAfter":{"avp":1.29,"top4":100,"first":76,"probs":[76,19,4,1,0,0,0,0]},"vod":"https://www.twitch.tv/videos/2967678908?t=8h03m19s","vodOffset":"8h03m19s"},"champBench":[["Evelynn19",0,2,[]],["Qiyana19",1,2,[]],["Gragas19",2,1,[]],["Evelynn19",3,1,[]],["Ekko19",4,2,[]],["Ezreal19",5,2,[]],["Graves19",8,1,[]]],"shop":["Malzahar19","MissFortune19","Amumu19","KSante19","Lillia19"],"standings":[{"name":"Pro","hp":66,"you":true},{"name":"Player 1","hp":49},{"name":"Player 2","hp":48},{"name":"Player 3","hp":46},{"name":"Player 4","hp":37},{"name":"Player 5","hp":37},{"name":"Player 6","hp":35},{"name":"Player 7","hp":33}],"encounter":{"id":24,"name":"3 Cost Start"}},
  {"id":"eco-akawonder-35-89f4b","arc":4,"kind":"econ","stage":"3-5","phase":"Planning","q":"Push level or hold at 3-5?","hud":{"hp":58,"gold":64,"lvl":6,"streak":-4,"xp":[4,36]},"board":[["Qiyana19",0,1,[]],["Elise19",1,2,["Component_GiantsBelt","Crownguard","ProtectorsVow"]],["Kennen19",2,1,[]],["Sett19",3,2,[]],["KSante19",4,1,[]],["Senna19",21,1,[]]],"bench":["Consumable_ItemRemover","Reforger","Component_RecurveBow"],"augs":["SilverDestiny","Kingslayer","BigGrabBag"],"choices":[{"label":"Hold 50g+ interest","detail":"Bank economy at 64g and wait for 3-6","icon":{"t":"g","k":"hold"},"isPro":true},{"label":"Push Lv 7 & keep econ","detail":"Spend 32g for an extra unit, save ~32g","icon":{"t":"g","k":"level"}},{"label":"Stay Lv 6 & roll down","detail":"Dig at Lv 6 with 64g to hit upgrades now","icon":{"t":"g","k":"roll"}}],"pro":{"login":"akawonder","name":"AKAWonder","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"EMEA","placement":4,"date":"2026-12-23","patch":"19.2b","gameId":"chall_akawonder_g3_1798063370928_p4","outcome":"AKAWonder held interest at Lv 6 (64g → 94g into 3-6). Board AVP 4.94 → 4.09. Finished 4th.","nextStage":"3-6","nextHud":{"lvl":6,"gold":94,"hp":46},"evalBefore":{"avp":4.94,"top4":36,"first":7,"probs":[7,8,10,12,19,21,18,5]},"evalAfter":{"avp":4.09,"top4":56,"first":13,"probs":[13,13,14,15,17,15,10,3]},"vod":"https://www.twitch.tv/videos/2967072388?t=1h26m56s","vodOffset":"1h26m56s"},"champBench":[["Zoe19",0,1,[]],["Amumu19",1,1,[]],["Senna19",2,1,[]],["Illaoi19",5,1,[]],["Samira19",6,1,[]],["Kaisa19",7,1,[]],["Samira19",8,1,[]]],"shop":["Ziggs19","Syndra19",null,"RenataGlasc19","Viego19"],"standings":[{"name":"Player 1","hp":96},{"name":"Player 2","hp":87},{"name":"Player 3","hp":84},{"name":"Player 4","hp":75},{"name":"Player 5","hp":71},{"name":"Pro","hp":58,"you":true},{"name":"Player 6","hp":57},{"name":"Player 7","hp":42}],"encounter":{"id":6,"name":"Augment Crescendo"}},
  {"id":"eco-merciraph-41-05406","arc":4,"kind":"econ","stage":"4-1","phase":"Planning","q":"Level, roll, or hold at 4-1?","hud":{"hp":57,"gold":44,"lvl":6,"streak":-3,"xp":[6,36]},"board":[["Sett19",3,2,[]],["Illaoi19",4,2,["SpiritVisage","ProtectorsVow","TFT_Emblem_CHANGEME"]],["Ekko19",18,1,[]],["Malzahar19",24,1,[]],["Neeko19",26,2,[]],["Lux19",27,2,["Morellonomicon","JeweledGauntlet"]]],"bench":["Consumable_ItemRemover","GargoyleStoneplate"],"augs":["LegionOfThrees","DangerousDuetIII"],"choices":[{"label":"Slow-roll at Lv 6","detail":"Roll excess gold above interest at Lv 6 (44g) for upgrades","icon":{"t":"g","k":"roll"},"isPro":true},{"label":"Hold 40g+ interest","detail":"Bank economy at 44g and wait for 4-2","icon":{"t":"g","k":"hold"}},{"label":"Push Lv 7 & roll down","detail":"Spend 32g for Lv 7, then roll ~12g to stabilize","icon":{"t":"g","k":"roll"}}],"pro":{"login":"merci_raph","name":"Merci Raph","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"EMEA","placement":8,"date":"2026-12-24","patch":"19.2b","gameId":"chall_merci_raph_g2_1798134379068_p8","outcome":"Merci Raph slow-rolled at Lv 6 (44g → 39g, 4 rerolls). Board AVP 3.54 → 1.93. Finished 8th.","nextStage":"4-2","nextHud":{"lvl":6,"gold":39,"hp":57},"evalBefore":{"avp":3.54,"top4":79,"first":6,"probs":[6,14,26,33,16,4,1,0]},"evalAfter":{"avp":1.93,"top4":99,"first":39,"probs":[38,37,19,5,1,0,0,0]},"vod":"https://www.twitch.tv/videos/2967791798?t=1h03m57s","vodOffset":"1h03m57s"},"champBench":[["Neeko19",0,1,[]],["Ekko19",1,1,[]],["Braum19",3,1,[]],["Malzahar19",4,1,[]],["Sett19",5,1,[]],["Lux19",6,1,[]]],"shop":["Katarina19","Nasus19","Renekton19","Swain19","Qiyana19"],"standings":[{"name":"Player 1","hp":93},{"name":"Player 2","hp":84},{"name":"Player 3","hp":84},{"name":"Pro","hp":57,"you":true},{"name":"Player 4","hp":55},{"name":"Player 5","hp":55},{"name":"Player 6","hp":48},{"name":"Player 7","hp":47}],"encounter":{"id":23,"name":"2 Cost Start"}},
  {"id":"eco-balotelli7-41-b2f35","arc":4,"kind":"econ","stage":"4-1","phase":"Planning","q":"Level, roll, or hold at 4-1?","hud":{"hp":62,"gold":59,"lvl":7,"streak":-2,"xp":[22,60]},"board":[["Swain19",2,1,[]],["Annie19",3,1,[]],["Olaf19",4,2,["ProtectorsVow","TitansResolve","WarmogsArmor"]],["Mel19",21,1,[]],["Yunara19",23,1,[]],["Karthus19",26,1,["RedBuff","VoidStaff"]],["Kayle19",27,1,["GiantSlayer","GuinsoosRageblade","JeweledGauntlet"]]],"bench":["Consumable_ItemRemover","Reforger","ThiefsGloves"],"augs":["BuriedTreasuresIII",249],"choices":[{"label":"Push Lv 8 & keep econ","detail":"Spend 40g for an extra unit, save ~19g","icon":{"t":"g","k":"level"},"isPro":true},{"label":"Hold 50g+ interest","detail":"Bank economy at 59g and wait for 4-2","icon":{"t":"g","k":"hold"}},{"label":"Stay Lv 7 & roll down","detail":"Dig at Lv 7 with 59g to hit upgrades now","icon":{"t":"g","k":"roll"}}],"pro":{"login":"balotelli777","name":"balotelli777","tier":3,"tierLabel":"Challenger","region":"","placement":4,"date":"2026-12-24","patch":"19.2b","gameId":"chall_balotelli777_g1_1798141352741_p4","outcome":"balotelli777 pushed Lv 8 while keeping econ (59g → 34g). Board AVP 4.88 → 3.82. Finished 4th.","nextStage":"4-2","nextHud":{"lvl":8,"gold":34,"hp":62},"evalBefore":{"avp":4.88,"top4":26,"first":3,"probs":[3,4,7,11,44,25,6,0]},"evalAfter":{"avp":3.82,"top4":69,"first":7,"probs":[7,10,16,36,24,6,1,0]},"vod":"https://www.twitch.tv/videos/2967891422?t=21m57s","vodOffset":"21m57s"},"champBench":[["Galio19",0,1,[]],["Galio19",1,1,[]],["Rell19",3,1,[]]],"shop":["Samira19","RenataGlasc19","Senna19",null,"Lux19"],"standings":[{"name":"Player 1","hp":93},{"name":"Player 2","hp":90},{"name":"Player 3","hp":72},{"name":"Player 4","hp":67},{"name":"Pro","hp":62,"you":true},{"name":"Player 5","hp":51},{"name":"Player 6","hp":49},{"name":"Player 7","hp":31}]},
  {"id":"eco-kurumx-32-c5106","arc":4,"kind":"econ","stage":"3-2","phase":"Planning","q":"Tempo or econ at 3-2?","hud":{"hp":61,"gold":62,"lvl":6,"streak":-6,"xp":[0,36]},"board":[["Illaoi19",5,1,["Component_ChainVest","SpiritVisage","SteadfastHeart"]],["Renekton19",6,1,[]],["Senna19",24,1,[]],["Kayn19",25,1,[]],["Draven19",26,1,[]],["Kaisa19",27,1,["LastWhisper"]]],"bench":["Consumable_ItemRemover","ScissorSalvager"],"augs":["CapitalGainsII","RollingForDays"],"choices":[{"label":"Push Lv 7 & keep econ","detail":"Spend 36g for an extra unit, save ~26g","icon":{"t":"g","k":"level"},"isPro":true},{"label":"Hold 50g+ interest","detail":"Bank economy at 62g and wait for 3-3","icon":{"t":"g","k":"hold"}},{"label":"Stay Lv 6 & roll down","detail":"Dig at Lv 6 with 62g to hit upgrades now","icon":{"t":"g","k":"roll"}}],"pro":{"login":"kurumx","name":"Kurumx","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"AMER","placement":6,"date":"2026-12-24","patch":"19.2b","gameId":"chall_kurumx_g1_1798078993779_p6","outcome":"Kurumx pushed Lv 7 while keeping econ (62g → 61g). Board AVP 5.62 → 5.76. Finished 6th.","nextStage":"3-3","nextHud":{"lvl":7,"gold":61,"hp":50},"evalBefore":{"avp":5.62,"top4":22,"first":3,"probs":[3,4,6,8,13,32,26,8]},"evalAfter":{"avp":5.76,"top4":19,"first":3,"probs":[3,4,5,7,11,33,28,9]},"vod":"https://www.twitch.tv/videos/2967328433?t=13m53s","vodOffset":"13m53s"},"champBench":[["Illaoi19",0,1,[]],["Neeko19",1,1,[]],["Ziggs19",2,1,[]],["Taric19",3,1,[]],["Kennen19",5,1,[]],["Lillia19",8,1,[]]],"shop":["RenataGlasc19","Locke19","Annie19","Ezreal19","Leona19"],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":96},{"name":"Player 3","hp":94},{"name":"Player 4","hp":91},{"name":"Player 5","hp":76},{"name":"Player 6","hp":68},{"name":"Pro","hp":61,"you":true},{"name":"Player 7","hp":59}],"encounter":{"id":17,"name":"Gwen's Gifts"}},
  {"id":"eco-subzeroark-32-1dd1f","arc":4,"kind":"econ","stage":"3-2","phase":"Planning","q":"Tempo or econ at 3-2?","hud":{"hp":83,"gold":54,"lvl":6,"streak":-2,"xp":[0,36]},"board":[["Sett19",3,2,["GargoyleStoneplate","Artifact_MogulsMail"]],["Illaoi19",16,1,[]],["Renekton19",17,1,[]],["Kobuko19",18,1,[]],["Ziggs19",21,2,["Component_SparringGloves","JeweledGauntlet"]]],"bench":["Consumable_ItemRemover","TFT_Consumable_ChampionDuplicator_I","Component_RecurveBow"],"augs":["AllThatShimmers","EpochPlus"],"choices":[{"label":"Hold 50g+ interest","detail":"Bank economy at 54g and wait for 3-3","icon":{"t":"g","k":"hold"},"isPro":true},{"label":"Push Lv 7 & keep econ","detail":"Spend 36g for an extra unit, save ~18g","icon":{"t":"g","k":"level"}},{"label":"Stay Lv 6 & roll down","detail":"Dig at Lv 6 with 54g to hit upgrades now","icon":{"t":"g","k":"roll"}}],"pro":{"login":"subzeroark","name":"Subzeroark","tier":2,"tierLabel":"Pro Streamer · Challenger","region":"AMER","placement":5,"date":"2026-12-24","patch":"19.2b","gameId":"chall_subzeroark_g1_1798150323908_p5","outcome":"Subzeroark held interest at Lv 6 (54g → 65g into 3-3). Board AVP 2.39 → 3.19. Finished 5th.","nextStage":"3-3","nextHud":{"lvl":6,"gold":65,"hp":71},"evalBefore":{"avp":2.39,"top4":96,"first":22,"probs":[22,36,27,11,3,1,0,0]},"evalAfter":{"avp":3.19,"top4":84,"first":12,"probs":[12,17,30,26,12,3,0,0]},"vod":"https://www.twitch.tv/videos/2968000019?t=15m07s","vodOffset":"15m07s"},"champBench":[["Illaoi19",0,1,[]],["Yunara19",1,1,[]],["Annie19",2,1,[]],["Annie19",3,1,[]],["KSante19",4,1,[]],["Olaf19",6,1,[]],["Olaf19",7,1,[]],["Syndra19",8,1,[]]],"shop":["Zoe19","Senna19",null,"Lillia19","Varus19"],"standings":[{"name":"Player 1","hp":95},{"name":"Player 2","hp":95},{"name":"Player 3","hp":85},{"name":"Player 4","hp":84},{"name":"Pro","hp":83,"you":true},{"name":"Player 5","hp":80},{"name":"Player 6","hp":70},{"name":"Player 7","hp":61}]},
  {"id":"aug-setsuko-42-bfe83","arc":5,"kind":"augment","stage":"4-2","phase":"Augment","q":"Which augment at 4-2?","hud":{"hp":88,"gold":8,"lvl":7,"streak":1,"xp":[6,60]},"board":[["Olaf19",1,2,["Heartsteel19_Emblem"]],["Zac19",3,1,[]],["Yorick19",4,1,["AdaptiveHelm","Evenshroud","Crownguard"]],["Viego19",20,1,["Quicksilver","Juggernaut19_Emblem","EdgeOfNight"]],["Samira19",24,1,[]],["Kayle19",25,1,[]],["Gnar19",27,2,["Choreographer19_Emblem","GuinsoosRageblade","Deathblade"]]],"bench":[],"augs":["ComponentQuest","DangerousDuetII"],"choices":[{"label":"Nesting Anvils+","detail":"Prismatic · Gain an Artifact Anvil. After you open it, gain a Component Anvil. After you open that, gain bonus gold","icon":{"t":"aug","k":"NestingAnvilsPlus"},"isPro":true},{"label":"Belt Overflow","detail":"Prismatic · Gain Giant's Belts. Your Giant's Belts grant bonus Health","icon":{"t":"aug","k":"BeltOverflow"}},{"label":"The Golden Egg","detail":"Prismatic · Gain a golden egg that hatches after several rounds for a huge amount of loot","icon":{"t":"aug","k":"GoldenEgg"}}],"pro":{"login":"setsuko","name":"Setsuko","tier":1,"tierLabel":"Rank 1 Pro · Challenger","region":"AMER","placement":1,"date":"2026-12-24","patch":"19.2b","gameId":"chall_setsuko_g65_1798083890277_p1","outcome":"Setsuko rerolled Radiant Rascal → The Golden Egg, Pyramid Scheme → Belt Overflow, then locked Nesting Anvils+ (12s decision). Entering 4-2: Lv 8 · 2g · 88 HP. Finished 1st.","nextStage":"4-2","nextHud":{"lvl":8,"gold":2,"hp":88},"thinkSec":12.5,"vod":"https://www.twitch.tv/videos/2967128196?t=6h03m34s","vodOffset":"6h03m34s"},"champBench":[["19_Ahri",4,1,[]],["Kaisa19",5,1,[]],["Viego19",7,1,[]]],"shop":["Ezreal19","Syndra19",null,null,"Braum19"],"standings":[{"name":"Pro","hp":88,"you":true},{"name":"Player 1","hp":74},{"name":"Player 2","hp":67},{"name":"Player 3","hp":64},{"name":"Player 4","hp":60},{"name":"Player 5","hp":59},{"name":"Player 6","hp":44},{"name":"Player 7","hp":31}],"encounter":{"id":7,"name":"Emblem Ensemble"}},
  {"id":"aug-dominustft-42-8457d","arc":5,"kind":"augment","stage":"4-2","phase":"Augment","q":"Which augment at 4-2?","hud":{"hp":46,"gold":28,"lvl":8,"streak":-2,"xp":[2,68]},"board":[["Swain19",1,1,[]],["Olaf19",2,1,[]],["Locke19",3,1,[]],["Yorick19",4,1,[]],["Bard19",21,1,[]],["Karthus19",23,1,[]],["Mel19",25,1,["Artifact_BlightingJewel"]],["Kayle19",27,1,["VoidStaff","JeweledGauntlet","Artifact_StatikkShiv"]]],"bench":["Consumable_ItemRemover","Reforger","Component_NegatronCloak","Component_RecurveBow","Bard19_UniqueItem","ProtectorsVow","Component_GiantsBelt","GargoyleStoneplate"],"augs":["LivingForge","InvestedPlus"],"choices":[{"label":"Nesting Anvils+","detail":"Prismatic · Gain an Artifact Anvil. After you open it, gain a Component Anvil. After you open that, gain bonus gold","icon":{"t":"aug","k":"NestingAnvilsPlus"},"isPro":true},{"label":"Urf's Grab Bag","detail":"Prismatic · Gain Spatula, bonus random components, and 5 gold","icon":{"t":"aug","k":"UrfsGrabBag"}},{"label":"The Golden Egg","detail":"Prismatic · Gain a golden egg that hatches after several rounds for a huge amount of loot","icon":{"t":"aug","k":"GoldenEgg"}}],"pro":{"login":"dominus_tft","name":"dominus_tft","tier":3,"tierLabel":"Challenger","region":"","placement":3,"date":"2026-12-24","patch":"19.2b","gameId":"chall_dominus_tft_g3_1798133000275_p3","outcome":"dominus_tft rerolled Pyramid Scheme → Urf's Grab Bag, then locked Nesting Anvils+ (17s decision). Entering 4-2: Lv 8 · 17g · 46 HP. Finished 3rd.","nextStage":"4-2","nextHud":{"lvl":8,"gold":17,"hp":46},"thinkSec":17.1,"vod":"https://www.twitch.tv/videos/2967638071?t=4h51m13s","vodOffset":"4h51m13s"},"champBench":[["Ziggs19",0,1,[]],["Olaf19",1,1,[]],["Ziggs19",2,1,[]],["Yorick19",3,1,[]],["Galio19",4,1,[]],["Bard19",5,1,[]]],"shop":["Braum19",null,"19_Ahri",null,"Xayah19"],"standings":[{"name":"Player 1","hp":100},{"name":"Player 2","hp":88},{"name":"Player 3","hp":75},{"name":"Player 4","hp":70},{"name":"Player 5","hp":48},{"name":"Player 6","hp":47},{"name":"Pro","hp":46,"you":true},{"name":"Player 7","hp":20}],"encounter":{"id":2,"name":"Prismatic Party"}},
  {"id":"aug-temperl2-42-4e881","arc":5,"kind":"augment","stage":"4-2","phase":"Augment","q":"Which augment at 4-2?","hud":{"hp":20,"gold":17,"lvl":8,"streak":-10,"xp":[2,68]},"board":[["Galio19",2,1,[]],["Swain19",3,1,[]],["Alistar19",4,2,["ProtectorsVow","ProtectorsVow","ProtectorsVow"]],["Pyke19",21,1,[]],["Aurora19",24,2,[]],["Alistar19",25,2,["ProtectorsVow","ProtectorsVow","ProtectorsVow"]]],"bench":["Consumable_ItemRemover","Component_NeedlesslyLargeRod","Component_GiantsBelt","Reforger","Component_TearOfTheGoddess","Component_RecurveBow","Component_NegatronCloak","Component_ChainVest","Artifact_HorizonFocus","VoidStaff"],"augs":["PromisedProtection","MagicRoll"],"choices":[{"label":"Portable Forge","detail":"Gold · Choose 1 of 4 Artifacts. Artifacts are more powerful items with a unique effect","icon":{"t":"aug","k":"PortableForge"}},{"label":"Duo Queue","detail":"Gold · Gain 2 random 5-cost champions and 2 copies of a random component","icon":{"t":"aug","k":"DuoQueue"},"isPro":true},{"label":"Aim High","detail":"Gold · The first bonus times you purchase a unique unlockable 5-cost champion, gain a recommended item for them","icon":{"t":"aug","k":"19_AimHigh"}}],"pro":{"login":"temperl2","name":"temperl2","tier":3,"tierLabel":"Challenger","region":"","placement":1,"date":"2026-12-25","patch":"19.2b","gameId":"chall_temperl2_g4_1798168624977_p1","outcome":"temperl2 rerolled Pandora's Items II++ → Aim High, then locked Duo Queue (13s decision). Entering 4-2: Lv 8 · 7g · 20 HP. Finished 1st.","nextStage":"4-2","nextHud":{"lvl":8,"gold":7,"hp":20},"thinkSec":12.7,"vod":"https://www.twitch.tv/videos/2968119026?t=2h03m38s","vodOffset":"2h03m38s"},"champBench":[["Galio19",0,1,[]],["Swain19",1,1,[]]],"shop":["Nasus19","Syndra19","Swain19","Malzahar19","Rell19"],"standings":[{"name":"Player 1","hp":91},{"name":"Player 2","hp":86},{"name":"Player 3","hp":78},{"name":"Player 4","hp":76},{"name":"Player 5","hp":64},{"name":"Player 6","hp":58},{"name":"Player 7","hp":24},{"name":"Pro","hp":20,"you":true}]},
  {"id":"eco-kabessaaun-51-5d676","arc":5,"kind":"econ","stage":"5-1","phase":"Planning","q":"Push or roll at 5-1?","hud":{"hp":42,"gold":86,"lvl":7,"streak":-2,"xp":[10,60]},"board":[["Qiyana19",0,3,["LastWhisper","HandOfJustice","EdgeOfNight"]],["Gragas19",1,3,["SunfireCape"]],["Leona19",2,1,[]],["Kennen19",5,2,[]],["Ekko19",6,2,[]],["Evelynn19",14,2,["StrikersFlail"]],["Aurora19",21,1,[]]],"bench":["Consumable_ItemRemover","Consumable_LesserChampionDuplicator","Component_RecurveBow"],"augs":["BonusGift","BoxingLessons","FighterFlightII"],"choices":[{"label":"Push Lv 8 & keep econ","detail":"Spend 52g for an extra unit, save ~34g","icon":{"t":"g","k":"level"},"isPro":true},{"label":"Hold 50g+ interest","detail":"Bank economy at 86g and wait for 5-2","icon":{"t":"g","k":"hold"}},{"label":"Stay Lv 7 & roll down","detail":"Dig at Lv 7 with 86g to hit upgrades now","icon":{"t":"g","k":"roll"}}],"pro":{"login":"kabessaaun","name":"kabessaaun","tier":3,"tierLabel":"Challenger","region":"","placement":3,"date":"2026-12-24","patch":"19.2b","gameId":"chall_kabessaaun_g4_1798098422349_p3","outcome":"kabessaaun pushed Lv 8 while keeping econ (86g → 49g). Board AVP 2.73 → 1.21. Finished 3rd.","nextStage":"5-2","nextHud":{"lvl":8,"gold":49,"hp":27},"evalBefore":{"avp":2.73,"top4":91,"first":21,"probs":[21,24,25,21,8,1,0,0]},"evalAfter":{"avp":1.21,"top4":100,"first":81,"probs":[81,17,2,0,0,0,0,0]},"vod":"https://www.twitch.tv/videos/2967183068?t=9h03m04s","vodOffset":"9h03m04s"},"champBench":[["Draven19",0,1,[]],["Evelynn19",7,2,[]],["Leona19",8,1,[]]],"shop":["Malzahar19","Lucian19",null,"Kaisa19","Jax19"],"standings":[{"name":"Player 1","hp":61},{"name":"Player 2","hp":47},{"name":"Player 3","hp":47},{"name":"Player 4","hp":43},{"name":"Pro","hp":42,"you":true},{"name":"Player 5","hp":24},{"name":"Player 6","hp":15},{"name":"Player 7","hp":13}],"encounter":{"id":16,"name":"Reroll Subscription"}},
  {"id":"eco-voids1n-52-44b4f","arc":5,"kind":"econ","stage":"5-2","phase":"Planning","q":"Push or roll at 5-2?","hud":{"hp":71,"gold":64,"lvl":7,"streak":1,"xp":[20,60]},"board":[["Illaoi19",2,2,["SunfireCape"]],["Swain19",3,2,["SteadfastHeart","Evenshroud"]],["Gragas19",4,2,[]],["Braum19",5,2,["Crownguard","GargoyleStoneplate","AdaptiveHelm"]],["Draven19",24,3,["InfinityEdge","Deathblade","SpearOfShojin"]],["TwistedFate19",26,1,["StrikersFlail","LastWhisper"]],["Kaisa19",27,2,["Deathblade","GuinsoosRageblade","Artifact_GamblersBlade"]]],"bench":["Consumable_ItemRemover","Component_SparringGloves"],"augs":["AllThatShimmers","SmallGrabBag","SwordOverflow"],"choices":[{"label":"Hold 50g+ interest","detail":"Bank economy at 64g and wait for 5-3","icon":{"t":"g","k":"hold"},"isPro":true},{"label":"Push Lv 8 & keep econ","detail":"Spend 40g for an extra unit, save ~24g","icon":{"t":"g","k":"level"}},{"label":"Stay Lv 7 & roll down","detail":"Dig at Lv 7 with 64g to hit upgrades now","icon":{"t":"g","k":"roll"}}],"pro":{"login":"voids1n","name":"voids1n","tier":3,"tierLabel":"Challenger","region":"","placement":1,"date":"2026-12-25","patch":"19.2b","gameId":"chall_voids1n_g12_1798171413619_p1","outcome":"voids1n held interest at Lv 7 (64g → 58g into 5-3). Board AVP 2.82 → 1.93. Finished 1st.","nextStage":"5-3","nextHud":{"lvl":7,"gold":58,"hp":71},"evalBefore":{"avp":2.82,"top4":100,"first":3,"probs":[3,26,57,14,0,0,0,0]},"evalAfter":{"avp":1.93,"top4":100,"first":15,"probs":[15,77,8,0,0,0,0,0]},"vod":"https://www.twitch.tv/videos/2967991892?t=6h34m58s","vodOffset":"6h34m58s"},"champBench":[["Swain19",0,1,[]],["Swain19",1,1,[]],["Swain19",2,2,[]],["Braum19",3,1,[]],["Braum19",4,2,[]],["Braum19",6,1,[]],["Kaisa19",8,2,[]]],"shop":["Illaoi19","Qiyana19","Ezreal19","RenataGlasc19","Samira19"],"standings":[{"name":"Pro","hp":71,"you":true},{"name":"Player 1","hp":55},{"name":"Player 2","hp":45},{"name":"Player 3","hp":43},{"name":"Player 4","hp":16},{"name":"Player 5","hp":11},{"name":"Player 6","hp":0},{"name":"Player 7","hp":0}],"encounter":{"id":21,"name":"Superstar"}},
  ];
  /* __PROGUESS_POOL_END__ */

  /* ---------------------------------------------------------------------------------------------
     Pure logic below: no DOM. Shared by daily.js in the browser, sandbox.html, and Node checks.
     --------------------------------------------------------------------------------------------- */

  var EPOCH = [2026, 11, 10];                 // local date of #001 (month is 0-based)
  var GLYPHS = ["roll", "level", "hold", "position"];
  var KINDS = ["augment", "item", "econ", "carry"];
  var REF_RE = /^[A-Za-z0-9_+\-]{1,80}$/;
  /* Set 19 progression, from solvers/data/set19_schema.json */
  var XP_TO_NEXT = [0, 2, 2, 6, 10, 20, 36, 60, 68, 68];   // index = current level; level 10 is the cap
  var SHOP_ODDS = [[100, 0, 0, 0, 0], [100, 0, 0, 0, 0], [75, 25, 0, 0, 0], [55, 30, 15, 0, 0], [45, 33, 20, 2, 0],
    [30, 40, 25, 5, 0], [16, 30, 43, 10, 1], [15, 20, 32, 30, 3], [10, 17, 25, 33, 15], [5, 10, 20, 40, 25]];
  var BAG = [30, 25, 18, 10, 9];
  var BENCH_SLOTS = 9;
  var NAME_RE = /^[^\u0000-\u001f<>]{1,32}$/;
  var VOD_RE = /^https:\/\/www\.twitch\.tv\/(videos\/\d+(\?t=[0-9hms]+)?|[A-Za-z0-9_]{2,32}\/videos)$/;
  var STAR_TRAITS = { 24: 1 };                // K/DA counts star levels
  var UNLOCK_LVL = { 50: 7, 51: 7, 56: 7, 57: 7, 63: 7, 66: 7, 70: 7, 82: 7, 88: 8, 92: 9, 93: 10 };
  var TEAM_AUGS = { 339: 2 };                 // Cursed Crown
  var TEAM_ITEMS = { 129: 1, 130: 1, 131: 1 };
  var RESERVED = ["__proto__", "constructor", "prototype"];
  var NEUTRAL_PROBS = [10, 12, 13, 15, 15, 13, 12, 10];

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

  function stats(probs) {
    var avp100 = 0, top4 = 0;
    for (var i = 0; i < 8; i++) { avp100 += (i + 1) * probs[i]; if (i < 4) top4 += probs[i]; }
    return { avp100: avp100, avp: avp100 / 100, top4: top4, first: probs[0] };
  }
  function isInt(n) { return typeof n === "number" && isFinite(n) && Math.floor(n) === n; }
  function sum(a) { return a.reduce(function (s, v) { return s + v; }, 0); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function ordinal(n) { return n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : n + "th"; }

  /* ---- validation ---- */
  function validateSpot(s) {
    try { return checkSpot(s); } catch (err) { return [((s && typeof s.id === "string" && s.id) || "?") + ": malformed (" + (err && err.message) + ")"]; }
  }
  function reservedPath(x, path, depth) {
    if (!x || typeof x !== "object") return "";
    if ((depth || 0) > 12) return (path || "$") + " (nested too deep)";
    var keys = Object.keys(x);
    if (Object.prototype.hasOwnProperty.call(x, "__proto__") && keys.indexOf("__proto__") < 0) keys.push("__proto__");
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], at = (path || "$") + (Array.isArray(x) ? "[" + k + "]" : "." + k);
      if (RESERVED.indexOf(k) >= 0) return at;
      var deeper = reservedPath(x[k], at, (depth || 0) + 1);
      if (deeper) return deeper;
    }
    return "";
  }
  function checkSpot(s) {
    if (!s || typeof s !== "object" || Array.isArray(s)) return ["spot is not an object"];
    var e = [], where = typeof s.id === "string" && RESERVED.indexOf(s.id) < 0 ? s.id : "?";
    function bad(m) { e.push(where + ": " + m); }
    var rk = reservedPath(s);
    if (rk) { bad("reserved key " + rk); return e; }
    if (typeof s.id !== "string" || !/^[a-z0-9-]{2,40}$/.test(s.id) || RESERVED.indexOf(s.id) >= 0) bad("id");
    if (!isInt(s.arc) || s.arc < 1 || s.arc > 5) bad("arc");
    if (KINDS.indexOf(s.kind) < 0) bad("kind");
    if (typeof s.stage !== "string" || !/^[1-7]-[1-7]$/.test(s.stage)) bad("stage");
    if (typeof s.q !== "string" || !s.q.trim() || s.q.length > 64) bad("question");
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
    if (s.standings != null) {
      if (!Array.isArray(s.standings) || s.standings.length < 2 || s.standings.length > 8) bad("standings");
      else {
        var yous = 0;
        s.standings.forEach(function (row, idx) {
          if (!row || typeof row !== "object") { bad("standings " + idx); return; }
          if (typeof row.name !== "string" || !NAME_RE.test(row.name)) bad("standings " + idx + " name");
          if (!(row.hp === null || (isInt(row.hp) && row.hp >= 0 && row.hp <= 100))) bad("standings " + idx + " hp");
          if (row.you === true) yous++;
        });
        if (yous !== 1) bad("standings needs player once");
      }
    }
    checkBag(s, bad);

    var c = s.choices;
    if (!Array.isArray(c) || c.length < 2 || c.length > 4) { bad("choices"); return e; }
    var proCount = 0;
    c.forEach(function (ch, i) {
      var w = "choice " + i + " ";
      if (!ch || typeof ch !== "object" || Array.isArray(ch)) { bad(w + "shape"); return; }
      if (typeof ch.label !== "string" || !ch.label.trim() || ch.label.length > 100) bad(w + "label");
      if (typeof ch.detail !== "string" || !ch.detail.trim() || ch.detail.length > 200) bad(w + "detail");
      if (ch.isPro === true) proCount++;
      if (s.kind === "augment" && (ch.probs != null || ch.nash != null || ch.avp != null))
        bad(w + "augment choices must never carry placement/AVP stats");
      var ic = ch.icon;
      if (ic != null) {
        if (typeof ic !== "object") bad(w + "icon");
        else if (ic.t === "item") { if (!Array.isArray(ic.k) || !ic.k.length || ic.k.length > 2 || !ic.k.every(function (k) { return item(k); })) bad(w + "icon items"); }
        else if (ic.t === "champ") { if (!champ(ic.k)) bad(w + "icon champion " + String(ic.k)); }
        else if (ic.t === "aug") { if (!aug(ic.k)) bad(w + "icon augment " + String(ic.k)); }
        else if (ic.t === "g") { if (GLYPHS.indexOf(ic.k) < 0) bad(w + "icon glyph " + String(ic.k)); }
        else bad(w + "icon type");
      }
    });
    if (proCount !== 1) bad("choices must mark exactly one isPro call (got " + proCount + ")");

    var p = s.pro;
    if (!p || typeof p !== "object" || Array.isArray(p)) { bad("pro missing"); return e; }
    if (typeof p.login !== "string" || !/^[A-Za-z0-9_]{2,32}$/.test(p.login)) bad("pro.login");
    if (typeof p.name !== "string" || !p.name.trim() || p.name.length > 40) bad("pro.name");
    if (typeof p.tierLabel !== "string" || !p.tierLabel.trim() || p.tierLabel.length > 48) bad("pro.tierLabel");
    if (!isInt(p.placement) || p.placement < 1 || p.placement > 8) bad("pro.placement");
    if (typeof p.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) bad("pro.date");
    if (typeof p.outcome !== "string" || !p.outcome.trim() || p.outcome.length > 320) bad("pro.outcome");
    if (typeof p.vod !== "string" || !VOD_RE.test(p.vod)) bad("pro.vod");
    if (s.kind === "augment" && (p.evalBefore != null || p.evalAfter != null))
      bad("augment spot must never carry evalBefore/evalAfter");
    ["evalBefore", "evalAfter"].forEach(function (ek) {
      var ev = p[ek];
      if (ev == null) return;
      if (typeof ev !== "object" || typeof ev.avp !== "number" || !isFinite(ev.avp)) { bad("pro." + ek); return; }
      if (ev.probs != null) {
        if (!Array.isArray(ev.probs) || ev.probs.length !== 8 || !ev.probs.every(function (x) { return isInt(x) && x >= 0 && x <= 100; }) || sum(ev.probs) !== 100)
          bad("pro." + ek + ".probs");
      }
    });
    return e;
  }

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
  function checkCap(board, lvl, augs, w, bad) {
    if (!Array.isArray(board) || !isInt(lvl)) return;
    var cap = teamCap(lvl, augs, board);
    if (board.length > cap) bad(w + "board has " + board.length + " units, over team size " + cap);
  }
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
  function copiesOf(star) { return star === 3 ? 9 : star === 2 ? 3 : 1; }
  function checkBag(s, bad) {
    var held = Object.create(null);
    var add = function (list) { arr(list).forEach(function (u) { if (!Array.isArray(u) || !isInt(u[2]) || u[2] < 1 || u[2] > 3) return; var c = champ(u[0]); if (c) held[c.id] = (held[c.id] || 0) + copiesOf(u[2]); }); };
    add(s.board); add(s.champBench);
    arr(s.shop).forEach(function (r) { var c = r === null ? null : champ(r); if (c) held[c.id] = (held[c.id] || 0) + 1; });
    Object.keys(held).forEach(function (id) {
      var c = champ(+id), size = BAG[c.tier - 1];
      if (held[id] > size) bad("bag overflow for " + c.name);
    });
  }
  function checkSummons(list, slots, w, bad) {
    if (list == null) return;
    if (!Array.isArray(list) || list.length > 6) { bad(w + "summons"); return; }
    list.forEach(function (m, i) {
      if (!Array.isArray(m) || m.length !== 3 || typeof m[0] !== "string") { bad(w + "summon " + i); return; }
      if (!isInt(m[1]) || m[1] < 0 || m[1] >= CATALOG.traits.length) bad(w + "summon " + i + " trait");
      if (!isInt(m[2]) || m[2] < 0 || m[2] > 27 || slots[m[2]]) bad(w + "summon " + i + " slot");
      slots[m[2]] = 1;
    });
  }
  function checkXp(xp, lvl, w, bad) {
    if (xp === undefined) return;
    if (lvl === 10) { if (xp !== null) bad(w + "xp at level 10"); return; }
    if (xp === null) return;
    if (!Array.isArray(xp) || xp.length !== 2 || !isInt(xp[0]) || !isInt(xp[1]) || !isInt(lvl) || lvl < 1 || lvl > 9 ||
      xp[1] !== XP_TO_NEXT[lvl] || xp[0] < 0 || xp[0] >= xp[1]) bad(w + "xp " + JSON.stringify(xp) + " at level " + lvl);
  }

  /* ---- derive a spot for UI rendering ---- */
  function derive(s) {
    var proIndex = 0;
    var choices = s.choices.map(function (ch, i) {
      if (ch.isPro) proIndex = i;
      return { i: i, label: ch.label, detail: ch.detail, icon: ch.icon || null, isPro: !!ch.isPro };
    });
    var me = player({
      name: "Pro", you: true, hp: s.hud.hp, lvl: s.hud.lvl, xp: s.hud.xp, gold: s.hud.gold,
      streak: s.hud.streak, board: s.board, summons: s.summons, champBench: s.champBench, bench: s.bench, augs: s.augs,
    });
    var mix = (s.pro && s.pro.evalBefore && s.pro.evalBefore.probs) ? s.pro.evalBefore.probs.slice() : NEUTRAL_PROBS.slice();
    return {
      id: s.id, arc: s.arc, kind: s.kind, stage: s.stage, phase: s.phase || "Planning", q: s.q,
      hud: s.hud, encounter: s.encounter || null, pro: s.pro,
      board: me.board, summons: me.summons, champBench: me.champBench, bench: me.bench, augs: me.augs, traits: me.traits,
      xp: me.xp, odds: me.odds, shop: s.shop ? s.shop.map(function (r) { return r === null ? null : champ(r); }) : null,
      standings: s.standings ? s.standings.slice() : null,
      me: me, choices: choices, proIndex: proIndex, mix: mix,
    };
  }
  function unitOf(u) { return { champ: champ(u[0]), slot: u[1], star: u[2], items: u[3].map(item) }; }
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
  function levelCost(lvl, xp) {
    if (lvl >= 10 || !xp) return null;
    var need = XP_TO_NEXT[lvl] - xp[0];
    return { need: need, gold: Math.ceil(need / 4) * 4 };
  }
  function teamCap(lvl, augs, board) {
    var cap = isInt(lvl) ? lvl : 0;
    arr(augs).forEach(function (r) { var a = aug(r); if (a && TEAM_AUGS[a.id]) cap += TEAM_AUGS[a.id]; });
    arr(board).forEach(function (u) { if (Array.isArray(u)) arr(u[3]).forEach(function (r) { var it = item(r); if (it && TEAM_ITEMS[it.id]) cap += TEAM_ITEMS[it.id]; }); });
    return cap;
  }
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
  function traits(board) {
    var count = traitCount(board), out = [];
    Object.keys(count).forEach(function (k) {
      var t = CATALOG.traits[k], bp = t[1], n = count[k], tier = 0;
      if (bp.length < 2) return;
      for (var j = 0; j < bp.length; j++) if (n >= bp[j]) tier = j + 1;
      if (tier) out.push({ id: +k, name: t[0], n: n, tier: tier, of: bp.length, bp: bp.slice() });
    });
    return out.sort(function (a, b) { return b.tier / b.of - a.tier / a.of || b.n - a.n; });
  }
  function traitStrip(board) {
    var count = traitCount(board), out = [];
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

  /* ---- shop & sandbox helpers (kept intact for spot-check/sandbox.html) ---- */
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
  function heldCopies() {
    var held = Object.create(null);
    Array.prototype.slice.call(arguments).forEach(function (list) {
      arr(list).forEach(function (u) { var c = Array.isArray(u) ? champ(u[0]) : null; if (c) held[c.id] = (held[c.id] || 0) + copiesOf(u[2]); });
    });
    return held;
  }
  function sellValue(cost, star) {
    if (star === 3) return cost === 1 ? 9 : cost * 9 - 1;
    if (star === 2) return cost === 1 ? 3 : cost * 3 - 1;
    return cost;
  }
  function buyChampion(st, refVal) {
    var c = champ(refVal);
    if (!c) return { ok: false, why: "champion" };
    var units = [];
    var take = function (list, loc) {
      arr(list).forEach(function (u) {
        var uc = Array.isArray(u) ? champ(u[0]) : null;
        if (uc) units.push({ id: uc.id, loc: loc, slot: u[1], star: Math.max(1, Math.min(3, u[2] | 0)), items: arr(u[3]).slice(), fresh: false });
      });
    };
    take(st.board, "b"); take(st.bench, "n");
    units.push({ id: c.id, loc: "", slot: -1, star: 1, items: [], fresh: true });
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
        units.push({ id: c.id, loc: dest.loc, slot: dest.slot, star: star + 1, items: pool.slice(0, 3), fresh: true });
        returned = returned.concat(pool.slice(3));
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
    match: { word: "Matched Pro", sq: "🟨" },
    miss: { word: "Different Call", sq: "🟪" },
  };
  function verdict(d, i) {
    var c = d.choices[i];
    return c && c.isPro ? "match" : "miss";
  }

  /* ---- seeded selection (always 5 unique pros across arcs 1..5 when available) ---- */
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
    pool.forEach(function (s) { if (by[s.arc]) by[s.arc].push(s); });
    for (var k in by) by[k].sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return by;
  }

  function dayNumber(date) {
    var d = date || new Date();
    var n = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(EPOCH[0], EPOCH[1], EPOCH[2])) / 864e5) + 1;
    return n < 1 ? 1 : n;
  }
  function dayIso(n) {
    var d = new Date(Date.UTC(EPOCH[0], EPOCH[1], EPOCH[2] + (n - 1)));
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1, 2) + "-" + pad(d.getUTCDate(), 2);
  }

  function dailyIds(n, pool) {
    var by = arcs(pool || POOL), out = [], usedPros = Object.create(null);
    for (var arc = 1; arc <= 5; arc++) {
      var list = by[arc], L = list.length;
      if (!L) continue;
      var k = n - 1, cycle = Math.floor(k / L), at = k % L;
      var perm = shuffle(list, rng("nm-proguess|" + arc + "|" + cycle));
      if (cycle > 0 && L > 1) {
        var prev = shuffle(list, rng("nm-proguess|" + arc + "|" + (cycle - 1)));
        if (perm[0].id === prev[L - 1].id) { var t = perm[0]; perm[0] = perm[1]; perm[1] = t; }
      }
      var picked = perm[at];
      if (picked.pro && usedPros[picked.pro.login]) {
        for (var j = 0; j < L; j++) {
          var cand = perm[(at + j) % L];
          if (!cand.pro || !usedPros[cand.pro.login]) { picked = cand; break; }
        }
      }
      if (picked.pro) usedPros[picked.pro.login] = 1;
      out.push(picked.id);
    }
    return out;
  }
  function seedIds(seed, pool) {
    var by = arcs(pool || POOL), out = [], usedPros = Object.create(null);
    for (var arc = 1; arc <= 5; arc++) {
      var list = by[arc];
      if (!list.length) continue;
      var perm = shuffle(list, rng("nm-pg-seed|" + seed + "|" + arc));
      var picked = perm[0];
      for (var j = 0; j < perm.length; j++) {
        if (!perm[j].pro || !usedPros[perm[j].pro.login]) { picked = perm[j]; break; }
      }
      if (picked.pro) usedPros[picked.pro.login] = 1;
      out.push(picked.id);
    }
    return out;
  }
  function parseSeed(raw) {
    var v = String(raw == null ? "" : raw).trim().toLowerCase();
    return /^[a-z0-9-]{1,24}$/.test(v) ? v : null;
  }
  function runFor(seed, pool) {
    var m = /^d(\d{1,5})$/.exec(seed);
    if (m && +m[1] >= 1) return { mode: "daily", n: +m[1], ids: dailyIds(+m[1], pool) };
    return { mode: "seed", n: 0, ids: seedIds(seed, pool) };
  }
  function choiceOrder(seed, spot) {
    var idx = spot.choices.map(function (c, i) { return i; });
    return shuffle(idx, rng("nm-pg-order|" + seed + "|" + spot.id));
  }
  function practiceSeed(avoid, random, pool) {
    var rnd = random || Math.random, seed = "";
    for (var tries = 0; tries < 64; tries++) {
      seed = "p" + Math.floor(rnd() * 2176782336).toString(36);
      var ids = seedIds(seed, pool);
      if (!ids.some(function (id) { return avoid.indexOf(id) >= 0; })) return seed;
    }
    return seed;
  }

  /* ---- head-to-head: ?vs=<five m/x letters><matched count 0-5> ---- */
  function encodeVs(verdicts, score) {
    return verdicts.map(function (v) { return v === "match" ? "m" : "x"; }).join("") + Math.max(0, Math.min(5, score | 0));
  }
  function parseVs(raw) {
    var m = /^([mx]{5})([0-5])$/.exec(String(raw || ""));
    if (!m) return null;
    var verdicts = m[1].split("").map(function (c) { return c === "m" ? "match" : "miss"; });
    return { verdicts: verdicts, score: +m[2] };
  }

  /* ---- saved state ---- */
  function freshStore() { return { v: 2, rev: 0, runs: Object.create(null), streak: { last: 0, count: 0, best: 0 } }; }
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
          start: isInt(r.start) && r.start > 0 ? r.start : 0 };
        if (pk !== SAMPLE_PK) {
          if (!Array.isArray(r.raw) || r.raw.length !== 5 || validateSpots(r.raw).length || packDigest(r.raw) !== pk ||
            r.raw.map(function (x) { return x.id; }).join() !== r.ids.join()) return;
          run.raw = r.raw;
        }
        keep.push([k, run]);
      };
      Object.keys(j.runs).forEach(function (k) { try { keepRun(k); } catch (e) {} });
      keep.sort(function (a, b) { return b[1].t - a[1].t; }).slice(0, 30).forEach(function (kv) { out.runs[kv[0]] = kv[1]; });
    }
    return out;
  }
  function streakEligible(rec) { return !!rec && rec.mode === "daily" && rec.n >= 1 && (rec.start === rec.n || rec.credit === rec.n); }
  function bumpStreak(st, n) {
    if (!isInt(n) || n <= st.last) return st;
    var count = st.last === n - 1 ? st.count + 1 : 1;
    return { last: n, count: count, best: Math.max(st.best, count) };
  }

  /* ---- live packs: { version: 2, date?: "YYYY-MM-DD", spots: [5 spots, arcs 1..5] } ---- */
  function validatePack(j) {
    try {
      if (!j || typeof j !== "object" || j.version !== 2 || !Array.isArray(j.spots) || j.spots.length !== 5) return ["pack shape"];
      var rk = reservedPath(j);
      if (rk) return ["pack: reserved key " + rk];
      var e = validateSpots(j.spots);
      j.spots.forEach(function (s, i) { if (s && s.arc !== i + 1) e.push("spot " + i + " arc out of order"); });
      return e;
    } catch (err) { return ["pack malformed (" + (err && err.message) + ")"]; }
  }
  function validateSpots(list) {
    if (!Array.isArray(list)) return ["spots is not a list"];
    var e = [], seen = Object.create(null);
    list.forEach(function (s) {
      e = e.concat(validateSpot(s));
      if (s && typeof s.id === "string" && RESERVED.indexOf(s.id) < 0) { if (seen[s.id]) e.push(s.id + ": duplicate id"); seen[s.id] = 1; }
    });
    return e;
  }

  var SAMPLE_PK = "proguess-v1";
  function canonSpot(s) {
    var ids = function (list, fn) { return list.map(function (r) { return fn(r).id; }); };
    var h = s.hud;
    var units = function (list) { return arr(list).map(function (u) { return [champ(u[0]).id, u[1], u[2], ids(u[3], item)]; }); };
    return [s.id, s.arc, s.kind, s.stage, s.q, [h.hp, h.gold, h.lvl, h.streak, h.xp || null],
      units(s.board), units(s.champBench), ids(s.bench, item), ids(s.augs, aug),
      s.pro.login, s.pro.placement, s.pro.date,
      s.choices.map(function (c) { return [c.label, c.detail, c.isPro ? 1 : 0]; })];
  }
  function packDigest(spots) {
    if (!spots) return SAMPLE_PK;
    var str = JSON.stringify(spots.map(canonSpot));
    return "p" + hash(str).toString(36) + hash("nm-pg|" + str).toString(36);
  }
  function parsePk(raw) { var v = String(raw == null ? "" : raw); return v === SAMPLE_PK || /^p[0-9a-z]{2,14}$/.test(v) ? v : null; }

  /* ---- share text ---- */
  function receiptText(o) {
    var lines = ["NASHMAX " + o.title + " · SET 19 · CHALLENGER", o.verdicts.map(function (v) { return VERDICTS[v].sq; }).join("")];
    lines.push(o.score + "/5 Pro Calls Matched");
    if (o.pros && o.pros.length) lines.push(o.pros.join(" · "));
    lines.push(o.url);
    return lines.join("\n");
  }

  var api = {
    CATALOG: CATALOG, POOL: POOL, POOL_DATE: POOL_DATE, EPOCH: EPOCH, GLYPHS: GLYPHS, KINDS: KINDS, VERDICTS: VERDICTS,
    XP_TO_NEXT: XP_TO_NEXT, SHOP_ODDS: SHOP_ODDS, BAG: BAG, BENCH_SLOTS: BENCH_SLOTS, levelCost: levelCost, player: player,
    STAR_TRAITS: STAR_TRAITS, UNLOCK_LVL: UNLOCK_LVL, TEAM_AUGS: TEAM_AUGS, TEAM_ITEMS: TEAM_ITEMS,
    traitCount: traitCount, teamCap: teamCap, shopTier: shopTier, rollShop: rollShop, heldCopies: heldCopies, copiesOf: copiesOf,
    sellValue: sellValue, buyChampion: buyChampion, reservedPath: reservedPath, ordinal: ordinal,
    ref: ref, champ: champ, item: item, aug: aug, stats: stats, validateSpot: validateSpot, validateSpots: validateSpots, validatePack: validatePack,
    SAMPLE_PK: SAMPLE_PK, packDigest: packDigest, parsePk: parsePk, pickPrefix: pickPrefix,
    derive: derive, traits: traits, traitStrip: traitStrip, verdict: verdict, rng: rng, hash: hash, shuffle: shuffle,
    dayNumber: dayNumber, dayIso: dayIso, dailyIds: dailyIds, seedIds: seedIds, parseSeed: parseSeed, runFor: runFor, choiceOrder: choiceOrder,
    practiceSeed: practiceSeed, encodeVs: encodeVs, parseVs: parseVs, freshStore: freshStore, parseStore: parseStore,
    bumpStreak: bumpStreak, streakEligible: streakEligible, receiptText: receiptText,
  };
  root.NM_DAILY = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
