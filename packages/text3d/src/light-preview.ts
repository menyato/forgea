/**
 * A panel as the customer's browser shows it while they make it: its look with the light off
 * and on, a mesh to show it on the product (the relief behind it drawn coarser than it
 * prints), and what it takes to print (for the live price). The same functions the print and
 * the API use, so what is shown is what is made. No 3D library.
 */
import type { LogoShape } from './design.js';
import {
  type LayerMap,
  type LightPanelShape,
  type LightRole,
  mapLook,
  mapMeasure,
  type PanelLook,
  type PanelMeasure,
  pictureMap,
  type RoleColours,
  flatLook,
} from './light.js';
import { absorptionOfColours, type PanelColours } from './light-colours.js';
import {
  FLAT_TOO_SMALL,
  type FlatPlace,
  flatCells,
  flatMeasure,
  flatRegions,
  hasInlays,
} from './light-flat.js';
import {
  bodyMesh,
  mapThickness,
  type PanelMesh,
  plateMesh,
} from './light-mesh.js';

/** What the customer chose: their picture drawn on the panel's cells, or their logo placed. */
export type PanelMake =
  | {
      mode: 'WHITE' | 'BLENDED';
      /** The picture as it lies on the panel's cells (RGBA, one pixel a cell). */
      rgba: ArrayLike<number>;
      /** While it is being moved: no printability pass, a coarser relief, no map kept. */
      quick: boolean;
      /** The two colours it is mixed from (blended); without, the product's own. */
      colours?: PanelColours;
    }
  | {
      mode: 'FLAT';
      logo: LogoShape;
      roles: readonly LightRole[];
      /** The colour each role shows; without, the product's own. */
      colours?: PanelColours;
      place: FlatPlace;
    };

export interface PanelPreview {
  look: PanelLook;
  /** In the face's frame (see light-mesh.ts), the face's triangles first. */
  mesh: PanelMesh;
  measure: PanelMeasure;
  /** A picture panel's layer map (not while moving): what is sent with the order. */
  map: LayerMap | null;
  problem: string | null;
}

/** How coarse the preview's relief is: cells per block, moving and still. */
const PREVIEW_STEP = { quick: 4, still: 2 } as const;

export function panelPreview(
  make: PanelMake,
  shape: LightPanelShape,
  reels: RoleColours,
): PanelPreview {
  const colours = { ...reels, ...make.colours };
  const own = absorptionOfColours(make.colours);
  if (make.mode === 'FLAT') {
    const regions = flatRegions(make.logo, make.roles, make.place, shape);
    return {
      look: flatLook(flatCells(regions, shape), shape, colours, own),
      mesh: plateMesh(shape),
      measure: flatMeasure(regions, shape),
      map: null,
      problem: hasInlays(regions) ? null : FLAT_TOO_SMALL,
    };
  }
  const map = pictureMap(make.rgba, shape, make.mode, own, make.quick);
  return {
    look: mapLook(map, shape, make.mode, colours, own),
    mesh: bodyMesh(
      shape,
      mapThickness(map, make.mode),
      make.quick ? PREVIEW_STEP.quick : PREVIEW_STEP.still,
    ),
    measure: mapMeasure(map, make.mode),
    map: make.quick ? null : map,
    problem: null,
  };
}
