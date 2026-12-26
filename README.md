# Kochi Metro feeder planning

Made by **Devesh Vinayak**, M.Tech Transportation Systems Engineering, Indian Institute of Science, Bengaluru. An academic prototype, not an official website of Kochi Metro Rail Limited or IISc.

A browser tool in five steps: demand areas from OD survey data, feeder routes from a metro station, a feeder timetable matched to trains, a check for bus bunching, and a full plan for all stations saved as a PDF with maps and an Excel. It needs no server. Excel files are read in the browser and are never uploaded.

**Do not add survey responses, KMRL ticket data or KMRL internal timetables to this repository. It is public.**

`index.html` is the home page and `tool.html` is the tool. `samples/` holds two Excel files for trying it. Their trips and train times are made up; they are not survey data or Kochi Metro times.

## Method and sources
| Step | Rule | Source |
|---|---|---|
| Demand | Each survey trip gives up to two feeder legs: start place to entry station, and exit station to end place. Legs inside the walking area are left out. | Own |
| Heatmap | Quartic kernel density, 1 km radius | Standard GIS method |
| Route ends | Places with at least average demand; paths up to 1.5 times the shortest. If more than the allowed 10% of demand is off every shortest path, the places left out become route ends too, highest demand first | Shrivastav & Dhingra 2001; adding the rest as route ends is own |
| Route set | Least passenger riding time, plus 60 minutes for each passenger unserved beyond the allowed 10%. At most one route to each place | Verma & Dhingra 2005, eq. 1, the penalty in "Application of Genetic Algorithm", and Case 1 (selective search) |
| Search | Every combination when there are 60,000 or fewer, otherwise a genetic algorithm (roulette selection, uniform crossover 0.9, mutation 0.1) | Verma & Dhingra 2005 |
| Full plan: routes for each station | The set for the smallest number of routes that serves enough demand; one more route is added only if it serves at least 5% more | Own |
| Full plan: demand of a route | Every place is counted once, on its quickest route. The best routes are those with the most demand | Own |
| Full plan: passengers and buses | Passengers follow demand: a route with average demand gets the number entered. Buses are the fewest that keep the longest gap and have enough seats in the busy hours | Own |
| Boarding | First come, first served, up to the bus capacity | Dou et al. 2017, eqs 4 to 9 |
| Timetable | Least waiting time plus trip cost, with least and longest gaps | Dou et al. 2017, eqs 1 to 3 and 11 |
| Bus motion | Extra gap means extra boarding time, so delays grow | Xuan et al. 2011, eqs 1 to 3 |
| Hold to the timetable | D = d - [e + beta (e - e_ahead)] | Xuan et al. 2011, eq. 6a |
| Hold by gap | D = d - (alpha + beta)(h - H) | Daganzo 2009; Xuan et al. 2011, eq. 7a |
| Win back part of delay | D = d - [(1 + beta - f0) e - beta e_ahead] | Xuan et al. 2011, eq. 15a ("simple control") |
| Slack | A multiple of the spread of holding time | Xuan et al. 2011, eqs 14 and 15 |
| Score | 2 x waiting + riding time | Xuan et al. 2011, eq. 16, with weight 2 |

D is holding time, d slack, e lateness, h the gap to the bus ahead, H the planned gap, and beta the extra stop time for each extra minute of gap.

## Where this differs from the papers
- **Paths.** "Nth shortest" means the Nth shortest path that is clearly different (at most 80% overlap by default), found by routing through every other junction. The 2005 paper uses a strict K-shortest list, whose first paths often differ only by a side street.
- **Route ends and sets.** Shrivastav and Dhingra insert the remaining places into existing routes; here they get candidate routes of their own. Verma and Dhingra test two cases, one route for each destination (Case 1) and any routes (Case 2), and keep the better score. Here only Case 1 is used, because Case 2 often gave two routes to the same place. Areas with the same stop name within 1 km count as one place.
- **Timetable search.** Dou et al. use a genetic algorithm. Here dynamic programming finds the best timetable directly; if riders would be left behind, a local search then includes bus capacity, and that last step is not guaranteed to be the best. Trip cost is a fixed cost per trip, not V/h. Passengers going to the metro, the number of buses, layover and charging are additions.
- **Bunching.** The formulas assume equal gaps, endless slack and independent delays. The simulation drops these: it uses the real timetable, never holds for a negative time, carries late buses into their next trip, and adds delays that slow a whole trip. Holding rules, slack and holding stops are chosen on 40 simulated days and judged on 300 other days.

## Checks against published results
`tests.html` reproduces the waiting times of Dou et al. 2017 (2,527, 203, 90 and 113 minutes) and the slack values of Xuan et al. 2011, Table 1, within 1%. Equation 15h of that paper gives 2.003 where its table prints 1.989.

## Limits
- One-way streets, turn bans, road width and one average bus speed: check every route on the ground.
- Busy hours, trip cost, traffic variation, boarding times and passenger numbers are starting values, not measurements.
- Passengers at stops are assumed to arrive at random. Buses do not overtake.
- The built-in train times are KMRL's public GTFS, which expired on 31 December 2025.
- The built-in potential demand is an estimate from open data that ranks places. It is not a passenger count.

## References
- Daganzo, C. F. (2009). A headway-based approach to eliminate bus bunching. Transportation Research Part B, 43(10), 913-921.
- Dou, Gong, Guo and Tao (2017). Coordination of feeder bus schedule with train service at integrated transport hubs. Transportation Research Record, 2648, 103-110.
- Shen, Gu, Cassidy, Lin and Ni (2024). A vicious cycle along busy bus corridors and how to abate it. arXiv:2403.08230. (Log-normal link times.)
- Shrivastav, P. and Dhingra, S. L. (2001). Development of feeder routes for suburban railway stations using heuristic approach. Journal of Transportation Engineering, 127(4), 334-341.
- Verma, A. and Dhingra, S. L. (2005). Feeder bus routes generation within integrated mass transit planning framework. Journal of Transportation Engineering, 131(11), 822-834.
- Xuan, Y., Argote, J. and Daganzo, C. F. (2011). Dynamic bus holding strategies for schedule reliability. Transportation Research Part B, 45, 1831-1845.

Open `tests.html` to run the calculation tests.

## Data and licences
© OpenStreetMap contributors (ODbL): roads, places, Water Metro terminals (shown on the map only; travel by water is not modelled). Jungle Bus KochiTransport GTFS (ODbL): 3,228 bus stops and 30 city boat jetties. The map shows the jetties separately, but the calculations still treat them as possible stops. Contains data provided by Kochi Metro Rail Limited: stations, train times. OpenStreetMap water areas are used in the PDF maps. WorldPop 2020: population. Open Data Kerala: local body areas. Libraries: Leaflet (BSD 2-Clause), SheetJS Community Edition (Apache 2.0), jsPDF (MIT). Font: Source Sans 3 (SIL Open Font License).

Photos on the home page (`img/photos`) are from Wikimedia Commons, cropped, with number plates blurred. Metro line, feeder bus and feeder auto: Vis M, CC BY-SA 4.0. City bus: Athulvis, CC BY-SA 3.0. Metro train: 4-RAZOR 01, CC0. Water Metro: Shyamal, CC0. The edited photos keep the same licences. The home page footer links to each original.
