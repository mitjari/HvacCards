import { LitElement, css, html } from 'lit';
import { property, state } from 'lit/decorators.js';
import type { HomeAssistant, LovelaceCard, LovelaceCardConfig } from '../../types/home-assistant';
import { type DeviceReading, numericState, readDevice, usableEntity } from '../../shared/model/devices';
import { HEAT_LOADS, HEAT_SOURCES, type HvacSystemConfig, type ResolvedTank, TANK_PROBES, resolveEntityId, resolveTank } from '../../shared/model/system';
import { registerCard } from '../../shared/register';
import { sharedStyles } from '../../shared/styles';
import { type TankProbeView, tankDiagram, tankDiagramStyles } from '../../shared/widgets/tank-diagram';

export interface HvacTankCardConfig extends LovelaceCardConfig, HvacSystemConfig {
  /** Milliseconds after the last tap before a mode is sent, so tapping past a mode never reaches the device; the dot changes at once regardless. */
  mode_delay?: number;
  /** Dashboard path opened by a small button in the lower-right corner, e.g. `/dashboard-hvac`; no button without it. */
  navigation_path?: string;
  /** Text of that button; defaults to `Details`. */
  navigation_label?: string;
}

const DEFAULT_MODE_DELAY_MS = 500;

/** How long a sent mode stays on display while Home Assistant reports it back; after that the entity's own state shows again. */
const MODE_CONFIRM_MS = 2000;

/** A mode chosen by tapping, shown in place of the entity's state until Home Assistant has caught up. */
interface PendingMode {
  option: string;
  timer: number;
  sent: boolean;
}

/**
 * Buffer tank with stratification gradient, heat sources, loads and flow animation; the compact card for the main dashboard.
 * Tapping a device cycles its mode select; tapping a probe, or a device without a mode, opens the more-info dialog.
 */
export class HvacTankCard extends LitElement implements LovelaceCard {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: HvacTankCardConfig;
  private tank?: ResolvedTank;
  private pendingModes = new Map<string, PendingMode>();

  static styles = [
    sharedStyles,
    tankDiagramStyles,
    css`
      /* Fills the height of its slot, so it can line up with a neighbouring card; the drawing scales to fit. */
      :host {
        display: block;
        height: 100%;
      }
      ha-card {
        position: relative;
        box-sizing: border-box;
        height: 100%;
        padding: 16px;
      }
      /* Floats over the empty corner below the loads, so it costs the card no height. */
      .navigate {
        position: absolute;
        right: 8px;
        bottom: 8px;
      }
    `,
  ];

  setConfig(config: HvacTankCardConfig): void {
    if (!config) {
      throw new Error('Invalid configuration');
    }
    if (!(Number(config.mode_delay ?? 0) >= 0)) {
      throw new Error('mode_delay must be a number of milliseconds, 0 or more');
    }
    this.tank = resolveTank(config);
    this.config = config;
  }

  getCardSize(): number {
    return 6;
  }

  // Sizing hint for sections views: full section width like the power flow card, height follows the content.
  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  protected render() {
    if (!this.config || !this.tank) {
      return html``;
    }
    const config = this.config;
    const tank = this.tank;

    const probes: TankProbeView[] = TANK_PROBES.map((probe, i) => {
      const entityId = resolveEntityId(config, probe.point);
      return { entityId, position: tank.probe_positions[i], temperature: numericState(usableEntity(this.hass, entityId)) };
    }).sort((a, b) => a.position - b.position);
    const unit = this.hass?.states[probes[0].entityId]?.attributes.unit_of_measurement ?? '°C';
    const sources = HEAT_SOURCES.map((device) => this.withPendingMode(readDevice(this.hass, config, device)));
    const loads = HEAT_LOADS.map((device) => ({ ...this.withPendingMode(readDevice(this.hass, config, device)), connection: device.connection }));

    return html`
      <ha-card>
        ${tankDiagram(
          { tank, probes, sources, loads, unit, unavailable: this.hass?.localize?.('state.default.unavailable') || 'Unavailable' },
          (entityId) => this.moreInfo(entityId),
          (entityId) => this.cycleMode(entityId),
        )}
        ${config.navigation_path
          ? html`<ha-button class="navigate" appearance="plain" size="small" @click=${() => this.navigate(config.navigation_path!)}>
              ${config.navigation_label ?? 'Details'}
            </ha-button>`
          : ''}
      </ha-card>
    `;
  }

  // Same in-app navigation as Home Assistant's own `navigate` action: no page reload, the dashboard router picks up the event.
  private navigate(path: string): void {
    history.pushState(null, '', path);
    window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
  }

  // A tap still waiting to be sent would otherwise be lost when the dashboard changes view.
  disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const [entityId, pending] of this.pendingModes) {
      if (!pending.sent) {
        clearTimeout(pending.timer);
        this.sendMode(entityId, pending);
      }
    }
  }

  private withPendingMode(device: DeviceReading): DeviceReading {
    const pending = device.mode && this.pendingModes.get(device.mode.entityId);
    return pending ? { ...device, mode: { entityId: device.mode!.entityId, state: pending.option } } : device;
  }

  private cycleMode(entityId: string): void {
    const entity = this.hass?.states[entityId];
    const options = (entity?.attributes.options ?? []) as string[];
    if (!entity || !options.length) {
      return;
    }
    const pending = this.pendingModes.get(entityId);
    clearTimeout(pending?.timer);
    const option = options[(options.indexOf(pending?.option ?? entity.state) + 1) % options.length];
    const next: PendingMode = { option, sent: false, timer: window.setTimeout(() => this.sendMode(entityId, next), Number(this.config?.mode_delay ?? DEFAULT_MODE_DELAY_MS)) };
    this.pendingModes.set(entityId, next);
    this.requestUpdate();
  }

  // `select` and `input_select` share the service name, so the domain comes from the entity.
  private sendMode(entityId: string, pending: PendingMode): void {
    pending.sent = true;
    if (pending.option !== this.hass?.states[entityId]?.state) {
      this.hass?.callService(entityId.split('.')[0], 'select_option', { entity_id: entityId, option: pending.option });
    }
    pending.timer = window.setTimeout(() => {
      this.pendingModes.delete(entityId);
      this.requestUpdate();
    }, MODE_CONFIRM_MS);
  }

  private moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
  }
}

registerCard('hvac-tank-card', HvacTankCard, {
  name: 'HVAC Buffer Tank',
  description: 'Stratified buffer tank with heat sources, loads and flow animation.',
});
