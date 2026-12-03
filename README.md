# HVAC Cards

Home Assistant dashboard cards for the house HVAC system.
One bundle (`hvac-cards.js`) provides every card:

| Card | Type | Purpose |
|------|------|---------|
| HVAC Schematic | `custom:hvac-schematic-card` | Full SCADA-style schematic for a dedicated dashboard with a `panel` view. |
| HVAC Buffer Tank | `custom:hvac-tank-card` | Stratified buffer tank with heat sources, loads and flow animation for the main dashboard. |

The schematic card is still a placeholder.

## Installation (HACS)

1. HACS → ⋮ → **Custom repositories** → add this repository with type **Dashboard**.
2. Install **HVAC Cards**; HACS registers `/hacsfiles/hvac-cards/hvac-cards.js` as a dashboard resource.
3. Reload the browser.

## Configuration

Every card accepts the same system configuration.
Entity IDs default to `<domain>.<prefix>_<point>` (e.g. `sensor.hvac_tank_top_temperature`), and any of them can be overridden:

```yaml
type: custom:hvac-tank-card
prefix: hvac
mode_delay: 500                    # milliseconds after the last tap before a mode is sent
entities:
  oil_boiler_running: binary_sensor.burner_running
  oil_boiler_mode: input_select.burner_mode
names:
  oil_boiler: Burner               # also electric, hot_water, radiators
tank:
  min_temp: 20
  max_temp: 80
  inlet_position: 0.19             # 0 = top, 1 = bottom
  probe_positions: [0.07, 0.19, 0.56, 0.93]   # T1..T4, top to bottom
```

The list of points, the tank probes and the heat sources and loads live in `src/shared/model/system.ts`.
Device power sensors may report W or kW; the card does not derive power from flow and ΔT, so publish a power sensor from Home Assistant if a device only has those.

### Buffer tank card

- The tank fill interpolates between the probes; the colour ramp is fixed (not themed) because it encodes temperature.
- Pipes animate while their device runs, faster for more power, and take the tank colour where they connect; idle pipes are grey.
- The generation inlet and the radiator takeoff face each other at the same level, so while the burner fires T2 tracks boiler flow temperature rather than tank temperature. That is real behaviour, not a display bug.
- Tapping a device moves its mode select to the next option, wrapping at the end. The dot changes at once, and the choice is sent through `select_option` once `mode_delay` has passed since the last tap (500 ms by default), so a mode you tap past never reaches the device. With `mode_delay: 0` every tap is sent, including modes you only pass through. The entity may be a `select` or an `input_select`, and the order of its options sets the order of the cycle.
- A dot on the device shows the mode: green for `On`, red for `Off`, blue for `Auto`, grey for any other option. It is separate from the running state in the chip text, because a device in `Auto` need not be running.
- Tapping a probe, or a device whose mode is missing or unavailable, opens its more-info dialog.
- Device names come from `names`, keyed `oil_boiler`, `electric`, `hot_water` and `radiators`; any left out keep their default. Names over 14 characters are shortened with an ellipsis to fit the box.
- Each device shows its own temperature on the status line, in the unit of the tank probes, and its box takes that temperature's colour on the tank's scale. The value and the colour are left out while the sensor is missing or unavailable.
- An unavailable probe reads `—` and greys only its own band of the tank; the pipes interpolate between the probes that still report. With every probe unavailable, the tank is grey and says *Unavailable* (in the user's language) instead of four dashes.
- A device whose running-state entity reports `unavailable` or `unknown` is drawn offline: a dashed, faded box with *Unavailable* in italics on its status line, so it cannot be mistaken for a device that is simply off. A device whose entity does not exist at all is not offline; it is treated as not wired up and stays idle.

| Device | Mode point | Default entity | Temperature point | Default entity |
|--------|------------|----------------|-------------------|----------------|
| Oil boiler | `oil_boiler_mode` | `select.hvac_oil_boiler_mode` | `oil_boiler_temperature` | `sensor.hvac_oil_boiler_temperature` |
| Electric | `electric_heater_mode` | `select.hvac_electric_heater_mode` | `electric_heater_temperature` | `sensor.hvac_electric_heater_temperature` |
| Hot water | `dhw_pump_mode` | `select.hvac_dhw_pump_mode` | `dhw_temperature` | `sensor.hvac_dhw_temperature` |
| Radiators | `heating_pump_mode` | `select.hvac_heating_pump_mode` | `heating_temperature` | `sensor.hvac_heating_temperature` |

The card fills the height of its slot and the drawing scales to fit, so it can line up with a neighbouring card.
In a sections view, give both cards the same height with `grid_options`:

```yaml
grid_options:
  rows: 7
```

With `navigation_path` the card shows a small button in its lower-right corner that opens that dashboard or view, in the same style as the power flow card's dashboard link.
It floats over the empty corner below the loads, so it adds no height.

```yaml
navigation_path: /dashboard-hvac
navigation_label: Ogrevanje        # defaults to "Details"
```

### Recommended dashboard setup

- Create a dashboard **HVAC** (URL `dashboard-hvac`) with a single view of type **Panel** containing `custom:hvac-schematic-card`.
- Put `custom:hvac-tank-card` on the main dashboard.

## Development

Lit + TypeScript, bundled by Vite into a single ES module `dist/hvac-cards.js` (HACS allows one file per repo, so every card lives in this bundle).

```
src/index.ts               bundle entry; imports every card module
src/cards/<card>/          one directory per card, registered via src/shared/register.ts
src/shared/widgets/        reusable elements shared by schematic and summary cards
src/shared/model/system.ts logical points and entity-ID resolution
src/types/                 minimal hand-written Home Assistant types
```

Ground rules:

- Logic stays in Home Assistant: overrides, modes and setpoints are HA entities (`switch`, `select`, `number`). Cards only read `hass.states` and call services.
- Never hardcode entity IDs in a card; resolve them through `system.ts`.
- Style with HA theme CSS variables so light and dark themes work.
- Lit decorators use the legacy TS form (`experimentalDecorators`, `useDefineForClassFields: false`).

Requires Node 22 (see `.nvmrc`).

```bash
npm install
npm run dev        # preview the cards with mock data at http://localhost:5173/dev/
npm run build      # typecheck + production bundle in dist/
npm run watch      # rebuild dist/ on every change (unminified, inline sourcemaps)
npm run serve      # serve dist/ on http://<this-machine>:5000 with CORS
```

Without a local Node, run the same scripts through Docker:

```bash
docker run --rm --network host -u "$(id -u):$(id -g)" -e npm_config_cache=/tmp/.npm -v "$PWD":/app -w /app node:22-alpine npm run build
```

To test against a real Home Assistant, run `watch` and `serve` in two terminals and add `http://<this-machine>:5000/hvac-cards.js` as a dashboard resource of type **JavaScript module** (Settings → Dashboards → ⋮ → Resources).
Hard-refresh the browser after each rebuild.
If Home Assistant is opened over HTTPS, the browser blocks an HTTP resource; copy `dist/hvac-cards.js` to `/config/www/` and use `/local/hvac-cards.js` instead.

## Releasing

1. Bump `version` in `package.json`.
2. Create a GitHub release with tag `v<version>`.
3. The release workflow builds the bundle and attaches `hvac-cards.js`; HACS then offers the update.
