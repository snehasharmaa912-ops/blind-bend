# Blind Bend
**Team Mod Ahead** · Sneha Sharma, Graphic Era Hill University, Dehradun

Finds road curves that are much slower than the road leading into them, ranks them, and says where the warning sign should go.

- Demo video: [add Drive link]
- Pitch deck: [add Drive link]

## 1. Theme
Safer Speeds on Rural Roads and Highways (Road Safety Hackathon 2027).

## 2. Problem definition
Riders and drivers arrive at a curve at open-road speed. When the curve is much tighter than the road leading into it, they have too little distance to slow down, so they brake late or run wide. Maps show the road, but not which curves need a warning sign or how far ahead of the curve the sign should stand.

## 3. Road users and place
Two-wheeler riders and drivers of cars, buses and trucks on rural roads and highways, especially hill roads such as those in Uttarakhand. When: [add, from your evidence].

## 4. Proposed solution
A phone-based screening tool. It reads road shape from OpenStreetMap or a GPX ride, measures each curve's radius, compares the comfortable speed with the speed riders arrive at, ranks curves as high, medium or low, and calculates where the sign should stand. A field layer adds downhill slope, a wet-road scenario and banking measured with the phone. Output: a CSV sign plan to verify on the ground.

## 5. Novelty
- Curves are ranked by speed drop from the road leading into them, including recovery from the previous bend, in both directions of travel.
- It gives a sign position, not only a list of sharp curves.
- It runs in a phone browser from free map data: no survey vehicle, server, licence or API key.

## 6. Road safety impact
Target: a warning sign far enough ahead of every high-priority curve for riders to slow in time. Measurement in a pilot: speed at curve entry and crash counts at signed sites, before and after installation.

## 7. Evidence
[Add two or three sources or field observations of harm at curves: statistics, plus one site you have seen, with place and what happened.]

Tool evidence: `node test.js` runs 16 tests on synthetic road geometry, including recovering known radii within 15%. Not yet validated against surveyed radii or crash records.

## 8. Feasibility
Deployed by road authorities and district road safety committees as a screening step before site visits. Software cost is nil (open map data, free hosting). Main cost: the signs, [₹ per sign]. A pilot needs one district road and engineers to verify each flagged site.

## Setup and run
No build step, no server, no API key.

- Online: in the GitHub repo open Settings > Pages, choose "Deploy from a branch", `main`, `/ (root)`.
- Offline: open `index.html` and tap **Demo road**. The map and road scan need internet.
- Tests: `node test.js`

Use it:
1. Move the map to a road and tap **Scan roads in view** (or open a GPX ride).
2. Set the speed riders really do on the open stretches.
3. Download the CSV sign plan and verify each site on the ground.

## How it works
1. Road shape from OpenStreetMap (trunk, primary, secondary, tertiary), resampled every 10 m.
2. Radius from the circle through three points 20 m apart.
3. Comfortable speed: `V = sqrt(127 R (e + f))`, f = 0.15, e = assumed banking (default 4%).
4. Arrival speed: open-road speed, or lower if the rider is still recovering from the previous bend (1 m/s² assumed). Both directions.
5. Sign distance: `v1 x 2.5 s + (v1² - v2²) / (2 x 9.81 x 0.35)`.
6. Priority by speed drop: high 25 km/h or more, medium 12 or more, low 5 or more.

## Field layer
- **Downhill slope** from Open-Meteo elevation (Copernicus DEM, 90 m). Only downhill is applied, capped at 12%. Coarse on steep hillsides.
- **Wet road** scenario: f = 0.10, braking friction 0.25. These are assumptions, not measurements.
- **Banking measured by phone**: two flat readings, the second turned 180°, to cancel sensor bias. The phone's top must point along the road. Tested in maths only, not against a surveyor's level. Never measure in traffic.
- **Site results** are saved on the phone and exported in the CSV.

## Where it fails
- Tested on **synthetic geometry only**. Not yet validated against surveyed radii or crash records.
- Wrong or sparse map drawing gives wrong radii. Sparse bends are flagged.
- Banking is assumed unless measured. No sight distance, surface, width, night, rain, traffic or existing signs.
- Hairpins shorter than about 40 m of arc may be measured poorly or missed.
- The sign distance is a physics estimate, not a check of IRC sign placement rules.
- A scan only sees roads inside the view, so edge bends can have inaccurate arrival speeds.

## Credits
Road data © OpenStreetMap contributors (ODbL), via Overpass API. Map library: Leaflet (BSD-2). Speed and friction values follow common IRC geometric design practice (IRC:73).
