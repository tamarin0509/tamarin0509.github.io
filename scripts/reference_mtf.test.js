const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = vm.createContext({ document: { addEventListener() {} } });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'rsi_breakout.js'), 'utf8'), app);
const candles = Array.from({ length: 620 }, (_, i) => {
    const close = 100 + 8 * Math.sin(i / 27) + 3 * Math.cos(i / 3);
    return { time: new Date(Date.UTC(2022, 0, i + 1)).toISOString().slice(0, 10),
        open: close - 1, high: close + 2, low: close - 2, close };
});

for (const size of [20, 25, 30]) {
    test(`${size}日足: 完成前は無効、翌日から反映、末尾の追加で過去は不変`, () => {
        const mode = `${size}d`;
        const first = 15 * size;
        const ref = app.buildReferenceRsi(candles, mode, 14);
        assert.equal(ref.at(first - 1), null);
        const bars = Array.from({ length: 15 }, (_, k) => {
            const days = candles.slice(k * size, (k + 1) * size);
            return { close: days.at(-1).close, high: Math.max(...days.map(c => c.high)), low: Math.min(...days.map(c => c.low)) };
        });
        const expected = app.calculateRSI(bars, 14).at(-1);
        assert.ok(Number.isFinite(expected));
        for (let i = first; i < first + size; i++) {
            assert.equal(ref.at(i), expected);
            assert.equal(app.buildReferenceRsi(candles.slice(0, i + 1), mode, 14).at(i), expected);
        }
    });
}

for (const peakMethod of ['swing', 'kairi']) {
    test(`${peakMethod}: 基準足は日足ブレイクを方向で絞る`, () => {
        const params = { rsiPeriod: 3, maPeriod: 12, maMethod: 'EMA', minGap: 2, margin: 0.5, nLines: 8, swingPeriod: 3, peakMethod };
        const rsi = app.calculateRSI(candles, params.rsiPeriod);
        const ma = app.calculateMA(rsi, params.maPeriod, params.maMethod);
        const run = mtfFilter => app.calculateRsiBreakout(candles, rsi, ma, { ...params, mtfFilter }).signals;
        const raw = run('none');
        assert.ok(raw.length > 0);
        const ref = app.buildReferenceRsi(candles, '25d', params.rsiPeriod);
        const expected = raw.filter(s => ref.at(s.index) !== null && (s.type === 'BUY') === (ref.at(s.index) >= 50));
        assert.deepEqual(run('25d'), expected);
    });
}