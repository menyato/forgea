import { describe, expect, it } from 'vitest';
import { ROLE_HEX, type LightRole } from '@forgea/text3d/light';
import { type PanelFilament, panelPrintSetup } from './panel-print-setup.js';

/** The studio's own reels in these roles. */
const reels = (...roles: LightRole[]): PanelFilament[] =>
  roles.map((role) => ({ role, hex: ROLE_HEX[role] }));

describe('panelPrintSetup', () => {
  it('prints solid in a line pattern, the only one Bambu Studio takes at 100 %', () => {
    for (const mode of ['WHITE', 'BLENDED', 'FLAT'] as const) {
      const { process } = panelPrintSetup(
        mode,
        reels('WHITE', 'BLACK'),
        'Panel',
      );
      expect(process?.sparse_infill_density).toBe('100%');
      expect(process?.sparse_infill_pattern).toBe('zig-zag');
    }
  });

  it('prints a white-only panel with no prime tower and no layer order', () => {
    const setup = panelPrintSetup('WHITE', reels('WHITE'), 'Panel');
    expect(setup.process?.enable_prime_tower).toBe('0');
    expect(setup.otherLayers).toEqual([]);
    expect(setup.purge).toEqual([]);
    expect(setup.process?.layer_height).toBe('0.08');
  });

  it('starts every panel with white and alternates the order layer by layer', () => {
    const setup = panelPrintSetup(
      'BLENDED',
      reels('WHITE', 'MAGENTA', 'GOLD'),
      'Panel',
    );
    expect(setup.firstLayer).toEqual([1, 2, 3]);
    expect(setup.process?.enable_prime_tower).toBe('1');
    const orders = setup.otherLayers!.map(([, , order]) => order);
    expect(orders.length).toBeGreaterThan(1);
    // Each layer starts with the filament the one before ended on: no change between layers.
    let ending = 1; // the photo panel's face layer is white alone
    for (const order of orders) {
      expect(order[0]).toBe(ending);
      ending = order[order.length - 1]!;
    }
  });

  it('purges a customer’s colours by how they look, more from dark to light', () => {
    const { purge, filament } = panelPrintSetup(
      'FLAT',
      [
        ...reels('WHITE'),
        { role: 'GOLD', hex: '#ffd100', chosen: true },
        { role: 'BLACK', hex: '#12264f', chosen: true },
      ],
      'Panel',
    );
    const from = (a: number, b: number) =>
      purge!.find(([x, y]) => x === a && y === b)![2];
    expect(purge).toHaveLength(6);
    expect(from(3, 1)).toBeGreaterThan(from(2, 1));
    expect(from(3, 1)).toBeGreaterThan(from(1, 3));
    expect(filament?.nozzle_temperature).toEqual(['210', '210', '210']);
  });

  it('purges only between the panel’s own filaments, numbered as the project lists them', () => {
    const { purge } = panelPrintSetup(
      'FLAT',
      reels('WHITE', 'BLACK', 'GOLD'),
      'Panel',
    );
    expect(purge).toContainEqual([2, 1, 1000]);
    expect(purge!.every(([a, b]) => a <= 3 && b <= 3 && a !== b)).toBe(true);
    expect(
      panelPrintSetup('FLAT', reels('WHITE', 'BLACK'), 'Panel').process
        ?.layer_height,
    ).toBe('0.12');
  });
});
