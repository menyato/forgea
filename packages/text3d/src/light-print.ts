import { partGeometry } from './geometry.js';
import type { LightPanelShape, LightRole } from './light.js';
import { LIGHT_PRINT, LIGHT_ROLES } from './light.js';
import { panelOutline } from './light-flat.js';
import { stlFromPositions } from './stl.js';
import type { Region } from './outline.js';

/**
 * A flat logo panel's print parts, face down (the print's frame), as STLs: the white panel,
 * then each inlay colour from the face to `LIGHT_PRINT.inlayMm` (later parts win where they
 * overlap the white, as the slicer lays them).
 */
export function flatPrintParts(
  regions: Partial<Record<LightRole, Region[]>>,
  shape: LightPanelShape,
): { role: LightRole; stl: Uint8Array }[] {
  const solid = (r: Region[], depth: number, name: string) => {
    const g = partGeometry({ regions: r, z0: -depth, z1: 0, colour: name });
    const p = g.getAttribute('position');
    const flat = new Float32Array(p.count * 3);
    // Face down: a half turn about y.
    for (let i = 0; i < p.count; i++) {
      flat[i * 3] = -p.getX(i);
      flat[i * 3 + 1] = p.getY(i);
      flat[i * 3 + 2] = -p.getZ(i);
    }
    g.dispose();
    return stlFromPositions(flat, name);
  };
  const parts: { role: LightRole; stl: Uint8Array }[] = [
    {
      role: 'WHITE',
      stl: solid(panelOutline(shape), shape.thicknessMm, 'panel'),
    },
  ];
  for (const role of LIGHT_ROLES) {
    const r = regions[role];
    if (role === 'WHITE' || !r?.length) continue;
    parts.push({
      role,
      stl: solid(r, LIGHT_PRINT.inlayMm, role.toLowerCase()),
    });
  }
  return parts;
}
