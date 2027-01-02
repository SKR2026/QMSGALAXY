'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const server = require(path.join(__dirname, '../functions/src/services/queries'));
const web = () => import(path.join(__dirname, '../js/analytics.js'));

const row = (o) => ({ plantId: 'P1', plantName: 'One', kpiId: 'K', kpiCode: 'K', category: 'E', periodEnd: '2026-08', status: 'APPROVED', value: 10, target: 10, inputs: {}, aggregation: 'sum', valueType: 'number', direction: 'higher', ...o });

test('dashboard tabs consolidate exactly like the server', async () => {
  const { consolidate, achievement } = await web();
  const cases = [['sum', 'number'], ['average', 'percent'], ['formula', 'percent'], ['last', 'number'], ['last', 'boolean'], ['last', 'percent'], ['none', 'number']];
  for (const [aggregation, valueType] of cases) {
    const extra = { aggregation, valueType, formula: aggregation === 'formula' ? '(r + 1) / g * 100' : '' };
    const v = (n) => (valueType === 'boolean' ? (n > 8 ? 'Yes' : 'No') : n);
    const list = [row({ ...extra, value: v(7), inputs: { r: 3, g: 9 } }), row({ ...extra, plantId: 'P2', value: v(12), inputs: { r: 5, g: 7 } }),
      row({ ...extra, periodEnd: '2026-09', value: v(9), inputs: { r: 2, g: 3 } }), row({ ...extra, periodEnd: '2026-09', plantId: 'P2', status: 'SUBMITTED' })];
    const x = consolidate([...list]);
    assert.deepEqual(x, server.consolidate([...list]), `${aggregation}/${valueType}`);
    for (const direction of ['higher', 'lower']) assert.equal(achievement({ ...extra, direction }, x.actual, x.target), server.achievement({ ...extra, direction }, x.actual, x.target));
  }
});

test('a plant awaiting approval is not reported as a worsening trend', async () => {
  const { kpiSeries } = await web();
  const rows = [row({}), row({ plantId: 'P2' }), row({ periodEnd: '2026-09' }), row({ periodEnd: '2026-09', plantId: 'P2', status: 'SUBMITTED' })];
  assert.equal(kpiSeries(rows, 'E')[0].trend, 'stable');
  rows[2].value = 5;
  assert.equal(kpiSeries(rows, 'E')[0].trend, 'worse');
  rows.forEach((r) => { r.direction = 'lower'; });
  assert.equal(kpiSeries(rows, 'E')[0].trend, 'better');
});
