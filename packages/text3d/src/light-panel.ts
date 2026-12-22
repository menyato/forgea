// `@forgea/text3d/light`: light panels (pictures and logos made into a lit piece's panel), the
// light model, flat logos and the panel's meshes. No 3D library: the shop's pages import it.
// What the apps use, by name (the modules' other exports are their own and their tests').
export {
  cleanMap,
  decodeMap,
  DEFAULT_PANEL_SHAPE,
  encodeMap,
  flatInlayLayers,
  glowColour,
  hexOfLinear,
  LED_TINT,
  LIGHT_MODE_LABELS,
  LIGHT_MODES,
  LIGHT_PRINT,
  LIGHT_ROLE_LABELS,
  LIGHT_ROLES,
  lightGrid,
  mapMeasure,
  PANEL_SHAPE_LIMITS,
  panelEstimate,
  pictureMap,
  ROLE_HEX,
  type LayerMap,
  type LightMode,
  type LightPanelShape,
  type LightRole,
  type PanelMeasure,
  type RoleColours,
} from './light.js';
export {
  adviseFor,
  COLOUR_ROLES,
  colourDistance,
  colourName,
  type ColourRole,
  inkRoles,
  looksSame,
  type PanelColours,
  type PictureAdvice,
  startingInks,
} from './light-colours.js';
export {
  FLAT_PLACE_LIMITS,
  FLAT_TOO_SMALL,
  flatMeasure,
  flatRegions,
  hasInlays,
  logoArea,
  logoAt,
  panelOutline,
  startingPlace,
  type FlatPlace,
} from './light-flat.js';
export {
  mapPrintParts,
  meshStl,
  placedMesh,
  plateMesh,
  type PanelMesh,
  type PanelPlacement,
} from './light-mesh.js';
export {
  panelPreview,
  type PanelMake,
  type PanelPreview,
} from './light-preview.js';
