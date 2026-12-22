import { describe, expect, it } from 'vitest';
import {
  cleanMap,
  decodeMap,
  DEFAULT_PANEL_SHAPE,
  ellipseInside,
  encodeMap,
  flatInlayLayers,
  flatLook,
  glowColour,
  type LayerMap,
  layerRules,
  LIGHT_PRINT,
  lightGrid,
  mapLook,
  mapMeasure,
  mapSwaps,
  mapVolumes,
  panelEstimate,
  pictureMap,
  printable,
  rimLayers,
} from './light.js';
import {
  absorptionOfColours,
  adviseFor,
  colourName,
  filamentAbsorption,
  inkRoles,
  looksSame,
  startingInks,
} from './light-colours.js';
import {
  flatCells,
  flatMeasure,
  flatRegions,
  flatVolumes,
  startingPlace,
} from './light-flat.js';
import {
  bodyMesh,
  columnsMesh,
  mapPrintParts,
  mapThickness,
  meshVolume,
  type PanelMesh,
  plateMesh,
} from './light-mesh.js';
import type { LogoShape } from './design.js';

const shape = DEFAULT_PANEL_SHAPE;
const grid = lightGrid(shape);

/** A picture as the panel's cells see it, from a colour function of (x, y) in 0–1. */
function picture(
  colour: (u: number, v: number) => [number, number, number],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(grid.cols * grid.rows * 4);
  for (let r = 0; r < grid.rows; r++)
    for (let c = 0; c < grid.cols; c++) {
      const [R, G, B] = colour(c / grid.cols, r / grid.rows);
      const i = (r * grid.cols + c) * 4;
      out[i] = R;
      out[i + 1] = G;
      out[i + 2] = B;
      out[i + 3] = 255;
    }
  return out;
}

/** Every edge used once each way: a closed surface with its triangles turned consistently. */
function closed(mesh: PanelMesh): boolean {
  const edges = new Map<string, number>();
  const ix = mesh.indices;
  for (let k = 0; k < ix.length; k += 3) {
    const t = [ix[k]!, ix[k + 1]!, ix[k + 2]!];
    for (let e = 0; e < 3; e++) {
      const key = `${t[e]}>${t[(e + 1) % 3]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  for (const [key, count] of edges) {
    if (count !== 1) return false;
    const [a, b] = key.split('>');
    if (edges.get(`${b}>${a}`) !== 1) return false;
  }
  return true;
}

describe('the panel and its light', () => {
  it('measures how far each point is inside an oval', () => {
    expect(ellipseInside(0, 0, 75, 100)).toBeCloseTo(75, 6);
    expect(ellipseInside(75, 0, 75, 100)).toBeCloseTo(0, 6);
    expect(ellipseInside(0, 110, 75, 100)).toBeCloseTo(-10, 6);
    // Against the distance to many points of the edge.
    for (const [x, y] of [
      [30, 40],
      [-60, 20],
      [10, -95],
      [80, 30],
    ] as const) {
      let best = Infinity;
      for (let i = 0; i < 20000; i++) {
        const t = (2 * Math.PI * i) / 20000;
        best = Math.min(
          best,
          Math.hypot(75 * Math.cos(t) - x, 100 * Math.sin(t) - y),
        );
      }
      const inside = (x / 75) ** 2 + (y / 100) ** 2 < 1;
      expect(ellipseInside(x, y, 75, 100)).toBeCloseTo(
        inside ? best : -best,
        2,
      );
    }
  });

  it('is cut in 0.4 mm cells, lit 1.5 on average and brighter near the rim', () => {
    expect([grid.cols, grid.rows]).toEqual([375, 500]);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < grid.light.length; i++)
      if (grid.inside[i]! >= shape.coverMm) {
        sum += grid.light[i]!;
        n++;
      }
    expect(sum / n).toBeCloseTo(1.5, 5);
    // Brightest about a third of the strip's distance inside it (where angle and distance
    // meet best), darkest in the middle.
    const centre = grid.light[250 * 375 + 187]!;
    let brightest = 0;
    let where = 0;
    for (let c = 0; c < 375; c++)
      if (
        grid.light[250 * 375 + c]! > brightest &&
        grid.inside[250 * 375 + c]! >= 0
      ) {
        brightest = grid.light[250 * 375 + c]!;
        where = grid.inside[250 * 375 + c]!;
      }
    expect(brightest).toBeGreaterThan(centre * 1.3);
    expect(where).toBeGreaterThan(shape.ledInsetMm);
    expect(where).toBeLessThan(35);
  });

  it('glows in the filaments\u2019 colours: white warm, gold amber, magenta pink, black dark', () => {
    const rgb = (hex: string) =>
      [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const [wr, wg, wb] = rgb(glowColour('WHITE', 1.04));
    expect(wr).toBe(255);
    expect(wr).toBeGreaterThan(wg!);
    expect(wg).toBeGreaterThan(wb!);
    const [gr, gg, gb] = rgb(glowColour('GOLD', 0.8));
    expect(gr).toBeGreaterThan(gg!);
    expect(gg).toBeGreaterThan(gb!);
    expect(gb).toBeLessThan(60);
    const [mr, mg] = rgb(glowColour('MAGENTA', 0.8));
    expect(mr).toBeGreaterThan(180);
    expect(mg).toBeLessThan(60);
    expect(Math.max(...rgb(glowColour('BLACK', 0.8)))).toBeLessThan(10);
  });
});

// Whole panels (~190,000 cells) and their solids: up to 3 s each here, longer on a CI runner.
describe('a picture made into a panel', { timeout: 20_000 }, () => {
  // Bright on the left, dark on the right, warm.
  const ramp = picture((u) => [255 * (1 - u), 200 * (1 - u), 150 * (1 - u)]);

  it('prints white only by thickness: thin where bright, within its limits, the ring the ring', () => {
    const map = pictureMap(ramp, shape, 'WHITE');
    const rules = layerRules('WHITE');
    const min = Math.ceil((rules.minMm - 0.2) / rules.layerMm - 1e-6);
    const max = Math.floor((rules.maxMm - 0.2) / rules.layerMm + 1e-6);
    let left = 0;
    let right = 0;
    for (let r = 200; r < 300; r++) {
      left += map.layers[r * 375 + 80]!;
      right += map.layers[r * 375 + 295]!;
    }
    expect(left).toBeLessThan(right);
    const ring = rimLayers(shape, rules.layerMm);
    // Every cell checked, the wrong ones gathered (one assertion: ~190,000 cells).
    const wrong: number[] = [];
    for (let i = 0; i < map.layers.length; i++) {
      const at = grid.inside[i]!;
      const v = map.layers[i]!;
      const fits =
        at < 0
          ? v === 0
          : at < shape.rimMm
            ? v === ring
            : v >= Math.min(min, ring) && v <= max;
      if (!fits || map.magenta[i] !== 0 || map.gold[i] !== 0) wrong.push(i);
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it('mixes neighbouring layers finely instead of banding', () => {
    const flat = picture(() => [128, 128, 128]);
    const map = pictureMap(flat, shape, 'WHITE');
    const seen = new Set<number>();
    for (let c = 150; c < 220; c++) seen.add(map.layers[250 * 375 + c]!);
    // An even grey between two layers: both layers appear, nothing far from them.
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThanOrEqual(3);
  });

  it('blends magenta and gold for red, none for grey', () => {
    const count = (map: LayerMap) => {
      let m = 0;
      let g = 0;
      for (let i = 0; i < map.layers.length; i++) {
        m += map.magenta[i]!;
        g += map.gold[i]!;
      }
      return { m, g };
    };
    const red = count(
      pictureMap(
        picture(() => [220, 30, 30]),
        shape,
        'BLENDED',
      ),
    );
    expect(red.m).toBeGreaterThan(10000);
    expect(red.g).toBeGreaterThan(10000);
    const grey = count(
      pictureMap(
        picture(() => [140, 140, 140]),
        shape,
        'BLENDED',
      ),
    );
    expect(grey.m + grey.g).toBe(0);
    const yellow = count(
      pictureMap(
        picture(() => [230, 200, 40]),
        shape,
        'BLENDED',
      ),
    );
    expect(yellow.g).toBeGreaterThan(yellow.m);
  });

  it('mixes the customer\u2019s own two colours: blue shows blue, orange orange, green both', () => {
    const mixed = { MAGENTA: '#1f6fd0', GOLD: '#ffd100' };
    const own = absorptionOfColours(mixed);
    const lit = (colour: [number, number, number]) => {
      const map = pictureMap(
        picture(() => colour),
        shape,
        'BLENDED',
        own,
        true,
      );
      const look = mapLook(map, shape, 'BLENDED', mixed, own);
      const i = (250 * 375 + 187) * 4;
      return { map, rgb: [...look.lit.slice(i, i + 3)] as number[] };
    };
    const blue = lit([40, 90, 210]);
    expect(blue.rgb[2]).toBeGreaterThan(blue.rgb[0]! + 60);
    const yellow = lit([240, 200, 30]);
    expect(yellow.rgb[0]).toBeGreaterThan(yellow.rgb[2]! * 3);
    const green = lit([40, 170, 60]);
    expect(green.rgb[1]).toBeGreaterThan(green.rgb[0]!);
    expect(green.rgb[1]).toBeGreaterThan(green.rgb[2]!);
    const at = 250 * 375 + 187;
    expect(green.map.magenta[at]! > 0 && green.map.gold[at]! > 0).toBe(true);
    // Grey stays grey, whatever the two are.
    const grey = lit([140, 140, 140]);
    expect(grey.map.magenta[at]! + grey.map.gold[at]!).toBe(0);
  });

  it('keeps colours out of the ring and the fade, and white thick enough behind them', () => {
    const map = pictureMap(
      picture(() => [220, 30, 30]),
      shape,
      'BLENDED',
    );
    const rules = layerRules('BLENDED');
    for (let i = 0; i < map.layers.length; i++) {
      if (grid.inside[i]! < shape.rimMm + LIGHT_PRINT.fadeMm) {
        expect(map.magenta[i]).toBe(0);
        expect(map.gold[i]).toBe(0);
      }
      if (map.magenta[i] || map.gold[i])
        expect(0.2 + map.layers[i]! * rules.layerMm).toBeGreaterThanOrEqual(
          rules.minMm - 1e-6,
        );
    }
  });

  it('round-trips as bytes and refuses anything else', () => {
    const map = pictureMap(ramp, shape, 'BLENDED', undefined, true);
    const back = decodeMap(encodeMap(map));
    expect(typeof back).toBe('object');
    const m = back as LayerMap;
    expect(m.cols).toBe(375);
    expect(Buffer.from(m.layers).equals(Buffer.from(map.layers))).toBe(true);
    expect(Buffer.from(m.gold).equals(Buffer.from(map.gold))).toBe(true);
    expect(decodeMap(new Uint8Array([1, 2, 3]))).toBeTypeOf('string');
    expect(decodeMap(encodeMap(map).slice(0, 100))).toBeTypeOf('string');
  });

  it('makes whatever a browser sends safe to print', () => {
    const map = pictureMap(ramp, shape, 'BLENDED', undefined, true);
    map.layers.fill(250);
    map.magenta.fill(15);
    const clean = cleanMap(map, shape, 'WHITE')!;
    const rules = layerRules('WHITE');
    const max = Math.floor((rules.maxMm - 0.2) / rules.layerMm + 1e-6);
    for (let i = 0; i < clean.layers.length; i++) {
      expect(clean.layers[i]).toBeLessThanOrEqual(max);
      expect(clean.magenta[i]).toBe(0);
      if (grid.inside[i]! < 0) expect(clean.layers[i]).toBe(0);
    }
    expect(cleanMap({ ...map, cols: 10 }, shape, 'WHITE')).toBeNull();
  });

  it('lowers what stands on ground too thin to print, keeps what stands on broad ground', () => {
    const n = grid.cols * grid.rows;
    const layers = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (grid.inside[i]! >= 0) layers[i] = 10;
    const at = (c: number, r: number) => r * grid.cols + c;
    // A one-cell ridge rising 10 layers: one layer above its ground at most.
    for (let r = 200; r < 260; r++) layers[at(100, r)] = 20;
    // A broad plateau with a 3 × 3 tower on it (1.2 mm across) and a one-cell spike.
    for (let r = 200; r < 230; r++)
      for (let c = 250; c < 280; c++) layers[at(c, r)] = 20;
    for (let r = 214; r < 217; r++)
      for (let c = 264; c < 267; c++) layers[at(c, r)] = 30;
    layers[at(255, 205)] = 30;
    const out = printable(layers, grid, shape);
    expect(out[at(100, 230)]).toBe(11);
    expect(out[at(265, 215)]).toBe(30);
    expect(out[at(255, 205)]).toBe(21);
    expect(out[at(260, 210)]).toBe(20);
  });

  it('makes closed solids whose volume is the panel\u2019s', () => {
    const map = pictureMap(
      picture((u, v) => [200 + 55 * u, 30 + 180 * v, 40]),
      shape,
      'BLENDED',
    );
    const body = bodyMesh(shape, mapThickness(map, 'BLENDED'));
    expect(closed(body)).toBe(true);
    const volumes = mapVolumes(map, 'BLENDED');
    const total =
      (volumes.WHITE ?? 0) + (volumes.MAGENTA ?? 0) + (volumes.GOLD ?? 0);
    expect(meshVolume(body)).toBeGreaterThan(0);
    expect(meshVolume(body) / total).toBeGreaterThan(0.97);
    expect(meshVolume(body) / total).toBeLessThan(1.03);
    const magenta = columnsMesh(shape, map.magenta, -0.52, 1, 0.08)!;
    expect(closed(magenta)).toBe(true);
    expect(meshVolume(magenta)).toBeCloseTo(volumes.MAGENTA ?? 0, 0);
    const parts = mapPrintParts(map, 'BLENDED', shape);
    expect(parts.map((p) => p.role)).toEqual(['WHITE', 'MAGENTA', 'GOLD']);
    // Face down: nothing below the bed, the face on it.
    let low = Infinity;
    for (let k = 2; k < parts[0]!.mesh.positions.length; k += 3)
      low = Math.min(low, parts[0]!.mesh.positions[k]!);
    expect(low).toBeCloseTo(0, 6);
    expect(closed(plateMesh(shape))).toBe(true);
  });

  it('looks lit as the light model says and white with the light off', () => {
    const map = pictureMap(ramp, shape, 'WHITE');
    const look = mapLook(map, shape, 'WHITE', { WHITE: '#f2f2ee' });
    expect(look.width).toBe(375);
    const i = (250 * 375 + 80) * 4;
    const j = (250 * 375 + 295) * 4;
    expect(look.lit[i]!).toBeGreaterThan(look.lit[j]!);
    expect(look.day[i]).toBe(look.day[j]);
  });
});

describe('a logo inlaid in flat colours', () => {
  const square: LogoShape = {
    outline: [
      {
        outer: [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
        ],
        holes: [],
      },
    ],
    inks: null,
  };
  const colours = {
    WHITE: '#f2f2ee',
    MAGENTA: '#ec008c',
    GOLD: '#d4a24c',
    BLACK: '#1c1c1c',
  };

  const inked = (...hexes: string[]): LogoShape => ({
    outline: square.outline,
    inks: hexes.map((hex) => ({ hex, regions: square.outline })),
  });

  it('starts in its own colours: white left out, near ones one, three at most', () => {
    expect(startingInks(square, '#1f5fbf')).toEqual(['#1f5fbf']);
    expect(startingInks(square, null)).toEqual(['#1c1c1c']);
    // White on white would show nothing.
    expect(startingInks(square, '#ffffff')).toEqual(['#1c1c1c']);
    expect(startingInks(inked('#1F5FBF', '#fdfdfd', '#20A040'), null)).toEqual([
      '#1f5fbf',
      null,
      '#20a040',
    ]);
    expect(
      startingInks(
        inked('#1f5fbf', '#d02020', '#20a040', '#2060c8', '#101010'),
        null,
      ),
    ).toHaveLength(5);
    const five = startingInks(
      inked('#1f5fbf', '#d02020', '#20a040', '#4080e0', '#101010'),
      null,
    );
    expect(new Set(five).size).toBe(3);
  });

  it('prints each colour in a place of its own, the darkest last, never more than three', () => {
    expect(inkRoles(['#101010'])).toEqual({
      roles: ['BLACK'],
      colours: { BLACK: '#101010' },
    });
    expect(inkRoles(['#1F5FBF', null, '#ffd100', '#1f5fbf'])).toEqual({
      roles: ['BLACK', 'WHITE', 'GOLD', 'BLACK'],
      colours: { GOLD: '#ffd100', BLACK: '#1f5fbf' },
    });
    expect(inkRoles(['#111111', '#222222', '#333333', '#444444'])).toBeNull();
  });

  it('glows in the colours chosen', () => {
    const blue = { BLACK: '#1f5fbf' };
    const regions = flatRegions(
      square,
      ['BLACK'],
      { x: 0, y: 0, size: 40 },
      shape,
    );
    const look = flatLook(
      flatCells(regions, shape),
      shape,
      { ...colours, ...blue },
      absorptionOfColours(blue),
    );
    const i = (250 * 375 + 187) * 4;
    for (const seen of [look.day, look.lit]) {
      expect(seen[i + 2]).toBeGreaterThan(seen[i]! + 60);
      expect(seen[i + 2]).toBeGreaterThan(seen[i + 1]! + 30);
    }
  });

  it('estimates how a filament glows from its look, as the lit tests of the studio\u2019s own', () => {
    // Magenta, gold and black as measured (ABSORPTION).
    const near = (hex: string, tested: number[], by: number) =>
      filamentAbsorption(hex).forEach((v, ch) =>
        expect(Math.abs(v - tested[ch]!)).toBeLessThan(by),
      );
    near('#ec008c', [1.6, 8, 3], 1);
    near('#d4a24c', [1.8, 3, 7], 1.5);
    near('#1c1c1c', [12, 12, 12], 1.5);
  });

  it('names colours in plain words and knows which look the same', () => {
    expect(
      ['#1c1c1c', '#f2f2ee', '#c9a227', '#1f5fbf', '#12264f', '#d02020'].map(
        colourName,
      ),
    ).toEqual(['Black', 'White', 'Gold', 'Blue', 'Dark blue', 'Red']);
    expect(looksSame('#000000', '#1c1c1c')).toBe(true);
    expect(looksSame('#1f5fbf', '#d02020')).toBe(false);
  });

  it('starts centred, as large as the panel allows', () => {
    const place = startingPlace(square, shape);
    expect(place.x).toBe(0);
    // A square inside the 150 × 200 oval less 7 mm (68 × 93): its corners on that edge.
    const side = 2 / Math.sqrt(1 / 68 ** 2 + 1 / 93 ** 2);
    expect(place.size).toBeGreaterThan(side - 2);
    expect(place.size).toBeLessThan(side + 1);
  });

  it('measures its inlays and shows them at the face', () => {
    const regions = flatRegions(
      square,
      ['BLACK'],
      { x: 0, y: 0, size: 40 },
      shape,
    );
    const v = flatVolumes(regions, shape);
    expect(v.BLACK).toBeCloseTo(40 * 40 * LIGHT_PRINT.inlayMm, 0);
    const plate = Math.PI * 75 * 100 * shape.thicknessMm;
    expect((v.WHITE ?? 0) + (v.BLACK ?? 0)).toBeCloseTo(plate, -1);
    const cells = flatCells(regions, shape);
    let black = 0;
    for (const r of cells.role) if (r === 4) black++;
    expect(black * 0.16).toBeCloseTo(1600, -2);
    const look = flatLook(cells, shape, colours);
    const centre = (250 * 375 + 187) * 4;
    // Black at the face, and dark when lit.
    expect(look.day[centre]).toBeLessThan(60);
    expect(look.lit[centre]).toBeLessThan(10);
    // A white logo colour leaves no inlay.
    expect(
      flatRegions(square, ['WHITE'], { x: 0, y: 0, size: 40 }, shape),
    ).toEqual({});
  });
});

describe('advice for a picture', () => {
  const sized = (
    w: number,
    h: number,
    colour: (u: number, v: number) => [number, number, number],
  ) => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [r, g, b] = colour(x / w, y / h);
        out.set([r, g, b, 255], (y * w + x) * 4);
      }
    return out;
  };
  it('suggests a flat logo for a few flat colours', () => {
    const logo = sized(60, 60, (u) =>
      u < 0.5 ? [255, 255, 255] : [20, 20, 20],
    );
    expect(adviseFor(logo, 60, 60).suggested).toBe('FLAT');
  });
  it('suggests blended for any photo in colour, mixed from its own colours, white only for grey', () => {
    const hueOf = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((k) =>
        parseInt(hex.slice(k, k + 2), 16),
      ) as [number, number, number];
      return r > b && r > g ? 'warm' : b > r ? 'cool' : 'green';
    };
    const warm = adviseFor(
      sized(80, 80, (u, v) => [120 + 120 * u, 60 + 100 * v, 30 + 40 * u * v]),
      80,
      80,
    );
    expect(warm).toMatchObject({ suggested: 'BLENDED', moreColours: false });
    expect(warm.mix.map(hueOf)).toEqual(['warm', 'warm']);
    const grey = adviseFor(
      sized(80, 80, (u, v) => [255 * u * v, 255 * u * v, 255 * u * v]),
      80,
      80,
    );
    expect(grey).toMatchObject({ suggested: 'WHITE', grey: true });
    const sea = adviseFor(
      sized(80, 80, (u, v) => [30 * u, 90 + 120 * v, 140 + 100 * u]),
      80,
      80,
    );
    expect(sea).toMatchObject({ suggested: 'BLENDED', moreColours: false });
    expect(sea.mix.map(hueOf)).toContain('cool');
    // A blue and orange logo with soft shading: mixed from its blue and its orange.
    const two = adviseFor(
      sized(80, 80, (u, v) =>
        u < 0.5
          ? [20 + 60 * v, 70 + 60 * v, 170 + 80 * v]
          : [200 + 50 * v, 100 + 40 * v, 20 + 30 * v],
      ),
      80,
      80,
    );
    expect(two.mix.map(hueOf).sort()).toEqual(['cool', 'warm']);
  });
});

describe('what a panel takes to print', () => {
  it('counts one colour change per colour layer, none in white', () => {
    const cells = grid.cols * grid.rows;
    const map: LayerMap = {
      cols: grid.cols,
      rows: grid.rows,
      layers: new Uint8Array(cells).fill(20),
      magenta: new Uint8Array(cells),
      gold: new Uint8Array(cells),
    };
    expect(mapSwaps(map, 'BLENDED')).toBe(0);
    map.magenta[100] = 3;
    map.gold[200] = 4;
    expect(mapSwaps(map, 'BLENDED')).toBe(3 + 4 + 1);
    expect(mapSwaps(map, 'WHITE')).toBe(0);
    expect(mapMeasure(map, 'BLENDED').swaps).toBe(8);
  });

  it('estimates the RFACIAL logo panel as the slicer did (40.8 g, 1 h 54)', () => {
    // 30.4 g of solid PLA in three colours and white, 21 changes (7 layers × 3 colours).
    const volume = (30.4 / LIGHT_PRINT.density) * 1000;
    const e = panelEstimate(
      {
        mode: 'FLAT',
        volumes: {
          WHITE: volume * 0.7,
          BLACK: volume * 0.1,
          GOLD: volume * 0.1,
          MAGENTA: volume * 0.1,
        },
        swaps: 21,
      },
      18.5,
    );
    expect(e.grams).toBeCloseTo(40.9, 1);
    expect(e.printHours).toBeGreaterThan(1.8);
    expect(e.printHours).toBeLessThan(2);
    // Purges: half to white, half to the colours.
    const white = e.filaments.find((f) => f.role === 'WHITE')!.grams;
    expect(white).toBeCloseTo(30.4 * 0.7 + 21 * 0.25, 0);
    expect(e.filaments.reduce((s, f) => s + f.grams, 0)).toBeCloseTo(
      e.grams,
      0,
    );
  });

  it('estimates a white photo panel at photo speed, with no changes', () => {
    const e = panelEstimate(
      { mode: 'WHITE', volumes: { WHITE: 45_000 }, swaps: 0 },
      6,
    );
    expect(e.grams).toBeCloseTo(55.8, 1);
    expect(e.printHours).toBeCloseTo(9.3, 1);
    expect(e.filaments).toEqual([{ role: 'WHITE', grams: 55.8 }]);
  });

  it('counts a flat logo\u2019s changes in its inlay layers', () => {
    expect(flatInlayLayers()).toBe(6);
    const logo: LogoShape = {
      outline: [
        {
          outer: [
            [-0.5, -0.5],
            [0.5, -0.5],
            [0.5, 0.5],
            [-0.5, 0.5],
          ],
          holes: [],
        },
      ],
      inks: null,
    };
    const regions = flatRegions(
      logo,
      ['BLACK'],
      startingPlace(logo, shape),
      shape,
    );
    expect(flatMeasure(regions, shape).swaps).toBe(6);
  });
});

describe('speed', () => {
  it('makes a whole panel in well under a second', () => {
    const photo = picture((u, v) => [200 * u + 30, 160 * v + 40, 90]);
    const t0 = performance.now();
    const map = pictureMap(photo, shape, 'BLENDED');
    mapLook(map, shape, 'BLENDED', {});
    bodyMesh(shape, mapThickness(map, 'BLENDED'));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(3000);
  });
});
