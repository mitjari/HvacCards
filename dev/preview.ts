// Local preview: renders the real cards against a mock `hass`, so they can be worked on without a Home Assistant instance.
// All entity IDs and values here are made up.
import '../src/index';
import { HEAT_LOADS, HEAT_SOURCES, HVAC_POINTS, type HvacPoint, TANK_PROBES, resolveEntityId } from '../src/shared/model/system';
import { defineElement } from '../src/shared/register';
import type { HassEntity, HomeAssistant, LovelaceCard } from '../src/types/home-assistant';

/** Sentinel for an entity that does not exist at all, as opposed to the `unavailable` state. */
const MISSING = 'missing';

type Values = Record<HvacPoint, string>;

interface Slider {
  point: HvacPoint;
  label: string;
  max: number;
  min?: number;
  unit: string;
  /** Binary sensor that follows this slider: on above zero. */
  running?: HvacPoint;
}

const temperatureSlider = (point: HvacPoint, label: string): Slider => ({ point, label, min: 10, max: 95, unit: '°C' });

const TEMPERATURES: readonly Slider[] = TANK_PROBES.map(({ point, label }) => temperatureSlider(point, label));

const DEVICES: readonly Slider[] = [
  { point: 'oil_boiler_power', label: 'Oil boiler', max: 30, unit: 'kW', running: 'oil_boiler_running' },
  { point: 'electric_heater_power', label: 'Electric', max: 12, unit: 'kW' },
  { point: 'heating_power', label: 'Radiators', max: 30, unit: 'kW', running: 'heating_pump_running' },
  ...[...HEAT_SOURCES, ...HEAT_LOADS].flatMap((device) => (device.temperature ? [temperatureSlider(device.temperature, `${device.name} temp`)] : [])),
];

const IDLE: Values = {
  tank_t1_temperature: '62',
  tank_t2_temperature: '58',
  tank_t3_temperature: '44',
  tank_t4_temperature: '31',
  oil_boiler_running: 'off',
  oil_boiler_power: '0',
  electric_heater_power: '0',
  dhw_pump_running: 'off',
  heating_pump_running: 'off',
  heating_power: '0',
  oil_boiler_temperature: '68',
  electric_heater_temperature: '57',
  dhw_temperature: '52',
  heating_temperature: '41',
  oil_boiler_mode: 'Auto',
  electric_heater_mode: 'Off',
  dhw_pump_mode: 'Auto',
  heating_pump_mode: 'On',
};

const SCENES: Record<string, Partial<Values>> = {
  Idle: {},
  'Boiler charging': { oil_boiler_running: 'on', oil_boiler_power: '24', tank_t2_temperature: '71' },
  'Electric charging': { electric_heater_power: '6' },
  'Radiators drawing': { heating_pump_running: 'on', heating_power: '9' },
  'Everything on': { oil_boiler_running: 'on', oil_boiler_power: '24', electric_heater_power: '6', heating_pump_running: 'on', heating_power: '12', dhw_pump_running: 'on' },
  'Hot water (no power figure)': { dhw_pump_running: 'on' },
  'Cold tank': { tank_t1_temperature: '28', tank_t2_temperature: '26', tank_t3_temperature: '22', tank_t4_temperature: '18' },
  'Hot tank': { tank_t1_temperature: '84', tank_t2_temperature: '82', tank_t3_temperature: '78', tank_t4_temperature: '70' },
  'Probe unavailable': { tank_t3_temperature: 'unavailable' },
  'No mode selects': { oil_boiler_mode: MISSING, electric_heater_mode: MISSING, dhw_pump_mode: MISSING, heating_pump_mode: MISSING },
  'No entities': Object.fromEntries(Object.keys(IDLE).map((point) => [point, MISSING])),
};

const MODES = ['Off', 'Auto', 'On'];

const DEFAULT_SCENE = 'Boiler charging';
const DEFAULT_WIDTH = 460;
/** Card height slider position meaning the card sizes itself. */
const AUTO_HEIGHT = 200;
const STORAGE_KEY = 'hvac-preview';

/** Mock entities in the shape Home Assistant publishes them. */
function buildStates(values: Values): Record<string, HassEntity> {
  const now = new Date().toISOString();
  const states: Record<string, HassEntity> = {};
  for (const point of Object.keys(HVAC_POINTS) as HvacPoint[]) {
    if (values[point] === MISSING) {
      continue;
    }
    const entityId = resolveEntityId({}, point);
    const unit = point.endsWith('_temperature') ? '°C' : point.endsWith('_power') ? 'kW' : undefined;
    states[entityId] = {
      entity_id: entityId,
      state: values[point],
      attributes: { friendly_name: HVAC_POINTS[point].label, unit_of_measurement: unit },
      last_changed: now,
      last_updated: now,
    };
  }
  return states;
}

// Cards render inside `ha-card`, which only exists in the Home Assistant frontend.
class MockHaCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `
      <style>
        :host {
          display: block;
          box-sizing: border-box;
          color: var(--primary-text-color);
          background: var(--card-background-color);
          border: 1px solid var(--divider-color);
          border-radius: 12px;
        }
      </style>
      <slot></slot>
    `;
  }
}
defineElement('ha-card', MockHaCard);

function restore(): { values: Values; width: number; height: number } {
  const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}');
  return { width: stored.width ?? DEFAULT_WIDTH, height: stored.height ?? AUTO_HEIGHT, values: { ...IDLE, ...SCENES[DEFAULT_SCENE], ...stored.values } };
}

const session = restore();

const cards = [...document.querySelectorAll<HTMLElement>('.pane')].map((pane) => {
  const card = document.createElement('hvac-tank-card') as LovelaceCard;
  card.setConfig({ type: 'custom:hvac-tank-card' });
  pane.append(card);
  return { card, darkMode: pane.classList.contains('theme-dark') };
});

const syncs: Array<() => void> = [];

function log(message: string): void {
  const list = document.querySelector('#log')!;
  const item = document.createElement('li');
  item.textContent = message;
  list.prepend(item);
  while (list.children.length > 5) {
    list.lastChild!.remove();
  }
}

/** Reports the call and, for `select_next`, moves the entity to its next option as Home Assistant would. */
function callService(domain: string, service: string, data: Record<string, unknown> = {}): void {
  log(`service ${domain}.${service} ${JSON.stringify(data)}`);
  const point = (Object.keys(HVAC_POINTS) as HvacPoint[]).find((candidate) => resolveEntityId({}, candidate) === data.entity_id);
  if (service === 'select_next' && point) {
    session.values[point] = MODES[(MODES.indexOf(session.values[point]) + 1) % MODES.length];
    update();
  }
}

function update(): void {
  const states = buildStates(session.values);
  for (const { card, darkMode } of cards) {
    const hass: HomeAssistant = {
      states,
      language: 'en',
      themes: { darkMode },
      callService: async (domain, service, data) => callService(domain, service, data),
    };
    card.hass = hass;
    card.style.width = `${session.width}px`;
    card.style.maxWidth = '100%';
    card.style.height = session.height > AUTO_HEIGHT ? `${session.height}px` : 'auto';
  }
  syncs.forEach((sync) => sync());
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

function addRange(parent: string, label: string, min: number, max: number, read: () => { value: number; text: string }, write: (value: number) => void): void {
  const row = document.createElement('label');
  row.className = 'control';
  row.textContent = label;
  const output = document.createElement('output');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.addEventListener('input', () => {
    write(input.valueAsNumber);
    update();
  });
  row.append(output, input);
  document.querySelector(parent)!.append(row);
  syncs.push(() => {
    const { value, text } = read();
    input.value = String(value);
    output.textContent = text;
  });
}

function addSlider(parent: string, slider: Slider): void {
  const min = slider.min ?? 0;
  addRange(
    parent,
    slider.label,
    min,
    slider.max,
    () => {
      const raw = session.values[slider.point];
      const value = parseFloat(raw);
      return Number.isFinite(value) ? { value, text: `${value} ${slider.unit}` } : { value: min, text: raw };
    },
    (value) => {
      session.values[slider.point] = String(value);
      if (slider.running) {
        session.values[slider.running] = value > 0 ? 'on' : 'off';
      }
    },
  );
}

for (const [name, scene] of Object.entries(SCENES)) {
  const button = document.createElement('button');
  button.textContent = name;
  button.addEventListener('click', () => {
    session.values = { ...IDLE, ...scene };
    update();
  });
  document.querySelector('#scenes')!.append(button);
}

TEMPERATURES.forEach((slider) => addSlider('#temperatures', slider));
DEVICES.forEach((slider) => addSlider('#devices', slider));

const hotWater = document.createElement('label');
const hotWaterToggle = document.createElement('input');
hotWaterToggle.type = 'checkbox';
hotWaterToggle.addEventListener('change', () => {
  session.values.dhw_pump_running = hotWaterToggle.checked ? 'on' : 'off';
  update();
});
hotWater.append(hotWaterToggle, ' Hot water pump');
document.querySelector('#devices')!.append(hotWater);
syncs.push(() => {
  hotWaterToggle.checked = session.values.dhw_pump_running === 'on';
});

addRange(
  '#layout',
  'Card width',
  240,
  800,
  () => ({ value: session.width, text: `${session.width} px` }),
  (value) => {
    session.width = value;
  },
);

addRange(
  '#layout',
  'Card height',
  AUTO_HEIGHT,
  700,
  () => ({ value: session.height, text: session.height > AUTO_HEIGHT ? `${session.height} px` : 'auto' }),
  (value) => {
    session.height = value;
  },
);

// Home Assistant opens the dialog; here the request is only reported.
window.addEventListener('hass-more-info', (event) => log(`more-info ${(event as CustomEvent<{ entityId: string }>).detail.entityId}`));

update();
