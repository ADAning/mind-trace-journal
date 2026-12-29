import assert from "node:assert/strict";
import { createJiti } from "jiti";

const { drawMemoryLanterns, lanternSpots } = await createJiti(import.meta.url, { fsCache: false })
  .import("../src/landscape/lanterns.ts");

assert.equal(lanternSpots.length, 5);
const narrowWidth = 320;
const narrowHeight = narrowWidth * 660 / 1416;
for (const [i, { x, y }] of lanternSpots.entries()) {
  // Keep the hit targets separate even at 320 px, and clear of the lower edge.
  assert.ok(y > 80 && (100 - y) * narrowHeight / 100 >= 12);
  for (const other of lanternSpots.slice(0, i)) assert.ok(Math.abs(x - other.x) * narrowWidth / 100 >= 28);
}

function paint(count, dark, identities = undefined, width = 1416, height = 660) {
  const lamps = [];
  let depth = 0;
  const ctx = {
    save() { depth++; },
    restore() { depth--; },
    setTransform(sx, xy, yx, sy, x, y) {
      assert.equal(depth, 1);
      assert.ok(Math.abs(Math.abs(sx) - sy) < 1e-9);
      assert.equal(xy, 0);
      assert.equal(yx, 0);
      lamps.push({ x, y, paint: [] });
    },
    createRadialGradient(...geometry) {
      lamps.at(-1).paint.push(geometry);
      return { addColorStop(t, ink) { lamps.at(-1).paint.push([t, ink]); } };
    },
    beginPath() {}, moveTo() {}, lineTo() {}, ellipse() {}, fillRect() {},
    stroke() { lamps.at(-1).paint.push(this.strokeStyle); },
    fill() { if (typeof this.fillStyle === "string") lamps.at(-1).paint.push(this.fillStyle); }
  };
  drawMemoryLanterns({ width, height, getContext: () => ctx }, count, dark, identities);
  assert.equal(depth, 0);
  for (const [i, lamp] of lamps.entries()) {
    assert.equal(lamp.x, lanternSpots[i].x * width / 100);
    assert.equal(lamp.y, lanternSpots[i].y * height / 100);
    assert.ok(lamp.paint.length);
  }
  return lamps;
}

drawMemoryLanterns({ width: 1, height: 1, getContext: () => null }, 1, true);
for (const count of [0, -1, NaN, Infinity]) assert.deepEqual(paint(count, true), []);
const day = paint(5, false);
assert.equal(day.length, 5);
assert.notDeepEqual(paint(5, true), day);
assert.deepEqual(paint(5000, false), day);
assert.equal(paint(5, true, undefined, 708, 330).length, 5);
for (let count = 1; count <= 5; count++) {
  assert.deepEqual(paint(count, false), day.slice(0, count), "新增划线不挪动已绘的河灯");
}

const acrossDates = Array.from({ length: 10 }, (_, i) => ({ date: "2026-12-" + (29 - i), start: 0 }));
const onOneDay = acrossDates.map((_, i) => ({ date: "2026-12-29", start: i * 10 }));
for (const dark of [false, true]) {
  const legacy = paint(5, dark);
  assert.deepEqual(paint(5, dark, []), legacy);
  assert.deepEqual(paint(5, dark, acrossDates.slice(0, 1)).slice(1), legacy.slice(1));
  for (const identities of [acrossDates, onOneDay]) {
    const first = identities.slice(0, 5);
    const second = identities.slice(5);
    const before = paint(5, dark, first);
    const after = paint(5, dark, second);
    assert.notDeepEqual(before, after, "两组各五盏的河灯应有不同的灯纸或纹样");
    assert.deepEqual(paint(5, dark, first), before, "翻回上一组，灯色和花纹不变");
    assert.deepEqual(paint(5, dark, [...first, ...second]), before);
    const renamed = first.map(light => ({
      ...light,
      get text() { throw new Error("绘图不读取划线内容"); },
      get filePath() { throw new Error("绘图不读取文件路径"); },
    }));
    assert.deepEqual(paint(5, dark, renamed), before);
    assert.deepEqual(paint(5, dark, [...first].reverse()).map(d => d.paint), before.map(d => d.paint).reverse(),
      "每盏灯的纹样跟随划线，和水面位置无关");
  }
}
process.stdout.write("Memory lantern placement, legacy colours, highlight designs and page changes passed.\n");
