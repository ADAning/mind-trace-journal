import assert from "node:assert/strict";
import { createJiti } from "jiti";

const { clearLandscapeCache, landscapeDetail, landscapeSeason, landscapeStage, renderLandscape } =
  await createJiti(import.meta.url, { fsCache: false }).import("../src/landscape/index.ts");

const stages = [0, 1, 7, 30, 90, 180, 365];
const titles = ["空山初静", "一盏灯火", "小桥行人", "一叶归舟", "两岸人家", "远山有塔", "满江灯火"];
for (const [index, count] of stages.entries()) {
  const stage = landscapeStage(count);
  assert.equal(stage.title, titles[index]);
  assert.ok(stage.description);
  assert.equal(stage.days, count);
  assert.deepEqual(landscapeStage((stages[index + 1] ?? 10000) - 1), stage);
}
for (const days of [-1, NaN, Infinity]) assert.equal(landscapeStage(days).days, 0);
for (const [month, name] of Array.from("冬冬春春春夏夏夏秋秋秋冬").entries()) {
  assert.equal(landscapeSeason(new Date(2026, month, 1, 0, 1)), name);
  assert.equal(landscapeSeason(new Date(2026, month + 1, 0, 23, 59)), name);
}

// Canvas test double for crop, layer order, growth thresholds and cross-view caching.
const spring = new Date(2026, 2, 1);
const winter = new Date(2026, 11, 1);
class TestPath {
  constructor(data) {
    assert.doesNotMatch(data, /NaN|undefined|Infinity/);
    this.data = data;
  }
}

function paint(days, dark = false, date = spring, seed = undefined) {
  const marks = new Set();
  const details = [];
  const stack = [];
  const gradient = { addColorStop() {} };
  let print;
  const context = {
    globalAlpha: 1,
    save() { stack.push(this.globalAlpha); },
    restore() { assert.ok(stack.length); this.globalAlpha = stack.pop(); },
    setTransform(...values) { assert.deepEqual(values, [2, 0, 0, 2, -724, 0]); },
    translate(x, y) {
      if (print) details.push([x, y]);
      else marks.add(x + "," + y);
    },
    fill(path) {
      if (print) details.push([path.data, this.fillStyle]);
      if (this.globalAlpha && path?.data.startsWith("M468 252")) marks.add("bridge");
    },
    scale() {}, rotate() {}, ellipse() {}, beginPath() {}, closePath() {},
    stroke(path) { if (print) details.push([path.data, this.strokeStyle]); },
    fillRect() {}, moveTo() {}, lineTo() {}, clip() {}, bezierCurveTo() {},
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    getImageData(x, y, width, height) {
      assert.deepEqual([x, y, width, height], [0, 0, 1416, 660]);
      return { data: new Uint8ClampedArray(width * height * 4).fill(128) };
    },
    putImageData(pixels, x, y) { assert.deepEqual([x, y], [0, 0]); print = pixels; },
  };
  const canvas = { width: 0, height: 0, ownerDocument: { defaultView: { Path2D: TestPath } }, getContext: () => context };
  context.canvas = canvas;
  renderLandscape(canvas, days, dark, date, seed);
  assert.deepEqual([canvas.width, canvas.height], [1416, 660]);
  assert.ok(print);
  assert.equal(stack.length, 0);
  return { marks, print, details };
}

try {
  renderLandscape({ getContext: () => null }, 1, false);
  for (const days of stages) {
    const { marks } = paint(days);
    for (const [threshold, location] of [
      [1, "814,193"], [7, "bridge"], [30, "765,273"], [90, "539,190"],
      [180, "933,120"], [180, "610,287"], [365, "666,264"], [365, "420,118"],
    ]) {
      assert.equal(marks.has(location), days >= threshold, days + " 天时的画面元素 " + location);
    }
  }
  clearLandscapeCache();
  const day = paint(90).print;
  const night = paint(90, true).print;
  assert.notEqual(day, night);
  assert.equal(paint(179, false, new Date(2026, 4, 31)).print, day);
  assert.notEqual(paint(90, false, winter).print, day);
  assert.equal(paint(90).print, day, "最近复用的画卷仍在缓存中");
  assert.notEqual(paint(90, true).print, night, "淘汰最近最少使用的一幅");
  clearLandscapeCache();
  const redrawn = paint(90).print;
  assert.notEqual(redrawn, day);
  assert.deepEqual(redrawn.data, day.data, "重新绘制时纸纹位置保持不变");

  // Only dated paintings have an overlay. A zero seed is valid, and changing
  // the recording history must neither replace nor stain the shared base.
  for (const [days, seed] of [[0, 0], [90, undefined], [90, NaN], [-1, 0]]) {
    assert.equal(landscapeDetail(days, spring, seed), "");
    assert.deepEqual(paint(days, false, spring, seed).details, []);
  }
  for (const count of [1, 40, 365, 720]) {
    const first = paint(count, false, spring, 0);
    assert.ok(first.details.length);
    const next = paint(count + 1, false, spring, 0);
    assert.equal(first.print, next.print);
    assert.notDeepEqual(first.details, next.details, "每个记录日都有变化，包括满一年之后");
    assert.notDeepEqual(first.details, paint(count, false, spring, 1).details);
    assert.deepEqual(first.details, paint(count, false, new Date(2026, 4, 31), 0).details);
    assert.deepEqual(paint(count).details, [], "预览不带入日常细节");
  }
  const descriptions = new Set();
  for (const month of [2, 5, 8, 11]) {
    const date = new Date(2026, month, 1);
    for (const count of [30, 31, 33]) {
      descriptions.add(landscapeDetail(count, date, 0));
      assert.ok(paint(count, true, date, 0).details.length);
    }
  }
  assert.equal(descriptions.size, 6, "四季各有一景，另有白鹭和游鱼");
} finally {
  clearLandscapeCache();
}
process.stdout.write("Landscape stages, local seasons, daily details and bounded render cache passed.\n");
