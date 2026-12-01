import { readFileSync } from 'node:fs';
import { Box3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildDesign,
  buildSlots,
  designProblem,
  editableSlots,
  faceAround,
  inFrontAround,
  KEYCHAIN_SHAPES,
  type DesignSlot,
  type SlotChoice,
  type SlotPlace,
  FontSet,
  logoFromSvg,
  logoRegionsFromSvg,
  slotsProblem,
  slotState,
} from './index.js';
import { layoutDesign } from './layout.js';
import { boundsOf } from './outline.js';
import { pathCommands } from './svg.js';

const font = (file: string) =>
  new Uint8Array(
    readFileSync(
      new URL(`../../../api/prisma/example-fonts/${file}`, import.meta.url),
    ),
  );

let fonts: FontSet;
beforeAll(async () => {
  fonts = await FontSet.load([{ id: 'cairo', bytes: font('Cairo.ttf') }]);
});

/** A name on the front of a box standing on the plate (front = facing -Y, as slicers show). */
const name: DesignSlot = {
  id: 'name',
  kind: 'TEXT',
  label: 'Name',
  editable: true,
  placement: { origin: [50, 0, 20], normal: [0, -1, 0], up: [0, 0, 1] },
  heightMm: 10,
  maxWidthMm: 60,
  depthMm: 1.2,
  colour: 'white',
  defaultText: 'Forgea',
  defaultFontId: 'cairo',
  maxChars: 12,
};

const SQUARE_WITH_HOLE =
  '<svg viewBox="0 0 100 100"><g transform="translate(10 10)"><path d="M0 0 H80 V80 H0 Z M20 20 v40 h40 v-40 z"/></g></svg>';

describe('logos from SVG', () => {
  it('reads paths, groups and their transforms, nested shapes as holes, scaled to 1', () => {
    const regions = logoRegionsFromSvg(SQUARE_WITH_HOLE);
    expect(regions).toHaveLength(1);
    expect(regions[0]!.holes).toHaveLength(1);
    const b = boundsOf(regions)!;
    expect(b.maxX - b.minX).toBeCloseTo(1, 5);
    expect((b.minX + b.maxX) / 2).toBeCloseTo(0, 5);
  });

  it('reads circles, rectangles and arcs, and refuses a file with nothing to draw', () => {
    const regions = logoRegionsFromSvg(
      '<svg><circle cx="50" cy="50" r="40"/><rect x="0" y="95" width="100" height="5"/><path d="M10 10 A 5 5 0 0 1 20 10 Z"/></svg>',
    );
    expect(regions.length).toBeGreaterThanOrEqual(2);
    expect(() => logoRegionsFromSvg('<svg><text>hi</text></svg>')).toThrow(
      /no shapes/,
    );
  });

  it('expands relative and shorthand path commands', () => {
    const cmds = pathCommands('m10 10 h10 v10 s5 5 10 0 t10 0 z');
    expect(cmds.map((c) => c.type).join('')).toBe('MLLCQZ');
    expect(cmds[1]!.values).toEqual([20, 10]);
  });
});

/** A box's triangles (x, y, z per corner): its six faces, two triangles each. */
function boxTriangles(min: number[], max: number[]): number[] {
  const [x0, y0, z0] = min as [number, number, number];
  const [x1, y1, z1] = max as [number, number, number];
  const q = (a: number[], b: number[], c: number[], d: number[]) => [
    ...a,
    ...b,
    ...c,
    ...a,
    ...c,
    ...d,
  ];
  return [
    ...q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]), // top, facing +Z
    ...q([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]), // bottom
    ...q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]), // front, -Y
    ...q([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]),
    ...q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]),
    ...q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]),
  ];
}

describe('a slot kept on its face', () => {
  // The top of a small bar, 16 x 6 mm (as a brake caliper's top): a long name must not hang off.
  const placement = {
    origin: [8, 3, 4] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
    up: [0, 1, 0] as [number, number, number],
  };
  const onTop: DesignSlot = { ...name, placement, heightMm: 4, maxWidthMm: 24 };

  it('records the flat area under the click, and only that face', () => {
    const face = faceAround(boxTriangles([0, 0, 0], [16, 6, 4]), placement)!;
    expect(face).toHaveLength(1);
    const zs = face[0]!.filter((_, i) => i % 3 === 2);
    expect(zs.every((z) => Math.abs(z - 4) < 1e-6)).toBe(true);
    const xs = face[0]!.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(0, 1);
    expect(Math.max(...xs)).toBeCloseTo(16, 1);
  });

  it('leaves out a lower face beside it (a disc next to its caliper)', () => {
    const disc = boxTriangles([-40, -40, 0], [0, 40, 2.5]);
    const face = faceAround(
      [...boxTriangles([0, 0, 0], [16, 6, 4]), ...disc],
      placement,
    )!;
    const xs = face.flatMap((k) => k.filter((_, i) => i % 3 === 0));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-0.01);
  });

  it('makes a long name smaller until it sits inside the face', () => {
    const face = faceAround(boxTriangles([0, 0, 0], [16, 6, 4]), placement)!;
    const slot = { ...onTop, placement: { ...placement, face } };
    const choice = { name: { text: 'Abdullah' } };
    const [loose] = buildSlots(fonts, [onTop], choice, new Map());
    const [kept] = buildSlots(fonts, [slot], choice, new Map());
    const wide = new Box3().setFromBufferAttribute(
      loose!.geometry.getAttribute('position') as never,
    );
    expect(wide.max.x - wide.min.x).toBeGreaterThan(16);
    const box = new Box3().setFromBufferAttribute(
      kept!.geometry.getAttribute('position') as never,
    );
    expect(box.min.x).toBeGreaterThanOrEqual(0.5);
    expect(box.max.x).toBeLessThanOrEqual(15.5);
    expect(box.min.y).toBeGreaterThanOrEqual(0.5);
    expect(box.max.y).toBeLessThanOrEqual(5.5);
  });

  it('keeps the owner’s distance from the edge (inside a border round the face)', () => {
    // A trophy's board, 60 x 40 mm, with a gold line 5 mm in: the name stays inside the line.
    const board = {
      origin: [30, 0, 30] as [number, number, number],
      normal: [0, -1, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
    };
    const face = faceAround(boxTriangles([0, 0, 0], [60, 4, 40]), board)!;
    const slot: DesignSlot = {
      ...name,
      placement: { ...board, face },
      heightMm: 14,
      maxWidthMm: 120,
      edgeMm: 6,
    };
    const choice = { name: { text: 'Alexandra Montgomery' } };
    const [kept] = buildSlots(fonts, [slot], choice, new Map());
    const box = new Box3().setFromBufferAttribute(
      kept!.geometry.getAttribute('position') as never,
    );
    expect(box.min.x).toBeGreaterThanOrEqual(5.8);
    expect(box.max.x).toBeLessThanOrEqual(54.2);
    expect(box.max.z).toBeLessThanOrEqual(34.2);
    // Not set: the usual hair inside the edge, so the same name is larger.
    const [plain] = buildSlots(
      fonts,
      [{ ...slot, edgeMm: undefined }],
      choice,
      new Map(),
    );
    const wide = new Box3().setFromBufferAttribute(
      plain!.geometry.getAttribute('position') as never,
    );
    expect(wide.max.x - wide.min.x).toBeGreaterThan(box.max.x - box.min.x + 5);
  });

  describe('centred, and a gap from other text and from what stands in front', () => {
    // A board 120 x 60 mm standing up, facing -Y (front at y = 0); a post 20 mm wide stands
    // 10 mm in front of it, from the bottom to z = 40, at x 50-70.
    const board = boxTriangles([0, 0, 0], [120, 6, 60]);
    const post = boxTriangles([50, -16, 0], [70, -10, 40]);
    const at = (x: number, z: number) => ({
      origin: [x, 0, z] as [number, number, number],
      normal: [0, -1, 0] as [number, number, number],
      up: [0, 0, 1] as [number, number, number],
    });
    const boxOf = (b: { geometry: { getAttribute: (n: string) => unknown } }) =>
      new Box3().setFromBufferAttribute(
        b.geometry.getAttribute('position') as never,
      );

    it('centres across the face wherever it was clicked along the row', () => {
      const place = at(95, 50);
      const face = faceAround(board, place)!;
      const slot: DesignSlot = {
        ...name,
        placement: { ...place, face },
        heightMm: 8,
        maxWidthMm: 200,
        centred: true,
      };
      const [b] = buildSlots(
        fonts,
        [slot],
        { name: { text: 'Sara' } },
        new Map(),
      );
      const box = boxOf(b!);
      expect((box.min.x + box.max.x) / 2).toBeCloseTo(60, 0);
      // Not centred: where it was clicked, as before.
      const [plain] = buildSlots(
        fonts,
        [{ ...slot, centred: undefined }],
        { name: { text: 'Sara' } },
        new Map(),
      );
      expect((boxOf(plain!).min.x + boxOf(plain!).max.x) / 2).toBeCloseTo(
        95,
        0,
      );
    });

    it('records what stands in front of the face, and keeps the gap from it', () => {
      const place = at(60, 36);
      const all = [...board, ...post];
      const face = faceAround(all, place)!;
      const blocked = inFrontAround(all, place, face)!;
      expect(blocked).toHaveLength(1);
      const slot: DesignSlot = {
        ...name,
        placement: { ...place, face, blocked },
        heightMm: 10,
        maxWidthMm: 200,
        centred: true,
        gapMm: 3,
      };
      const [b] = buildSlots(
        fonts,
        [slot],
        { name: { text: 'Alexandra' } },
        new Map(),
      );
      const box = boxOf(b!);
      // Above the post (z 40) by its gap, or beside it: never over it.
      const overPost =
        box.min.z < 43 - 0.2 && box.max.x > 47 + 0.2 && box.min.x < 73 - 0.2;
      expect(overPost).toBe(false);
    });

    it('a later slot keeps its gap from the one before it on the same face', () => {
      const face = faceAround(board, at(60, 30))!;
      const first: DesignSlot = {
        ...name,
        id: 'first',
        placement: { ...at(60, 34), face },
        heightMm: 12,
        maxWidthMm: 200,
        centred: true,
      };
      const second: DesignSlot = {
        ...name,
        id: 'second',
        placement: { ...at(60, 22), face },
        heightMm: 12,
        maxWidthMm: 200,
        centred: true,
        gapMm: 3,
      };
      const choices = {
        first: { text: 'BEST TEACHER' },
        second: { text: 'Jane Doe' },
      };
      const built = buildSlots(fonts, [first, second], choices, new Map());
      const a = boxOf(built.find((x) => x.slotId === 'first')!);
      const c = boxOf(built.find((x) => x.slotId === 'second')!);
      expect(c.max.z).toBeLessThanOrEqual(a.min.z - 2.8);
      // Without a gap set, they may touch as before.
      const loose = buildSlots(
        fonts,
        [first, { ...second, gapMm: undefined }],
        choices,
        new Map(),
      );
      expect(
        boxOf(loose.find((x) => x.slotId === 'second')!).max.z,
      ).toBeGreaterThan(c.max.z);
    });
  });

  it('a name clicked near the edge of a narrow face moves to where it fits largest', () => {
    // A long bar, 40 x 8 mm, clicked 1 mm from its end: centred there it would be a speck.
    const bar = boxTriangles([0, 0, 0], [40, 8, 4]);
    const nearEnd = {
      ...placement,
      origin: [1, 4, 4] as [number, number, number],
    };
    const face = faceAround(bar, nearEnd)!;
    const slot = {
      ...onTop,
      placement: { ...nearEnd, face },
      heightMm: 5,
      maxWidthMm: 40,
    };
    const [built] = buildSlots(
      fonts,
      [slot],
      { name: { text: 'Name' } },
      new Map(),
    );
    const box = new Box3().setFromBufferAttribute(
      built!.geometry.getAttribute('position') as never,
    );
    expect(box.min.x).toBeGreaterThanOrEqual(0.5);
    expect(box.max.x - box.min.x).toBeGreaterThan(10);
  });

  it('turning the text keeps the face', () => {
    const face = faceAround(boxTriangles([0, 0, 0], [16, 6, 4]), placement)!;
    const turned = {
      ...onTop,
      placement: {
        ...placement,
        up: [1, 0, 0] as [number, number, number],
        face,
      },
    };
    const [kept] = buildSlots(
      fonts,
      [turned],
      { name: { text: 'Abdullah' } },
      new Map(),
    );
    const box = new Box3().setFromBufferAttribute(
      kept!.geometry.getAttribute('position') as never,
    );
    expect(box.max.y - box.min.y).toBeLessThanOrEqual(5);
  });
});

describe('raised or flush', () => {
  it('raised stands out of the surface; flush goes into it, its top level with it', () => {
    const top = {
      ...name,
      placement: {
        origin: [0, 0, 5] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
        up: [0, 1, 0] as [number, number, number],
      },
    };
    const zOf = (slot: DesignSlot) => {
      const [b] = buildSlots(fonts, [slot], {}, new Map());
      return new Box3().setFromBufferAttribute(
        b!.geometry.getAttribute('position') as never,
      );
    };
    const raised = zOf({ ...top, depthMm: 1 });
    expect(raised.max.z).toBeCloseTo(6, 3);
    const flush = zOf({ ...top, depthMm: 1, relief: 'FLUSH' });
    expect(flush.min.z).toBeCloseTo(4, 3);
    expect(flush.max.z).toBeLessThan(5.05);
  });
});

describe('slots on a model', () => {
  it('raises the default text on the face it was placed on, sized to its height', () => {
    const [built] = buildSlots(fonts, [name], {}, new Map());
    expect(built).toBeDefined();
    const box = new Box3().setFromBufferAttribute(
      built!.geometry.getAttribute('position') as never,
    );
    // Facing -Y: it stands out of the face toward -Y, from just inside the surface.
    expect(box.min.y).toBeCloseTo(-1.2, 1);
    expect(box.max.y).toBeCloseTo(0.4, 1);
    // Upright: its height runs along Z, about the letters' height, centred on the origin.
    expect(box.max.z - box.min.z).toBeGreaterThan(9);
    expect(box.max.z - box.min.z).toBeLessThan(14);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(50, 0);
    expect(built!.volumeMm3).toBeGreaterThan(0);
  });

  it('takes the customer’s text only where the owner lets them, and fits it to the width', () => {
    const long = { name: { text: 'A very long name here' } };
    const [fitted] = buildSlots(fonts, [name], long, new Map());
    const box = new Box3().setFromBufferAttribute(
      fitted!.geometry.getAttribute('position') as never,
    );
    expect(box.max.x - box.min.x).toBeLessThanOrEqual(60.01);
    expect(slotState({ ...name, editable: false }, long.name).text).toBe(
      'Forgea',
    );
  });

  it('shows a logo until turned off, and says what is wrong with a text', () => {
    const logo: DesignSlot = {
      ...name,
      id: 'logo',
      kind: 'LOGO',
      label: 'Logo',
      logoId: 'square',
      defaultOn: true,
    };
    const logos = new Map([['square', logoFromSvg(SQUARE_WITH_HOLE)]]);
    expect(buildSlots(fonts, [logo], {}, logos)).toHaveLength(1);
    expect(
      buildSlots(fonts, [logo], { logo: { on: false } }, logos),
    ).toHaveLength(0);
    expect(
      slotsProblem(fonts, [name], { name: { text: 'x'.repeat(13) } }),
    ).toMatch(/Name: At most 12/);
    expect(slotsProblem(fonts, [name], { name: { fontId: 'nope' } })).toMatch(
      /fonts offered/,
    );
    expect(slotsProblem(fonts, [name], {})).toBeNull();
  });
});

describe('keychain shapes and logo', () => {
  const settings = {
    style: 'KEYCHAIN' as const,
    maxChars: 12,
    letterHeightMm: 10,
    letterDepthMm: 1.6,
    baseDepthMm: 2.4,
    maxWidthMm: 120,
  };
  const design = {
    text: 'Sara',
    fontId: 'cairo',
    textColour: 'white',
    baseColour: 'black',
  };

  it('makes each shape one plate that holds the letters, with its ring', () => {
    for (const shape of KEYCHAIN_SHAPES) {
      const built = buildDesign(fonts, { ...design, shape }, settings);
      const plate = built.parts.find((p) => p.colour === 'black')!;
      expect(plate.volumeMm3).toBeGreaterThan(0);
      expect(built.size.x).toBeGreaterThan(30);
    }
    const oval = buildDesign(fonts, { ...design, shape: 'OVAL' }, settings);
    const outline = buildDesign(fonts, design, settings);
    // The oval goes round the letters' box: taller than a plate that follows them.
    expect(oval.size.y).toBeGreaterThan(outline.size.y);
  });

  it('puts the logo after the name, in the letters’ colour', () => {
    const logos = new Map([['square', logoFromSvg(SQUARE_WITH_HOLE)]]);
    const plain = buildDesign(fonts, design, settings, logos);
    const withLogo = buildDesign(
      fonts,
      { ...design, logoId: 'square' },
      settings,
      logos,
    );
    expect(withLogo.size.x).toBeGreaterThan(plain.size.x + 8);
    const letters = (b: typeof plain) =>
      b.parts
        .filter((p) => p.colour === 'white')
        .reduce((n, p) => n + p.volumeMm3, 0);
    expect(letters(withLogo)).toBeGreaterThan(letters(plain));
  });

  it('a logo alone, no name: the logo raised on its plate, with the ring', () => {
    const logos = new Map([['square', logoFromSvg(SQUARE_WITH_HOLE)]]);
    const alone = { ...design, text: '', logoId: 'square' };
    expect(designProblem(fonts, alone, settings)).toBeNull();
    // Without a logo, a name is still needed.
    expect(designProblem(fonts, { ...design, text: '' }, settings)).toBe(
      'Type the text',
    );
    for (const shape of KEYCHAIN_SHAPES) {
      const built = buildDesign(fonts, { ...alone, shape }, settings, logos);
      expect(
        built.parts.find((p) => p.colour === 'white')!.volumeMm3,
      ).toBeGreaterThan(0);
      expect(
        built.parts.find((p) => p.colour === 'black')!.volumeMm3,
      ).toBeGreaterThan(0);
      // Twice the letters' height: a 20 mm logo.
      expect(built.size.y).toBeGreaterThan(20);
    }
  });
});

describe("a customer's own logo in a slot", () => {
  const place: DesignSlot = {
    id: 'logo',
    kind: 'LOGO',
    label: 'Your logo',
    editable: true,
    placement: { origin: [50, 0, 20], normal: [0, -1, 0], up: [0, 0, 1] },
    heightMm: 15,
    maxWidthMm: 40,
    depthMm: 1,
    colour: 'white',
    defaultOn: true,
  };
  const logos = new Map([['theirs', logoFromSvg(SQUARE_WITH_HOLE)]]);

  it('shows nothing until the customer adds theirs, then prints it', () => {
    expect(slotState(place, undefined).on).toBe(false);
    expect(buildSlots(fonts, [place], {}, logos)).toHaveLength(0);
    const built = buildSlots(
      fonts,
      [place],
      { logo: { logoId: 'theirs' } },
      logos,
    );
    expect(built).toHaveLength(1);
    expect(built[0]!.volumeMm3).toBeGreaterThan(0);
  });

  it('takes the place of the studio’s logo, and only where customers may change it', () => {
    const studio = { ...place, logoId: 'studio' };
    expect(slotState(studio, { logoId: 'theirs' }).logoId).toBe('theirs');
    expect(
      slotState({ ...studio, editable: false }, { logoId: 'theirs' }).logoId,
    ).toBe('studio');
  });
});

describe('a logo the customer moves and sizes', () => {
  // A 100 × 60 board facing the front (-Y), its recorded face and a name in its middle.
  const board = {
    origin: [50, 0, 30] as [number, number, number],
    normal: [0, -1, 0] as [number, number, number],
    up: [0, 0, 1] as [number, number, number],
    face: [[0, 0, 0, 100, 0, 0, 100, 0, 60, 0, 0, 60]],
  };
  const title: DesignSlot = {
    ...name,
    placement: board,
    heightMm: 8,
    gapMm: 2,
  };
  const logo: DesignSlot = {
    id: 'logo',
    kind: 'LOGO',
    label: 'Your logo',
    editable: true,
    placement: board,
    heightMm: 12,
    maxWidthMm: 30,
    depthMm: 1,
    colour: 'gold',
    logoId: 'square',
    edgeMm: 2,
    gapMm: 3,
    centred: true,
  };
  const logos = new Map([
    ['square', { outline: logoRegionsFromSvg(SQUARE_WITH_HOLE) }],
  ]);
  const boxOf = (
    place: { x: number; y: number; size: number } | undefined,
    slots = [title, logo],
  ) => {
    const built = buildSlots(
      fonts,
      slots,
      place ? { logo: { place } } : {},
      logos,
    ).find((b) => b.slotId === 'logo')!;
    return new Box3().setFromBufferAttribute(
      built.geometry.getAttribute('position') as never,
    );
  };

  it('goes where it is put, at the size asked', () => {
    const b = boxOf({ x: 30, y: 15, size: 10 });
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(80, 1);
    expect((b.min.z + b.max.z) / 2).toBeCloseTo(45, 1);
    expect(b.max.z - b.min.z).toBeCloseTo(10, 1);
  });

  it('never leaves its place, however far it is dragged or big it is made', () => {
    for (const place of [
      { x: 900, y: 900, size: 12 },
      { x: -900, y: 3, size: 20 },
      { x: 10, y: -900, size: 15 },
      { x: 0, y: 0, size: 200 },
    ]) {
      const b = boxOf(place);
      expect(b.min.x).toBeGreaterThanOrEqual(2 - 0.06);
      expect(b.max.x).toBeLessThanOrEqual(98 + 0.06);
      expect(b.min.z).toBeGreaterThanOrEqual(2 - 0.06);
      expect(b.max.z).toBeLessThanOrEqual(58 + 0.06);
      expect(b.max.z - b.min.z).toBeGreaterThan(8);
    }
  });

  it('goes into a spot where only a smaller one fits, made smaller there; what stands in front is kept clear', () => {
    // A tall part stands before the middle of the board: 15 mm are free on its left.
    const blocked = [[18, -5, 0, 90, -5, 0, 90, -5, 60, 18, -5, 60]];
    const wall = { ...logo, placement: { ...board, blocked }, gapMm: 1 };
    const spot = boxOf({ x: -41.5, y: 0, size: 20 }, [wall]);
    expect(spot.min.x).toBeGreaterThanOrEqual(2 - 0.06);
    expect(spot.max.x).toBeLessThanOrEqual(17.1);
    expect((spot.min.x + spot.max.x) / 2).toBeCloseTo(8.5, 0);
    expect(spot.max.z - spot.min.z).toBeGreaterThan(10);
    const { movable } = editableSlots(fonts, [wall], {}, logos);
    expect(movable[0]!.blocked).toHaveLength(1);
    expect(movable[0]!.reach.length).toBeGreaterThan(0);
  });

  it('keeps its gap from the name, which stays where the owner put it', () => {
    const still = buildSlots(fonts, [logo, title], {}, logos).find(
      (b) => b.slotId === 'name',
    )!;
    // Listed before the name: it is still the logo that makes way.
    const built = buildSlots(
      fonts,
      [logo, title],
      { logo: { place: { x: 0, y: 0, size: 12 } } },
      logos,
    );
    const boxes = built.map((b) =>
      new Box3().setFromBufferAttribute(
        b.geometry.getAttribute('position') as never,
      ),
    );
    const nameBox = boxes[built.findIndex((b) => b.slotId === 'name')]!;
    const logoBox = boxes[built.findIndex((b) => b.slotId === 'logo')]!;
    expect(nameBox.min.x).toBeCloseTo(
      new Box3().setFromBufferAttribute(
        still.geometry.getAttribute('position') as never,
      ).min.x,
      3,
    );
    expect(logoBox.intersectsBox(nameBox)).toBe(false);
  });

  it('gives the editor where it is, where it may go and what is around it', () => {
    const { movable, built } = editableSlots(fonts, [title, logo], {}, logos);
    expect(built.map((b) => b.slotId)).toEqual(['name', 'logo']);
    expect(movable.map((m) => m.slotId)).toEqual(['name', 'logo']);
    const m = movable[1]!;
    expect(m.others).toHaveLength(1);
    expect(m.room.length).toBeGreaterThan(0);
    // Anywhere in its room is where it then prints.
    const corner = m.room[0]!.outer[0]!;
    const b = boxOf({ x: corner[0], y: corner[1], size: m.at.size });
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(50 + corner[0], 1);
    expect((b.min.z + b.max.z) / 2).toBeCloseTo(30 + corner[1], 1);
  });

  it('moves and sizes a name the same way; the logo beside it stays where it was', () => {
    const boxes = (choices: Record<string, SlotChoice>) =>
      new Map(
        buildSlots(fonts, [title, logo], choices, logos).map((b) => [
          b.slotId,
          new Box3().setFromBufferAttribute(
            b.geometry.getAttribute('position') as never,
          ),
        ]),
      );
    const usual = boxes({});
    const { movable } = editableSlots(fonts, [title, logo], {}, logos);
    const size = movable[0]!.at.size * 0.6;
    const moved = boxes({ name: { place: { x: 500, y: 500, size } } });
    const [was, is] = [usual.get('name')!, moved.get('name')!];
    expect(is.max.z).toBeGreaterThan(was.max.z);
    expect(is.max.z - is.min.z).toBeLessThan(was.max.z - was.min.z);
    // Never off the board, never over the logo, which hasn't moved.
    expect(is.max.x).toBeLessThanOrEqual(99.5);
    expect(is.max.z).toBeLessThanOrEqual(59.5);
    expect(is.intersectsBox(moved.get('logo')!)).toBe(false);
    expect(moved.get('logo')!.min.x).toBeCloseTo(usual.get('logo')!.min.x, 3);
  });

  it('is stretched wider or narrower, its height kept, and still inside its face', () => {
    const size = (place: SlotPlace) => {
      const b = boxOf(place, [logo]);
      return { w: b.max.x - b.min.x, h: b.max.z - b.min.z, b };
    };
    const plain = size({ x: 0, y: 0, size: 10 });
    const wide = size({ x: 0, y: 0, size: 10, stretch: 2 });
    expect(wide.h).toBeCloseTo(plain.h, 1);
    expect(wide.w).toBeCloseTo(plain.w * 2, 1);
    const far = size({ x: 500, y: 0, size: 40, stretch: 2.5 });
    expect(far.b.max.x).toBeLessThanOrEqual(98 + 0.06);
    expect(far.b.min.x).toBeGreaterThanOrEqual(2 - 0.06);
  });

  it('a place left above the plate settles on the face another one is on, and moves there', () => {
    const { face: _face, ...bare } = board;
    void _face;
    const origin = [...bare.origin] as [number, number, number];
    const n = bare.normal;
    const above = {
      ...logo,
      placement: {
        ...bare,
        origin: origin.map((v, i) => v + n[i]! * 0.8) as [
          number,
          number,
          number,
        ],
      },
    };
    const { movable, built } = editableSlots(fonts, [title, above], {}, logos);
    expect(movable.map((m) => m.slotId)).toContain('logo');
    const onFace = boxOf({ x: 0, y: 0, size: 12 }, [logo]);
    const settledBox = new Box3().setFromBufferAttribute(
      built
        .find((b) => b.slotId === 'logo')!
        .geometry.getAttribute('position') as never,
    );
    expect(settledBox.max.y).toBeCloseTo(onFace.max.y, 2);
    expect(settledBox.min.y).toBeCloseTo(onFace.min.y, 2);
  });

  it('moves to the face another place is on, clear of what is there, and back', () => {
    // A second board, on the back of the box, with its own title.
    const origin = [...board.origin] as [number, number, number];
    const back: DesignSlot = {
      ...title,
      id: 'back',
      label: 'Back',
      placement: {
        ...board,
        origin: [origin[0], 40 - origin[1], origin[2]],
        normal: [-board.normal[0], -board.normal[1], board.normal[2]],
        face: board.face!.map((k) =>
          [...k].map((n, i) => (i % 3 === 1 ? 40 - n : n)),
        ),
      },
    };
    const all = [title, logo, back];
    const at = (choices: Record<string, SlotChoice>) =>
      editableSlots(fonts, all, choices, logos);
    const usual = at({});
    const m = usual.movable.find((x) => x.slotId === 'logo')!;
    expect(m.faces.map((f) => f.id)).toEqual(['logo', 'back']);
    expect(m.onFace).toBe('logo');
    const moved = at({ logo: { face: 'back' } });
    const there = moved.movable.find((x) => x.slotId === 'logo')!;
    expect(there.onFace).toBe('back');
    const boxIn = (r: typeof moved, id: string) =>
      new Box3().setFromBufferAttribute(
        r.built
          .find((b) => b.slotId === id)!
          .geometry.getAttribute('position') as never,
      );
    // On the back's surface, not over its title, which stays where it was.
    expect(boxIn(moved, 'logo').min.y).toBeGreaterThan(30);
    expect(boxIn(moved, 'logo').intersectsBox(boxIn(moved, 'back'))).toBe(
      false,
    );
    expect(boxIn(moved, 'back')).toEqual(boxIn(usual, 'back'));
    expect(boxIn(moved, 'name')).toEqual(boxIn(usual, 'name'));
    // Printed from where it was made, as an order keeps it: the same solid.
    const b = moved.built.find((x) => x.slotId === 'logo')!;
    const kept = buildSlots(
      fonts,
      [title, { ...logo, placement: b.placement }, back],
      { logo: { place: b.place! } },
      logos,
    ).find((x) => x.slotId === 'logo')!;
    expect(kept.volumeMm3).toBeCloseTo(b.volumeMm3, 1);
    // A face that isn't offered changes nothing.
    expect(boxIn(at({ logo: { face: 'nope' } }), 'logo')).toEqual(
      boxIn(usual, 'logo'),
    );
  });

  it('a place with no recorded face only takes a smaller size', () => {
    const { face: _face, ...bare } = board;
    void _face;
    const b = boxOf({ x: 40, y: 0, size: 6 }, [{ ...logo, placement: bare }]);
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(50, 1);
    expect(b.max.z - b.min.z).toBeCloseTo(6, 1);
    const big = boxOf({ x: 0, y: 0, size: 60 }, [{ ...logo, placement: bare }]);
    expect(big.max.z - big.min.z).toBeCloseTo(12, 1);
  });

  it("is ignored on a place that isn't the customer's to change", () => {
    const fixed = boxOf({ x: 30, y: 15, size: 6 }, [
      { ...logo, editable: false },
    ]);
    expect(fixed.max.z - fixed.min.z).toBeCloseTo(12, 1);
  });
});

describe("a big initial's name the customer moves and sizes", () => {
  const settings = {
    style: 'INITIAL_NAME' as const,
    maxChars: 12,
    letterHeightMm: 60,
    letterDepthMm: 2,
    baseDepthMm: 3,
    maxWidthMm: 200,
  };
  const design = {
    text: 'Sara',
    fontId: 'cairo',
    textColour: 'white',
    baseColour: 'black',
  };
  it('is where it always was when nobody moves it, and stays over its initial', () => {
    const { logo } = buildDesign(fonts, design, settings);
    expect(logo!.at).toEqual(logo!.usual);
    const plates = (logoPlace: { x: number; y: number; scale: number }) => {
      const built = buildDesign(fonts, { ...design, logoPlace }, settings);
      return { at: built.logo!.at, plate: built.logo!.plate };
    };
    const far = plates({ x: 30, y: -30, scale: 1.5 });
    const room = boundsOf(logo!.room)!;
    expect(far.at.x - far.at.y).not.toBeCloseTo(logo!.at.x - logo!.at.y, 1);
    expect(room.maxX - room.minX).toBeGreaterThan(5);
    // One piece wherever it goes.
    for (const p of [
      { x: 30, y: -30, scale: 1.5 },
      { x: -30, y: 30, scale: 0.5 },
    ])
      expect(plates(p).plate).toHaveLength(1);
  });
});

describe("a couple's names and heart the customer moves and sizes", () => {
  const settings = {
    style: 'COUPLE' as const,
    maxChars: 12,
    letterHeightMm: 30,
    letterDepthMm: 1.5,
    baseDepthMm: 3,
    maxWidthMm: 400,
  };
  const design = {
    text: 'Sara & Ali',
    fontId: 'cairo',
    textColour: 'white',
    baseColour: 'black',
    accentColour: 'red',
    subtitle: '1-5-2026',
  };
  it('are where they always were when nobody moves them', () => {
    const { couple } = layoutDesign(fonts, design, settings);
    expect(Object.keys(couple!)).toEqual(['first', 'second', 'heart', 'line']);
    for (const p of Object.values(couple!)) expect(p.at).toEqual(p.usual);
    expect(couple!.first!.at.x).toBeLessThan(couple!.second!.at.x);
    // Arabic: the first name is the one on the right.
    const ar = layoutDesign(
      fonts,
      { ...design, text: 'سارة & علي', fontId: 'cairo', subtitle: '' },
      settings,
    ).couple!;
    expect(ar.first!.at.x).toBeGreaterThan(ar.second!.at.x);
    expect(ar.line).toBeUndefined();
  });
  it('each moves and grows alone, and the piece stays one', () => {
    const usual = layoutDesign(fonts, design, settings).couple!;
    const apart = (c: typeof usual) => [
      c.second!.at.x - c.first!.at.x,
      c.second!.at.y - c.first!.at.y,
    ];
    for (const couplePlaces of [
      { heart: { x: 0, y: 1.2, scale: 2 } },
      { first: { x: -0.5, y: 1, scale: 1 } },
      { second: { x: 40, y: -40, scale: 0.5, stretch: 2 } },
      {
        first: { x: 0, y: 1.2, scale: 1.2 },
        second: { x: -2, y: -0.8, scale: 1 },
        heart: { x: 0, y: -1, scale: 1 },
        line: { x: 1, y: 2.4, scale: 1.5 },
      },
    ]) {
      const layout = layoutDesign(fonts, { ...design, couplePlaces }, settings);
      const plate = layout.parts.find(
        (p) => p.colour === 'black' && p.z0 === 0,
      )!;
      expect(plate.regions).toHaveLength(1);
      if ('heart' in couplePlaces && !('first' in couplePlaces))
        expect(apart(layout.couple!)[0]).toBeCloseTo(apart(usual)[0]!, 3);
      for (const k of Object.keys(couplePlaces) as (keyof typeof usual)[]) {
        const { at, usual: was } = layout.couple![k]!;
        expect(Math.hypot(at.x - was.x, at.y - was.y)).toBeGreaterThan(5);
      }
    }
  });
});

describe("a keychain's logo the customer moves and sizes", () => {
  const settings = {
    style: 'KEYCHAIN' as const,
    maxChars: 12,
    letterHeightMm: 12,
    letterDepthMm: 1.2,
    baseDepthMm: 2.4,
    maxWidthMm: 120,
  };
  const design = {
    text: 'Sara K',
    fontId: 'cairo',
    textColour: 'black',
    baseColour: 'white',
    logoId: 'square',
  };
  const logos = new Map([
    ['square', { outline: logoRegionsFromSvg(SQUARE_WITH_HOLE) }],
  ]);
  it('is where it always was when nobody moves it', () => {
    const { logo } = buildDesign(fonts, design, settings, logos);
    expect(logo!.at).toEqual(logo!.usual);
  });
  it('moves and grows, and the plate stays one piece wherever it goes', () => {
    for (const logoPlace of [
      { x: -2, y: 1.5, scale: 1 },
      { x: -40, y: 40, scale: 0.5 },
      { x: 40, y: -40, scale: 2 },
      { x: 0, y: 0, scale: 3 },
      { x: -2, y: -40, scale: 1 },
    ])
      for (const shape of [undefined, ...KEYCHAIN_SHAPES]) {
        const d = { ...design, logoPlace, ...(shape ? { shape } : {}) };
        const layout = layoutDesign(fonts, d, settings, logos);
        const plate = layout.parts.find((p) => p.colour === 'white')!;
        expect(plate.regions).toHaveLength(1);
        expect(layout.size.x).toBeLessThanOrEqual(settings.maxWidthMm * 1.01);
      }
  });
  it('takes its size alone when there is no name', () => {
    const at = (scale: number) =>
      buildDesign(
        fonts,
        { ...design, text: '', logoPlace: { x: 3, y: 3, scale } },
        settings,
        logos,
      ).size.y;
    expect(at(2)).toBeGreaterThan(at(1) * 1.6);
  });
});
