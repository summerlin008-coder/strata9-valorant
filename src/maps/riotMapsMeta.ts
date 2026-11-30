// Auto-generated from official Riot Games valorant-api.com/v1/maps metadata
export interface RiotCalloutMeta {
  regionName: string;
  superRegionName: string;
  x: number;
  y: number;
  u: number;
  v: number;
}

export interface RiotMapMeta {
  displayName: string;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
  callouts: RiotCalloutMeta[];
}

export const RIOT_MAPS_META: Record<string, RiotMapMeta> = {
  "ascent": {
    "displayName": "Ascent",
    "xMultiplier": 0.00007,
    "yMultiplier": -0.00007,
    "xScalarToAdd": 0.813895,
    "yScalarToAdd": 0.573242,
    "callouts": [
      {
        "regionName": "Tree",
        "superRegionName": "A",
        "x": 3980.9062,
        "y": -5938.758,
        "u": 0.3982,
        "v": 0.2946
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 4489.032,
        "y": -3014.0515,
        "u": 0.6029,
        "v": 0.259
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 5321.6206,
        "y": -4710.1274,
        "u": 0.4842,
        "v": 0.2007
      },
      {
        "regionName": "Window",
        "superRegionName": "A",
        "x": 4023.0244,
        "y": -8180.692,
        "u": 0.2412,
        "v": 0.2916
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 6153.585,
        "y": -6626.2114,
        "u": 0.3501,
        "v": 0.1425
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 60,
        "y": 50,
        "u": 0.8174,
        "v": 0.569
      },
      {
        "regionName": "Lobby",
        "superRegionName": "B",
        "x": -1490.5864,
        "y": -1389.9706,
        "u": 0.7166,
        "v": 0.6776
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": -1983.6713,
        "y": -5840.8125,
        "u": 0.405,
        "v": 0.7121
      },
      {
        "regionName": "Boat House",
        "superRegionName": "B",
        "x": -4484.774,
        "y": -7763.3584,
        "u": 0.2705,
        "v": 0.8872
      },
      {
        "regionName": "Bottom",
        "superRegionName": "Mid",
        "x": 1122.2262,
        "y": -5951.704,
        "u": 0.3973,
        "v": 0.4947
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": -2344.065,
        "y": -7548.511,
        "u": 0.2855,
        "v": 0.7373
      },
      {
        "regionName": "Catwalk",
        "superRegionName": "Mid",
        "x": 2315.7944,
        "y": -4127.2554,
        "u": 0.525,
        "v": 0.4111
      },
      {
        "regionName": "Cubby",
        "superRegionName": "Mid",
        "x": 3387.3167,
        "y": -5129.764,
        "u": 0.4548,
        "v": 0.3361
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 1995.2354,
        "y": -9744.923,
        "u": 0.1318,
        "v": 0.4336
      },
      {
        "regionName": "Garden",
        "superRegionName": "A",
        "x": 3773.6653,
        "y": -7551.3535,
        "u": 0.2853,
        "v": 0.3091
      },
      {
        "regionName": "Market",
        "superRegionName": "Mid",
        "x": 1089.1044,
        "y": -7363.1914,
        "u": 0.2985,
        "v": 0.497
      },
      {
        "regionName": "Courtyard",
        "superRegionName": "Mid",
        "x": 1222.7029,
        "y": -4586.6,
        "u": 0.4928,
        "v": 0.4877
      },
      {
        "regionName": "Link",
        "superRegionName": "Mid",
        "x": -632.0929,
        "y": -4280.2573,
        "u": 0.5143,
        "v": 0.6175
      },
      {
        "regionName": "Pizza",
        "superRegionName": "Mid",
        "x": 1801.5667,
        "y": -7262.1704,
        "u": 0.3055,
        "v": 0.4471
      },
      {
        "regionName": "Rafters",
        "superRegionName": "A",
        "x": 6129.893,
        "y": -8210,
        "u": 0.2392,
        "v": 0.1441
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 2753.9297,
        "y": -2129.6155,
        "u": 0.6648,
        "v": 0.3805
      },
      {
        "regionName": "Wine",
        "superRegionName": "A",
        "x": 7358.7407,
        "y": -4689.2705,
        "u": 0.4856,
        "v": 0.0581
      }
    ]
  },
  "split": {
    "displayName": "Split",
    "xMultiplier": 0.000078,
    "yMultiplier": -0.000078,
    "xScalarToAdd": 0.842188,
    "yScalarToAdd": 0.697578,
    "callouts": [
      {
        "regionName": "Back",
        "superRegionName": "A",
        "x": 7345.049,
        "y": -7858.0405,
        "u": 0.2293,
        "v": 0.1247
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 6814.217,
        "y": -2457.7468,
        "u": 0.6505,
        "v": 0.1661
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 6279.9795,
        "y": -4492.833,
        "u": 0.4917,
        "v": 0.2077
      },
      {
        "regionName": "Rafters",
        "superRegionName": "A",
        "x": 5434.726,
        "y": -6258.442,
        "u": 0.354,
        "v": 0.2737
      },
      {
        "regionName": "Ramps",
        "superRegionName": "A",
        "x": 4330,
        "y": -4750,
        "u": 0.4717,
        "v": 0.3598
      },
      {
        "regionName": "Screens",
        "superRegionName": "A",
        "x": 5648.7144,
        "y": -8868.611,
        "u": 0.1504,
        "v": 0.257
      },
      {
        "regionName": "Sewer",
        "superRegionName": "A",
        "x": 4862.6064,
        "y": -2367.2578,
        "u": 0.6575,
        "v": 0.3183
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 6588.6597,
        "y": -6761.131,
        "u": 0.3148,
        "v": 0.1837
      },
      {
        "regionName": "Tower",
        "superRegionName": "A",
        "x": 4636.7925,
        "y": -6748.2334,
        "u": 0.3158,
        "v": 0.3359
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 1901.97,
        "y": 59.588867,
        "u": 0.8468,
        "v": 0.5492
      },
      {
        "regionName": "Alley",
        "superRegionName": "B",
        "x": -1158.0048,
        "y": -8066.301,
        "u": 0.213,
        "v": 0.7879
      },
      {
        "regionName": "Back",
        "superRegionName": "B",
        "x": -3107.181,
        "y": -7417.2607,
        "u": 0.2636,
        "v": 0.9399
      },
      {
        "regionName": "Link",
        "superRegionName": "B",
        "x": -27.670135,
        "y": -2369.784,
        "u": 0.6573,
        "v": 0.6997
      },
      {
        "regionName": "Garage",
        "superRegionName": "B",
        "x": -2190.7827,
        "y": -3848.0293,
        "u": 0.542,
        "v": 0.8685
      },
      {
        "regionName": "Rafters",
        "superRegionName": "B",
        "x": -637.1397,
        "y": -6070.6167,
        "u": 0.3687,
        "v": 0.7473
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": -2167.2456,
        "y": -6264.7715,
        "u": 0.3535,
        "v": 0.8666
      },
      {
        "regionName": "Stairs",
        "superRegionName": "B",
        "x": 1061.493,
        "y": -6760.976,
        "u": 0.3148,
        "v": 0.6148
      },
      {
        "regionName": "Tower",
        "superRegionName": "B",
        "x": 168.89589,
        "y": -5290.194,
        "u": 0.4296,
        "v": 0.6844
      },
      {
        "regionName": "Lobby",
        "superRegionName": "B",
        "x": -1271.6421,
        "y": -1983.6248,
        "u": 0.6875,
        "v": 0.7968
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 2142.3635,
        "y": -8964.969,
        "u": 0.1429,
        "v": 0.5305
      },
      {
        "regionName": "Bottom",
        "superRegionName": "Mid",
        "x": 1922.6552,
        "y": -2899.4626,
        "u": 0.616,
        "v": 0.5476
      },
      {
        "regionName": "Mail",
        "superRegionName": "Mid",
        "x": 1155.3333,
        "y": -4808.6436,
        "u": 0.4671,
        "v": 0.6075
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 2021.9575,
        "y": -4596.936,
        "u": 0.4836,
        "v": 0.5399
      },
      {
        "regionName": "Vent",
        "superRegionName": "Mid",
        "x": 3155.1648,
        "y": -5338.5215,
        "u": 0.4258,
        "v": 0.4515
      }
    ]
  },
  "fracture": {
    "displayName": "Fracture",
    "xMultiplier": 0.000078,
    "yMultiplier": -0.000078,
    "xScalarToAdd": 0.556952,
    "yScalarToAdd": 1.155886,
    "callouts": [
      {
        "regionName": "Bridge",
        "superRegionName": "Attacker Side",
        "x": 13204,
        "y": -756,
        "u": 0.498,
        "v": 0.126
      },
      {
        "regionName": "Bench",
        "superRegionName": "B",
        "x": 11473,
        "y": -2897,
        "u": 0.331,
        "v": 0.261
      },
      {
        "regionName": "Arcade",
        "superRegionName": "B",
        "x": 10181,
        "y": -4179,
        "u": 0.231,
        "v": 0.3618
      },
      {
        "regionName": "Tower",
        "superRegionName": "B",
        "x": 9155,
        "y": -5601,
        "u": 0.1201,
        "v": 0.4418
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 8178,
        "y": -5942,
        "u": 0.0935,
        "v": 0.518
      },
      {
        "regionName": "Generator",
        "superRegionName": "B",
        "x": 8362,
        "y": -3380,
        "u": 0.2933,
        "v": 0.5036
      },
      {
        "regionName": "Link",
        "superRegionName": "B",
        "x": 9198,
        "y": -2741,
        "u": 0.3432,
        "v": 0.4384
      },
      {
        "regionName": "Canteen",
        "superRegionName": "B",
        "x": 7111,
        "y": -3138,
        "u": 0.3122,
        "v": 0.6012
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 8578,
        "y": 1302,
        "u": 0.6585,
        "v": 0.4868
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 9156,
        "y": -677,
        "u": 0.5041,
        "v": 0.4417
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": 5967,
        "y": -5343,
        "u": 0.1402,
        "v": 0.6905
      },
      {
        "regionName": "Tree",
        "superRegionName": "B",
        "x": 4965,
        "y": -4109,
        "u": 0.2364,
        "v": 0.7686
      },
      {
        "regionName": "Tunnel",
        "superRegionName": "B",
        "x": 7402,
        "y": -4058,
        "u": 0.2404,
        "v": 0.5785
      },
      {
        "regionName": "Hall",
        "superRegionName": "A",
        "x": 5063.5464,
        "y": 2057.6648,
        "u": 0.7174,
        "v": 0.7609
      },
      {
        "regionName": "Door",
        "superRegionName": "A",
        "x": 5807.855,
        "y": 1940.4603,
        "u": 0.7083,
        "v": 0.7029
      },
      {
        "regionName": "Rope",
        "superRegionName": "A",
        "x": 6638.828,
        "y": 1052.6461,
        "u": 0.6391,
        "v": 0.6381
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 5878.792,
        "y": 3450.9639,
        "u": 0.8261,
        "v": 0.6973
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 8125.7627,
        "y": 3373.7861,
        "u": 0.8201,
        "v": 0.5221
      },
      {
        "regionName": "Drop",
        "superRegionName": "A",
        "x": 9306.803,
        "y": 2826.1626,
        "u": 0.7774,
        "v": 0.43
      },
      {
        "regionName": "Dish",
        "superRegionName": "A",
        "x": 11296.665,
        "y": 1391.7144,
        "u": 0.6655,
        "v": 0.2747
      },
      {
        "regionName": "Gate",
        "superRegionName": "A",
        "x": 12962,
        "y": 1565,
        "u": 0.679,
        "v": 0.1448
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 4345.554,
        "y": -948.4505,
        "u": 0.483,
        "v": 0.8169
      }
    ]
  },
  "bind": {
    "displayName": "Bind",
    "xMultiplier": 0.000059,
    "yMultiplier": -0.000059,
    "xScalarToAdd": 0.576941,
    "yScalarToAdd": 0.967566,
    "callouts": [
      {
        "regionName": "Exit",
        "superRegionName": "A",
        "x": 7550.4106,
        "y": 5874.497,
        "u": 0.9235,
        "v": 0.5221
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 6365.635,
        "y": -1007.0208,
        "u": 0.5175,
        "v": 0.592
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 6113.239,
        "y": 3158.823,
        "u": 0.7633,
        "v": 0.6069
      },
      {
        "regionName": "Short",
        "superRegionName": "A",
        "x": 7983.3467,
        "y": 803.96063,
        "u": 0.6244,
        "v": 0.4965
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 10747.902,
        "y": 2664.4436,
        "u": 0.7341,
        "v": 0.3334
      },
      {
        "regionName": "Teleporter",
        "superRegionName": "A",
        "x": 9432.303,
        "y": 489.8803,
        "u": 0.6058,
        "v": 0.4111
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 161.64832,
        "y": 77.51108,
        "u": 0.5815,
        "v": 0.958
      },
      {
        "regionName": "Exit",
        "superRegionName": "B",
        "x": 8921.412,
        "y": -1763.2295,
        "u": 0.4729,
        "v": 0.4412
      },
      {
        "regionName": "Hall",
        "superRegionName": "B",
        "x": 12981.879,
        "y": -4941.7544,
        "u": 0.2854,
        "v": 0.2016
      },
      {
        "regionName": "Link",
        "superRegionName": "B",
        "x": 6361.57,
        "y": -2621.1829,
        "u": 0.4223,
        "v": 0.5922
      },
      {
        "regionName": "Fountain",
        "superRegionName": "B",
        "x": 5737.1484,
        "y": -5390.446,
        "u": 0.2589,
        "v": 0.6291
      },
      {
        "regionName": "Long",
        "superRegionName": "B",
        "x": 7666.669,
        "y": -6512.8022,
        "u": 0.1927,
        "v": 0.5152
      },
      {
        "regionName": "Short",
        "superRegionName": "B",
        "x": 7424.1313,
        "y": -3056.4531,
        "u": 0.3966,
        "v": 0.5295
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 11108.108,
        "y": -4831.4585,
        "u": 0.2919,
        "v": 0.3122
      },
      {
        "regionName": "Teleporter",
        "superRegionName": "B",
        "x": 9027.776,
        "y": -7223.8066,
        "u": 0.1507,
        "v": 0.4349
      },
      {
        "regionName": "Window",
        "superRegionName": "B",
        "x": 8826.788,
        "y": -4309.4116,
        "u": 0.3227,
        "v": 0.4468
      },
      {
        "regionName": "Bath",
        "superRegionName": "A",
        "x": 9106.541,
        "y": 4449.6587,
        "u": 0.8395,
        "v": 0.4303
      },
      {
        "regionName": "Cave",
        "superRegionName": "Attacker Side",
        "x": 3920.3887,
        "y": 256.94193,
        "u": 0.5921,
        "v": 0.7363
      },
      {
        "regionName": "Cubby",
        "superRegionName": "A",
        "x": 8605.168,
        "y": 174.89832,
        "u": 0.5873,
        "v": 0.4599
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 14641.918,
        "y": -1017.6743,
        "u": 0.5169,
        "v": 0.1037
      },
      {
        "regionName": "Elbow",
        "superRegionName": "B",
        "x": 11212.901,
        "y": -7095.3335,
        "u": 0.1583,
        "v": 0.306
      },
      {
        "regionName": "Garden",
        "superRegionName": "B",
        "x": 9144.103,
        "y": -5598.1274,
        "u": 0.2467,
        "v": 0.4281
      },
      {
        "regionName": "Lamps",
        "superRegionName": "A",
        "x": 10649.471,
        "y": 79.904434,
        "u": 0.5817,
        "v": 0.3392
      },
      {
        "regionName": "Tower",
        "superRegionName": "A",
        "x": 12872.583,
        "y": 2556.7708,
        "u": 0.7278,
        "v": 0.2081
      }
    ]
  },
  "breeze": {
    "displayName": "Breeze",
    "xMultiplier": 0.00007,
    "yMultiplier": -0.00007,
    "xScalarToAdd": 0.465123,
    "yScalarToAdd": 0.833078,
    "callouts": [
      {
        "regionName": "Hall",
        "superRegionName": "Mid",
        "x": 4256.5713,
        "y": 2491.0493,
        "u": 0.6395,
        "v": 0.5351
      },
      {
        "regionName": "Bridge",
        "superRegionName": "A",
        "x": 8400,
        "y": 3525,
        "u": 0.7119,
        "v": 0.2451
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 8900,
        "y": 3525,
        "u": 0.7119,
        "v": 0.2101
      },
      {
        "regionName": "Arches",
        "superRegionName": "Defender Side",
        "x": 9400,
        "y": -1300,
        "u": 0.3741,
        "v": 0.1751
      },
      {
        "regionName": "Wood Doors",
        "superRegionName": "Mid",
        "x": 4825,
        "y": 2550,
        "u": 0.6436,
        "v": 0.4953
      },
      {
        "regionName": "Pillar",
        "superRegionName": "Mid",
        "x": 4175,
        "y": 475,
        "u": 0.4984,
        "v": 0.5408
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 6175,
        "y": 525,
        "u": 0.5019,
        "v": 0.4008
      },
      {
        "regionName": "Nest",
        "superRegionName": "Mid",
        "x": 8650,
        "y": 275,
        "u": 0.4844,
        "v": 0.2276
      },
      {
        "regionName": "Window",
        "superRegionName": "B",
        "x": 2225,
        "y": -4175,
        "u": 0.1729,
        "v": 0.6773
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": 3550,
        "y": -4450,
        "u": 0.1536,
        "v": 0.5846
      },
      {
        "regionName": "Elbow",
        "superRegionName": "B",
        "x": 4675,
        "y": -2900,
        "u": 0.2621,
        "v": 0.5058
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 6450,
        "y": -5650,
        "u": 0.0696,
        "v": 0.3816
      },
      {
        "regionName": "Tunnel",
        "superRegionName": "B",
        "x": 6450,
        "y": -1450,
        "u": 0.3636,
        "v": 0.3816
      },
      {
        "regionName": "Ramp",
        "superRegionName": "A",
        "x": 7300,
        "y": 2725,
        "u": 0.6559,
        "v": 0.3221
      },
      {
        "regionName": "Back",
        "superRegionName": "B",
        "x": 7550,
        "y": -5675,
        "u": 0.0679,
        "v": 0.3046
      },
      {
        "regionName": "Wall",
        "superRegionName": "B",
        "x": 8550,
        "y": -3000,
        "u": 0.2551,
        "v": 0.2346
      },
      {
        "regionName": "Cannon",
        "superRegionName": "Mid",
        "x": 2900,
        "y": -1850,
        "u": 0.3356,
        "v": 0.6301
      },
      {
        "regionName": "Bottom",
        "superRegionName": "Mid",
        "x": 1575,
        "y": 475,
        "u": 0.4984,
        "v": 0.7228
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": -1250,
        "y": 3400,
        "u": 0.7031,
        "v": 0.9206
      },
      {
        "regionName": "Shop",
        "superRegionName": "A",
        "x": 2150,
        "y": 4250,
        "u": 0.7626,
        "v": 0.6826
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 4825,
        "y": 6325,
        "u": 0.9079,
        "v": 0.4953
      },
      {
        "regionName": "Pyramids",
        "superRegionName": "A",
        "x": 5200,
        "y": 5450,
        "u": 0.8466,
        "v": 0.4691
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": -575,
        "y": -450,
        "u": 0.4336,
        "v": 0.8733
      }
    ]
  },
  "abyss": {
    "displayName": "Abyss",
    "xMultiplier": 0.000081,
    "yMultiplier": -0.000081,
    "xScalarToAdd": 0.5,
    "yScalarToAdd": 0.5,
    "callouts": [
      {
        "regionName": "Bridge",
        "superRegionName": "A",
        "x": 5700,
        "y": -375,
        "u": 0.4696,
        "v": 0.0383
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 2800,
        "y": -2450,
        "u": 0.3015,
        "v": 0.2732
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 3250,
        "y": 3400,
        "u": 0.7754,
        "v": 0.2367
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 3800,
        "y": 1650,
        "u": 0.6337,
        "v": 0.1922
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 4300,
        "y": -200,
        "u": 0.4838,
        "v": 0.1517
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 950,
        "y": 4950,
        "u": 0.901,
        "v": 0.423
      },
      {
        "regionName": "Tower",
        "superRegionName": "A",
        "x": 3025,
        "y": -125,
        "u": 0.4899,
        "v": 0.255
      },
      {
        "regionName": "Bend",
        "superRegionName": "Mid",
        "x": -1700,
        "y": 1075,
        "u": 0.5871,
        "v": 0.6377
      },
      {
        "regionName": "Link",
        "superRegionName": "B",
        "x": -2000,
        "y": -2350,
        "u": 0.3096,
        "v": 0.662
      },
      {
        "regionName": "Lobby",
        "superRegionName": "B",
        "x": -3650,
        "y": 4025,
        "u": 0.826,
        "v": 0.7956
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": -4450,
        "y": 1525,
        "u": 0.6235,
        "v": 0.8604
      },
      {
        "regionName": "Nest",
        "superRegionName": "B",
        "x": -4975,
        "y": 2150,
        "u": 0.6742,
        "v": 0.903
      },
      {
        "regionName": "Bottom",
        "superRegionName": "Mid",
        "x": -400,
        "y": 575,
        "u": 0.5466,
        "v": 0.5324
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": -4425,
        "y": -1175,
        "u": 0.4048,
        "v": 0.8584
      },
      {
        "regionName": "Catwalk",
        "superRegionName": "Mid",
        "x": 600,
        "y": 525,
        "u": 0.5425,
        "v": 0.4514
      },
      {
        "regionName": "Danger",
        "superRegionName": "B",
        "x": -5850,
        "y": 700,
        "u": 0.5567,
        "v": 0.9739
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 950,
        "y": -5275,
        "u": 0.0727,
        "v": 0.423
      },
      {
        "regionName": "Library",
        "superRegionName": "Mid",
        "x": -325,
        "y": -600,
        "u": 0.4514,
        "v": 0.5263
      },
      {
        "regionName": "Secret",
        "superRegionName": "A",
        "x": 3775,
        "y": -3850,
        "u": 0.1881,
        "v": 0.1942
      },
      {
        "regionName": "Security",
        "superRegionName": "A",
        "x": 4900,
        "y": -2975,
        "u": 0.259,
        "v": 0.1031
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 775,
        "y": -2375,
        "u": 0.3076,
        "v": 0.4372
      },
      {
        "regionName": "Tower",
        "superRegionName": "B",
        "x": -3925,
        "y": -2500,
        "u": 0.2975,
        "v": 0.8179
      },
      {
        "regionName": "Vent",
        "superRegionName": "A",
        "x": 1700,
        "y": -325,
        "u": 0.4737,
        "v": 0.3623
      }
    ]
  },
  "lotus": {
    "displayName": "Lotus",
    "xMultiplier": 0.000072,
    "yMultiplier": -0.000072,
    "xScalarToAdd": 0.454789,
    "yScalarToAdd": 0.917752,
    "callouts": [
      {
        "regionName": "Top",
        "superRegionName": "A",
        "x": 9260.3,
        "y": 5045.5884,
        "u": 0.8181,
        "v": 0.251
      },
      {
        "regionName": "Drop",
        "superRegionName": "A",
        "x": 9516.38,
        "y": 6092.8936,
        "u": 0.8935,
        "v": 0.2326
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 7735.5396,
        "y": 5557.309,
        "u": 0.8549,
        "v": 0.3608
      },
      {
        "regionName": "Hut",
        "superRegionName": "A",
        "x": 7917.4614,
        "y": 5557.309,
        "u": 0.8549,
        "v": 0.3477
      },
      {
        "regionName": "Tree",
        "superRegionName": "A",
        "x": 6149.525,
        "y": 5557.309,
        "u": 0.8549,
        "v": 0.475
      },
      {
        "regionName": "Door",
        "superRegionName": "A",
        "x": 5608.7563,
        "y": 5203.91,
        "u": 0.8295,
        "v": 0.5139
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 5288.3022,
        "y": 4159.762,
        "u": 0.7543,
        "v": 0.537
      },
      {
        "regionName": "Rubble",
        "superRegionName": "A",
        "x": 4401.0713,
        "y": 4918.189,
        "u": 0.8089,
        "v": 0.6009
      },
      {
        "regionName": "Root",
        "superRegionName": "A",
        "x": 4401.0713,
        "y": 3294.1523,
        "u": 0.692,
        "v": 0.6009
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 2685.951,
        "y": 2927.1755,
        "u": 0.6655,
        "v": 0.7244
      },
      {
        "regionName": "Lobby",
        "superRegionName": "C",
        "x": 1403.5685,
        "y": -1576.5884,
        "u": 0.3413,
        "v": 0.8167
      },
      {
        "regionName": "Pillars",
        "superRegionName": "B",
        "x": 3565.3691,
        "y": 668.18317,
        "u": 0.5029,
        "v": 0.661
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": 4876.832,
        "y": -47.87195,
        "u": 0.4513,
        "v": 0.5666
      },
      {
        "regionName": "Door",
        "superRegionName": "C",
        "x": 4818.6655,
        "y": -1752.8021,
        "u": 0.3286,
        "v": 0.5708
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 6368.0327,
        "y": 668.18317,
        "u": 0.5029,
        "v": 0.4593
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 6011.0664,
        "y": 2087.6528,
        "u": 0.6051,
        "v": 0.485
      },
      {
        "regionName": "Upper",
        "superRegionName": "B",
        "x": 7682.943,
        "y": 1517.3606,
        "u": 0.564,
        "v": 0.3646
      },
      {
        "regionName": "Waterfall",
        "superRegionName": "C",
        "x": 6719.804,
        "y": -1994.2986,
        "u": 0.3112,
        "v": 0.4339
      },
      {
        "regionName": "Link",
        "superRegionName": "C",
        "x": 7504.109,
        "y": -1377.893,
        "u": 0.3556,
        "v": 0.3775
      },
      {
        "regionName": "Stairs",
        "superRegionName": "A",
        "x": 8257.875,
        "y": 3860.9312,
        "u": 0.7328,
        "v": 0.3232
      },
      {
        "regionName": "Mound",
        "superRegionName": "C",
        "x": 3863.7183,
        "y": -1576.5884,
        "u": 0.3413,
        "v": 0.6396
      },
      {
        "regionName": "Main",
        "superRegionName": "C",
        "x": 5311.2646,
        "y": -3148.162,
        "u": 0.2281,
        "v": 0.5353
      },
      {
        "regionName": "Bend",
        "superRegionName": "C",
        "x": 5657.522,
        "y": -5281.4395,
        "u": 0.0745,
        "v": 0.5104
      },
      {
        "regionName": "Site",
        "superRegionName": "C",
        "x": 6676.6636,
        "y": -4265.876,
        "u": 0.1476,
        "v": 0.437
      },
      {
        "regionName": "Hall",
        "superRegionName": "C",
        "x": 7902.0615,
        "y": -4265.876,
        "u": 0.1476,
        "v": 0.3488
      },
      {
        "regionName": "Gravel",
        "superRegionName": "C",
        "x": 8936.881,
        "y": -1752.2874,
        "u": 0.3286,
        "v": 0.2743
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 9686.767,
        "y": 1697.8223,
        "u": 0.577,
        "v": 0.2203
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 1401.2915,
        "y": 777.29834,
        "u": 0.5108,
        "v": 0.8169
      }
    ]
  },
  "sunset": {
    "displayName": "Sunset",
    "xMultiplier": 0.000078,
    "yMultiplier": -0.000078,
    "xScalarToAdd": 0.5,
    "yScalarToAdd": 0.515625,
    "callouts": [
      {
        "regionName": "Boba",
        "superRegionName": "B",
        "x": 2200,
        "y": -4800,
        "u": 0.1256,
        "v": 0.344
      },
      {
        "regionName": "Tiles",
        "superRegionName": "Mid",
        "x": -1800,
        "y": 400,
        "u": 0.5312,
        "v": 0.656
      },
      {
        "regionName": "Market",
        "superRegionName": "B",
        "x": -200,
        "y": -3400,
        "u": 0.2348,
        "v": 0.5312
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": -600,
        "y": -5850,
        "u": 0.0437,
        "v": 0.5624
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": -2000,
        "y": -5650,
        "u": 0.0593,
        "v": 0.6716
      },
      {
        "regionName": "Lobby",
        "superRegionName": "B",
        "x": -3400,
        "y": -2600,
        "u": 0.2972,
        "v": 0.7808
      },
      {
        "regionName": "Bottom",
        "superRegionName": "Mid",
        "x": -1800,
        "y": -2025,
        "u": 0.342,
        "v": 0.656
      },
      {
        "regionName": "Courtyard",
        "superRegionName": "Mid",
        "x": -600,
        "y": -1200,
        "u": 0.4064,
        "v": 0.5624
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": -1800,
        "y": 2000,
        "u": 0.656,
        "v": 0.656
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": -400,
        "y": 2200,
        "u": 0.6716,
        "v": 0.5468
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 2200,
        "y": 3000,
        "u": 0.734,
        "v": 0.344
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 1000,
        "y": 3200,
        "u": 0.7496,
        "v": 0.4376
      },
      {
        "regionName": "Elbow",
        "superRegionName": "A",
        "x": 200,
        "y": 4200,
        "u": 0.8276,
        "v": 0.5
      },
      {
        "regionName": "Alley",
        "superRegionName": "A",
        "x": 3400,
        "y": 3600,
        "u": 0.7808,
        "v": 0.2504
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 3805.4785,
        "y": -1989.0962,
        "u": 0.3449,
        "v": 0.2188
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 2000,
        "y": -2000,
        "u": 0.344,
        "v": 0.3596
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": -6025,
        "y": -400,
        "u": 0.4688,
        "v": 0.9856
      }
    ]
  },
  "pearl": {
    "displayName": "Pearl",
    "xMultiplier": 0.000078,
    "yMultiplier": -0.000078,
    "xScalarToAdd": 0.480469,
    "yScalarToAdd": 0.916016,
    "callouts": [
      {
        "regionName": "Hall",
        "superRegionName": "B",
        "x": 7495.6177,
        "y": -4954.14,
        "u": 0.094,
        "v": 0.3314
      },
      {
        "regionName": "Doors",
        "superRegionName": "Mid",
        "x": 4701.24,
        "y": 597.23285,
        "u": 0.5271,
        "v": 0.5493
      },
      {
        "regionName": "Connector",
        "superRegionName": "Mid",
        "x": 6047.0464,
        "y": 1800.0436,
        "u": 0.6209,
        "v": 0.4443
      },
      {
        "regionName": "Water",
        "superRegionName": "Defender Side",
        "x": 7808.019,
        "y": 1800.0419,
        "u": 0.6209,
        "v": 0.307
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 11092.458,
        "y": 378.79883,
        "u": 0.51,
        "v": 0.0508
      },
      {
        "regionName": "Flowers",
        "superRegionName": "A",
        "x": 9263.969,
        "y": 2507.3403,
        "u": 0.676,
        "v": 0.1934
      },
      {
        "regionName": "Secret",
        "superRegionName": "A",
        "x": 10458.144,
        "y": 3831.5127,
        "u": 0.7793,
        "v": 0.1003
      },
      {
        "regionName": "Dugout",
        "superRegionName": "A",
        "x": 7660.6597,
        "y": 5854.0664,
        "u": 0.9371,
        "v": 0.3185
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 6613.846,
        "y": 5569.5254,
        "u": 0.9149,
        "v": 0.4001
      },
      {
        "regionName": "Records",
        "superRegionName": "Defender Side",
        "x": 8973.152,
        "y": -1470.2677,
        "u": 0.3658,
        "v": 0.2161
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 2075,
        "y": 725,
        "u": 0.537,
        "v": 0.7542
      },
      {
        "regionName": "Tunnel",
        "superRegionName": "B",
        "x": 8973.152,
        "y": -2155.1323,
        "u": 0.3124,
        "v": 0.2161
      },
      {
        "regionName": "Tower",
        "superRegionName": "B",
        "x": 8533.423,
        "y": -2851.3516,
        "u": 0.2581,
        "v": 0.2504
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 6368.5713,
        "y": 3825,
        "u": 0.7788,
        "v": 0.4193
      },
      {
        "regionName": "Restaurant",
        "superRegionName": "A",
        "x": 4430.452,
        "y": 2813.1267,
        "u": 0.6999,
        "v": 0.5704
      },
      {
        "regionName": "Link",
        "superRegionName": "B",
        "x": 4503.3633,
        "y": -591.64435,
        "u": 0.4343,
        "v": 0.5648
      },
      {
        "regionName": "Art",
        "superRegionName": "A",
        "x": 4561.95,
        "y": 3406.8806,
        "u": 0.7462,
        "v": 0.5602
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 6055.2104,
        "y": 3782.704,
        "u": 0.7755,
        "v": 0.4437
      },
      {
        "regionName": "Plaza",
        "superRegionName": "Mid",
        "x": 2750,
        "y": -325,
        "u": 0.4551,
        "v": 0.7015
      },
      {
        "regionName": "Shops",
        "superRegionName": "Mid",
        "x": 800,
        "y": -1450,
        "u": 0.3674,
        "v": 0.8536
      },
      {
        "regionName": "Club",
        "superRegionName": "B",
        "x": 800,
        "y": -1450,
        "u": 0.3674,
        "v": 0.8536
      },
      {
        "regionName": "Ramp",
        "superRegionName": "B",
        "x": 1750,
        "y": -3800,
        "u": 0.1841,
        "v": 0.7795
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": 4050,
        "y": -4375,
        "u": 0.1392,
        "v": 0.6001
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 5800,
        "y": -2850,
        "u": 0.2582,
        "v": 0.4636
      },
      {
        "regionName": "Screen",
        "superRegionName": "B",
        "x": 6260.4326,
        "y": -5000.933,
        "u": 0.0904,
        "v": 0.4277
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": -550,
        "y": -600,
        "u": 0.4337,
        "v": 0.9589
      }
    ]
  },
  "icebox": {
    "displayName": "Icebox",
    "xMultiplier": 0.000072,
    "yMultiplier": -0.000072,
    "xScalarToAdd": 0.460214,
    "yScalarToAdd": 0.304687,
    "callouts": [
      {
        "regionName": "Garage",
        "superRegionName": "B",
        "x": -1250,
        "y": -1425,
        "u": 0.3576,
        "v": 0.3947
      },
      {
        "regionName": "Belt",
        "superRegionName": "A",
        "x": -7200,
        "y": -850,
        "u": 0.399,
        "v": 0.8231
      },
      {
        "regionName": "Nest",
        "superRegionName": "A",
        "x": -6650,
        "y": 900,
        "u": 0.525,
        "v": 0.7835
      },
      {
        "regionName": "Pipes",
        "superRegionName": "A",
        "x": -6150,
        "y": 450,
        "u": 0.4926,
        "v": 0.7475
      },
      {
        "regionName": "Rafters",
        "superRegionName": "A",
        "x": -6450,
        "y": 4250,
        "u": 0.7662,
        "v": 0.7691
      },
      {
        "regionName": "Screen",
        "superRegionName": "A",
        "x": -5100,
        "y": 3325,
        "u": 0.6996,
        "v": 0.6719
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": -6400,
        "y": 3200,
        "u": 0.6906,
        "v": 0.7655
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": -3925,
        "y": -4450,
        "u": 0.1398,
        "v": 0.5873
      },
      {
        "regionName": "Yellow",
        "superRegionName": "B",
        "x": 2050,
        "y": -25,
        "u": 0.4584,
        "v": 0.1571
      },
      {
        "regionName": "Back",
        "superRegionName": "B",
        "x": 251,
        "y": 4269,
        "u": 0.7676,
        "v": 0.2866
      },
      {
        "regionName": "Cubby",
        "superRegionName": "B",
        "x": 1050,
        "y": -975,
        "u": 0.39,
        "v": 0.2291
      },
      {
        "regionName": "Green",
        "superRegionName": "B",
        "x": -450,
        "y": -700,
        "u": 0.4098,
        "v": 0.3371
      },
      {
        "regionName": "Hall",
        "superRegionName": "B",
        "x": 300,
        "y": 3050,
        "u": 0.6798,
        "v": 0.2831
      },
      {
        "regionName": "Hut",
        "superRegionName": "B",
        "x": -1425,
        "y": 4400,
        "u": 0.777,
        "v": 0.4073
      },
      {
        "regionName": "Kitchen",
        "superRegionName": "B",
        "x": -2221.3618,
        "y": 3403.649,
        "u": 0.7053,
        "v": 0.4646
      },
      {
        "regionName": "Orange",
        "superRegionName": "B",
        "x": -632,
        "y": 1700,
        "u": 0.5826,
        "v": 0.3502
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 1725,
        "y": 2575,
        "u": 0.6456,
        "v": 0.1805
      },
      {
        "regionName": "Snowman",
        "superRegionName": "B",
        "x": 2250,
        "y": 3960.3218,
        "u": 0.7454,
        "v": 0.1427
      },
      {
        "regionName": "Snow Pile",
        "superRegionName": "B",
        "x": -1775,
        "y": 2500,
        "u": 0.6402,
        "v": 0.4325
      },
      {
        "regionName": "Tube",
        "superRegionName": "B",
        "x": -2300,
        "y": 1275,
        "u": 0.552,
        "v": 0.4703
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": -3750,
        "y": 7075,
        "u": 0.9696,
        "v": 0.5747
      },
      {
        "regionName": "Blue",
        "superRegionName": "Mid",
        "x": -2825,
        "y": 975,
        "u": 0.5304,
        "v": 0.5081
      },
      {
        "regionName": "Boiler",
        "superRegionName": "Mid",
        "x": -3375,
        "y": 2925,
        "u": 0.6708,
        "v": 0.5477
      },
      {
        "regionName": "Pallet",
        "superRegionName": "Mid",
        "x": -4450,
        "y": 1775,
        "u": 0.588,
        "v": 0.6251
      },
      {
        "regionName": "Fence",
        "superRegionName": "B",
        "x": 363,
        "y": 3595,
        "u": 0.7191,
        "v": 0.2786
      }
    ]
  },
  "corrode": {
    "displayName": "Corrode",
    "xMultiplier": 0.00007,
    "yMultiplier": -0.00007,
    "xScalarToAdd": 0.526158,
    "yScalarToAdd": 0.5,
    "callouts": [
      {
        "regionName": "Crane",
        "superRegionName": "A",
        "x": 4236.0996,
        "y": -4045.004,
        "u": 0.243,
        "v": 0.2035
      },
      {
        "regionName": "Elbow",
        "superRegionName": "A",
        "x": 5583.2793,
        "y": -2074.4995,
        "u": 0.3809,
        "v": 0.1092
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 1783.2793,
        "y": -1049.5073,
        "u": 0.4527,
        "v": 0.3752
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 4333.2793,
        "y": 2600.4976,
        "u": 0.7082,
        "v": 0.1967
      },
      {
        "regionName": "Main",
        "superRegionName": "A",
        "x": 5933.2793,
        "y": 1225.4977,
        "u": 0.6119,
        "v": 0.0847
      },
      {
        "regionName": "Pocket",
        "superRegionName": "A",
        "x": 5583.2793,
        "y": -799.4995,
        "u": 0.4702,
        "v": 0.1092
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 3458.2793,
        "y": -1824.5004,
        "u": 0.3984,
        "v": 0.2579
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": -25,
        "y": 5675,
        "u": 0.9234,
        "v": 0.5018
      },
      {
        "regionName": "Yard",
        "superRegionName": "A",
        "x": 4333.2793,
        "y": -799.50256,
        "u": 0.4702,
        "v": 0.1967
      },
      {
        "regionName": "Arch",
        "superRegionName": "B",
        "x": -3098.5598,
        "y": -4399.515,
        "u": 0.2182,
        "v": 0.7169
      },
      {
        "regionName": "Elbow",
        "superRegionName": "B",
        "x": -5591.7236,
        "y": -2924.5183,
        "u": 0.3214,
        "v": 0.8914
      },
      {
        "regionName": "Link",
        "superRegionName": "B",
        "x": -1291.7185,
        "y": -1824.5093,
        "u": 0.3984,
        "v": 0.5904
      },
      {
        "regionName": "Lobby",
        "superRegionName": "B",
        "x": -1666.7264,
        "y": 2775.4875,
        "u": 0.7204,
        "v": 0.6167
      },
      {
        "regionName": "Main",
        "superRegionName": "B",
        "x": -2716.7236,
        "y": 750.4862,
        "u": 0.5787,
        "v": 0.6902
      },
      {
        "regionName": "Bottom",
        "superRegionName": "Mid",
        "x": 133.27757,
        "y": 175.49072,
        "u": 0.5384,
        "v": 0.4907
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": -2716.7234,
        "y": -1174.5138,
        "u": 0.4439,
        "v": 0.6902
      },
      {
        "regionName": "Tower",
        "superRegionName": "B",
        "x": -3516.7236,
        "y": -2924.5183,
        "u": 0.3214,
        "v": 0.7462
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 8.286561,
        "y": -5749.507,
        "u": 0.1237,
        "v": 0.4994
      },
      {
        "regionName": "Stairs",
        "superRegionName": "Mid",
        "x": 133.28067,
        "y": -1474.5093,
        "u": 0.4229,
        "v": 0.4907
      },
      {
        "regionName": "Window",
        "superRegionName": "Mid",
        "x": 133.28421,
        "y": -3099.5093,
        "u": 0.3092,
        "v": 0.4907
      },
      {
        "regionName": "Top",
        "superRegionName": "Mid",
        "x": 133.2815,
        "y": -1824.5093,
        "u": 0.3984,
        "v": 0.4907
      }
    ]
  },
  "haven": {
    "displayName": "Haven",
    "xMultiplier": 0.000075,
    "yMultiplier": -0.000075,
    "xScalarToAdd": 1.09345,
    "yScalarToAdd": 0.642728,
    "callouts": [
      {
        "regionName": "Garden",
        "superRegionName": "A",
        "x": 3100.261,
        "y": -4683.6016,
        "u": 0.7422,
        "v": 0.4102
      },
      {
        "regionName": "Link",
        "superRegionName": "A",
        "x": 4244.4214,
        "y": -10715.68,
        "u": 0.2898,
        "v": 0.3244
      },
      {
        "regionName": "Lobby",
        "superRegionName": "A",
        "x": 3438.537,
        "y": -6260.409,
        "u": 0.6239,
        "v": 0.3848
      },
      {
        "regionName": "Long",
        "superRegionName": "A",
        "x": 6209.695,
        "y": -6901.142,
        "u": 0.5759,
        "v": 0.177
      },
      {
        "regionName": "Sewer",
        "superRegionName": "A",
        "x": 3452.8735,
        "y": -7915.7246,
        "u": 0.4998,
        "v": 0.3838
      },
      {
        "regionName": "Site",
        "superRegionName": "A",
        "x": 6309.3076,
        "y": -9225.703,
        "u": 0.4015,
        "v": 0.1695
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Attacker Side",
        "x": 1741.7622,
        "y": -2642.7925,
        "u": 0.8952,
        "v": 0.5121
      },
      {
        "regionName": "Back",
        "superRegionName": "B",
        "x": 1966.1608,
        "y": -10664.775,
        "u": 0.2936,
        "v": 0.4953
      },
      {
        "regionName": "Site",
        "superRegionName": "B",
        "x": 1884.706,
        "y": -9231.335,
        "u": 0.4011,
        "v": 0.5014
      },
      {
        "regionName": "Link",
        "superRegionName": "C",
        "x": -87.761444,
        "y": -10004.415,
        "u": 0.3431,
        "v": 0.6493
      },
      {
        "regionName": "Lobby",
        "superRegionName": "C",
        "x": -1642.189,
        "y": -5720.345,
        "u": 0.6644,
        "v": 0.7659
      },
      {
        "regionName": "Long",
        "superRegionName": "C",
        "x": -3356.814,
        "y": -5990.872,
        "u": 0.6441,
        "v": 0.8945
      },
      {
        "regionName": "Garage",
        "superRegionName": "C",
        "x": 180.07678,
        "y": -7999.5845,
        "u": 0.4935,
        "v": 0.6292
      },
      {
        "regionName": "Window",
        "superRegionName": "C",
        "x": -10.126678,
        "y": -8993.241,
        "u": 0.419,
        "v": 0.6435
      },
      {
        "regionName": "Site",
        "superRegionName": "C",
        "x": -2378.1328,
        "y": -9010.557,
        "u": 0.4177,
        "v": 0.8211
      },
      {
        "regionName": "Cubby",
        "superRegionName": "C",
        "x": -2119.7693,
        "y": -6561.603,
        "u": 0.6013,
        "v": 0.8017
      },
      {
        "regionName": "Spawn",
        "superRegionName": "Defender Side",
        "x": 2946.3042,
        "y": -12714.707,
        "u": 0.1398,
        "v": 0.4218
      },
      {
        "regionName": "Doors",
        "superRegionName": "Mid",
        "x": 151.11594,
        "y": -6262.9155,
        "u": 0.6237,
        "v": 0.6314
      },
      {
        "regionName": "Courtyard",
        "superRegionName": "Mid",
        "x": 1822.1299,
        "y": -6712.6875,
        "u": 0.59,
        "v": 0.5061
      },
      {
        "regionName": "Window",
        "superRegionName": "Mid",
        "x": 1950.2218,
        "y": -5567.912,
        "u": 0.6759,
        "v": 0.4965
      },
      {
        "regionName": "Tower",
        "superRegionName": "A",
        "x": 6721.4043,
        "y": -10472.5205,
        "u": 0.308,
        "v": 0.1386
      }
    ]
  }
};
