import { describe, expect, it } from 'vitest';
import { zipTextFiles } from '../common/zip-writer.js';
import { recoloured } from './recolour.js';
import { threeMfEntries } from './three-mf.js';

const part = (id: number, extruder: number) =>
  `<part id="${id}" subtype="normal_part"><metadata key="extruder" value="${extruder}"/></part>`;

const project = ({ paint = '', settings = {} } = {}) =>
  zipTextFiles([
    {
      name: '3D/3dmodel.model',
      text: `<model><triangle v1="0" v2="1" v3="2"${paint}/></model>`,
    },
    {
      name: 'Metadata/model_settings.config',
      text: `<config><object id="1"><metadata key="extruder" value="1"/>${part(1, 1)}${part(2, 2)}${part(3, 3)}${part(4, 4)}</object></config>`,
    },
    {
      name: 'Metadata/project_settings.config',
      text: JSON.stringify({
        filament_colour: ['#F5F5F5', '#C8A080', '#F5F5F4', '#111111'],
        filament_type: ['PLA', 'PLA', 'PLA', 'PLA'],
        layer_height: '0.12',
        flush_volumes_matrix: Array<string>(32).fill('200'),
        ...settings,
      }),
    },
    { name: 'Metadata/plate_1.gcode', text: 'G1' },
    { name: 'Metadata/slice_info.config', text: '<config/>' },
  ]);

const open = (bytes: Uint8Array | null) => {
  const files = threeMfEntries(bytes!);
  const read = (name: string) => files.get(name)!.read().toString('utf8');
  return {
    names: [...files.keys()],
    paint: /paint_color="(\w+)"/.exec(read('3D/3dmodel.model'))?.[1],
    extruders: [
      ...read('Metadata/model_settings.config').matchAll(
        /key="extruder" value="(\d)"/g,
      ),
    ].map((m) => Number(m[1])),
    settings: JSON.parse(read('Metadata/project_settings.config')) as {
      filament_colour: string[];
      layer_height: string;
      flush_volumes_matrix: string[];
    },
  };
};

const toWhite = [
  { from: '#f5f5f5', to: '#f2f2ee' },
  { from: '#f5f5f4', to: '#f2f2ee' },
];

describe('recoloured', () => {
  it('takes the chosen colours and prints alike parts from one filament', () => {
    const out = open(
      recoloured(project(), [...toWhite, { from: '#c8a080', to: '#1c1c1c' }]),
    );
    expect(out.settings.filament_colour).toEqual([
      '#F2F2EE',
      '#1C1C1C',
      '#F2F2EE',
      '#111111',
    ]);
    expect(out.settings.layer_height).toBe('0.12');
    // The object's own, then its four parts: the third now prints with the first.
    expect(out.extruders).toEqual([1, 1, 2, 1, 4]);
  });

  it('purges more from a new dark colour into a light one, and leaves the rest', () => {
    const { settings } = open(
      recoloured(project(), [{ from: '#c8a080', to: '#1c1c1c' }]),
    );
    const purge = (from: number, to: number, nozzle = 0) =>
      Number(settings.flush_volumes_matrix[nozzle * 16 + from * 4 + to]);
    expect(purge(1, 0)).toBeGreaterThan(550);
    expect(purge(1, 0, 1)).toBe(purge(1, 0));
    expect(purge(0, 1)).toBe(140);
    expect(purge(0, 3)).toBe(200);
  });

  it('leaves the old slicing out', () => {
    const { names } = open(recoloured(project(), toWhite));
    expect(names).not.toContain('Metadata/plate_1.gcode');
    expect(names).not.toContain('Metadata/slice_info.config');
  });

  it('prints alike parts on the second nozzle when one of them is there', () => {
    const settings = { filament_map: ['1', '1', '2', '1'] };
    expect(open(recoloured(project({ settings }), toWhite)).extruders).toEqual([
      3, 3, 2, 3, 4,
    ]);
  });

  it('keeps alike colours of different filaments apart', () => {
    const settings = { filament_type: ['PLA', 'PLA', 'PETG', 'PLA'] };
    expect(open(recoloured(project({ settings }), toWhite)).extruders).toEqual([
      1, 1, 2, 3, 4,
    ]);
  });

  it('prints a part turned into silk with the silk settings, and apart from plain gold', () => {
    const preset = 'Generic PLA @BBL X2D 0.4 nozzle';
    const settings = {
      filament_settings_id: Array<string>(4).fill(preset),
      nozzle_temperature: Array<string>(8).fill('210'),
      filament_max_volumetric_speed: Array<string>(24).fill('12'),
      different_settings_to_system: ['wall_loops', '', '', '', '', ''],
    };
    const gold = { to: '#d4a24c' };
    const out = open(
      recoloured(project({ settings }), [
        { from: '#f5f5f5', ...gold, reel: 'Gold' },
        { from: '#f5f5f4', ...gold, reel: 'Gold silk' },
      ]),
    );
    expect(out.settings).toMatchObject({
      filament_settings_id: [
        preset,
        preset,
        'Generic PLA Silk @BBL X2D 0.4 nozzle',
        preset,
      ],
      nozzle_temperature: [
        ...Array<string>(4).fill('210'),
        '225',
        '225',
        '210',
        '210',
      ],
      different_settings_to_system: [
        'wall_loops',
        '',
        '',
        'nozzle_temperature;nozzle_temperature_initial_layer',
        '',
        '',
      ],
    });
    expect(out.extruders).toEqual([1, 1, 2, 3, 4]);
  });

  it('moves painted triangles with their filament', () => {
    const third = project({ paint: ' paint_color="0C"' });
    expect(open(recoloured(third, toWhite)).paint).toBe('4');
    const fourth = project({ paint: ' paint_color="1C"' });
    expect(open(recoloured(fourth, toWhite)).paint).toBe('1C');
  });

  it('keeps the filaments apart where triangles are painted in pieces', () => {
    const out = open(
      recoloured(project({ paint: ' paint_color="0C8A3"' }), toWhite),
    );
    expect(out.paint).toBe('0C8A3');
    expect(out.extruders).toEqual([1, 1, 2, 3, 4]);
  });

  it('is null for a 3MF that is no slicer project', () => {
    expect(
      recoloured(
        zipTextFiles([{ name: '3D/3dmodel.model', text: '<model/>' }]),
        toWhite,
      ),
    ).toBeNull();
  });
});
