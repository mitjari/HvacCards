import { LitElement, css, html } from 'lit';
import { property, state } from 'lit/decorators.js';
import type { HomeAssistant, LovelaceCard, LovelaceCardConfig } from '../../types/home-assistant';
import { numericState, readDevice, usableEntity } from '../../shared/model/devices';
import { HEAT_LOADS, HEAT_SOURCES, type HvacSystemConfig, type ResolvedTank, TANK_PROBES, resolveEntityId, resolveTank } from '../../shared/model/system';
import { registerCard } from '../../shared/register';
import { sharedStyles } from '../../shared/styles';
import { type TankProbeView, tankDiagram, tankDiagramStyles } from '../../shared/widgets/tank-diagram';

export interface HvacTankCardConfig extends LovelaceCardConfig, HvacSystemConfig {}

/**
 * Buffer tank with stratification gradient, heat sources, loads and flow animation; the compact card for the main dashboard.
 * Tapping a device cycles its mode select; tapping a probe, or a device without a mode, opens the more-info dialog.
 */
export class HvacTankCard extends LitElement implements LovelaceCard {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: HvacTankCardConfig;
  private tank?: ResolvedTank;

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
        box-sizing: border-box;
        height: 100%;
        padding: 16px;
      }
    `,
  ];

  setConfig(config: HvacTankCardConfig): void {
    if (!config) {
      throw new Error('Invalid configuration');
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
    const sources = HEAT_SOURCES.map((device) => readDevice(this.hass, config, device));
    const loads = HEAT_LOADS.map((device) => ({ ...readDevice(this.hass, config, device), connection: device.connection }));

    return html`
      <ha-card>
        ${tankDiagram(
          { tank, probes, sources, loads, unit },
          (entityId) => this.moreInfo(entityId),
          (entityId) => this.cycleMode(entityId),
        )}
      </ha-card>
    `;
  }

  // `select` and `input_select` share the service name, so the domain comes from the entity.
  private cycleMode(entityId: string): void {
    this.hass?.callService(entityId.split('.')[0], 'select_next', { entity_id: entityId, cycle: true });
  }

  private moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
  }
}

registerCard('hvac-tank-card', HvacTankCard, {
  name: 'HVAC Buffer Tank',
  description: 'Stratified buffer tank with heat sources, loads and flow animation.',
});
