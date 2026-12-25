/* SETTINGS YOU CAN CHANGE
   Change only the numbers, keep the commas, save the file, then refresh the page (Ctrl + F5).
   Text between these star marks is only a note; the computer ignores it. */

window.SETTINGS = {

  /* Starting values shown in the boxes on screen */
  boxes: {
    demradius: 500,    /* Step 1: join places closer than this into one demand area (metres) */
    demwalk: 800,      /* Step 1: people closer than this to a station are assumed to walk (metres) */

    k: 3,              /* Step 2: how many shortest paths to each destination */
    maxroutes: 4,      /* Step 2: most routes to select */
    minkm: 1.5,        /* Step 2: shortest route allowed (km) */
    maxkm: 10,         /* Step 2: longest route allowed (km) */
    walk: 500,         /* Step 2: how far people walk to a feeder stop (metres) */
    speed: 20,         /* Step 2: average feeder bus speed (km/h) */
    unserved: 10,      /* Step 2: demand allowed to stay unserved (%) */

    layover: 5,        /* Step 3: rest time at the station after each trip (minutes) */
    fleet: 2,          /* Step 3: number of buses */
    seats: 33,         /* Step 3: bus capacity (passengers) */
    change: 3,         /* Step 3: walk from train to bus (minutes) */
    maxgap: 40,        /* Step 3: longest gap between two buses (minutes) */
    egress: 330,       /* Step 3: passengers a day from metro to feeder */
    access: 330,       /* Step 3: passengers a day from feeder to metro */
    tripcost: 60,      /* Step 3: a trip runs only if it saves this much waiting (passenger-minutes) */
    charge: 50         /* Step 3: charging break for each bus (minutes, 0 for none) */
  },

  /* Values used inside the calculations */
  peakHours: [[8, 11], [17, 20]],   /* busy hours: 8 to 11 and 17 to 20 */
  peakFactor: 2,                    /* demand in busy hours compared with other hours */
  unservedPenalty: 60,              /* minutes added to the score for each passenger left unserved beyond the limit */
  heatRadiusKm: 1,                  /* heatmap: larger is smoother */
  maxRouteEnds: 8,                  /* most destinations tried for one station */
  stopGapKm: 0.35,                  /* least distance between two feeder stops (km) */
  firstBusWithin: 10                /* first bus leaves within this many minutes of the start of service */
};
