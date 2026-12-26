import { describe, expect, it } from 'vitest';
import { zipTextFiles } from '../common/zip-writer.js';
import { makeVariants, threeMfInfo } from './model-processing.js';
import { glbJson } from './glb-check.js';
import { printReady } from './print-ready.js';
import { recoloured } from './recolour.js';
import { readThreeMf, threeMfEntries } from './three-mf.js';

/** A closed tetrahedron `size` mm big, as mesh object `id`. */
const mesh = (id: number, size: number) =>
  `<object id="${id}" type="model"><mesh><vertices>` +
  [
    [0, 0, 0],
    [size, 0, 0],
    [0, size, 0],
    [0, 0, size],
  ]
    .map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`)
    .join('') +
  '</vertices><triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/>' +
  '<triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/></triangles></mesh></object>';

/** A head (always there), two noses to choose from, and glasses that are off at first. */
const project = (pieces: object | null = PIECES) =>
  zipTextFiles([
    {
      name: '_rels/.rels',
      text: '<Relationships><Relationship Target="/3D/3dmodel.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    },
    {
      name: '3D/3dmodel.model',
      text:
        '<model unit="millimeter"><resources><object id="9" type="model"><components>' +
        [1, 2, 3, 4]
          .map(
            (id) =>
              `<component p:path="/3D/Objects/a.model" objectid="${id}"/>`,
          )
          .join('') +
        '</components></object></resources><build><item objectid="9"/></build></model>',
    },
    {
      name: '3D/Objects/a.model',
      text: `<model unit="millimeter"><resources>${mesh(1, 10)}${mesh(2, 4)}${mesh(3, 5)}${mesh(4, 30)}</resources><build/></model>`,
    },
    {
      name: 'Metadata/model_settings.config',
      text: `<config><object id="9">${[1, 2, 3, 4]
        .map(
          (id) =>
            `<part id="${id}" subtype="normal_part"><metadata key="extruder" value="${id === 4 ? 2 : 1}"/></part>`,
        )
        .join('')}</object></config>`,
    },
    {
      name: 'Metadata/project_settings.config',
      text: JSON.stringify({ filament_colour: ['#e8dbb7', '#1c1c1c'] }),
    },
    ...(pieces
      ? [
          {
            name: 'Metadata/forgea_pieces.json',
            text: JSON.stringify(pieces),
          },
        ]
      : []),
  ]);

const PIECES = {
  version: 1,
  start: { Nose: 'Button', Glasses: 'None' },
  choices: { Nose: ['Button', 'Wide'], Glasses: ['None', 'Round'] },
  pieces: {
    '2': { Nose: ['Button'] },
    '3': { Nose: ['Wide'] },
    '4': { Glasses: ['Round'] },
  },
};

/** The parts left in an order's file: in the slicer's settings, the object and the meshes. */
const partsIn = (bytes: Uint8Array | null) => {
  const files = threeMfEntries(bytes!);
  const ids = (name: string, find: RegExp) =>
    [...files.get(name)!.read().toString('utf8').matchAll(find)].map((m) =>
      Number(m[1]),
    );
  return {
    names: [...files.keys()],
    settings: ids('Metadata/model_settings.config', /<part id="(\d+)"/g),
    placed: ids('3D/3dmodel.model', /<component [^>]*objectid="(\d+)"/g),
    meshes: ids('3D/Objects/a.model', /<object id="(\d+)"/g),
  };
};

describe('a model in swappable pieces', () => {
  it('prints the pieces it starts with, or exactly the ones picked', () => {
    const start = partsIn(recoloured(project(), [], {}));
    expect(start.meshes).toEqual([1, 2]);
    expect(start.settings).toEqual([1, 2]);
    expect(start.placed).toEqual([1, 2]);
    expect(start.names).not.toContain('Metadata/forgea_pieces.json');

    const picked = partsIn(
      recoloured(project(), [], { Nose: 'Wide', Glasses: 'Round' }),
    );
    expect(picked.meshes).toEqual([1, 3, 4]);
    expect(picked.settings).toEqual([1, 3, 4]);
    expect(picked.placed).toEqual([1, 3, 4]);
  });

  it('never loses a piece to a value it does not know', () => {
    const out = partsIn(recoloured(project(), [], { Nose: 'Renamed' }));
    expect(out.meshes).toEqual([1, 2]);
  });

  it('opens again as a 3MF with one shape', () => {
    const again = readThreeMf(recoloured(project(), [], { Glasses: 'Round' })!);
    expect(again.pieces).toBeNull();
    expect(again.info.sizeMm).toEqual([30, 30, 30]);
  });

  it('says what the starting piece is, not all of them on top of each other', () => {
    const info = threeMfInfo(project());
    expect(info.sizeMm).toEqual([10, 10, 10]);
    expect(info.colours.find((c) => c.slot === 2)?.volumeMm3 ?? 0).toBe(0);
  });

  it('shows every piece in the view copy, and only the first ones in the small one', async () => {
    const { view, lite } = await makeVariants(project(), '3mf');
    type Gltf = {
      nodes: { extras?: { wear?: object } }[];
      scenes: { extras?: { pieces?: object } }[];
    };
    const big = glbJson(view) as unknown as Gltf;
    expect(big.nodes.map((n) => n.extras?.wear)).toEqual([
      undefined,
      { Nose: ['Button'] },
      { Nose: ['Wide'] },
      { Glasses: ['Round'] },
    ]);
    expect(big.scenes[0]!.extras!.pieces).toEqual({
      start: PIECES.start,
      choices: PIECES.choices,
    });
    const small = glbJson(lite) as unknown as Gltf;
    expect(small.nodes.map((n) => n.extras)).toEqual([undefined]);
    expect(lite.length).toBeLessThan(view.length);
    expect(small.scenes[0]!.extras).toBeUndefined();
  });

  it('is an ordinary file when its list does not read', () => {
    const odd = project({ version: 1, start: { Nose: 3 } });
    expect(readThreeMf(odd).pieces).toBeNull();
    expect(partsIn(recoloured(odd, [], { Nose: 'Wide' })).meshes).toEqual([
      1, 2, 3, 4,
    ]);
    expect(readThreeMf(project(null)).pieces).toBeNull();
  });
});

describe('a name on a model in swappable pieces', () => {
  /** One triangle standing on the head (binary STL). */
  const name = () => {
    const stl = Buffer.alloc(84 + 50);
    stl.writeUInt32LE(1, 80);
    [1, 1, 1, 3, 1, 1, 1, 1, 3].forEach((n, i) =>
      stl.writeFloatLE(n, 84 + 12 + i * 4),
    );
    return new Uint8Array(stl);
  };
  const file = zipTextFiles(
    [...threeMfEntries(project())].map(([path, entry]) => ({
      name: path,
      text: entry
        .read()
        .toString('utf8')
        .replace(
          '<model unit',
          '<model xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" unit',
        ),
    })),
  );

  it('prints from the filament its colour is on, with the parts of one colour joined', () => {
    const order = printReady(
      file,
      null,
      [{ label: 'Name: Sara', hex: '#1c1c1c', stl: name() }],
      [
        { from: '#e8dbb7', to: '#1c1c1c' },
        { from: '#1c1c1c', to: '#1c1c1c' },
      ],
      { Glasses: 'Round' },
    );
    const settings = threeMfEntries(order!)
      .get('Metadata/model_settings.config')!
      .read()
      .toString('utf8');
    expect(settings).toContain('Name: Sara');
    // The head, its first nose, the glasses and the name: all from one filament.
    expect(
      [...settings.matchAll(/key="extruder" value="(\d+)"/g)].map((m) => m[1]),
    ).toEqual(['1', '1', '1', '1']);
  });
});

describe('a head turned as picked', () => {
  const forms = {
    axis: [0, 0],
    pivot: 0,
    bend: [-2, -1],
    choices: { 'Head pose': { Straight: {}, Turned: { turn: 90 } } },
  };
  const posable = project({
    ...PIECES,
    start: { ...PIECES.start, 'Head pose': 'Straight' },
    choices: { ...PIECES.choices, 'Head pose': ['Straight', 'Turned'] },
    forms,
  });
  const corners = (bytes: Uint8Array | null) =>
    threeMfEntries(bytes!)
      .get('3D/Objects/a.model')!
      .read()
      .toString('utf8')
      .match(/<vertex [^>]*>/g)!;

  it('is turned in the order file, and only when picked', () => {
    expect(corners(recoloured(posable, [], {}))[1]).toBe(
      '<vertex x="10" y="0" z="0"/>',
    );
    expect(corners(recoloured(posable, [], { 'Head pose': 'Turned' }))[1]).toBe(
      '<vertex x="0.0000" y="10.0000" z="0.0000"/>',
    );
  });

  it('is told to the viewer; forms that do not read are left out', () => {
    expect(readThreeMf(posable).pieces?.forms).toEqual(forms);
    const odd = project({ ...PIECES, forms: { axis: 'x' } });
    expect(readThreeMf(odd).pieces).not.toHaveProperty('forms');
  });
});
