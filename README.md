# Kochi Metro feeder planning

Made by **Devesh Vinayak**, M.Tech Transportation Systems Engineering, Indian Institute of Science, Bengaluru. An academic prototype, not an official website of Kochi Metro Rail Limited or IISc.

A browser tool in three steps: demand areas from OD survey data, feeder routes from a metro station, and a feeder timetable matched to trains. It needs no server. Excel files are read in the browser and are never uploaded.

**Do not add survey responses, KMRL ticket data or KMRL internal timetables to this repository. It is public.**

## Method
1. **Demand.** Each survey trip gives up to two feeder legs: start place to entry station, and exit station to end place. Legs inside the walking area are left out. Nearby places are joined into demand areas. The heatmap is a quartic kernel density with a 1 km radius.
2. **Routes.** Areas with at least average demand become route ends (Shrivastav & Dhingra 2001). Up to K shortest paths lead to each. The set of routes is chosen to minimise passenger in-vehicle time, with a 60-minute penalty for each passenger left unserved beyond the allowed share (Verma & Dhingra 2005). Every combination is checked when there are 60,000 or fewer; otherwise a genetic algorithm is used.
3. **Timetable.** Train times are fixed. Dynamic programming finds the feeder departures with the least waiting time plus trip cost, given the number of buses, round trip time, layover and charging breaks. The result is compared with the same number of trips at equal gaps.

## Limits
- "Nth shortest" means the Nth shortest path that is clearly different (by default at most 80% overlap), found by routing through every other junction. It is not a strict Yen or Shier list, whose first paths differ only by a side street.
- One-way streets, turn bans, road width and traffic are not modelled. One average bus speed is used. Check every route on the ground.
- Demand level doubles from 8 to 11 and 17 to 20. This profile and the trip cost are assumptions.
- Waiting at stops along the route is not included.
- The built-in train times are KMRL's public GTFS, which expired on 31 December 2025.
- The built-in potential demand is an estimate from open data that ranks places. It is not a passenger count.

Open `tests.html` to run the calculation tests.

## Data and licences
© OpenStreetMap contributors (ODbL): roads, places. Jungle Bus KochiTransport GTFS (ODbL): bus stops. Contains data provided by Kochi Metro Rail Limited: stations, train times. WorldPop 2020: population. Open Data Kerala: local body areas. Libraries: Leaflet (BSD 2-Clause), SheetJS Community Edition (Apache 2.0).
