import type { HassEntity, HomeAssistant } from '../../types/home-assistant';
import { type HvacDevice, type HvacPoint, type HvacSystemConfig, resolveEntityId } from './system';

const ON_STATES = ['on', 'heat', 'heating', 'true', 'running'];

/** A power reading at or above this counts as running (100 W, enough to ignore standby draw). */
const ACTIVE_POWER_KW = 0.1;

export interface DeviceReading {
  name: string;
  /** Entity to open in more-info when the device is clicked. */
  entityId: string;
  active: boolean;
  /**
   * The running-state entity exists but reports `unavailable` or `unknown`, so whether the device runs is not known.
   * A device whose entity does not exist at all is not offline: it is simply not wired up, and stays idle.
   */
  offline: boolean;
  /** Present only while active and a power figure is available. */
  kw: number | null;
  /** Present only while active, like `kw`, so an idle device shows neutral; null also when it has no usable temperature sensor. */
  temperature: number | null;
  /** Select a tap cycles and its current option, which says nothing about the device running; absent while it does not exist or is unavailable. */
  mode?: { entityId: string; state: string };
}

/** Returns the entity unless it is missing, `unavailable` or `unknown`. */
export function usableEntity(hass: HomeAssistant | undefined, entityId: string): HassEntity | undefined {
  const entity = hass?.states[entityId];
  return entity && entity.state !== 'unavailable' && entity.state !== 'unknown' ? entity : undefined;
}

export function numericState(entity: HassEntity | undefined): number | null {
  if (!entity) {
    return null;
  }
  const value = parseFloat(entity.state);
  return Number.isFinite(value) ? value : null;
}

/** Power in kW, converting from W by unit; null for anything that is not a power reading. */
function powerKw(entity: HassEntity | undefined): number | null {
  const value = numericState(entity);
  if (value == null) {
    return null;
  }
  const unit = String(entity?.attributes.unit_of_measurement ?? '').toLowerCase();
  if (unit === 'w') {
    return value / 1000;
  }
  return unit === 'kw' ? value : null;
}

function isActive(entity: HassEntity | undefined): boolean {
  if (!entity) {
    return false;
  }
  const kw = powerKw(entity);
  if (kw != null) {
    return kw >= ACTIVE_POWER_KW;
  }
  const value = numericState(entity);
  if (value != null) {
    return value >= 1;
  }
  return ON_STATES.includes(entity.state.toLowerCase());
}

export function readDevice(hass: HomeAssistant | undefined, config: HvacSystemConfig, device: HvacDevice): DeviceReading {
  const usablePoint = (point?: HvacPoint) => (point ? usableEntity(hass, resolveEntityId(config, point)) : undefined);
  const activeId = resolveEntityId(config, device.active);
  const active = isActive(usablePoint(device.active));
  const mode = usablePoint(device.mode);
  return {
    name: config.names?.[device.id] ?? device.name,
    entityId: activeId,
    active,
    offline: hass?.states[activeId] != null && !usableEntity(hass, activeId),
    kw: active ? powerKw(usablePoint(device.power)) : null,
    temperature: active ? numericState(usablePoint(device.temperature)) : null,
    mode: mode && { entityId: mode.entity_id, state: mode.state },
  };
}

/** Dash animation period, so a 24 kW burner visibly outruns a 6 kW element. */
export function flowDuration(kw: number): string {
  return `${Math.max(0.5, Math.min(3, 18 / Math.abs(kw))).toFixed(2)}s`;
}
