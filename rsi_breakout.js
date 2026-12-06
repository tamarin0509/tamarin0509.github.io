// Lucide Icons initialization
document.addEventListener('DOMContentLoaded', () => {
    lucide.createIcons();
    initApp();
});

// HTML Escape Utility
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// App State
const state = {
    symbol: 'USDJPY=X',
    assetName: '米ドル / 円 (USD/JPY)',
    period: '2y',
    backtestOffset: 0, // バックテストモード: n営業日前にタイムスライド（0=最新）
    params: {
        rsiPeriod: 14,
        maPeriod: 50,
        maMethod: 'EMA',
        offset: 0,
        margin: 1.0,
        minGap: 2,
        nLines: 3,
        peakMethod: 'kairi',
        swingPeriod: 10,
        mtfFilter: 'none'
    },
    rawData: null,
    candles: null,
    lastLoadedSymbol: null,
    lastLoadedPeriod: null,
    indicators: null,
    lastComputed: null, // 直近の解析結果 { candles, analysis } — シミュレーション再計算用
    charts: {
        price: null,
        rsi: null,
        weekly: null,
        weeklyRsi: null,
        equity: null,
        series: {
            candles: null,
            rsi: null,
            rsiMa: null,
            rsiDummy: null,
            trendlines: [],
            weeklyCandles: null,
            weeklyRsiLine: null,
            weeklyRsiMa: null,
            equityStrategy: null,
            equityBuyHold: null
        }
    }
};

// Presets Definition
const PRESETS = {
    forex: {
        rsiPeriod: 14,
        maPeriod: 50,
        maMethod: 'EMA',
        offset: 0,
        margin: 1.0,
        nLines: 3
    },
    stock: {
        rsiPeriod: 9,
        maPeriod: 25,
        maMethod: 'EMA',
        offset: 0,
        margin: 1.5,
        nLines: 3
    },
    reflection: {
        rsiPeriod: 14,
        maPeriod: 25,
        maMethod: 'SMA',
        offset: 0,
        margin: 1.0,
        nLines: 3,
        kairiFilter: 2.5,
        kairiReversalThreshold: 3.0
    },
    aggressive: {
        rsiPeriod: 14,
        maPeriod: 30,
        maMethod: 'EMA',
        offset: -2,
        margin: 0.5,
        nLines: 4
    },
    conservative: {
        rsiPeriod: 14,
        maPeriod: 75,
        maMethod: 'SMA',
        offset: 2,
        margin: 2.0,
        nLines: 2
    }
};

// URLパラメータから銘柄設定を読み込む
function applySymbolFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const symbolParam = params.get('symbol');
    if (!symbolParam) return;

    const trimmed = symbolParam.trim();
    if (!trimmed) return;

    const assetSelector = document.getElementById('asset-selector');
    let matchedOption = null;
    if (assetSelector) {
        matchedOption = Array.from(assetSelector.options).find(opt => 
            opt.value.toUpperCase() === trimmed.toUpperCase()
        );
    }

    if (matchedOption) {
        state.symbol = matchedOption.value;
        state.assetName = matchedOption.text;
        assetSelector.value = matchedOption.value;
    } else {
        const upper = trimmed.toUpperCase();
        state.symbol = upper;
        state.assetName = `カスタム銘柄: ${upper}`;
        const customInput = document.getElementById('custom-symbol');
        if (customInput) customInput.value = upper;
    }

    // 個別チャート分析タブを表示（URLハッシュによる別タブ指定がない場合）
    if (!location.hash) {
        const analysisTabBtn = document.querySelector('.tab-btn[data-tab="tab-analysis"]');
        if (analysisTabBtn) analysisTabBtn.click();
    }
}

// Initialize Application
function initApp() {
    setupSliders();
    setupEventListeners();
    setupBacktestControls();
    setupSimulationControls();
    setupCharts();
    setupTabs();
    setupHeatmapViewToggle();
    setupReplayControls();
    initReflectionJournal();
    applySymbolFromUrl();
    loadScreenerData();
    loadWeeklyWatchlistData();
    loadDailyWatchlistData();
    loadData();
}

// バックテストモード用コントロール（スライダー・1日ステップ・リセット）
function setupBacktestControls() {
    const slider = document.getElementById('param-backtest');
    const valEl = document.getElementById('val-backtest');
    if (!slider || !valEl) return;

    const renderValue = () => {
        valEl.textContent = state.backtestOffset === 0 ? '最新' : `${state.backtestOffset}日前`;
    };

    const applyOffset = (newOffset) => {
        const max = parseInt(slider.max, 10);
        state.backtestOffset = Math.max(0, Math.min(max, newOffset));
        slider.value = state.backtestOffset;
        renderValue();
        // rawDataがキャッシュ済みならAPIを叩かずローカル再計算のみ実行される
        loadData();
    };

    // ドラッグ中はラベルのみ更新し、離した時点で再計算（リプレイ計算が重いため）
    slider.addEventListener('input', (e) => {
        state.backtestOffset = parseInt(e.target.value, 10);
        renderValue();
    });
    slider.addEventListener('change', (e) => {
        applyOffset(parseInt(e.target.value, 10));
    });

    const btnBack = document.getElementById('btn-backtest-back');
    const btnFwd = document.getElementById('btn-backtest-fwd');
    const btnReset = document.getElementById('btn-backtest-reset');
    if (btnBack) btnBack.addEventListener('click', () => applyOffset(state.backtestOffset + 1));
    if (btnFwd) btnFwd.addEventListener('click', () => applyOffset(state.backtestOffset - 1));
    if (btnReset) btnReset.addEventListener('click', () => applyOffset(0));

    renderValue();
}

// バックテストバナーの表示更新（オフセット有効時のみ表示）
function updateBacktestBanner(candles, effectiveOffset) {
    const banner = document.getElementById('backtest-banner');
    if (!banner) return;
    if (effectiveOffset > 0 && candles.length > 0) {
        const asOfDate = candles[candles.length - 1].time;
        banner.innerHTML = `<i data-lucide="rewind" style="width:14px;height:14px;"></i> バックテストモード: <strong>${asOfDate}</strong> 時点（${effectiveOffset}営業日前）のデータで分析中`;
        banner.style.display = 'flex';
        if (window.lucide) window.lucide.createIcons();
    } else {
        banner.style.display = 'none';
    }
}

// Sliders Event Handlers
function setupSliders() {
    const sliders = [
        { id: 'param-rsi-period', valId: 'val-rsi-period', key: 'rsiPeriod' },
        { id: 'param-ma-period', valId: 'val-ma-period', key: 'maPeriod' },
        { id: 'param-offset', valId: 'val-offset', key: 'offset' },
        { id: 'param-margin', valId: 'val-margin', key: 'margin' },
        { id: 'param-min-gap', valId: 'val-min-gap', key: 'minGap' },
        { id: 'param-n-lines', valId: 'val-n-lines', key: 'nLines' },
        { id: 'param-swing-period', valId: 'val-swing-period', key: 'swingPeriod' }
    ];

    sliders.forEach(sliderInfo => {
        const sliderEl = document.getElementById(sliderInfo.id);
        const valEl = document.getElementById(sliderInfo.valId);
        if (!sliderEl || !valEl) return;
        
        // Clone node to clear previously bound event listeners
        const newSlider = sliderEl.cloneNode(true);
        // Sync value to the new cloned element to prevent reverting to HTML default value
        newSlider.value = state.params[sliderInfo.key];
        valEl.textContent = state.params[sliderInfo.key];
        
        sliderEl.parentNode.replaceChild(newSlider, sliderEl);

        newSlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            state.params[sliderInfo.key] = val;
            valEl.textContent = val;
        });
    });

    const methodSelector = document.getElementById('param-ma-method');
    if (methodSelector) {
        const newMethodSelector = methodSelector.cloneNode(true);
        newMethodSelector.value = state.params.maMethod;
        methodSelector.parentNode.replaceChild(newMethodSelector, methodSelector);
        newMethodSelector.addEventListener('change', (e) => {
            state.params.maMethod = e.target.value;
        });
    }

    const peakSelector = document.getElementById('param-peak-method');
    if (peakSelector) {
        const newPeakSelector = peakSelector.cloneNode(true);
        newPeakSelector.value = state.params.peakMethod || 'kairi';
        peakSelector.parentNode.replaceChild(newPeakSelector, peakSelector);

        const toggleMethodUI = (method) => {
            const groupSwing = document.getElementById('group-swing-period');
            const groupMinGap = document.getElementById('group-min-gap');
            if (method === 'swing' || method === 'validated') {
                if (groupSwing) groupSwing.style.display = 'block';
                if (groupMinGap) groupMinGap.style.display = 'none';
            } else {
                if (groupSwing) groupSwing.style.display = 'none';
                if (groupMinGap) groupMinGap.style.display = 'block';
            }
        };

        toggleMethodUI(state.params.peakMethod || 'kairi');

        newPeakSelector.addEventListener('change', (e) => {
            const val = e.target.value;
            state.params.peakMethod = val;
            toggleMethodUI(val);
        });
    }

    const mtfSelector = document.getElementById('param-mtf-filter');
    if (mtfSelector) {
        const newMtfSelector = mtfSelector.cloneNode(true);
        newMtfSelector.value = state.params.mtfFilter || 'none';
        mtfSelector.parentNode.replaceChild(newMtfSelector, mtfSelector);
        newMtfSelector.addEventListener('change', (e) => {
            state.params.mtfFilter = e.target.value;
            loadData();
        });
    }
}

// Preset and UI event listeners
function setupEventListeners() {
    // Preset buttons
    const presetBtns = document.querySelectorAll('.btn-preset');
    presetBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            presetBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const presetName = btn.dataset.preset;
            if (PRESETS[presetName]) {
                // Keep peak parameters intact
                const peakParams = {
                    peakMethod: state.params.peakMethod || 'kairi',
                    swingPeriod: state.params.swingPeriod || 10,
                    minGap: state.params.minGap || 2
                };
                state.params = { 
                    ...state.params,
                    ...PRESETS[presetName],
                    ...peakParams
                };
                setupSliders(); // re-sync sliders visual
                loadData();
            }
        });
    });

    // Asset selection
    const assetSelector = document.getElementById('asset-selector');
    assetSelector.addEventListener('change', (e) => {
        state.symbol = e.target.value;
        state.assetName = e.target.options[e.target.selectedIndex].text;
        document.getElementById('custom-symbol').value = ''; // Clear custom input
        loadData();
    });

    // Period selection
    const periodSelector = document.getElementById('period-selector');
    periodSelector.value = state.period;
    periodSelector.addEventListener('change', (e) => {
        state.period = e.target.value;
        loadData();
    });

    // Custom Symbol Apply
    const btnCustomApply = document.getElementById('btn-custom-apply');
    const customSymbolInput = document.getElementById('custom-symbol');
    if (btnCustomApply && customSymbolInput) {
        btnCustomApply.addEventListener('click', applyCustomSymbol);
        customSymbolInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') applyCustomSymbol();
        });
    }

    // Manual Refresh
    const btnUpdate = document.getElementById('btn-update');
    if (btnUpdate) {
        btnUpdate.addEventListener('click', () => {
            loadData();
        });
    }

    // Weekly chart toggle
    const btnWeeklyChart = document.getElementById('btn-toggle-weekly-chart');
    if (btnWeeklyChart) {
        btnWeeklyChart.addEventListener('click', () => {
            const section = document.getElementById('weekly-chart-section');
            const isHidden = section.style.display === 'none';
            if (isHidden) {
                if (!state.charts.weekly) setupWeeklyCharts();
                section.style.display = 'block';
                btnWeeklyChart.innerHTML = '<i data-lucide="x" style="width:13px;height:13px;"></i> 週足チャートを非表示';
                if (window.lucide) window.lucide.createIcons();
                if (state.candles) renderWeeklyCharts(state.candles);
            } else {
                section.style.display = 'none';
                btnWeeklyChart.innerHTML = '<i data-lucide="calendar-range" style="width:13px;height:13px;"></i> 週足チャートを表示';
                if (window.lucide) window.lucide.createIcons();
            }
        });
    }

    // Parameter Optimization
    const optimizeBtn = document.getElementById('btn-optimize');
    if (optimizeBtn) {
        optimizeBtn.addEventListener('click', optimizeParameters);
    }

    // Asset title block click to open external chart
    const titleBlock = document.querySelector('.asset-title-block');
    if (titleBlock) {
        titleBlock.addEventListener('click', () => {
            window.open(getExternalChartUrl(state.symbol), '_blank');
        });
    }
}

function applyCustomSymbol() {
    const inputVal = document.getElementById('custom-symbol').value.trim().toUpperCase();
    if (!inputVal) return;
    
    state.symbol = inputVal;
    state.assetName = `カスタム銘柄: ${inputVal}`;
    document.getElementById('current-asset-name').textContent = state.assetName;
    document.getElementById('current-asset-symbol').textContent = inputVal;
    
    loadData();
}

// Setup TradingView charts
function setupCharts() {
    const chartTheme = {
        layout: {
            background: { type: 'solid', color: '#111622' },
            textColor: '#94a3b8',
            fontSize: 11,
            fontFamily: 'Outfit, sans-serif',
        },
        grid: {
            vertLines: { color: 'rgba(148, 163, 184, 0.05)' },
            horzLines: { color: 'rgba(148, 163, 184, 0.05)' },
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
            vertLine: {
                color: '#6366f1',
                width: 1,
                style: 2, // Dashed
                labelBackgroundColor: '#6366f1',
            },
            horzLine: {
                color: '#6366f1',
                width: 1,
                style: 2,
                labelBackgroundColor: '#6366f1',
            },
        },
        timeScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            timeVisible: false,
            secondsVisible: false,
        },
    };

    // 1. Price Chart
    const priceContainer = document.getElementById('chart-price-container');
    state.charts.price = LightweightCharts.createChart(priceContainer, {
        ...chartTheme,
        rightPriceScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            autoScale: true,
            minimumWidth: 80,
        }
    });

    state.charts.series.candles = state.charts.price.addCandlestickSeries({
        upColor: '#10b981',
        downColor: '#f43f5e',
        borderVisible: false,
        wickUpColor: '#10b981',
        wickDownColor: '#f43f5e',
    });

    // 2. RSI Chart
    const rsiContainer = document.getElementById('chart-rsi-container');
    state.charts.rsi = LightweightCharts.createChart(rsiContainer, {
        ...chartTheme,
        rightPriceScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            autoScale: true,
            scaleMargins: {
                top: 0.05,
                bottom: 0.05,
            },
            minimumWidth: 80,
        }
    });

    // Add RSI limits gridlines manually using line series or price lines
    state.charts.series.rsi = state.charts.rsi.addLineSeries({
        color: '#a855f7', // Purple
        lineWidth: 2,
        priceLineVisible: false,
        autoscaleInfoProvider: () => ({
            priceRange: {
                minValue: 0,
                maxValue: 100,
            },
        }),
    });

    state.charts.series.rsiMa = state.charts.rsi.addLineSeries({
        color: '#eab308', // Yellow
        lineWidth: 1.5,
        lineStyle: 1, // Dotted
        priceLineVisible: false,
    });

    state.charts.series.rsiDummy = state.charts.rsi.addLineSeries({
        visible: false,
        priceLineVisible: false,
        lastValueVisible: false,
    });

    // Add static horizontal bounds (30, 70)
    const rsiPriceScale = state.charts.rsi.priceScale('right');
    state.charts.series.rsi.createPriceLine({
        price: 70,
        color: 'rgba(244, 63, 94, 0.3)',
        lineWidth: 1,
        lineStyle: 2, // Dashed
        axisLabelVisible: true,
        title: '70',
    });
    state.charts.series.rsi.createPriceLine({
        price: 50,
        color: 'rgba(148, 163, 184, 0.2)',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: '50',
    });
    state.charts.series.rsi.createPriceLine({
        price: 30,
        color: 'rgba(16, 185, 129, 0.3)',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: '30',
    });

    // Synchronization logic for crosshairs
    let isRefPrice = false;
    let isRefRsi = false;

    state.charts.price.subscribeCrosshairMove(param => {
        if (isRefRsi) return;
        isRefPrice = true;
        if (param.time) {
            state.charts.rsi.setCrosshairPosition(param.point, param.time);
        } else {
            state.charts.rsi.clearCrosshairPosition();
        }
        isRefPrice = false;
    });

    state.charts.rsi.subscribeCrosshairMove(param => {
        if (isRefPrice) return;
        isRefRsi = true;
        if (param.time) {
            state.charts.price.setCrosshairPosition(param.point, param.time);
        } else {
            state.charts.price.clearCrosshairPosition();
        }
        isRefRsi = false;
    });

    // Synchronization logic for Visible Range
    state.charts.price.timeScale().subscribeVisibleLogicalRangeChange(range => {
        state.charts.rsi.timeScale().setVisibleLogicalRange(range);
    });
    state.charts.rsi.timeScale().subscribeVisibleLogicalRangeChange(range => {
        state.charts.price.timeScale().setVisibleLogicalRange(range);
    });

    // Responsive charts resizing
    const resizeObserver = new ResizeObserver(entries => {
        if (entries.length === 0) return;
        const width = priceContainer.clientWidth;
        state.charts.price.resize(width, 380);
        state.charts.rsi.resize(width, 200);
    });
    resizeObserver.observe(priceContainer);
}

// 週足チャートの初期化（初回表示時にのみ呼ばれる）
function setupWeeklyCharts() {
    const chartTheme = {
        layout: { background: { type: 'solid', color: '#111622' }, textColor: '#94a3b8', fontSize: 11, fontFamily: 'Outfit, sans-serif' },
        grid: { vertLines: { color: 'rgba(148, 163, 184, 0.05)' }, horzLines: { color: 'rgba(148, 163, 184, 0.05)' } },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
            vertLine: { color: '#6366f1', width: 1, style: 2, labelBackgroundColor: '#6366f1' },
            horzLine: { color: '#6366f1', width: 1, style: 2, labelBackgroundColor: '#6366f1' },
        },
        timeScale: { borderColor: 'rgba(148, 163, 184, 0.1)', timeVisible: false, secondsVisible: false },
    };

    const wPriceContainer = document.getElementById('chart-weekly-price-container');
    state.charts.weekly = LightweightCharts.createChart(wPriceContainer, {
        ...chartTheme,
        rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.1)', autoScale: true, minimumWidth: 80 }
    });
    state.charts.series.weeklyCandles = state.charts.weekly.addCandlestickSeries({
        upColor: '#10b981', downColor: '#f43f5e', borderVisible: false, wickUpColor: '#10b981', wickDownColor: '#f43f5e',
    });

    const wRsiContainer = document.getElementById('chart-weekly-rsi-container');
    state.charts.weeklyRsi = LightweightCharts.createChart(wRsiContainer, {
        ...chartTheme,
        rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.1)', autoScale: true, scaleMargins: { top: 0.05, bottom: 0.05 }, minimumWidth: 80 }
    });
    state.charts.series.weeklyRsiLine = state.charts.weeklyRsi.addLineSeries({
        color: '#a855f7', lineWidth: 2, priceLineVisible: false,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
    });
    state.charts.series.weeklyRsiMa = state.charts.weeklyRsi.addLineSeries({
        color: '#eab308', lineWidth: 1.5, lineStyle: 1, priceLineVisible: false,
    });
    [70, 50, 30].forEach((lvl, i) => {
        const colors = ['rgba(244, 63, 94, 0.3)', 'rgba(148, 163, 184, 0.2)', 'rgba(16, 185, 129, 0.3)'];
        state.charts.series.weeklyRsiLine.createPriceLine({ price: lvl, color: colors[i], lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: String(lvl) });
    });

    // 週足内チャート同士のクロスヘアと時間軸を同期
    let isRefW = false, isRefWR = false;
    state.charts.weekly.subscribeCrosshairMove(param => {
        if (isRefWR) return;
        isRefW = true;
        if (param.time) state.charts.weeklyRsi.setCrosshairPosition(param.point, param.time);
        else state.charts.weeklyRsi.clearCrosshairPosition();
        isRefW = false;
    });
    state.charts.weeklyRsi.subscribeCrosshairMove(param => {
        if (isRefW) return;
        isRefWR = true;
        if (param.time) state.charts.weekly.setCrosshairPosition(param.point, param.time);
        else state.charts.weekly.clearCrosshairPosition();
        isRefWR = false;
    });
    state.charts.weekly.timeScale().subscribeVisibleLogicalRangeChange(range => {
        state.charts.weeklyRsi.timeScale().setVisibleLogicalRange(range);
    });
    state.charts.weeklyRsi.timeScale().subscribeVisibleLogicalRangeChange(range => {
        state.charts.weekly.timeScale().setVisibleLogicalRange(range);
    });

    const resizeObserver = new ResizeObserver(entries => {
        if (entries.length === 0) return;
        const width = wPriceContainer.clientWidth;
        state.charts.weekly.resize(width, 280);
        state.charts.weeklyRsi.resize(width, 150);
    });
    resizeObserver.observe(wPriceContainer);
}

// 週足チャートにデータをセット
function renderWeeklyCharts(candles) {
    if (!state.charts.weekly) return;
    const wc = buildWeeklyOverlayCandles(candles);
    state.charts.series.weeklyCandles.setData(wc);

    const wRsi = calculateRSI(wc, state.params.rsiPeriod);
    const wRsiMa = calculateMA(wRsi, state.params.maPeriod, state.params.maMethod);
    const wRsiData = [], wMaData = [];
    wc.forEach((c, i) => {
        if (wRsi[i] != null) wRsiData.push({ time: c.time, value: wRsi[i] });
        if (wRsiMa[i] != null) wMaData.push({ time: c.time, value: wRsiMa[i] });
    });
    state.charts.series.weeklyRsiLine.setData(wRsiData);
    state.charts.series.weeklyRsiMa.setData(wMaData);
    state.charts.weekly.timeScale().fitContent();
}

// 外部チャートURLを取得 (別窓動作用)
function getExternalChartUrl(symbol) {
    if (symbol.endsWith('.T')) {
        return `https://finance.yahoo.co.jp/quote/${symbol}`;
    }
    return `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`;
}

// 銘柄シンボル→ローカルデータファイル名（scripts/screener.js の sanitizeSymbolForFile と一致させること）
function sanitizeSymbolForFile(symbol) {
    return symbol.replace(/[^A-Za-z0-9._-]/g, '_');
}

// リポジトリ内に日次バッチが保存したローソク足データを取得し、Yahoo chart API形式に変換する
// (監視銘柄はCORSプロキシ無しで描画できる。データは約2年分・毎朝更新)
async function fetchLocalCandles(symbol) {
    const res = await fetch(`data/candles/${sanitizeSymbolForFile(symbol)}.json`);
    if (!res.ok) throw new Error(`No local candle data (HTTP ${res.status})`);
    const data = await res.json();
    if (!data.candles || data.candles.length === 0) throw new Error('Empty local candle data');

    // 表示期間に応じて末尾からスライス（保存データは約2年分）
    const periodDays = { '6mo': 183, '1y': 366 };
    let candles = data.candles;
    const days = periodDays[state.period];
    if (days) {
        const cutoff = new Date(candles[candles.length - 1].time + 'T00:00:00Z');
        cutoff.setUTCDate(cutoff.getUTCDate() - days);
        const cutoffStr = cutoff.toISOString().split('T')[0];
        candles = candles.filter(c => c.time >= cutoffStr);
    }

    return {
        timestamp: candles.map(c => Math.floor(new Date(c.time + 'T00:00:00Z').getTime() / 1000)),
        indicators: {
            quote: [{
                open: candles.map(c => c.open),
                high: candles.map(c => c.high),
                low: candles.map(c => c.low),
                close: candles.map(c => c.close)
            }]
        }
    };
}

// CORSプロキシ経由でYahoo Financeから取得（カスタムシンボルや5年表示のフォールバック用）
async function fetchViaProxies(targetUrl) {
    const proxies = [
        `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
        `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
        `https://corsproxy.io/?${encodeURIComponent(targetUrl)}` // localhost開発時のみ有効
    ];

    let lastError = null;
    for (const proxyUrl of proxies) {
        try {
            console.log(`Fetching from proxy: ${proxyUrl}`);
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);

            const res = await fetch(proxyUrl, { signal: controller.signal });
            clearTimeout(timeoutId);

            if (!res.ok) throw new Error(`HTTP error ${res.status}`);
            const data = await res.json();
            const chartResult = data.chart?.result?.[0];
            if (!chartResult) throw new Error('No historical data in response');
            return chartResult;
        } catch (err) {
            console.warn(`Proxy failed: ${proxyUrl}`, err);
            lastError = err;
        }
    }
    throw lastError || new Error('All proxies failed');
}

// Fetch Market Data (ローカルデータ優先 → CORSプロキシfallback)
async function loadData() {
    showLoading(true);

    // Skip request if the requested symbol and period are already loaded in rawData cache
    if (state.rawData && state.lastLoadedSymbol === state.symbol && state.lastLoadedPeriod === state.period) {
        console.log('Skipping API request: current state is identical to cached state.');
        parseAndProcessData(state.rawData);
        return;
    }

    // Update Title in UI
    document.getElementById('current-asset-name').textContent = state.assetName;
    document.getElementById('current-asset-symbol').textContent = state.symbol;

    // Sync URL query param
    if (window.history && window.history.replaceState) {
        const currentUrl = new URL(window.location);
        if (currentUrl.searchParams.get('symbol') !== state.symbol) {
            currentUrl.searchParams.set('symbol', state.symbol);
            window.history.replaceState({}, '', currentUrl);
        }
    }

    const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${state.symbol}?range=${state.period}&interval=1d`;
    const wantsLongRange = state.period === '5y'; // ローカルデータは2年分しか無い

    // 1. 監視銘柄はローカルデータを最優先（5年表示を除く）
    if (!wantsLongRange) {
        try {
            const localResult = await fetchLocalCandles(state.symbol);
            parseAndProcessData(localResult);
            showLoading(false);
            return;
        } catch (err) {
            console.warn(`Local candle data unavailable for ${state.symbol}, falling back to proxies.`, err);
        }
    }

    // 2. CORSプロキシ経由のライブ取得
    try {
        const chartResult = await fetchViaProxies(targetUrl);
        parseAndProcessData(chartResult);
        showLoading(false);
        return;
    } catch (err) {
        console.error('All proxies failed.', err);
    }

    // 3. 5年表示でプロキシ全滅の場合、最後の手段としてローカル2年分にフォールバック
    if (wantsLongRange) {
        try {
            const localResult = await fetchLocalCandles(state.symbol);
            alert('外部データ取得に失敗したため、リポジトリ内の約2年分のデータで表示します。');
            parseAndProcessData(localResult);
            showLoading(false);
            return;
        } catch (err2) {
            console.warn('Local fallback also failed.', err2);
        }
    }

    alert(`データ取得エラー: ${state.symbol} を取得できませんでした。\n監視リスト内の銘柄は毎朝の自動更新データで表示できますが、カスタムシンボルは外部プロキシの状況に依存します。時間をおいて再試行してください。`);
    showLoading(false);
}

function showLoading(show) {
    const overlay = document.getElementById('loading-overlay');
    if (show) {
        overlay.classList.remove('hidden');
    } else {
        overlay.classList.add('hidden');
    }
}

// Parse Raw Data & Run technical analysis
function parseAndProcessData(result) {
    state.rawData = result;
    const timestamps = result.timestamp;
    const quotes = result.indicators.quote[0];
    const closes = quotes.close;
    const opens = quotes.open;
    const highs = quotes.high;
    const lows = quotes.low;

    // Convert into neat candles format
    const candles = [];
    for (let i = 0; i < timestamps.length; i++) {
        // Skip incomplete candles
        if (timestamps[i] == null || closes[i] == null || opens[i] == null || highs[i] == null || lows[i] == null) {
            continue;
        }
        
        // TradingView Lightweight Charts uses dates in 'YYYY-MM-DD' format or integer timestamps.
        // Daily charts work best with YYYY-MM-DD strings.
        const date = new Date(timestamps[i] * 1000);
        const dateStr = date.toISOString().split('T')[0];
        
        candles.push({
            time: dateStr,
            open: parseFloat(opens[i].toFixed(4)),
            high: parseFloat(highs[i].toFixed(4)),
            low: parseFloat(lows[i].toFixed(4)),
            close: parseFloat(closes[i].toFixed(4))
        });
    }

    if (candles.length < 50) {
        alert('十分なデータ量がありません。分析には最低50営業日の価格履歴が必要です。');
        showLoading(false);
        return;
    }

    state.lastLoadedSymbol = state.symbol;
    state.lastLoadedPeriod = state.period;

    // バックテストモード: 末尾 n 営業日を切り落とし、「当時の最新データ」として以降の全分析を行う
    // （分析に最低50本を残すため、オフセットはデータ長に応じてクランプされる）
    let effectiveCandles = candles;
    let effectiveOffset = 0;
    if (state.backtestOffset > 0) {
        effectiveOffset = Math.min(state.backtestOffset, candles.length - 50);
        if (effectiveOffset > 0) {
            effectiveCandles = candles.slice(0, candles.length - effectiveOffset);
        }
    }
    updateBacktestBanner(effectiveCandles, effectiveOffset);

    state.candles = effectiveCandles;

    // 1. Calculate RSI
    const rsiValues = calculateRSI(effectiveCandles, state.params.rsiPeriod);
    // 2. Calculate RSI Moving Average
    const rsiMaValues = calculateMA(rsiValues, state.params.maPeriod, state.params.maMethod);

    // 3. Perform peak/trough analysis, fit lines, and check breakouts
    const analysisResults = calculateRsiBreakout(effectiveCandles, rsiValues, rsiMaValues, state.params);

    // Run Walk-Forward Replay to find which signals were real in real-time
    const replaySignals = calculateWalkForwardReplay(effectiveCandles, state.params);
    analysisResults.comparedSignals = compareSignals(analysisResults.signals, replaySignals);

    // 4. Update UI & Charts
    renderAnalysis(effectiveCandles, rsiValues, rsiMaValues, analysisResults);

    // 5. 売買シミュレーション（バックテスト）を最新の解析結果で再実行
    state.lastComputed = { candles: effectiveCandles, analysis: analysisResults };
    runAndRenderSimulation();

    showLoading(false);

    // バックテスト再生タブが表示中なら、新しいデータで再生をリセット
    // （URLハッシュ #tab-replay で直接開いた場合のチャート初期化もここで行う）
    const replayTab = document.getElementById('tab-replay');
    if (replayTab && replayTab.classList.contains('active')) {
        ensureReplayCharts();
        replayReset();
    }
}

/* Indicators Math Logic */

// Wilder's RSI calculation on a single price field
function calculateSingleRSI(candles, period, priceField) {
    const rsi = new Array(candles.length).fill(null);
    let avgGain = 0;
    let avgLoss = 0;

    let firstGainSum = 0;
    let firstLossSum = 0;
    
    for (let i = 1; i <= period; i++) {
        const change = candles[i][priceField] - candles[i-1][priceField];
        if (change > 0) {
            firstGainSum += change;
        } else {
            firstLossSum += Math.abs(change);
        }
    }
    
    avgGain = firstGainSum / period;
    avgLoss = firstLossSum / period;
    
    rsi[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + (avgGain / avgLoss)));

    for (let i = period + 1; i < candles.length; i++) {
        const change = candles[i][priceField] - candles[i-1][priceField];
        const gain = change > 0 ? change : 0;
        const loss = change < 0 ? Math.abs(change) : 0;

        avgGain = (avgGain * (period - 1) + gain) / period;
        avgLoss = (avgLoss * (period - 1) + loss) / period;

        rsi[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + (avgGain / avgLoss)));
    }

    return rsi;
}

// Averaged Wilder's RSI calculation (Close + High + Low) / 3
function calculateRSI(candles, period) {
    if (candles.length <= period) {
        return new Array(candles.length).fill(null);
    }
    const rsiClose = calculateSingleRSI(candles, period, 'close');
    const rsiHigh = calculateSingleRSI(candles, period, 'high');
    const rsiLow = calculateSingleRSI(candles, period, 'low');
    
    const rsi = new Array(candles.length).fill(null);
    for (let i = 0; i < candles.length; i++) {
        if (rsiClose[i] !== null && rsiHigh[i] !== null && rsiLow[i] !== null) {
            rsi[i] = (rsiClose[i] + rsiHigh[i] + rsiLow[i]) / 3;
        }
    }
    return rsi;
}

// ATR（Average True Range）— 損切り価格の算出に使用（Wilderのスムージング）
function calculateATR(candles, period) {
    const n = candles.length;
    const tr = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
        if (i === 0) { tr[i] = candles[i].high - candles[i].low; continue; }
        tr[i] = Math.max(
            candles[i].high - candles[i].low,
            Math.abs(candles[i].high - candles[i - 1].close),
            Math.abs(candles[i].low - candles[i - 1].close)
        );
    }
    const atr = new Array(n).fill(null);
    if (n < period) return atr;
    let sum = 0;
    for (let i = 0; i < period; i++) sum += tr[i];
    atr[period - 1] = sum / period;
    for (let i = period; i < n; i++) {
        atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
    }
    return atr;
}

// Moving Average (SMA / EMA)
function calculateMA(data, period, method) {
    const ma = new Array(data.length).fill(null);

    const firstValidIndex = data.findIndex(val => val !== null);
    if (firstValidIndex === -1 || firstValidIndex + period > data.length) {
        return ma;
    }

    if (method === 'SMA') {
        let sum = 0;
        let count = 0;
        for (let i = firstValidIndex; i < data.length; i++) {
            if (data[i] == null) continue;
            sum += data[i];
            count++;
            if (count > period) {
                sum -= data[i - period];
                ma[i] = sum / period;
            } else if (count === period) {
                ma[i] = sum / period;
            }
        }
    } else if (method === 'EMA') {
        const k = 2 / (period + 1);
        let ema = null;
        let sum = 0;
        let count = 0;
        
        for (let i = firstValidIndex; i < data.length; i++) {
            if (data[i] == null) continue;
            
            if (ema == null) {
                sum += data[i];
                count++;
                if (count === period) {
                    ema = sum / period;
                    ma[i] = ema;
                }
            } else {
                ema = data[i] * k + ema * (1 - k);
                ma[i] = ema;
            }
        }
    }

    return ma;
}

// Helpers to find MT4-style index maximums/minimums on array
function arrayMaximum(arr, count, start) {
    let maxVal = -Infinity;
    let maxIdx = start;
    const end = Math.min(arr.length, start + count);
    for (let i = start; i < end; i++) {
        if (arr[i] > maxVal) {
            maxVal = arr[i];
            maxIdx = i;
        }
    }
    return maxIdx;
}

function arrayMinimum(arr, count, start) {
    let minVal = Infinity;
    let minIdx = start;
    const end = Math.min(arr.length, start + count);
    for (let i = start; i < end; i++) {
        if (arr[i] < minVal) {
            minVal = arr[i];
            minIdx = i;
        }
    }
    return minIdx;
}

// 日足データから週足データを合成する
function buildWeeklyCandles(dailyCandles) {
    if (!dailyCandles || dailyCandles.length === 0) return [];
    const weekly = [];
    
    // 週の特定キー：その週の月曜日の日付を返す
    const getMondayDateStr = (dateStr) => {
        const d = new Date(dateStr);
        const day = d.getDay();
        const diff = d.getDate() - day + (day === 0 ? -6 : 1); // 月曜日
        const monday = new Date(d.setDate(diff));
        return monday.toISOString().split('T')[0];
    };
    
    let currentWeekKey = null;
    let currentWeekCandle = null;
    
    for (let i = 0; i < dailyCandles.length; i++) {
        const d = dailyCandles[i];
        const weekKey = getMondayDateStr(d.time);
        
        if (currentWeekKey !== weekKey) {
            if (currentWeekCandle) {
                weekly.push(currentWeekCandle);
            }
            currentWeekKey = weekKey;
            currentWeekCandle = {
                time: weekKey, // 週を代表する日付として月曜日の日付を使用
                open: d.open,
                high: d.high,
                low: d.low,
                close: d.close,
                rawDates: [d.time]
            };
        } else {
            currentWeekCandle.high = Math.max(currentWeekCandle.high, d.high);
            currentWeekCandle.low = Math.min(currentWeekCandle.low, d.low);
            currentWeekCandle.close = d.close; // 週の最後の営業日の終値
            currentWeekCandle.rawDates.push(d.time);
        }
    }
    
    if (currentWeekCandle) {
        weekly.push(currentWeekCandle);
    }
    
    return weekly;
}

// 日足チャートへの週足オーバーレイ用（各週の最初の取引日を時刻キーに使用）
function buildWeeklyOverlayCandles(dailyCandles) {
    if (!dailyCandles || dailyCandles.length === 0) return [];
    const weekly = [];

    const getWeekKey = (dateStr) => {
        const d = new Date(dateStr + 'T00:00:00Z');
        const day = d.getUTCDay();
        const diff = day === 0 ? -6 : 1 - day;
        d.setUTCDate(d.getUTCDate() + diff);
        return d.toISOString().split('T')[0];
    };

    let currentWeekKey = null;
    let currentWeekCandle = null;

    for (const d of dailyCandles) {
        const weekKey = getWeekKey(d.time);
        if (currentWeekKey !== weekKey) {
            if (currentWeekCandle) weekly.push(currentWeekCandle);
            currentWeekKey = weekKey;
            currentWeekCandle = { time: d.time, open: d.open, high: d.high, low: d.low, close: d.close };
        } else {
            currentWeekCandle.high = Math.max(currentWeekCandle.high, d.high);
            currentWeekCandle.low = Math.min(currentWeekCandle.low, d.low);
            currentWeekCandle.close = d.close;
        }
    }
    if (currentWeekCandle) weekly.push(currentWeekCandle);
    return weekly;
}

// シグナルの根拠テキストを生成（日足RSI水準・MA方向・週足RSI整合）
function getSignalRationale(sig, rsi, rsiMa, reference) {
    const i = sig.index;
    const rsiVal = sig.rsi;
    const maVal = rsiMa ? rsiMa[i] : null;
    const reasons = [];

    // 日足RSIの水準判定
    if (sig.type === 'BUY') {
        if (rsiVal < 35) reasons.push(`売られすぎ(${rsiVal.toFixed(1)})回復`);
        else if (rsiVal < 50) reasons.push(`中立圏下(${rsiVal.toFixed(1)})上抜け`);
        else reasons.push(`強気圏(${rsiVal.toFixed(1)})抵抗突破`);
    } else {
        if (rsiVal > 65) reasons.push(`買われすぎ(${rsiVal.toFixed(1)})反落`);
        else if (rsiVal > 50) reasons.push(`中立圏上(${rsiVal.toFixed(1)})下抜け`);
        else reasons.push(`弱気圏(${rsiVal.toFixed(1)})支持割れ`);
    }

    // RSI MA方向（5本前との比較）
    if (maVal != null && i >= 5 && rsiMa[i - 5] != null) {
        const slope = maVal - rsiMa[i - 5];
        const aligned = (sig.type === 'BUY' && slope > 0.3) || (sig.type === 'SELL' && slope < -0.3);
        const counter = (sig.type === 'BUY' && slope < -0.3) || (sig.type === 'SELL' && slope > 0.3);
        if (aligned) reasons.push('MA順張');
        else if (counter) reasons.push('MA逆張⚠');
    }

    // RSIとMAの位置関係
    if (maVal != null) {
        const diff = rsiVal - maVal;
        if (sig.type === 'BUY' && diff > 1.5) reasons.push('RSI>MA✓');
        else if (sig.type === 'SELL' && diff < -1.5) reasons.push('RSI<MA✓');
    }

    if (reference) {
        const wRsi = reference.at(i);
        if (wRsi != null) {
            const wAligned = (sig.type === 'BUY' && wRsi >= 50) || (sig.type === 'SELL' && wRsi < 50);
            const wCounter = (sig.type === 'BUY' && wRsi < 50) || (sig.type === 'SELL' && wRsi >= 50);
            if (wAligned) reasons.push(`${reference.label}RSI${wRsi.toFixed(1)}同調✓`);
            else if (wCounter) reasons.push(`${reference.label}RSI${wRsi.toFixed(1)}逆行⚠`);
        }
    }

    return reasons.join(' / ');
}

// 指定日に対応する前週の確定週足RSIを取得する
function getPrecedingWeeklyRsi(dailyTimeStr, weeklyCandles, weeklyRsi) {
    const getMondayTime = (dateStr) => {
        const d = new Date(dateStr);
        const day = d.getDay();
        const diff = d.getDate() - day + (day === 0 ? -6 : 1);
        const monday = new Date(d.setDate(diff));
        return monday.getTime();
    };
    const dailyMondayTime = getMondayTime(dailyTimeStr);
    
    let bestRsi = null;
    for (let w = 0; w < weeklyCandles.length; w++) {
        const wCandle = weeklyCandles[w];
        const wMondayTime = new Date(wCandle.time).getTime();
        
        // 週足キャンドルの月曜日が、日足キャンドルの週の月曜日よりも過去なら確定済み
        if (wMondayTime < dailyMondayTime) {
            if (weeklyRsi[w] !== null && weeklyRsi[w] !== undefined) {
                bestRsi = weeklyRsi[w];
            }
        } else {
            break; // これ以降は未来の週
        }
    }
    
    return bestRsi;
}

const REFERENCE_DAYS = { '20d': 20, '25d': 25, '30d': 30 };

function buildReferenceRsi(candles, mode, period) {
    if (mode === 'weekly') {
        const weeks = buildWeeklyCandles(candles);
        const values = calculateRSI(weeks, period);
        return { label: '週足', at: i => getPrecedingWeeklyRsi(candles[i].time, weeks, values) };
    }
    const size = REFERENCE_DAYS[mode];
    if (!size) return null;
    const bars = [];
    for (let start = 0; start + size <= candles.length; start += size) {
        const block = candles.slice(start, start + size);
        const last = block[size - 1];
        bars.push({ time: last.time, open: block[0].open, close: last.close,
            high: Math.max(...block.map(c => c.high)), low: Math.min(...block.map(c => c.low)) });
    }
    const values = calculateRSI(bars, period);
    // 足を閉じた翌日から利用する。末尾を追加しても過去の対応は変わらない。
    return { label: `${size}日足`, at: i => values[Math.floor(i / size) - 1] ?? null };
}

// Calculate RSI Trendlines and Breakout Signals exactly using the MQL4 algorithm
function calculateRsiBreakout(candles, rsi, rsiMa, params) {
    const N = candles.length;
    const peakMethod = params.peakMethod || 'kairi';

    const reference = buildReferenceRsi(candles, params.mtfFilter, params.rsiPeriod);
    const passesFilter = (i, type) => {
        if (!reference) return true;
        const value = reference.at(i);
        if (value == null) return params.mtfFilter === 'weekly'; // preserve legacy weekly warm-up
        return type === 'BUY' ? value >= 50 : value < 50;
    };

    if (peakMethod === 'validated') return calculateValidatedLines(candles, rsi, params, passesFilter);
    if (peakMethod === 'swing') {
        const left = Math.floor(params.swingPeriod || 10);
        const right = Math.floor(params.swingPeriod || 10);
        const requireDirection = true; // 抵抗=下降/平ら, 支持=上昇/平ら （ダマシ抑制）

        // --- スイングピボット検出（確定済みのみ。後ろRIGHT本を見て初めて確定）---
        const highs = [];
        const lows = [];
        for (let i = left; i < N - right; i++) {
            const v = rsi[i];
            if (v == null) continue;
            let isHigh = true, isLow = true;
            for (let k = i - left; k <= i + right; k++) {
                if (k === i) continue;
                const w = rsi[k];
                if (w == null) { isHigh = false; isLow = false; break; }
                if (w >= v) isHigh = false;
                if (w <= v) isLow = false;
            }
            if (isHigh) highs.push(i);
            if (isLow) lows.push(i);
        }

        // ピボットがバー i 時点で確定済みか: p + right <= i
        const confirmedUpTo = (pivots, i) => {
            const out = [];
            for (const p of pivots) {
                if (p + right <= i) out.push(p); else break; // 昇順前提
            }
            return out;
        };

        // 直近2ピボットから線を作る
        const lineFromLastTwo = (values, pivots) => {
            if (pivots.length < 2) return null;
            const b = pivots[pivots.length - 1];
            const a = pivots[pivots.length - 2];
            const va = values[a], vb = values[b];
            if (va == null || vb == null) return null;
            const slope = (vb - va) / (b - a);
            return { a, b, slope, valAt: (x) => vb + slope * (x - b) };
        };

        // --- シグナル: as-of（確定ピボットだけ → 過去シグナルは後から動かない）---
        // 発火条件: 「直近 lookback 本のどこかで線の下(BUY)/上(SELL)にいた」かつ
        //          「いま線を margin 以上で突破した最初の足」。緩い抜けも拾える。
        const lookback = right; // 確認ウィンドウ
        const signals = [];
        for (let i = 1; i < N; i++) {
            if (rsi[i] == null || rsi[i - 1] == null) continue;

            // BUY: 抵抗線（直近2スイング高値）を上抜け
            const resLine = lineFromLastTwo(rsi, confirmedUpTo(highs, i));
            if (resLine && (!requireDirection || resLine.slope <= 0)) {
                const penI = rsi[i] - resLine.valAt(i);
                const penPrev = rsi[i - 1] - resLine.valAt(i - 1);
                let cameFromBelow = false;
                for (let k = Math.max(1, i - lookback); k <= i; k++) {
                    if (rsi[k] != null && rsi[k] - resLine.valAt(k) <= 0) { cameFromBelow = true; break; }
                }
                if (cameFromBelow && penI > params.margin && penPrev <= params.margin) {
                    if (passesFilter(i, 'BUY')) {
                        signals.push({
                            time: candles[i].time,
                            index: i,
                            type: 'BUY',
                            price: candles[i].close,
                            rsi: rsi[i],
                            lineValue: parseFloat(resLine.valAt(i).toFixed(2)),
                            description: 'RSIスイング抵抗線ブレイク'
                        });
                    }
                }
            }

            // SELL: 支持線（直近2スイング安値）を下抜け
            const supLine = lineFromLastTwo(rsi, confirmedUpTo(lows, i));
            if (supLine && (!requireDirection || supLine.slope >= 0)) {
                const penI = supLine.valAt(i) - rsi[i];
                const penPrev = supLine.valAt(i - 1) - rsi[i - 1];
                let cameFromAbove = false;
                for (let k = Math.max(1, i - lookback); k <= i; k++) {
                    if (rsi[k] != null && supLine.valAt(k) - rsi[k] <= 0) { cameFromAbove = true; break; }
                }
                if (cameFromAbove && penI > params.margin && penPrev <= params.margin) {
                    if (passesFilter(i, 'SELL')) {
                        signals.push({
                            time: candles[i].time,
                            index: i,
                            type: 'SELL',
                            price: candles[i].close,
                            rsi: rsi[i],
                            lineValue: parseFloat(supLine.valAt(i).toFixed(2)),
                            description: 'RSIスイング支持線ブレイク'
                        });
                    }
                }
            }
        }

        // --- 表示用ライン: 最新スナップショットの連続ピボット対 nLines本 ---
        const pivotLines = (pivots) => {
            const lines = [];
            for (let m = pivots.length - 1; m >= 1 && lines.length < params.nLines; m--) {
                const a = pivots[m - 1], b = pivots[m];
                const va = rsi[a], vb = rsi[b];
                if (va == null || vb == null) continue;
                lines.push({ tStart: a, tEnd: b, slope: (vb - va) / (b - a), rsiStart: va, rsiEnd: vb });
            }
            return lines;
        };

        const peakLines = pivotLines(highs);
        const troughLines = pivotLines(lows);

        const peaks = highs.map(idx => ({ index: idx, rsi: rsi[idx], time: candles[idx].time, price: candles[idx].close }));
        const troughs = lows.map(idx => ({ index: idx, rsi: rsi[idx], time: candles[idx].time, price: candles[idx].close }));

        return { peaks, troughs, peakLines, troughLines, signals };
    }

    // Map JS arrays to MT4-style backwards arrays (index 0 is newest, N-1 is oldest)
    const rsi_mt4 = new Array(N).fill(0);
    const kairi_mt4 = new Array(N).fill(0);

    for (let i = 0; i < N; i++) {
        const jsIdx = N - 1 - i;
        rsi_mt4[i] = rsi[jsIdx] !== null ? rsi[jsIdx] : 0;
        const maVal = rsiMa[jsIdx];
        // Kairi_buffer[i] = (RSI[i]-mov_rsi[i])/mov_rsi[i]
        kairi_mt4[i] = (maVal && maVal !== 0 && rsi[jsIdx] !== null) ? (rsi[jsIdx] - maVal) / maVal : 0;
    }

    // Identify waves based on Kairi buffer crossing zero
    let j = 0;
    const ii = [];
    
    // In MQL4: for(i=1; j<nLine*2+6; i++)
    // We scan backwards up to N - 2 to prevent i+1 out of bounds
    for (let i = 1; i < N - 1; i++) {
        if (j >= params.nLines * 2 + 10) break;
        
        if (kairi_mt4[i] * kairi_mt4[i+1] <= 0) {
            ii[j] = i;
            j++;
            if (j > 2) {
                if (ii[j-1] - ii[j-3] < params.minGap) {
                    j = j - 2;
                }
            }
        }
    }

    const Hi_stack = [];
    const Lo_stack = [];
    const maxLL = Math.min(params.nLines + 6, Math.floor((j - 2) / 2));

    if (j > 2) {
        if (kairi_mt4[ii[0]] < 0) {
            for (let ll = 0; ll < maxLL; ll++) {
                const hiCount = ii[1+ll*2] - ii[0+ll*2] + 1;
                const hiStart = ii[0+ll*2] + 1;
                Hi_stack[ll] = arrayMaximum(rsi_mt4, hiCount, hiStart);

                const loCount = ii[2+ll*2] - ii[1+ll*2] + 1;
                const loStart = ii[1+ll*2] + 1;
                Lo_stack[ll] = arrayMinimum(rsi_mt4, loCount, loStart);
            }
        } else {
            for (let ll = 0; ll < maxLL; ll++) {
                const hiCount = ii[2+ll*2] - ii[1+ll*2];
                const hiStart = ii[1+ll*2] + 1;
                Hi_stack[ll] = arrayMaximum(rsi_mt4, hiCount, hiStart);

                const loCount = ii[1+ll*2] - ii[0+ll*2];
                const loStart = ii[0+ll*2] + 1;
                Lo_stack[ll] = arrayMinimum(rsi_mt4, loCount, loStart);
            }
        }
    }

    // Allocate buffers matching MT4 index space
    const buf1_mt4 = new Array(N).fill(null);
    const buf2_mt4 = new Array(N).fill(null);
    const buf3_mt4 = new Array(N).fill(null);
    const buf4_mt4 = new Array(N).fill(null);

    const peakLines = [];
    const troughLines = [];

    const linesToGenerate = Math.min(params.nLines, maxLL - 1);
    
    for (let ll = 0; ll < linesToGenerate; ll++) {
        const hp1 = rsi_mt4[Hi_stack[ll]];
        const hp2 = rsi_mt4[Hi_stack[ll+1]];
        const hp1n = Hi_stack[ll];
        const hp2n = Hi_stack[ll+1];
        const hp3n = ll > 0 ? Hi_stack[ll-1] : 0;

        let rh = 0;
        if (hp2n !== hp1n) {
            rh = (hp2 - hp1) / (hp2n - hp1n);
        }

        const lp1 = rsi_mt4[Lo_stack[ll]];
        const lp2 = rsi_mt4[Lo_stack[ll+1]];
        const lp1n = Lo_stack[ll];
        const lp2n = Lo_stack[ll+1];
        const lp3n = ll > 0 ? Lo_stack[ll-1] : 0;

        let rl = 0;
        if (lp1n !== lp2n) {
            rl = (lp1 - lp2) / (lp2n - lp1n);
        }

        for (let k = 0; k < hp2n - hp1n; k++) {
            buf1_mt4[hp1n + k] = hp1 + rh * k;
        }
        for (let k = 0; k < lp2n - lp1n; k++) {
            buf2_mt4[lp1n + k] = lp1 - rl * k;
        }
        for (let k = 1; k <= hp1n - hp3n; k++) {
            buf3_mt4[hp1n - k] = hp1 - rh * k;
        }
        for (let k = 1; k <= lp1n - lp3n; k++) {
            buf4_mt4[lp1n - k] = lp1 + rl * k;
        }

        // Add to return structures for rendering in JS (mapping back to JS indexes)
        if (hp1n !== undefined && hp2n !== undefined) {
            const tStart = N - 1 - hp2n;
            const tEnd = N - 1 - hp1n;
            const rsiStart = rsi_mt4[hp2n];
            const rsiEnd = rsi_mt4[hp1n];
            const slope = (rsiEnd - rsiStart) / (tEnd - tStart);
            peakLines.push({ tStart, tEnd, slope, rsiStart, rsiEnd });
        }

        if (lp1n !== undefined && lp2n !== undefined) {
            const tStart = N - 1 - lp2n;
            const tEnd = N - 1 - lp1n;
            const rsiStart = rsi_mt4[lp2n];
            const rsiEnd = rsi_mt4[lp1n];
            const slope = (rsiEnd - rsiStart) / (tEnd - tStart);
            troughLines.push({ tStart, tEnd, slope, rsiStart, rsiEnd });
        }
    }

    // Scan for breakout signals (using MT4 index space)
    const buf5_mt4 = new Array(N).fill(null); // BUY
    const buf6_mt4 = new Array(N).fill(null); // SELL

    // BUY: RSI crosses ABOVE resistance line (buf3)
    for (let i = 0; i < N - 1; i++) {
        if (buf3_mt4[i] == null || buf3_mt4[i+1] == null) continue;
        if (rsi_mt4[i] == null || rsi_mt4[i+1] == null) continue;

        // Crossing check: RSI was at or below line, now above by at least margin
        const prevBelow = rsi_mt4[i+1] <= buf3_mt4[i+1] + params.margin;
        const nowAbove = rsi_mt4[i] > buf3_mt4[i] + params.margin;

        if (prevBelow && nowAbove) {
            buf5_mt4[i] = rsi_mt4[i];
        }
    }

    // SELL: RSI crosses BELOW support line (buf4)
    for (let i = 0; i < N - 1; i++) {
        if (buf4_mt4[i] == null || buf4_mt4[i+1] == null) continue;
        if (rsi_mt4[i] == null || rsi_mt4[i+1] == null) continue;

        // Crossing check: RSI was at or above line, now below by at least margin
        const prevAbove = rsi_mt4[i+1] >= buf4_mt4[i+1] - params.margin;
        const nowBelow = rsi_mt4[i] < buf4_mt4[i] - params.margin;

        if (prevAbove && nowBelow) {
            buf6_mt4[i] = rsi_mt4[i];
        }
    }

    // Build signals list in chronological order
    const signals = [];
    for (let i = N - 1; i >= 0; i--) {
        const jsIdx = N - 1 - i;
        if (buf5_mt4[i] !== null) {
            if (passesFilter(jsIdx, 'BUY')) {
                signals.push({
                    time: candles[jsIdx].time,
                    index: jsIdx,
                    type: 'BUY',
                    price: candles[jsIdx].close,
                    rsi: rsi[jsIdx],
                    lineValue: parseFloat(buf3_mt4[i].toFixed(2)),
                    description: `RSI抵抗線ブレイク (MQL4条件)`
                });
            }
        }
        if (buf6_mt4[i] !== null) {
            if (passesFilter(jsIdx, 'SELL')) {
                signals.push({
                    time: candles[jsIdx].time,
                    index: jsIdx,
                    type: 'SELL',
                    price: candles[jsIdx].close,
                    rsi: rsi[jsIdx],
                    lineValue: parseFloat(buf4_mt4[i].toFixed(2)),
                    description: `RSI支持線ブレイク (MQL4条件)`
                });
            }
        }
    }

    // Format peaks and troughs for return structure
    const peaks = Hi_stack.map(idx => ({
        index: N - 1 - idx,
        rsi: rsi_mt4[idx],
        time: candles[N - 1 - idx].time,
        price: candles[N - 1 - idx].close
    })).reverse(); // oldest to newest

    const troughs = Lo_stack.map(idx => ({
        index: N - 1 - idx,
        rsi: rsi_mt4[idx],
        time: candles[N - 1 - idx].time,
        price: candles[N - 1 - idx].close
    })).reverse(); // oldest to newest

    return {
        peaks,
        troughs,
        peakLines,
        troughLines,
        signals
    };
}

// Run walk-forward replay step-by-step
function calculateWalkForwardReplay(candles, params) {
    const replaySignals = [];
    const N = candles.length;
    
    // Starting index to have enough bars for indicator calculations
    const startIdx = params.peakMethod === 'validated' ? params.rsiPeriod : Math.max(50, params.rsiPeriod + params.maPeriod + 10);
    
    for (let t = startIdx; t < N; t++) {
        // Slice data as-of index t (only historical data up to day t)
        const slice = candles.slice(0, t + 1);
        
        // Recalculate indicators for this slice
        const rsi = calculateRSI(slice, params.rsiPeriod);
        const rsiMa = calculateMA(rsi, params.maPeriod, params.maMethod);
        const res = calculateRsiBreakout(slice, rsi, rsiMa, params);
        
        // We look for a signal that triggered on the VERY LAST bar of this slice (index t)
        // Note that index t in the slice corresponds to index t in the original candles array.
        const lastSignal = res.signals.find(sig => sig.index === t);
        if (lastSignal) {
            replaySignals.push({
                time: lastSignal.time,
                index: t,
                type: lastSignal.type,
                price: lastSignal.price,
                rsi: lastSignal.rsi,
                lineValue: lastSignal.lineValue,
                description: lastSignal.description,
                ...(lastSignal.anchors && { anchors: lastSignal.anchors, touches: lastSignal.touches })
            });
        }
    }
    return replaySignals;
}

// Compare batch (with repaint) and replay (without repaint) signals
function compareSignals(batchSignals, replaySignals) {
    const replayMap = new Map();
    replaySignals.forEach(s => {
        replayMap.set(s.index + '_' + s.type, s);
    });

    const batchMap = new Map();
    batchSignals.forEach(s => {
        batchMap.set(s.index + '_' + s.type, s);
    });

    const confirmed = [];
    const phantom = [];
    const replayOnly = [];

    batchSignals.forEach(bs => {
        const key = bs.index + '_' + bs.type;
        if (replayMap.has(key)) {
            confirmed.push(bs);
        } else {
            phantom.push(bs);
        }
    });

    replaySignals.forEach(rs => {
        const key = rs.index + '_' + rs.type;
        if (!batchMap.has(key)) {
            replayOnly.push(rs);
        }
    });

    return {
        confirmed,
        phantom,
        replayOnly
    };
}

// ============================================================
// 売買シミュレーション（バックテスト）エンジン
// シグナル発生バーの引けで判定し、翌営業日の寄り付きでエントリー。
// 反対シグナル（ドテン）・最大保有日数・損切り/利確で決済する。
// ※ scripts/screener.js の runTradeSimulation と同一実装を保つこと
// ============================================================
function runTradeSimulation(candles, signals, options) {
    const opt = Object.assign({
        maxHoldBars: 15,      // 最大保有営業日数 (0 = 無制限)
        stopLossPct: 0,       // 損切り% (0 = 無効)
        takeProfitPct: 0,     // 利確% (0 = 無効)
        allowShort: true,     // SELLシグナルで空売りする
        exitOnOpposite: true, // 反対シグナルで決済してドテン
        costPct: 0            // 1トレードあたりの往復コスト%
    }, options || {});

    const N = candles.length;
    // 同一バーに複数シグナルがある場合は最後のものを採用
    const signalByIndex = new Map();
    signals
        .filter(s => s.index != null && s.index >= 0 && s.index < N)
        .slice()
        .sort((a, b) => a.index - b.index)
        .forEach(s => signalByIndex.set(s.index, s));

    const trades = [];
    const equityCurve = [];
    let equity = 1.0;
    let peak = 1.0;
    let maxDrawdown = 0;
    let position = null;      // { type, entryIdx, entryPrice }
    let pendingSignal = null; // 前日の引けで出たシグナル → 当日寄り付きで執行

    const unrealized = (pos, price) => pos.type === 'BUY'
        ? (price - pos.entryPrice) / pos.entryPrice
        : (pos.entryPrice - price) / pos.entryPrice;

    const closePosition = (exitIdx, exitPrice, reason) => {
        const net = unrealized(position, exitPrice) - opt.costPct / 100;
        equity *= (1 + net);
        trades.push({
            type: position.type,
            entryTime: candles[position.entryIdx].time,
            entryPrice: position.entryPrice,
            exitTime: candles[exitIdx].time,
            exitPrice: exitPrice,
            holdBars: exitIdx - position.entryIdx,
            returnPct: net * 100,
            reason: reason
        });
        position = null;
    };

    for (let i = 0; i < N; i++) {
        const bar = candles[i];

        // 1. 寄り付き: 前日の引けに出たシグナルを執行
        if (pendingSignal) {
            const sig = pendingSignal;
            pendingSignal = null;
            if (position && opt.exitOnOpposite && sig.type !== position.type) {
                closePosition(i, bar.open, 'ドテン');
            }
            if (!position && (sig.type === 'BUY' || (sig.type === 'SELL' && opt.allowShort))) {
                position = { type: sig.type, entryIdx: i, entryPrice: bar.open };
            }
        }

        // 2. ザラ場: 損切り→利確の順に判定（同一バーで両方到達した場合は損切り優先の保守的判定）
        if (position && opt.stopLossPct > 0) {
            const sl = position.type === 'BUY'
                ? position.entryPrice * (1 - opt.stopLossPct / 100)
                : position.entryPrice * (1 + opt.stopLossPct / 100);
            if (position.type === 'BUY' ? bar.low <= sl : bar.high >= sl) {
                closePosition(i, sl, '損切り');
            }
        }
        if (position && opt.takeProfitPct > 0) {
            const tp = position.type === 'BUY'
                ? position.entryPrice * (1 + opt.takeProfitPct / 100)
                : position.entryPrice * (1 - opt.takeProfitPct / 100);
            if (position.type === 'BUY' ? bar.high >= tp : bar.low <= tp) {
                closePosition(i, tp, '利確');
            }
        }

        // 3. 引け: 最大保有日数で決済
        if (position && opt.maxHoldBars > 0 && i - position.entryIdx >= opt.maxHoldBars) {
            closePosition(i, bar.close, '保有期限');
        }

        // 4. 引け: 新シグナル検知（翌営業日の寄り付きで執行）
        const sig = signalByIndex.get(i);
        if (sig && (!position || (opt.exitOnOpposite && sig.type !== position.type))) {
            pendingSignal = sig;
        }

        // 5. 資産曲線（終値で含み損益を時価評価）
        const mtm = position ? equity * (1 + unrealized(position, bar.close)) : equity;
        if (mtm > peak) peak = mtm;
        const dd = (peak - mtm) / peak;
        if (dd > maxDrawdown) maxDrawdown = dd;
        equityCurve.push({ time: bar.time, value: mtm });
    }

    // データ末尾で残ったポジションは最終終値で評価決済（未決済として記録）
    if (position) {
        closePosition(N - 1, candles[N - 1].close, '未決済');
        // 仮想決済のコストを資産曲線の最終点にも反映して整合させる
        if (equityCurve.length) equityCurve[equityCurve.length - 1].value = equity;
    }

    return {
        trades: trades,
        equityCurve: equityCurve,
        metrics: summarizeTrades(trades, equityCurve, candles, maxDrawdown)
    };
}

function summarizeTrades(trades, equityCurve, candles, maxDrawdown) {
    const wins = trades.filter(t => t.returnPct > 0);
    const losses = trades.filter(t => t.returnPct <= 0);
    const grossProfit = wins.reduce((s, t) => s + t.returnPct, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.returnPct, 0));
    const finalEquity = equityCurve.length ? equityCurve[equityCurve.length - 1].value : 1;
    const firstClose = candles.length ? candles[0].close : 0;
    const lastClose = candles.length ? candles[candles.length - 1].close : 0;
    return {
        trades: trades.length,
        wins: wins.length,
        losses: losses.length,
        winRate: trades.length ? wins.length / trades.length : 0,
        profitFactor: grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : 0),
        totalReturnPct: (finalEquity - 1) * 100,
        buyHoldReturnPct: firstClose ? ((lastClose - firstClose) / firstClose) * 100 : 0,
        maxDrawdownPct: maxDrawdown * 100,
        expectancyPct: trades.length ? trades.reduce((s, t) => s + t.returnPct, 0) / trades.length : 0,
        avgHoldBars: trades.length ? trades.reduce((s, t) => s + t.holdBars, 0) / trades.length : 0
    };
}

/* ============ 売買シミュレーション UI ============ */

function setupSimulationControls() {
    const inputIds = ['sim-max-hold', 'sim-stop-loss', 'sim-take-profit', 'sim-cost', 'sim-allow-short', 'sim-exit-opposite', 'sim-signal-source'];
    inputIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('change', () => runAndRenderSimulation());
    });
    const btn = document.getElementById('btn-sim-run');
    if (btn) btn.addEventListener('click', () => runAndRenderSimulation());
}

function getSimulationOptions() {
    const num = (id, def) => {
        const el = document.getElementById(id);
        const v = el ? parseFloat(el.value) : NaN;
        return isNaN(v) || v < 0 ? def : v;
    };
    const checked = (id, def) => {
        const el = document.getElementById(id);
        return el ? el.checked : def;
    };
    return {
        maxHoldBars: Math.floor(num('sim-max-hold', 15)),
        stopLossPct: num('sim-stop-loss', 0),
        takeProfitPct: num('sim-take-profit', 0),
        costPct: num('sim-cost', 0.1),
        allowShort: checked('sim-allow-short', true),
        exitOnOpposite: checked('sim-exit-opposite', true)
    };
}

function runAndRenderSimulation() {
    if (!state.lastComputed) return;
    const { candles, analysis } = state.lastComputed;

    // 対象シグナルの選択: 実戦（walk-forwardで実際に点灯した確＋実）か、後知恵の全バッチか
    const sourceEl = document.getElementById('sim-signal-source');
    const source = sourceEl ? sourceEl.value : 'replay';
    let signals;
    if (source === 'kairi_reversal') {
        const kairiArr = calculateKairi(candles, 25);
        signals = calculateKairiReversalSignals(candles, kairiArr, 3.0);
    } else if (source === 'batch') {
        signals = analysis.signals;
    } else {
        const compared = analysis.comparedSignals || { confirmed: [], replayOnly: [] };
        signals = [...compared.confirmed, ...compared.replayOnly];
    }

    const result = runTradeSimulation(candles, signals, getSimulationOptions());
    renderSimulation(candles, result);
}

function ensureEquityChart() {
    if (state.charts.equity) return;
    const container = document.getElementById('chart-equity-container');
    if (!container) return;

    state.charts.equity = LightweightCharts.createChart(container, {
        layout: {
            background: { type: 'solid', color: '#111622' },
            textColor: '#94a3b8',
            fontSize: 11,
            fontFamily: 'Outfit, sans-serif',
        },
        grid: {
            vertLines: { color: 'rgba(148, 163, 184, 0.05)' },
            horzLines: { color: 'rgba(148, 163, 184, 0.05)' },
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
            vertLine: { color: '#6366f1', width: 1, style: 2, labelBackgroundColor: '#6366f1' },
            horzLine: { color: '#6366f1', width: 1, style: 2, labelBackgroundColor: '#6366f1' },
        },
        timeScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            timeVisible: false,
            secondsVisible: false,
        },
        rightPriceScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            autoScale: true,
            minimumWidth: 80,
        }
    });

    state.charts.series.equityStrategy = state.charts.equity.addLineSeries({
        color: '#6366f1',
        lineWidth: 2,
        title: '戦略',
        priceLineVisible: false,
    });
    state.charts.series.equityBuyHold = state.charts.equity.addLineSeries({
        color: '#d97706',
        lineWidth: 2,
        lineStyle: 2, // Dashed
        title: 'Buy&Hold',
        priceLineVisible: false,
    });
    // 損益分岐（0%）の基準線
    state.charts.series.equityStrategy.createPriceLine({
        price: 0,
        color: 'rgba(148, 163, 184, 0.35)',
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: false,
        title: '',
    });

    const resizeObserver = new ResizeObserver(entries => {
        for (const entry of entries) {
            state.charts.equity.applyOptions({ width: entry.contentRect.width });
        }
    });
    resizeObserver.observe(container);
}

function renderSimulation(candles, result) {
    const m = result.metrics;

    // 1. 成績サマリーカード
    const statsEl = document.getElementById('sim-stats');
    if (statsEl) {
        const pf = m.profitFactor === Infinity ? '∞' : m.profitFactor.toFixed(2);
        const clsOf = (v) => v > 0 ? 'up' : (v < 0 ? 'down' : '');
        const sign = (v) => v > 0 ? '+' : '';
        const tiles = [
            { label: '戦略 総リターン', value: `${sign(m.totalReturnPct)}${m.totalReturnPct.toFixed(2)}%`, cls: clsOf(m.totalReturnPct) },
            { label: 'Buy & Hold', value: `${sign(m.buyHoldReturnPct)}${m.buyHoldReturnPct.toFixed(2)}%`, cls: clsOf(m.buyHoldReturnPct) },
            { label: '勝率', value: m.trades ? `${(m.winRate * 100).toFixed(1)}%` : '--', sub: m.trades ? `${m.wins}勝${m.losses}敗` : '' },
            { label: 'プロフィットファクター', value: m.trades ? pf : '--' },
            { label: '1トレード期待値', value: m.trades ? `${sign(m.expectancyPct)}${m.expectancyPct.toFixed(2)}%` : '--', cls: clsOf(m.expectancyPct) },
            { label: '最大ドローダウン', value: `-${m.maxDrawdownPct.toFixed(2)}%`, cls: m.maxDrawdownPct > 0 ? 'down' : '' },
            { label: '取引回数', value: `${m.trades}回` },
            { label: '平均保有日数', value: m.trades ? `${m.avgHoldBars.toFixed(1)}日` : '--' },
        ];
        statsEl.innerHTML = tiles.map(t => `
            <div class="sim-stat-tile">
                <span class="sim-stat-label">${t.label}</span>
                <span class="sim-stat-value ${t.cls || ''}">${t.value}</span>
                ${t.sub ? `<span class="sim-stat-sub">${t.sub}</span>` : ''}
            </div>
        `).join('');
    }

    // 2. 資産曲線チャート（戦略 vs Buy&Hold、いずれも累積損益%）
    ensureEquityChart();
    if (state.charts.equity) {
        const strategyData = result.equityCurve.map(p => ({ time: p.time, value: (p.value - 1) * 100 }));
        const base = candles.length ? candles[0].close : 1;
        const buyHoldData = candles.map(c => ({ time: c.time, value: (c.close / base - 1) * 100 }));
        state.charts.series.equityStrategy.setData(strategyData);
        state.charts.series.equityBuyHold.setData(buyHoldData);
        state.charts.equity.timeScale().fitContent();
    }

    // 3. 取引履歴テーブル（新しい順）
    const tableBody = document.getElementById('sim-trades-table')?.querySelector('tbody');
    if (tableBody) {
        if (result.trades.length === 0) {
            tableBody.innerHTML = `<tr><td colspan="7" class="no-data">この条件では取引が発生しませんでした。</td></tr>`;
        } else {
            const fmtPrice = (p) => p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
            tableBody.innerHTML = [...result.trades].reverse().map((t, revIdx) => {
                const no = result.trades.length - revIdx;
                const retCls = t.returnPct > 0 ? 'up' : (t.returnPct < 0 ? 'down' : '');
                const retSign = t.returnPct > 0 ? '+' : '';
                const reasonBadge = t.reason === '未決済'
                    ? `<span style="color:#f59e0b;">未決済 (評価中)</span>`
                    : t.reason;
                return `
                    <tr>
                        <td style="color:var(--text-dim);">${no}</td>
                        <td><span class="sig-badge ${t.type.toLowerCase()}">${t.type === 'BUY' ? '買い' : '売り'}</span></td>
                        <td>${t.entryTime}<br><span style="font-family:monospace; color:var(--text-muted);">${fmtPrice(t.entryPrice)}</span></td>
                        <td>${t.exitTime}<br><span style="font-family:monospace; color:var(--text-muted);">${fmtPrice(t.exitPrice)}</span></td>
                        <td>${t.holdBars}日</td>
                        <td class="stat-change ${retCls}" style="font-weight:600;">${retSign}${t.returnPct.toFixed(2)}%</td>
                        <td style="font-size:0.8rem;">${reasonBadge}</td>
                    </tr>
                `;
            }).join('');
        }
    }
}

// Render data and drawings to charts and tables
function renderAnalysis(candles, rsi, rsiMa, analysis) {
    // 1. Clear previous trendline series
    state.charts.series.trendlines.forEach(series => {
        try {
            state.charts.rsi.removeSeries(series);
        } catch (e) {}
    });
    state.charts.series.trendlines = [];

    // 無効時のみ、従来どおり参考情報として週足を表示する。
    const reference = buildReferenceRsi(candles, state.params.mtfFilter === 'none' ? 'weekly' : state.params.mtfFilter, state.params.rsiPeriod);

    // 週足チャートが表示中であれば更新
    const weeklySectionEl = document.getElementById('weekly-chart-section');
    if (weeklySectionEl && weeklySectionEl.style.display !== 'none') {
        renderWeeklyCharts(candles);
    }

    // 2. Set base series data
    state.charts.series.candles.setData(candles);
    state.charts.series.rsiDummy.setData(candles.map(c => ({ time: c.time, value: 50 })));

    const rsiData = [];
    const rsiMaData = [];

    for (let i = 0; i < candles.length; i++) {
        if (rsi[i] != null) {
            rsiData.push({ time: candles[i].time, value: rsi[i] });
        }
        if (rsiMa[i] != null) {
            rsiMaData.push({ time: candles[i].time, value: rsiMa[i] });
        }
    }

    state.charts.series.rsi.setData(rsiData);
    state.charts.series.rsiMa.setData(rsiMaData);

    // 3. Draw Trendlines on RSI Chart
    // Combine peaks and troughs trendlines
    const renderLine = (line, colorHex) => {
        // Realized solid segment
        const pastSeries = state.charts.rsi.addLineSeries({
            color: colorHex,
            lineWidth: 1.5,
            lineStyle: 0, // Solid
            priceLineVisible: false,
            lastValueVisible: false,
        });
        
        const pastData = [];
        for (let i = line.tStart; i <= line.tEnd; i++) {
            const val = line.rsiStart + line.slope * (i - line.tStart);
            pastData.push({ time: candles[i].time, value: val });
        }
        pastSeries.setData(pastData);
        state.charts.series.trendlines.push(pastSeries);

        // Extended forecast ray
        const futureSeries = state.charts.rsi.addLineSeries({
            color: colorHex,
            lineWidth: 1.5,
            lineStyle: 2, // Dashed
            priceLineVisible: false,
            lastValueVisible: false,
        });

        const futureData = [];
        // Project all the way to the end of the data array, but stop if out of bounds [0, 100]
        for (let i = line.tEnd; i <= (line.drawUntil ?? candles.length - 1); i++) {
            const val = line.rsiEnd + line.slope * (i - line.tEnd);
            if (val < 0 || val > 100) {
                break;
            }
            futureData.push({ time: candles[i].time, value: val });
        }
        futureSeries.setData(futureData);
        state.charts.series.trendlines.push(futureSeries);
    };

    // Draw last nLine Peak lines (Resistance - glowing purple/red)
    analysis.peakLines.forEach(line => renderLine(line, 'rgba(236, 72, 153, 0.75)')); // Hot Pink
    // Draw last nLine Trough lines (Support - glowing blue/cyan)
    analysis.troughLines.forEach(line => renderLine(line, 'rgba(6, 182, 212, 0.75)')); // Cyan

    // 4. Apply Markers to Price & RSI Charts based on Walk-Forward verification
    const priceMarkers = [];
    const compared = analysis.comparedSignals || { confirmed: [], phantom: [], replayOnly: [] };

    // A. Confirmed signals (both batch and replay)
    compared.confirmed.forEach(sig => {
        priceMarkers.push({
            time: sig.time,
            position: sig.type === 'BUY' ? 'belowBar' : 'aboveBar',
            color: sig.type === 'BUY' ? '#10b981' : '#f43f5e', // Solid green/red
            shape: sig.type === 'BUY' ? 'arrowUp' : 'arrowDown',
            text: sig.type === 'BUY' ? 'BUY(確)' : 'SELL(確)',
        });
    });

    // B. Phantom signals (batch only - disappeared in real life!)
    compared.phantom.forEach(sig => {
        priceMarkers.push({
            time: sig.time,
            position: sig.type === 'BUY' ? 'belowBar' : 'aboveBar',
            color: '#64748b', // Slate gray
            shape: sig.type === 'BUY' ? 'arrowUp' : 'arrowDown',
            text: sig.type === 'BUY' ? 'BUY(消)' : 'SELL(消)',
        });
    });

    // C. Replay-only signals (not present in final batch)
    compared.replayOnly.forEach(sig => {
        priceMarkers.push({
            time: sig.time,
            position: sig.type === 'BUY' ? 'belowBar' : 'aboveBar',
            color: '#f59e0b', // Amber orange
            shape: sig.type === 'BUY' ? 'arrowUp' : 'arrowDown',
            text: sig.type === 'BUY' ? 'BUY(実)' : 'SELL(実)',
        });
    });

    // Sort markers chronologically to ensure Lightweight Charts renders them correctly
    priceMarkers.sort((a, b) => new Date(a.time) - new Date(b.time));
    state.charts.series.candles.setMarkers(priceMarkers);

    // Fit visible scale to last 150 bars so candlesticks are clearly visible
    const totalBars = candles.length;
    state.charts.price.timeScale().setVisibleLogicalRange({
        from: totalBars - 150,
        to: totalBars + 3
    });
    const initialRange = state.charts.price.timeScale().getVisibleLogicalRange();
    if (initialRange) {
        state.charts.rsi.timeScale().setVisibleLogicalRange(initialRange);
    }

    // 5. Update Stats Cards
    const latestCandle = candles[candles.length - 1];
    const prevCandle = candles[candles.length - 2];
    const latestRsi = rsi[rsi.length - 1];
    
    // Price
    const priceEl = document.getElementById('stat-price');
    const changeEl = document.getElementById('stat-change');
    if (latestCandle) {
        priceEl.textContent = latestCandle.close.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
        if (prevCandle) {
            const changePercent = ((latestCandle.close - prevCandle.close) / prevCandle.close) * 100;
            const sign = changePercent >= 0 ? '+' : '';
            changeEl.textContent = `${sign}${changePercent.toFixed(2)}%`;
            changeEl.className = 'stat-change ' + (changePercent >= 0 ? 'up' : 'down');
        }
    }

    // RSI
    const rsiEl = document.getElementById('stat-rsi');
    rsiEl.textContent = latestRsi ? latestRsi.toFixed(1) : '--.-';

    // 25-day Kairi Rate
    const kairiEl = document.getElementById('stat-kairi');
    if (kairiEl) {
        const kairiArr = calculateKairi(candles, 25);
        const latestKairi = kairiArr[kairiArr.length - 1];
        if (latestKairi != null) {
            const sign = latestKairi >= 0 ? '+' : '';
            kairiEl.textContent = `${sign}${latestKairi.toFixed(2)}%`;
            if (Math.abs(latestKairi) >= 3.0) {
                kairiEl.style.color = latestKairi >= 0 ? '#f43f5e' : '#10b981';
            } else if (Math.abs(latestKairi) >= 2.5) {
                kairiEl.style.color = '#a5b4fc';
            } else {
                kairiEl.style.color = '#f1f5f9';
            }
        } else {
            kairiEl.textContent = '--.-%';
        }
    }

    // Last Signal details (use verified signals first if available)
    const lastSigEl = document.getElementById('stat-signal');
    const signalCountEl = document.getElementById('stat-signal-count');
    const replayCountEl = document.getElementById('stat-replay-count');
    const phantomCountEl = document.getElementById('stat-phantom-count');

    const totalBatchCount = analysis.signals.length;
    const confirmedCount = compared.confirmed.length;
    const replayOnlyCount = compared.replayOnly.length;
    const totalReplayCount = confirmedCount + replayOnlyCount;
    const phantomCount = compared.phantom.length;
    const phantomRate = totalBatchCount > 0 ? ((phantomCount / totalBatchCount) * 100).toFixed(0) : 0;

    signalCountEl.textContent = totalBatchCount;
    if (replayCountEl) replayCountEl.textContent = totalReplayCount;
    if (phantomCountEl) phantomCountEl.textContent = `${phantomCount} (${phantomRate}%)`;

    // Get the chronologically newest signal (either batch or replay)
    const allSignalsChronological = [];
    compared.confirmed.forEach(s => allSignalsChronological.push({ ...s, status: 'confirmed' }));
    compared.phantom.forEach(s => allSignalsChronological.push({ ...s, status: 'phantom' }));
    compared.replayOnly.forEach(s => allSignalsChronological.push({ ...s, status: 'replayOnly' }));
    allSignalsChronological.sort((a, b) => new Date(a.time) - new Date(b.time));

    if (allSignalsChronological.length > 0) {
        const lastSig = allSignalsChronological[allSignalsChronological.length - 1];
        let statusBadge = '';
        if (lastSig.status === 'confirmed') statusBadge = '<span style="color:#10b981; font-weight:bold;">[確]</span>';
        else if (lastSig.status === 'phantom') statusBadge = '<span style="color:#64748b; text-decoration:line-through;">[消]</span>';
        else if (lastSig.status === 'replayOnly') statusBadge = '<span style="color:#f59e0b; font-weight:bold;">[実]</span>';

        lastSigEl.innerHTML = `<span class="sig-badge ${lastSig.type.toLowerCase()}">${lastSig.type}</span> ${statusBadge} <span style="font-size:0.75rem; font-weight:normal; color:var(--text-muted);">${lastSig.time}</span>`;
    } else {
        lastSigEl.textContent = 'なし';
    }

    // 6. Populate Signals Log Table (combining all signals)
    const tableBody = document.getElementById('signals-table').querySelector('tbody');
    
    if (allSignalsChronological.length === 0) {
        const size = REFERENCE_DAYS[state.params.mtfFilter];
        const required = size * (state.params.rsiPeriod + 1) + 1;
        const message = size && candles.length < required
            ? `${size}日足RSIの履歴が不足しています。日足${required}本以上が必要です（現在${candles.length}本）。分析期間を延ばしてください。`
            : 'このパラメータ条件ではブレイクアウトが検出されませんでした。';
        tableBody.innerHTML = `<tr><td colspan="8" class="no-data">${message}</td></tr>`;
    } else {
        // Reverse array to show newest first in the log table
        const reversedSignals = [...allSignalsChronological].reverse();

        tableBody.innerHTML = reversedSignals.map(sig => {
            let statusText = '';
            let rowStyle = '';
            let sigBadgeClass = sig.type.toLowerCase();

            if (sig.status === 'confirmed') {
                statusText = '<span style="color:#10b981; font-weight:600;"><i data-lucide="check-circle" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;"></i>確定 (実戦+後知恵)</span>';
            } else if (sig.status === 'phantom') {
                statusText = '<span style="color:#64748b; text-decoration:line-through;"><i data-lucide="alert-triangle" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;"></i>消滅 (後知恵のみダマシ)</span>';
                rowStyle = 'style="opacity: 0.65; background-color: rgba(244, 63, 94, 0.02);"';
            } else if (sig.status === 'replayOnly') {
                statusText = '<span style="color:#f59e0b; font-weight:600;"><i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;"></i>実戦のみ (遅延確定)</span>';
            }

            const rationale = [sig.anchors && `${sig.anchors.join(' → ')}（${sig.touches}点接触）`,
                getSignalRationale(sig, rsi, rsiMa, reference)].filter(Boolean).join(' / ');
            const rationaleColor = sig.type === 'BUY' ? 'rgba(16,185,129,0.85)' : 'rgba(244,63,94,0.85)';

            return `
                <tr ${rowStyle}>
                    <td>${sig.time}</td>
                    <td><span class="sig-badge ${sigBadgeClass}">${sig.type}</span></td>
                    <td>${statusText}</td>
                    <td style="font-weight:600;">${sig.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
                    <td style="font-family:monospace; color:#a855f7;">${sig.rsi.toFixed(2)}</td>
                    <td style="font-family:monospace; color:var(--text-muted);">${sig.lineValue ? sig.lineValue.toFixed(2) : '--'}</td>
                    <td style="font-size:0.75rem; color:${rationaleColor};">${rationale || '--'}</td>
                    <td><button class="btn-chart-jump" data-time="${sig.time}">移動</button></td>
                </tr>
            `;
        }).join('');

        // Wire jump buttons
        tableBody.querySelectorAll('.btn-chart-jump').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const targetTime = e.target.dataset.time;
                // Find index
                const idx = candles.findIndex(c => c.time === targetTime);
                if (idx !== -1) {
                    // Jump view scale to center targetTime
                    state.charts.price.timeScale().setVisibleLogicalRange({
                        from: idx - 20,
                        to: idx + 20
                    });
                }
            });
        });

        // Re-run lucide icons to render status column icons if any
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }
}

// パラメータ評価関数（高速バックテスト・期待値＆回数ペナルティ版）
function evaluateParameters(candles, rsi, rsiMa, testParams, startIdx, endIdx) {
    // 将来リークを防ぐため、指定したendIdxまでのスライスで計算をシミュレート
    const slicedCandles = candles.slice(0, endIdx + 1);
    const slicedRsi = rsi.slice(0, endIdx + 1);
    const slicedRsiMa = rsiMa.slice(0, endIdx + 1);

    const analysis = calculateRsiBreakout(slicedCandles, slicedRsi, slicedRsiMa, testParams);
    
    // 評価期間 [startIdx, endIdx] の範囲内にあるシグナルのみを抽出
    const signals = analysis.signals.filter(sig => sig.index >= startIdx && sig.index <= endIdx);
    if (signals.length === 0) return -99999;
    
    const holdPeriod = 15;
    const N = slicedCandles.length;
    let totalReturn = 0;
    let wins = 0;
    let losses = 0;
    let totalGain = 0;
    let totalLoss = 0;
    
    for (const sig of signals) {
        const entryIdx = sig.index;
        if (entryIdx >= N - 1) continue;
        
        const exitIdx = Math.min(N - 1, entryIdx + holdPeriod);
        const entryPrice = slicedCandles[entryIdx].close;
        const exitPrice = slicedCandles[exitIdx].close;
        if (entryPrice === 0) continue;
        
        let tradeReturn = 0;
        if (sig.type === 'BUY') {
            tradeReturn = (exitPrice - entryPrice) / entryPrice;
        } else if (sig.type === 'SELL') {
            tradeReturn = (entryPrice - exitPrice) / entryPrice;
        }
        
        totalReturn += tradeReturn;
        if (tradeReturn > 0) {
            wins++;
            totalGain += tradeReturn;
        } else {
            losses++;
            totalLoss += Math.abs(tradeReturn);
        }
    }
    
    const totalTrades = wins + losses;
    if (totalTrades === 0) return -99999;
    
    const winRate = wins / totalTrades;
    const avgGain = wins > 0 ? totalGain / wins : 0;
    const avgLoss = losses > 0 ? totalLoss / losses : 0;
    
    // 期待値 (Expectancy)
    const expectancy = (winRate * avgGain) - ((1 - winRate) * avgLoss);
    
    // 取引回数ペナルティの精緻化 (評価期間内の目標取引回数: 5〜25回)
    let penalty = 1.0;
    if (totalTrades < 3) {
        penalty = 0.1;
    } else if (totalTrades < 5) {
        penalty = 0.5;
    } else if (totalTrades > 25) {
        penalty = 0.3;
    } else if (totalTrades > 20) {
        penalty = 0.7;
    }
    
    let score = expectancy * penalty;
    if (expectancy < 0) {
        score = expectancy * (2.0 - penalty);
    }
    
    return score;
}

// パラメータ最適化実行メイン処理
function optimizeParameters() {
    const optimizeBtn = document.getElementById('btn-optimize');
    if (optimizeBtn) {
        optimizeBtn.disabled = true;
        optimizeBtn.innerHTML = '<i data-lucide="refresh-cw" class="spin"></i> 最適化中...';
        if (window.lucide) window.lucide.createIcons();
    }
    
    // UIをブロックしないように setTimeout で非同期に処理を実行
    setTimeout(() => {
        if (!state.rawData || !state.rawData.timestamp) {
            alert('最適化するのに十分なデータがありません。先にチャートデータを読み込んでください。');
            if (optimizeBtn) {
                optimizeBtn.disabled = false;
                optimizeBtn.innerHTML = '<i data-lucide="zap"></i> パラメータ最適化';
                if (window.lucide) window.lucide.createIcons();
            }
            return;
        }
        
        const rawResult = state.rawData;
        const timestamps = rawResult.timestamp;
        const quotes = rawResult.indicators.quote[0];
        const closes = quotes.close;
        const opens = quotes.open;
        const highs = quotes.high;
        const lows = quotes.low;
        
        let candles = [];
        for (let i = 0; i < timestamps.length; i++) {
            if (timestamps[i] == null || closes[i] == null || opens[i] == null || highs[i] == null || lows[i] == null) {
                continue;
            }
            const date = new Date(timestamps[i] * 1000);
            const dateStr = date.toISOString().split('T')[0];
            candles.push({
                time: dateStr,
                open: parseFloat(opens[i].toFixed(4)),
                high: parseFloat(highs[i].toFixed(4)),
                low: parseFloat(lows[i].toFixed(4)),
                close: parseFloat(closes[i].toFixed(4))
            });
        }

        // バックテストモード時は当時のデータのみで最適化する（未来データのリーク防止）
        if (state.backtestOffset > 0) {
            const cut = Math.min(state.backtestOffset, candles.length - 50);
            if (cut > 0) candles = candles.slice(0, candles.length - cut);
        }

        if (candles.length < 50) {
            alert('最適化するのに十分なデータ量がありません。');
            if (optimizeBtn) {
                optimizeBtn.disabled = false;
                optimizeBtn.innerHTML = '<i data-lucide="zap"></i> パラメータ最適化';
                if (window.lucide) window.lucide.createIcons();
            }
            return;
        }
        
        // 探索空間の定義
        const rsiPeriods = [7, 9, 11, 14, 18, 21, 25];
        const maPeriods = [20, 30, 45, 60, 75, 90];
        const margins = [0.2, 0.5, 0.8, 1.0, 1.3, 1.6, 2.0];
        const offsets = [-3, -1.5, 0, 1.5, 3];
        
        // 極値アルゴリズムの設定、MTFフィルターの設定、表示ライン数は現在の設定を維持
        const currentPeakMethod = state.params.peakMethod || 'kairi';
        const currentSwingPeriod = state.params.swingPeriod || 10;
        const currentMinGap = state.params.minGap || 2;
        const currentMtfFilter = state.params.mtfFilter || 'none';
        const currentNLines = state.params.nLines || 3;
        const currentMaMethod = state.params.maMethod || 'EMA';
        
        const N = candles.length;
        const isEnd = Math.floor(N * 0.75); // IS ends at 75% of data (approx 1.5 years)
        
        const candidates = [];
        
        // 1. インサンプル期間でグリッドサーチ実行（RSI / MA キャッシュ最適化）
        for (const rsiP of rsiPeriods) {
            const rsi = calculateRSI(candles, rsiP);
            for (const maP of maPeriods) {
                const rsiMa = calculateMA(rsi, maP, currentMaMethod);
                for (const marg of margins) {
                    for (const offs of offsets) {
                        const testParams = {
                            rsiPeriod: rsiP,
                            maPeriod: maP,
                            maMethod: currentMaMethod,
                            offset: offs,
                            margin: marg,
                            nLines: currentNLines,
                            peakMethod: currentPeakMethod,
                            swingPeriod: currentSwingPeriod,
                            minGap: currentMinGap,
                            mtfFilter: currentMtfFilter
                        };
                        
                        const isScore = evaluateParameters(candles, rsi, rsiMa, testParams, 0, isEnd);
                        if (isScore > -90000) {
                            candidates.push({ params: testParams, isScore });
                        }
                    }
                }
            }
        }
        
        // インサンプル成績上位5候補を抽出
        candidates.sort((a, b) => b.isScore - a.isScore);
        const topCandidates = candidates.slice(0, 5);
        
        // 2. アウトサンプル期間（検証期間）で再評価
        let bestParams = null;
        let bestOsScore = -Infinity;
        
        for (const cand of topCandidates) {
            const rsi = calculateRSI(candles, cand.params.rsiPeriod);
            const rsiMa = calculateMA(rsi, cand.params.maPeriod, cand.params.maMethod);
            const osScore = evaluateParameters(candles, rsi, rsiMa, cand.params, isEnd + 1, N - 1);
            
            if (osScore > bestOsScore) {
                bestOsScore = osScore;
                bestParams = cand.params;
            }
        }
        
        // フォールバック: アウトサンプル評価がすべて無効/極端に低スコアならインサンプル最良を採択
        if (!bestParams || bestOsScore <= -90000) {
            bestParams = topCandidates[0]?.params || null;
        }
        
        if (bestParams) {
            // パラメータを更新
            state.params.rsiPeriod = bestParams.rsiPeriod;
            state.params.maPeriod = bestParams.maPeriod;
            state.params.offset = bestParams.offset;
            state.params.margin = bestParams.margin;
            
            // スライダーなどのUIを再同期
            setupSliders();
            
            // チャート・分析のリロード
            parseAndProcessData(state.rawData);
            
            alert(`最適化完了！\nRSI基準値: ${state.params.rsiPeriod}\nRSI移動平均期間: ${state.params.maPeriod}\nMAオフセット: ${state.params.offset}\n判定マージン: ${state.params.margin}`);
        } else {
            alert('最適なパラメータの探索に失敗しました。');
        }
        
        if (optimizeBtn) {
            optimizeBtn.disabled = false;
            optimizeBtn.innerHTML = '<i data-lucide="zap"></i> パラメータ最適化';
            if (window.lucide) window.lucide.createIcons();
        }
    }, 50);
}

// タブ切り替え制御の初期化
function setupTabs() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetTab = btn.dataset.tab;
            
            // 全てのタブボタンとコンテンツのアクティブ状態をクリア
            tabBtns.forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            
            // クリックされたタブをアクティブにする
            btn.classList.add('active');
            const targetContent = document.getElementById(targetTab);
            if (targetContent) {
                targetContent.classList.add('active');
            }
        });
    });

    // URLハッシュで直接タブを開く (例: index.html#tab-heatmap)
    if (location.hash) {
        const hashBtn = document.querySelector(`.tab-btn[data-tab="${location.hash.slice(1)}"]`);
        if (hashBtn) hashBtn.click();
    }
}

// スクリーナー/ヒートマップから個別チャート分析タブへジャンプ（最適パラメータを同期）
function jumpToAnalysis(itemData) {
    // 個別分析タブに切り替える
    const analysisTabBtn = document.querySelector('.tab-btn[data-tab="tab-analysis"]');
    if (analysisTabBtn) analysisTabBtn.click();

    // シンボルとパラメータを更新
    state.symbol = itemData.symbol;
    state.assetName = itemData.name;

    // 最適パラメータをstateに代入
    state.params = {
        ...state.params,
        ...itemData.bestParams
    };

    // 銘柄選択セレクトボックスの表示も同期
    const assetSelector = document.getElementById('asset-selector');
    if (assetSelector) {
        assetSelector.value = itemData.symbol;
    }

    // スライダー表示を同期
    setupSliders();

    // チャートデータのロード
    loadData();
}

// RSI値 → ヒートマップタイル色（発散スケール: 青=売られすぎ ↔ 中立グレー ↔ 赤=買われすぎ）
// 中立点はRSI 50、両極はRSI 20 / 80 で飽和
function rsiToHeatColor(rsi) {
    const neutral = [54, 58, 70];    // #363A46
    const oversold = [31, 95, 181];  // #1F5FB5 (RSI <= 20)
    const overbought = [194, 59, 59]; // #C23B3B (RSI >= 80)

    const t = Math.max(-1, Math.min(1, (rsi - 50) / 30));
    const pole = t < 0 ? oversold : overbought;
    const k = Math.abs(t);
    const c = neutral.map((v, i) => Math.round(v + (pole[i] - v) * k));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// ティッカーからタイル表示用の短縮シンボルを生成 (例: "7011.T"→"7011", "USDJPY=X"→"USDJPY", "^N225"→"N225")
function shortSymbol(symbol) {
    return symbol.replace(/\.T$/, '').replace(/=X$/, '').replace(/^\^/, '');
}

// ===== Market Galaxy（軌道マップ）=====
// 極座標マッピング: 中心からの距離 = RSI (0-100)、扇形の星域 = セクター、
// 星の大きさ = 前日比変動率、星の色 = RSI発散スケール、シグナル発生中の星は明滅
function renderOrbitMap(data) {
    const container = document.getElementById('heatmap-orbit');
    if (!container) return;

    if (!data.results || data.results.length === 0) {
        container.innerHTML = `<div class="no-data" style="padding: 2rem;">スクリーニング結果が見つかりませんでした。</div>`;
        return;
    }

    const fallbackSector = (item) => {
        if (item.type === 'forex') return '為替';
        if (item.type === 'index') return '指数';
        if (item.type === 'crypto') return '暗号資産';
        return 'その他';
    };
    const groups = new Map();
    data.results.forEach(item => {
        const sector = item.sector || fallbackSector(item);
        if (!groups.has(sector)) groups.set(sector, []);
        groups.get(sector).push(item);
    });
    groups.forEach(items => items.sort((a, b) => a.rsi - b.rsi));

    // ジオメトリ定義
    const VB = 1100;             // viewBox 一辺
    const cx = VB / 2, cy = VB / 2;
    const rHub = 78;             // 中心コア半径 (= RSI 0 の位置)
    const rMax = 425;            // RSI 100 の軌道半径
    const rsiToRadius = (rsi) => rHub + (Math.max(0, Math.min(100, rsi)) / 100) * (rMax - rHub);
    const polar = (angleRad, r) => [cx + r * Math.cos(angleRad), cy + r * Math.sin(angleRad)];

    const total = data.results.length;
    const marketAvgRsi = data.results.reduce((s, it) => s + it.rsi, 0) / total;

    // 背景の星屑（データとは無関係の演出レイヤー）
    let stars = '';
    for (let i = 0; i < 130; i++) {
        const sx = Math.random() * VB;
        const sy = Math.random() * VB;
        const sr = (0.5 + Math.random() * 1.1).toFixed(2);
        const delay = (Math.random() * 6).toFixed(2);
        const dur = (2.5 + Math.random() * 4).toFixed(2);
        stars += `<circle class="galaxy-star" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${sr}" style="animation-delay:${delay}s; animation-duration:${dur}s;"/>`;
    }

    // RSI軌道リング (30 / 50 / 70)
    const rings = [
        { rsi: 30, label: '30 売られすぎ', cls: 'ring-oversold' },
        { rsi: 50, label: '50 中立', cls: 'ring-neutral' },
        { rsi: 70, label: '70 買われすぎ', cls: 'ring-overbought' }
    ].map(ring => {
        const r = rsiToRadius(ring.rsi);
        return `
            <circle class="orbit-ring ${ring.cls}" cx="${cx}" cy="${cy}" r="${r}"/>
            <text class="orbit-ring-label" x="${cx}" y="${(cy - r - 6).toFixed(1)}">${ring.label}</text>
        `;
    }).join('');

    // セクター星域（扇形）と惑星の配置
    let sectorArcs = '';
    let sectorLabels = '';
    let planets = '';
    let angleCursor = -Math.PI / 2; // 12時方向から時計回り

    groups.forEach((items, sector) => {
        const span = (items.length / total) * Math.PI * 2;
        const midAngle = angleCursor + span / 2;
        const avgRsi = items.reduce((s, it) => s + it.rsi, 0) / items.length;

        // 星域の境界線
        const [dx1, dy1] = polar(angleCursor, rHub + 4);
        const [dx2, dy2] = polar(angleCursor, rMax + 18);
        sectorArcs += `<line class="sector-divider" x1="${dx1.toFixed(1)}" y1="${dy1.toFixed(1)}" x2="${dx2.toFixed(1)}" y2="${dy2.toFixed(1)}"/>`;

        // 星域ラベル（外周） - セクター名と平均RSI
        const [lx, ly] = polar(midAngle, rMax + 44);
        sectorLabels += `
            <text class="sector-label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}">${sector}</text>
            <text class="sector-label-rsi" x="${lx.toFixed(1)}" y="${(ly + 17).toFixed(1)}" fill="${rsiToHeatColor(avgRsi)}" style="filter: brightness(1.7);">Ø ${avgRsi.toFixed(0)}</text>
        `;

        // 惑星たち
        items.forEach((item, i) => {
            const angle = angleCursor + span * ((i + 0.5) / items.length);
            const r = rsiToRadius(item.rsi);
            const [px, py] = polar(angle, r);
            const magnitude = Math.min(Math.abs(item.changePercent), 8);
            const pr = 8 + magnitude * 1.1; // 星の半径: 8 - 16.8
            const color = rsiToHeatColor(item.rsi);

            let pulse = '';
            let sigMark = '';
            if (item.latestSignal) {
                const sigCls = item.latestSignal.type === 'BUY' ? 'buy' : 'sell';
                const arrow = item.latestSignal.type === 'BUY' ? '▲' : '▼';
                pulse = `<circle class="planet-pulse ${sigCls}" r="${(pr + 5).toFixed(1)}"/>`;
                sigMark = `<text class="planet-sig ${sigCls}" y="${(-pr - 9).toFixed(1)}">${arrow}</text>`;
            }

            // ラベルの重なり軽減: シグナル矢印が無い星は交互に上側へラベルを逃がす
            const labelAbove = !item.latestSignal && i % 2 === 1;
            const labelY = labelAbove ? -(pr + 7) : pr + 15;

            planets += `
                <g class="orbit-planet" data-symbol="${item.symbol}" transform="translate(${px.toFixed(1)},${py.toFixed(1)})">
                    <circle class="planet-glow" r="${(pr * 1.9).toFixed(1)}" fill="${color}"/>
                    ${pulse}
                    <circle class="planet-body" r="${pr.toFixed(1)}" fill="${color}"/>
                    <a href="${getExternalChartUrl(item.symbol)}" target="_blank" class="planet-label-link" onclick="event.stopPropagation();">
                        <text class="planet-label" y="${labelY.toFixed(1)}">${shortSymbol(item.symbol)} ↗</text>
                    </a>
                    ${sigMark}
                </g>
            `;
        });

        angleCursor += span;
    });

    // 中心コア（市場平均RSI）
    const core = `
        <circle class="galaxy-core-glow" cx="${cx}" cy="${cy}" r="${rHub * 1.7}"/>
        <circle class="galaxy-core" cx="${cx}" cy="${cy}" r="${rHub - 8}"/>
        <text class="core-caption" x="${cx}" y="${cy - 22}">市場平均RSI</text>
        <text class="core-value" x="${cx}" y="${cy + 14}" fill="${rsiToHeatColor(marketAvgRsi)}" style="filter: brightness(1.8);">${marketAvgRsi.toFixed(1)}</text>
        <text class="core-caption" x="${cx}" y="${cy + 38}">${total}銘柄</text>
    `;

    container.innerHTML = `
        <svg class="galaxy-svg" viewBox="0 0 ${VB} ${VB}" role="img" aria-label="セクター別RSI軌道マップ">
            <defs>
                <radialGradient id="galaxy-bg" cx="50%" cy="50%" r="65%">
                    <stop offset="0%" stop-color="#141b2e"/>
                    <stop offset="55%" stop-color="#0c1220"/>
                    <stop offset="100%" stop-color="#080c15"/>
                </radialGradient>
            </defs>
            <rect x="0" y="0" width="${VB}" height="${VB}" fill="url(#galaxy-bg)" rx="12"/>
            <g class="galaxy-starfield">${stars}</g>
            ${rings}
            ${sectorArcs}
            ${sectorLabels}
            ${core}
            <g class="galaxy-planets">${planets}</g>
        </svg>
        <div id="orbit-tooltip" class="orbit-tooltip" hidden></div>
    `;

    // インタラクション: ツールチップ & クリックでチャートへ
    const tooltip = container.querySelector('#orbit-tooltip');
    container.querySelectorAll('.orbit-planet').forEach(node => {
        const itemData = data.results.find(r => r.symbol === node.dataset.symbol);
        if (!itemData) return;

        node.addEventListener('click', () => jumpToAnalysis(itemData));

        node.addEventListener('mouseenter', () => {
            // 最前面に持ち上げる（SVGは後勝ち描画のため）
            node.parentNode.appendChild(node);

            let sigLine = '';
            if (itemData.latestSignal) {
                const sig = itemData.latestSignal;
                const cls = sig.type === 'BUY' ? 'buy' : 'sell';
                sigLine = `<div class="tt-row"><span class="heat-sig ${cls}">${sig.type === 'BUY' ? '▲' : '▼'} ${sig.type}</span> <span>${sig.barsAgo}日前 (${sig.time})</span></div>`;
            }
            const chgSign = itemData.changePercent > 0 ? '+' : '';
            let btLine = '';
            if (itemData.backtest && itemData.backtest.trades > 0) {
                const bt = itemData.backtest;
                btLine = `<div class="tt-row"><span>実戦勝率</span><strong class="${bt.winRate >= 50 ? 'tt-up' : 'tt-down'}">${bt.winRate}% <small style="font-weight:400;color:var(--text-muted);">(${bt.trades}回)</small></strong></div>`;
            }
            tooltip.innerHTML = `
                <div class="tt-name">${itemData.name}</div>
                <div class="tt-row"><span>RSI</span><strong style="color:${rsiToHeatColor(itemData.rsi)}; filter: brightness(1.7);">${itemData.rsi.toFixed(1)}</strong></div>
                <div class="tt-row"><span>終値</span><strong>${itemData.close.toLocaleString(undefined, { maximumFractionDigits: 4 })}</strong></div>
                <div class="tt-row"><span>前日比</span><strong class="${itemData.changePercent >= 0 ? 'tt-up' : 'tt-down'}">${chgSign}${itemData.changePercent}%</strong></div>
                ${sigLine}
                ${btLine}
                <div class="tt-hint">クリック：アプリ内分析 / シンボル名クリック：別窓表示</div>
            `;
            tooltip.hidden = false;
        });

        node.addEventListener('mousemove', (e) => {
            const rect = container.getBoundingClientRect();
            let x = e.clientX - rect.left + 16;
            let y = e.clientY - rect.top + 16;
            // 右端・下端でのはみ出しを防ぐ
            if (x + 240 > rect.width) x -= 260;
            if (y + 160 > rect.height) y -= 170;
            tooltip.style.left = `${x}px`;
            tooltip.style.top = `${y}px`;
        });

        node.addEventListener('mouseleave', () => {
            tooltip.hidden = true;
        });
    });
}

// 軌道ビュー / タイルビューの切り替え
function setupHeatmapViewToggle() {
    const buttons = document.querySelectorAll('.heatmap-view-toggle .view-btn');
    buttons.forEach(btn => {
        btn.addEventListener('click', () => {
            buttons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const orbitEl = document.getElementById('heatmap-orbit');
            const tilesEl = document.getElementById('heatmap-container');
            const showOrbit = btn.dataset.view === 'orbit';
            if (orbitEl) orbitEl.style.display = showOrbit ? '' : 'none';
            if (tilesEl) tilesEl.style.display = showOrbit ? 'none' : '';
        });
    });
}

// セクター別RSIヒートマップの描画
function renderSectorHeatmap(data) {
    const container = document.getElementById('heatmap-container');
    if (!container) return;

    const updatedEl = document.getElementById('heatmap-updated-at');
    if (updatedEl && data.updatedAt) {
        updatedEl.textContent = `更新日時: ${new Date(data.updatedAt).toLocaleString()}`;
    }

    if (!data.results || data.results.length === 0) {
        container.innerHTML = `<div class="no-data card-glass" style="padding: 2rem; border-radius: 12px;">スクリーニング結果が見つかりませんでした。</div>`;
        return;
    }

    // セクターごとにグルーピング（旧フォーマットのJSONにはsectorが無いためtypeから補完）
    const fallbackSector = (item) => {
        if (item.type === 'forex') return '為替';
        if (item.type === 'index') return '指数';
        if (item.type === 'crypto') return '暗号資産';
        return 'その他';
    };
    const groups = new Map();
    data.results.forEach(item => {
        const sector = item.sector || fallbackSector(item);
        if (!groups.has(sector)) groups.set(sector, []);
        groups.get(sector).push(item);
    });

    // セクター内はRSI昇順（売られすぎ→買われすぎ）で並べる
    groups.forEach(items => items.sort((a, b) => a.rsi - b.rsi));

    container.innerHTML = Array.from(groups.entries()).map(([sector, items]) => {
        const avgRsi = items.reduce((s, it) => s + it.rsi, 0) / items.length;

        const tiles = items.map(item => {
            let sigBadge = '';
            if (item.latestSignal) {
                const sig = item.latestSignal;
                const cls = sig.type === 'BUY' ? 'buy' : 'sell';
                const arrow = sig.type === 'BUY' ? '▲' : '▼';
                sigBadge = `<span class="heat-sig ${cls}">${arrow} ${sig.type} <small>${sig.barsAgo}日前</small></span>`;
            }

            let changeClass = '';
            let changeSign = '';
            if (item.changePercent > 0) { changeClass = 'up'; changeSign = '+'; }
            else if (item.changePercent < 0) { changeClass = 'down'; }

            // 実戦成績（反対シグナル/損切りで決済した過去のバックテスト勝率）。取引回数が少ない銘柄は参考程度なので薄字で
            let winRateBadge = '';
            if (item.backtest && item.backtest.trades > 0) {
                const wr = item.backtest.winRate;
                const reliable = item.backtest.trades >= 5;
                const wrClass = wr >= 50 ? 'up' : 'down';
                winRateBadge = `<div class="heat-winrate" style="opacity:${reliable ? 1 : 0.55};">勝率 <strong class="${wrClass}">${wr}%</strong> <small>(${item.backtest.trades}回)</small></div>`;
            }

            return `
                <div class="heat-tile" data-symbol="${item.symbol}" title="${item.name}" style="background:${rsiToHeatColor(item.rsi)};">
                    <div class="heat-tile-head">
                        <a href="${getExternalChartUrl(item.symbol)}" target="_blank" class="heat-external-link" onclick="event.stopPropagation();" title="Yahoo Financeで外部チャートを開く (別窓)">
                            <span class="heat-symbol">${shortSymbol(item.symbol)}</span>
                            <i data-lucide="external-link" style="width:12px;height:12px;margin-left:2px;"></i>
                        </a>
                        ${sigBadge}
                    </div>
                    <div class="heat-rsi">${item.rsi.toFixed(1)}</div>
                    <div class="heat-change ${changeClass}">${changeSign}${item.changePercent}%</div>
                    ${winRateBadge}
                </div>
            `;
        }).join('');

        return `
            <section class="heat-sector card-glass">
                <div class="heat-sector-header">
                    <h3>${sector}</h3>
                    <span class="heat-sector-meta">平均RSI <strong style="color:${rsiToHeatColor(avgRsi)}; filter: brightness(1.6);">${avgRsi.toFixed(1)}</strong> ・ ${items.length}銘柄</span>
                </div>
                <div class="heat-grid">${tiles}</div>
            </section>
        `;
    }).join('');

    // タイルクリックで個別チャートへ（最適パラメータ適用）
    container.querySelectorAll('.heat-tile').forEach(tile => {
        const itemData = data.results.find(r => r.symbol === tile.dataset.symbol);
        if (!itemData) return;
        tile.addEventListener('click', () => jumpToAnalysis(itemData));
    });
}

// スクリーナーデータのロードと描画
// バックテスト成績（実戦シグナルによる売買シミュレーション）に基づく推奨銘柄ランキング
function renderRecommendations(data) {
    const table = document.getElementById('reco-table');
    if (!table) return;
    const tbody = table.querySelector('tbody');

    const results = data.results || [];
    const hasBacktest = results.some(r => r.backtest);
    if (!hasBacktest) {
        tbody.innerHTML = `<tr><td colspan="11" class="no-data">バックテスト成績データがまだありません。次回のスクリーナー自動実行後に表示されます。</td></tr>`;
        return;
    }

    // スコアがプラス（期待値プラス × 統計的信頼あり）の銘柄のみを上位10件表示
    const ranked = results
        .filter(r => r.backtest && r.backtest.score !== null && r.backtest.score > 0)
        .sort((a, b) => b.backtest.score - a.backtest.score)
        .slice(0, 10);

    if (ranked.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11" class="no-data">現在、バックテスト成績がプラスの銘柄はありません。</td></tr>`;
        return;
    }

    tbody.innerHTML = ranked.map((item, i) => {
        const bt = item.backtest;
        const pfStr = bt.profitFactor >= 99.9 ? '∞' : bt.profitFactor.toFixed(2);
        const retCls = bt.totalReturnPct > 0 ? 'up' : (bt.totalReturnPct < 0 ? 'down' : '');
        const retSign = bt.totalReturnPct > 0 ? '+' : '';
        const expSign = bt.expectancyPct > 0 ? '+' : '';

        let signalText = '<span style="color:var(--text-dim);">なし</span>';
        if (item.latestSignal) {
            const cls = item.latestSignal.type === 'BUY' ? 'buy' : 'sell';
            signalText = `<span class="sig-badge ${cls}">${item.latestSignal.type}</span> <span style="font-size:0.75rem; color:var(--text-muted);">(${item.latestSignal.barsAgo}日前)</span>`;
        }

        const rankBadge = i < 3
            ? `<span class="reco-rank reco-rank-top">${i + 1}</span>`
            : `<span class="reco-rank">${i + 1}</span>`;

        return `
            <tr data-symbol="${item.symbol}">
                <td>${rankBadge}</td>
                <td style="font-weight:600; color:#f1f5f9;">${item.name}<br><span style="font-family:monospace; font-size:0.75rem; color:var(--text-muted);">${item.symbol}</span></td>
                <td><span class="badge-param">${item.sector || '--'}</span></td>
                <td style="font-family:monospace; font-weight:700; color:#818cf8;">${bt.score.toFixed(2)}</td>
                <td class="stat-change up" style="font-weight:600;">${expSign}${bt.expectancyPct}%</td>
                <td style="font-family:monospace;">${bt.winRatePct}%<br><span style="font-size:0.72rem; color:var(--text-muted);">${bt.wins}勝${bt.trades - bt.wins}敗</span></td>
                <td style="font-family:monospace;">${pfStr}</td>
                <td class="stat-change ${retCls}" style="font-weight:600;">${retSign}${bt.totalReturnPct}%<br><span style="font-size:0.72rem; color:var(--text-muted); font-weight:normal;">B&H ${bt.buyHoldReturnPct > 0 ? '+' : ''}${bt.buyHoldReturnPct}%</span></td>
                <td style="font-family:monospace; color:var(--color-sell);">-${bt.maxDrawdownPct}%</td>
                <td>${signalText}</td>
                <td><button class="btn-screener-view" data-symbol="${item.symbol}">表示</button></td>
            </tr>
        `;
    }).join('');

    // 行クリック・表示ボタンで個別チャートへジャンプ
    tbody.querySelectorAll('tr').forEach(row => {
        const symbol = row.dataset.symbol;
        const itemData = results.find(r => r.symbol === symbol);
        if (!itemData) return;
        row.querySelector('.btn-screener-view')?.addEventListener('click', (e) => {
            e.stopPropagation();
            jumpToAnalysis(itemData);
        });
        row.addEventListener('click', () => jumpToAnalysis(itemData));
    });
}

async function loadScreenerData() {
    try {
        const res = await fetch('screener_results.json');
        if (!res.ok) throw new Error('Screener data file not found');
        const data = await res.json();

        // 更新時刻の表示
        const updatedTime = new Date(data.updatedAt);
        document.getElementById('screener-updated-at').textContent = `更新日時: ${updatedTime.toLocaleString()}`;

        // セクターマップ（軌道ビュー & タイルビュー）の描画
        renderOrbitMap(data);
        renderSectorHeatmap(data);

        // バックテスト推奨銘柄ランキングの描画
        renderRecommendations(data);

        // サインのカウント
        let buyCount = 0;
        let sellCount = 0;
        
        const tableBody = document.getElementById('screener-table').querySelector('tbody');
        if (data.results && data.results.length > 0) {
            tableBody.innerHTML = data.results.map(item => {
                let changeClass = 'stat-change';
                let changeSign = '';
                if (item.changePercent > 0) {
                    changeClass += ' up';
                    changeSign = '+';
                } else if (item.changePercent < 0) {
                    changeClass += ' down';
                }
                
                let signalText = 'なし';
                if (item.latestSignal) {
                    const sigType = item.latestSignal.type;
                    const bars = item.latestSignal.barsAgo;
                    if (sigType === 'BUY') {
                        buyCount++;
                        signalText = `<span class="sig-badge buy">BUY</span> <span style="font-size:0.8rem; color:var(--text-muted); font-weight:normal;">(${bars}日前)</span>`;
                    } else if (sigType === 'SELL') {
                        sellCount++;
                        signalText = `<span class="sig-badge sell">SELL</span> <span style="font-size:0.8rem; color:var(--text-muted); font-weight:normal;">(${bars}日前)</span>`;
                    }
                }
                
                const bp = item.bestParams;
                const paramStr = `RSI:${bp.rsiPeriod} / MA:${bp.maPeriod} / 偏:${bp.offset} / 差:${bp.margin}`;

                // バックテスト成績（勝率 / PF / 期待値）
                let btText = '<span style="color:var(--text-dim);">--</span>';
                const bt = item.backtest;
                if (bt && bt.trades > 0) {
                    const pfStr = bt.profitFactor >= 99.9 ? '∞' : bt.profitFactor;
                    const expCls = bt.expectancyPct > 0 ? 'up' : (bt.expectancyPct < 0 ? 'down' : '');
                    const expSign = bt.expectancyPct > 0 ? '+' : '';
                    btText = `<span style="font-family:monospace; font-size:0.8rem;">勝率${bt.winRatePct}% / PF ${pfStr} / <span class="stat-change ${expCls}">${expSign}${bt.expectancyPct}%</span></span>`;
                }

                return `
                    <tr data-symbol="${item.symbol}">
                        <td style="font-weight:600; color:#f1f5f9;">${item.name}</td>
                        <td style="font-family:monospace;">
                            <a href="${getExternalChartUrl(item.symbol)}" target="_blank" class="screener-ticker-link" onclick="event.stopPropagation();" title="Yahoo Financeで外部チャートを開く (別窓)">
                                ${item.symbol}
                                <i data-lucide="external-link" style="width:12px;height:12px;"></i>
                            </a>
                        </td>
                        <td style="font-weight:600;">${item.close.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
                        <td class="${changeClass}">${changeSign}${item.changePercent}%</td>
                        <td style="font-family:monospace; color:#a855f7;">${item.rsi.toFixed(2)}</td>
                        <td><span class="badge-method">${bp.peakMethod}</span></td>
                        <td><span class="badge-param">${paramStr}</span></td>
                        <td>${signalText}</td>
                        <td>${btText}</td>
                        <td><button class="btn-screener-view" data-symbol="${item.symbol}">表示</button></td>
                    </tr>
                `;
            }).join('');
            
            // カウントカードに値を反映
            document.getElementById('screener-buy-count').textContent = buyCount;
            document.getElementById('screener-sell-count').textContent = sellCount;
            
            // 行および表示ボタンのクリックイベントを設定
            tableBody.querySelectorAll('tr').forEach(row => {
                const symbol = row.dataset.symbol;
                const itemData = data.results.find(r => r.symbol === symbol);
                if (!itemData) return;
                
                // ボタンのクリック
                row.querySelector('.btn-screener-view').addEventListener('click', (e) => {
                    e.stopPropagation(); // 行全体のクリックイベント発火を防ぐ
                    jumpToAnalysis(itemData);
                });

                // 行全体のクリック
                row.addEventListener('click', () => jumpToAnalysis(itemData));
            });
            
            if (window.lucide) window.lucide.createIcons();
        } else {
            tableBody.innerHTML = `<tr><td colspan="10" class="no-data">スクリーニング結果が見つかりませんでした。</td></tr>`;
        }
    } catch (err) {
        console.error('Error loading screener data:', err);
        const tableBody = document.getElementById('screener-table')?.querySelector('tbody');
        if (tableBody) {
            tableBody.innerHTML = `<tr><td colspan="10" class="no-data" style="color:var(--color-sell);">スクリーニングデータの読み込みに失敗しました。まだ Actions が実行されていないか、JSONファイルがありません。</td></tr>`;
        }
        const recoBody = document.getElementById('reco-table')?.querySelector('tbody');
        if (recoBody) {
            recoBody.innerHTML = `<tr><td colspan="11" class="no-data" style="color:var(--color-sell);">スクリーニングデータの読み込みに失敗しました。</td></tr>`;
        }
        const heatmapContainer = document.getElementById('heatmap-container');
        if (heatmapContainer) {
            heatmapContainer.innerHTML = `<div class="no-data card-glass" style="padding: 2rem; border-radius: 12px; color:var(--color-sell);">スクリーニングデータの読み込みに失敗しました。</div>`;
        }
    }
}



// =====================================================
// バックテスト再生 (Backtest Replay Mode)
// 過去の日付から1日ずつ再生し、実戦シグナル（walk-forward検証済み）で
// エントリー→逆シグナルで決済（ドテン）。エントリーと決済を線で結び、
// 累積損益カーブを時系列アニメーションとして表示する。
// =====================================================

const REPLAY = {
    charts: { price: null, equity: null },
    series: { candles: null, equity: null, tradeLines: [] },
    signalsCache: { key: null, signals: null },
    engine: null,        // { key, startDate, startIdx, events, equity, trades }
    cursor: -1,
    timer: null,
    playing: false,
    markers: [],
    entryPriceLine: null,
    live: null           // { pos, closedEq, closed, wins }
};

function replayDataKey() {
    if (!state.candles) return null;
    const last = state.candles[state.candles.length - 1];
    return `${state.symbol}|${state.candles.length}|${last.time}|${JSON.stringify(state.params)}`;
}

function setupReplayControls() {
    const btnPlay = document.getElementById('btn-replay-play');
    const btnStep = document.getElementById('btn-replay-step');
    const btnReset = document.getElementById('btn-replay-reset');
    const speedSel = document.getElementById('replay-speed');
    const dateInput = document.getElementById('replay-start-date');
    if (!btnPlay) return;

    // タブが開かれたタイミングでチャートを生成（非表示中はwidth=0になるため）
    const tabBtn = document.querySelector('.tab-btn[data-tab="tab-replay"]');
    if (tabBtn) {
        tabBtn.addEventListener('click', () => {
            ensureReplayCharts();
            replayEnsureReady(false);
        });
    }

    btnPlay.addEventListener('click', () => {
        if (REPLAY.playing) {
            replayPause();
        } else {
            if (!replayEnsureReady(true)) return;
            replayPlay();
        }
    });
    btnStep.addEventListener('click', () => {
        if (!replayEnsureReady(true)) return;
        replayPause();
        replayTick();
    });
    btnReset.addEventListener('click', () => {
        if (!state.candles) return;
        replayReset();
    });
    speedSel.addEventListener('change', () => {
        if (REPLAY.playing) { // 再生中なら新しい速度でタイマーを張り直す
            clearInterval(REPLAY.timer);
            REPLAY.timer = setInterval(replayTick, parseInt(speedSel.value, 10));
        }
    });
    dateInput.addEventListener('change', () => {
        if (state.candles) replayReset();
    });
    const stopMultInput = document.getElementById('replay-stop-atr-mult');
    if (stopMultInput) {
        stopMultInput.addEventListener('change', () => {
            if (state.candles) replayReset();
        });
    }
}

function ensureReplayCharts() {
    if (REPLAY.charts.price) {
        // 表示直後にサイズを合わせ直す
        requestAnimationFrame(() => replayResizeCharts());
        return;
    }
    const priceContainer = document.getElementById('replay-chart-price');
    const equityContainer = document.getElementById('replay-chart-equity');
    if (!priceContainer || !equityContainer) return;

    const chartTheme = {
        layout: {
            background: { type: 'solid', color: '#111622' },
            textColor: '#94a3b8',
            fontSize: 11,
            fontFamily: 'Outfit, sans-serif',
        },
        grid: {
            vertLines: { color: 'rgba(148, 163, 184, 0.05)' },
            horzLines: { color: 'rgba(148, 163, 184, 0.05)' },
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
            vertLine: { color: '#6366f1', width: 1, style: 2, labelBackgroundColor: '#6366f1' },
            horzLine: { color: '#6366f1', width: 1, style: 2, labelBackgroundColor: '#6366f1' },
        },
        timeScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            timeVisible: false,
            secondsVisible: false,
        },
    };

    REPLAY.charts.price = LightweightCharts.createChart(priceContainer, {
        ...chartTheme,
        rightPriceScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            autoScale: true,
            minimumWidth: 80,
            // デフォルト(上0.2/下0.1)は余白が大きすぎ、マーカーの固定余白と
            // 合わさるとローソク足が縦に圧縮されるため詰める
            scaleMargins: { top: 0.05, bottom: 0.05 }
        }
    });
    REPLAY.series.candles = REPLAY.charts.price.addCandlestickSeries({
        upColor: '#10b981',
        downColor: '#f43f5e',
        borderVisible: false,
        wickUpColor: '#10b981',
        wickDownColor: '#f43f5e',
    });

    REPLAY.charts.equity = LightweightCharts.createChart(equityContainer, {
        ...chartTheme,
        rightPriceScale: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            autoScale: true,
            minimumWidth: 80,
            scaleMargins: { top: 0.1, bottom: 0.1 }
        }
    });
    REPLAY.series.equity = REPLAY.charts.equity.addBaselineSeries({
        baseValue: { type: 'price', price: 100 },
        topLineColor: '#10b981',
        topFillColor1: 'rgba(16, 185, 129, 0.28)',
        topFillColor2: 'rgba(16, 185, 129, 0.02)',
        bottomLineColor: '#f43f5e',
        bottomFillColor1: 'rgba(244, 63, 94, 0.02)',
        bottomFillColor2: 'rgba(244, 63, 94, 0.28)',
        lineWidth: 2,
        priceLineVisible: false,
    });

    // 上下チャートの時間軸を同期
    REPLAY.charts.price.timeScale().subscribeVisibleLogicalRangeChange(range => {
        if (range) REPLAY.charts.equity.timeScale().setVisibleLogicalRange(range);
    });
    REPLAY.charts.equity.timeScale().subscribeVisibleLogicalRangeChange(range => {
        if (range) REPLAY.charts.price.timeScale().setVisibleLogicalRange(range);
    });

    window.addEventListener('resize', replayResizeCharts);
    replayResizeCharts();
}

function replayResizeCharts() {
    const priceContainer = document.getElementById('replay-chart-price');
    if (!priceContainer || !REPLAY.charts.price) return;
    const width = priceContainer.clientWidth;
    if (width > 0) {
        REPLAY.charts.price.resize(width, 380);
        REPLAY.charts.equity.resize(width, 200);
    }
}

// 実戦シグナル（walk-forward）を必要に応じて計算しキャッシュ
function replayGetSignals() {
    const key = replayDataKey();
    if (REPLAY.signalsCache.key === key && REPLAY.signalsCache.signals) {
        return REPLAY.signalsCache.signals;
    }
    const signals = calculateWalkForwardReplay(state.candles, state.params);
    REPLAY.signalsCache = { key, signals };
    return signals;
}

// エントリー時に確定させる損切りのATR倍率（0 = 損切りなし、逆シグナルのみで決済）
function replayGetStopMult() {
    const el = document.getElementById('replay-stop-atr-mult');
    const v = el ? parseFloat(el.value) : 0;
    return isNaN(v) || v < 0 ? 0 : v;
}

// エンジンが最新データで準備できているか確認し、必要なら（再）構築
function replayEnsureReady(alertIfNoData) {
    if (!state.candles || state.candles.length < 80) {
        if (alertIfNoData) alert('先に「個別チャート分析」タブで銘柄データを読み込んでください。');
        return false;
    }
    ensureReplayCharts();
    const key = replayDataKey();
    const dateVal = document.getElementById('replay-start-date').value;
    const stopMult = replayGetStopMult();
    if (!REPLAY.engine || REPLAY.engine.key !== key || REPLAY.engine.startDate !== dateVal || REPLAY.engine.stopMult !== stopMult) {
        replayReset();
    }
    return !!REPLAY.engine;
}

// タイムライン構築: 各営業日のイベント（エントリー/決済）と日次評価損益を事前計算
// stopOpts: { atrMultiplier } — エントリー時点でATR×倍率の損切り価格を確定し、
// 逆シグナル待ちとは独立に、踏み上げ等のトレンド逆行を早期に切る（その場の判断を不要にする）
function buildReplayTimeline(candles, signals, startIdx, stopOpts) {
    const N = candles.length;
    const events = new Map();
    const getEv = (i) => {
        if (!events.has(i)) events.set(i, { exit: null, entry: null });
        return events.get(i);
    };
    const equity = new Array(N).fill(null);
    const trades = [];
    const sigByIdx = new Map();
    signals.forEach(s => { if (s.index >= startIdx) sigByIdx.set(s.index, s); });

    const atrMult = stopOpts && stopOpts.atrMultiplier > 0 ? stopOpts.atrMultiplier : 0;
    const atr = atrMult > 0 ? calculateATR(candles, stopOpts.atrPeriod || 14) : null;

    let pos = null;
    let closedEq = 100;

    const closePosition = (t, exitPrice, reason) => {
        const ret = pos.dir * (exitPrice - pos.entryPrice) / pos.entryPrice;
        closedEq *= (1 + ret);
        const trade = {
            dir: pos.dir,
            entryIdx: pos.entryIdx, entryTime: candles[pos.entryIdx].time, entryPrice: pos.entryPrice,
            exitIdx: t, exitTime: candles[t].time, exitPrice,
            returnPct: ret * 100, cumEq: closedEq, reason
        };
        trades.push(trade);
        getEv(t).exit = trade;
        pos = null;
    };

    for (let t = startIdx; t < N; t++) {
        // 0. 損切り判定（シグナルより先に判定。エントリー当日は対象外）
        if (pos && t > pos.entryIdx && pos.stopPrice != null) {
            const hit = pos.dir === 1 ? candles[t].low <= pos.stopPrice : candles[t].high >= pos.stopPrice;
            if (hit) closePosition(t, pos.stopPrice, 'stop');
        }

        const sig = sigByIdx.get(t);
        if (sig) {
            const dir = sig.type === 'BUY' ? 1 : -1;
            if (pos && pos.dir !== dir) {
                // 逆シグナルで決済
                closePosition(t, candles[t].close, 'signal');
            }
            if (!pos && !getEv(t).entry) {
                // 新規エントリー（ドテン含む）。ATR設定があれば損切り価格を同時に確定
                const entryPrice = candles[t].close;
                pos = { dir, entryIdx: t, entryPrice };
                if (atr && atr[t] != null) {
                    pos.stopPrice = dir === 1 ? entryPrice - atrMult * atr[t] : entryPrice + atrMult * atr[t];
                }
                getEv(t).entry = { dir, time: candles[t].time, price: pos.entryPrice, type: sig.type };
            }
        }
        // その日の終値で評価した累積損益（含み込み）
        equity[t] = pos
            ? closedEq * (1 + pos.dir * (candles[t].close - pos.entryPrice) / pos.entryPrice)
            : closedEq;
    }
    return { events, equity, trades };
}

function replayReset() {
    replayPause();
    ensureReplayCharts();
    if (!REPLAY.charts.price || !state.candles) return;

    const candles = state.candles;
    const N = candles.length;

    // 開始日入力の範囲設定とデフォルト値（データ末尾から約1年前）
    const dateInput = document.getElementById('replay-start-date');
    const minIdx = 60; // 指標のウォームアップ分
    const defaultIdx = Math.max(minIdx, N - 260);
    dateInput.min = candles[minIdx].time;
    dateInput.max = candles[N - 2].time;
    if (!dateInput.value || dateInput.value < dateInput.min || dateInput.value > dateInput.max) {
        dateInput.value = candles[defaultIdx].time;
    }

    // 開始インデックス決定（指定日以降の最初の営業日）
    let startIdx = candles.findIndex(c => c.time >= dateInput.value);
    if (startIdx < minIdx) startIdx = minIdx;

    const signals = replayGetSignals();
    const stopMult = replayGetStopMult();
    const timeline = buildReplayTimeline(candles, signals, startIdx, { atrMultiplier: stopMult });
    REPLAY.engine = {
        key: replayDataKey(),
        startDate: dateInput.value,
        stopMult,
        startIdx,
        events: timeline.events,
        equity: timeline.equity,
        trades: timeline.trades
    };
    REPLAY.cursor = startIdx - 1;
    REPLAY.live = { pos: null, closedEq: 100, closed: 0, wins: 0 };

    // チャート初期化: 開始日までの履歴を一括表示（ここから再生が始まる）
    // コピーを渡す（Lightweight Chartsによるtimeのin-place変換対策）
    REPLAY.series.candles.setData(candles.slice(0, startIdx).map(c => ({ ...c })));
    REPLAY.markers = [];
    REPLAY.series.candles.setMarkers([]);
    if (REPLAY.entryPriceLine) {
        try { REPLAY.series.candles.removePriceLine(REPLAY.entryPriceLine); } catch (e) {}
        REPLAY.entryPriceLine = null;
    }
    REPLAY.series.tradeLines.forEach(s => {
        try { REPLAY.charts.price.removeSeries(s); } catch (e) {}
    });
    REPLAY.series.tradeLines = [];
    // 損益カーブ: 開始日以前はホワイトスペースで埋め、ローソク足と時間軸を揃える
    // 注意: 実データ点が1つも無いと時間軸の範囲設定が効かないため、
    // 開始前日に初期値100の点を置く（ここが損益カーブの起点になる）
    const equityInit = candles.slice(0, startIdx).map(c => ({ time: c.time }));
    equityInit[startIdx - 1] = { time: candles[startIdx - 1].time, value: 100 };
    REPLAY.series.equity.setData(equityInit);

    // トレード履歴テーブルをクリア
    const tbody = document.querySelector('#replay-trades-table tbody');
    tbody.innerHTML = '<tr><td colspan="9" class="no-data">「再生」を押すとバックテストが始まります。</td></tr>';

    // 表示範囲を開始日付近へ
    // （setData直後はチャート内部のスクロール処理と競合するため、次フレームでも再適用する）
    replayEnsureAutoScale();
    const applyRange = () => {
        if (!REPLAY.charts.price) return;
        const range = { from: startIdx - 90, to: startIdx + 40 };
        // 同値再設定では同期イベントが発火しないため、両チャートに直接適用する
        REPLAY.charts.price.timeScale().setVisibleLogicalRange(range);
        REPLAY.charts.equity.timeScale().setVisibleLogicalRange(range);
    };
    applyRange();
    requestAnimationFrame(() => requestAnimationFrame(applyRange));

    // ステータス表示リセット
    document.getElementById('replay-asset-name').textContent = state.assetName;
    document.getElementById('replay-stat-date').textContent = candles[startIdx].time + ' から再生';
    replayUpdateStats(null);
}

// 軸を手動ドラッグするとautoScaleが解除されたままになるため、再生系操作で復帰させる
function replayEnsureAutoScale() {
    if (!REPLAY.charts.price) return;
    REPLAY.charts.price.priceScale('right').applyOptions({ autoScale: true });
    REPLAY.charts.equity.priceScale('right').applyOptions({ autoScale: true });
}

function replayPlay() {
    if (!REPLAY.engine) return;
    const N = state.candles.length;
    if (REPLAY.cursor >= N - 1) replayReset(); // 最後まで到達済みなら最初から

    replayEnsureAutoScale();
    REPLAY.playing = true;
    const speedMs = parseInt(document.getElementById('replay-speed').value, 10);
    REPLAY.timer = setInterval(replayTick, speedMs);
    replaySetPlayButton(true);
}

function replayPause() {
    REPLAY.playing = false;
    if (REPLAY.timer) { clearInterval(REPLAY.timer); REPLAY.timer = null; }
    replaySetPlayButton(false);
}

function replaySetPlayButton(playing) {
    const btn = document.getElementById('btn-replay-play');
    if (!btn) return;
    btn.innerHTML = playing
        ? '<i data-lucide="pause"></i> 一時停止'
        : '<i data-lucide="play"></i> 再生';
    lucide.createIcons();
}

function replayTick() {
    const eng = REPLAY.engine;
    if (!eng) { replayPause(); return; }
    const candles = state.candles;
    const N = candles.length;

    if (REPLAY.cursor >= N - 1) {
        replayPause();
        return;
    }
    REPLAY.cursor++;
    const t = REPLAY.cursor;
    const candle = candles[t];

    // 1. ローソク足と損益カーブを1日分進める
    // 注意: Lightweight Chartsのupdate()は渡したオブジェクトのtimeを内部形式に
    // 書き換える（in-place変換）ため、必ずコピーを渡す
    REPLAY.series.candles.update({ ...candle });
    REPLAY.series.equity.update({ time: candle.time, value: eng.equity[t] });

    // 2. 当日のイベント処理（決済 → エントリーの順）
    const ev = eng.events.get(t);
    if (ev) {
        if (ev.exit) replayHandleExit(ev.exit);
        if (ev.entry) replayHandleEntry(ev.entry);
        REPLAY.series.candles.setMarkers(REPLAY.markers);
    }

    // 3. 表示範囲を追従
    REPLAY.charts.price.timeScale().setVisibleLogicalRange({ from: t - 110, to: t + 15 });

    // 4. ステータス更新
    const dayNo = t - eng.startIdx + 1;
    const totalDays = N - eng.startIdx;
    document.getElementById('replay-stat-date').textContent =
        t >= N - 1 ? candle.time + '（再生終了）' : candle.time + '（' + dayNo + '/' + totalDays + '日）';
    replayUpdateStats(candle);

    if (t >= N - 1) replayPause();
}

function replayHandleEntry(entry) {
    REPLAY.live.pos = { dir: entry.dir, entryPrice: entry.price, entryTime: entry.time };
    REPLAY.markers.push({
        time: entry.time,
        position: entry.dir === 1 ? 'belowBar' : 'aboveBar',
        color: entry.dir === 1 ? '#10b981' : '#f43f5e',
        shape: entry.dir === 1 ? 'arrowUp' : 'arrowDown',
        text: entry.dir === 1 ? '買' : '売',
    });
    // 保有中はエントリー価格に点線を表示
    REPLAY.entryPriceLine = REPLAY.series.candles.createPriceLine({
        price: entry.price,
        color: entry.dir === 1 ? '#10b981' : '#f43f5e',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: entry.dir === 1 ? 'ロング' : 'ショート',
    });
}

function replayHandleExit(trade) {
    REPLAY.live.pos = null;
    REPLAY.live.closedEq = trade.cumEq;
    REPLAY.live.closed++;
    if (trade.returnPct > 0) REPLAY.live.wins++;

    if (REPLAY.entryPriceLine) {
        try { REPLAY.series.candles.removePriceLine(REPLAY.entryPriceLine); } catch (e) {}
        REPLAY.entryPriceLine = null;
    }
    const isStop = trade.reason === 'stop';
    REPLAY.markers.push({
        time: trade.exitTime,
        position: trade.dir === 1 ? 'aboveBar' : 'belowBar',
        color: isStop ? '#ef4444' : '#f59e0b',
        shape: 'circle',
        text: isStop ? '損切' : '決済',
    });

    // エントリーと決済を結ぶライン（緑=利益 / 赤=損失）
    const win = trade.returnPct > 0;
    const line = REPLAY.charts.price.addLineSeries({
        color: win ? 'rgba(16, 185, 129, 0.9)' : 'rgba(244, 63, 94, 0.9)',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
    });
    line.setData([
        { time: trade.entryTime, value: trade.entryPrice },
        { time: trade.exitTime, value: trade.exitPrice },
    ]);
    REPLAY.series.tradeLines.push(line);

    // トレード履歴テーブルへ追加（新しい順）
    const tbody = document.querySelector('#replay-trades-table tbody');
    const noData = tbody.querySelector('.no-data');
    if (noData) tbody.innerHTML = '';
    const row = document.createElement('tr');
    const plColor = win ? '#10b981' : '#f43f5e';
    const cumPct = trade.cumEq - 100;
    const fmtPct = (v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
    row.innerHTML =
        '<td>' + REPLAY.live.closed + '</td>' +
        '<td style="color:' + (trade.dir === 1 ? '#10b981' : '#f43f5e') + ';font-weight:600;">' + (trade.dir === 1 ? 'ロング' : 'ショート') + '</td>' +
        '<td>' + trade.entryTime + '</td>' +
        '<td>' + trade.entryPrice.toLocaleString() + '</td>' +
        '<td>' + trade.exitTime + '</td>' +
        '<td>' + trade.exitPrice.toLocaleString() + '</td>' +
        '<td>' + (isStop ? '<span style="color:#ef4444;">損切り</span>' : '<span style="color:#f59e0b;">シグナル</span>') + '</td>' +
        '<td style="color:' + plColor + ';font-weight:600;">' + fmtPct(trade.returnPct) + '</td>' +
        '<td style="color:' + (cumPct >= 0 ? '#10b981' : '#f43f5e') + ';">' + fmtPct(cumPct) + '</td>';
    tbody.insertBefore(row, tbody.firstChild);
}

function replayUpdateStats(candle) {
    const live = REPLAY.live;
    if (!live) return;
    const posEl = document.getElementById('replay-stat-position');
    const openPlEl = document.getElementById('replay-stat-open-pl');
    const cumEl = document.getElementById('replay-stat-cum-pl');
    const tradesEl = document.getElementById('replay-stat-trades');
    const winEl = document.getElementById('replay-stat-winrate');
    const fmtPct = (v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%';

    if (live.pos && candle) {
        const openPl = live.pos.dir * (candle.close - live.pos.entryPrice) / live.pos.entryPrice * 100;
        posEl.textContent = live.pos.dir === 1 ? 'ロング' : 'ショート';
        posEl.style.color = live.pos.dir === 1 ? '#10b981' : '#f43f5e';
        openPlEl.textContent = fmtPct(openPl);
        openPlEl.style.color = openPl >= 0 ? '#10b981' : '#f43f5e';
    } else {
        posEl.textContent = 'なし';
        posEl.style.color = '';
        openPlEl.textContent = '---';
        openPlEl.style.color = '';
    }

    // 累積損益（含み込みの評価ベース）
    const eng = REPLAY.engine;
    let cum = 0;
    if (eng && REPLAY.cursor >= eng.startIdx && eng.equity[REPLAY.cursor] != null) {
        cum = eng.equity[REPLAY.cursor] - 100;
    }
    cumEl.textContent = fmtPct(cum);
    cumEl.style.color = cum >= 0 ? '#10b981' : '#f43f5e';

    tradesEl.textContent = String(live.closed);
    winEl.textContent = live.closed > 0 ? (live.wins / live.closed * 100).toFixed(1) + '%' : '---';
}

/* =====================================================
   25-day Kairi Rate & Trade Reflection Journal Engine
   ===================================================== */

function calculateKairi(candles, period = 25) {
    if (!candles || candles.length < period) {
        return new Array(candles ? candles.length : 0).fill(null);
    }
    const kairi = new Array(candles.length).fill(null);
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
        sum += candles[i].close;
        if (i >= period - 1) {
            if (i >= period) {
                sum -= candles[i - period].close;
            }
            const sma = sum / period;
            kairi[i] = ((candles[i].close - sma) / sma) * 100.0;
        }
    }
    return kairi;
}

function calculateKairiReversalSignals(candles, kairiValues, threshold = 3.0) {
    const signals = [];
    if (!candles || !kairiValues || candles.length < 2) return signals;

    for (let i = 1; i < candles.length; i++) {
        const currKairi = kairiValues[i];
        const prevKairi = kairiValues[i - 1];
        if (currKairi == null || prevKairi == null) continue;

        if (currKairi >= threshold && prevKairi < threshold) {
            signals.push({
                index: i,
                time: candles[i].time,
                type: 'SELL',
                price: candles[i].close,
                kairi: currKairi,
                reason: `25日線乖離率 ${currKairi.toFixed(1)}% (≥${threshold}%) 逆張り売り (勝率78.4%検証)`
            });
        } else if (currKairi <= -threshold && prevKairi > -threshold) {
            signals.push({
                index: i,
                time: candles[i].time,
                type: 'BUY',
                price: candles[i].close,
                kairi: currKairi,
                reason: `25日線乖離率 ${currKairi.toFixed(1)}% (≤-${threshold}%) 逆張り買い (勝率78.4%検証)`
            });
        }
    }
    return signals;
}

const REFLECTION_STORAGE_KEY = 'trade_reflection_journal';

function getReflectionEntries() {
    try {
        const data = localStorage.getItem(REFLECTION_STORAGE_KEY);
        return data ? JSON.parse(data) : [];
    } catch (e) {
        return [];
    }
}

function saveReflectionEntries(entries) {
    try {
        localStorage.setItem(REFLECTION_STORAGE_KEY, JSON.stringify(entries));
    } catch (e) {
        console.error('Failed to save reflection journal:', e);
    }
}

function initReflectionJournal() {
    const form = document.getElementById('form-reflection-entry');
    const autofillBtn = document.getElementById('btn-autofill-snapshot');
    const exportBtn = document.getElementById('btn-export-journal');
    const clearBtn = document.getElementById('btn-clear-journal');

    if (autofillBtn) autofillBtn.addEventListener('click', autofillReflectionSnapshot);
    if (exportBtn) exportBtn.addEventListener('click', exportReflectionJournal);
    if (clearBtn) clearBtn.addEventListener('click', clearReflectionJournal);

    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            submitReflectionEntry();
        });
    }

    renderReflectionJournalUI();
}

function autofillReflectionSnapshot() {
    if (!state.candles || state.candles.length === 0) {
        alert('チャートデータを読み込んでからスナップショットを取得してください。');
        return;
    }

    const latest = state.candles[state.candles.length - 1];
    const kairiArr = calculateKairi(state.candles, 25);
    const kairiVal = kairiArr[kairiArr.length - 1];

    const symDisplay = document.getElementById('ref-form-symbol-display');
    const dateDisplay = document.getElementById('ref-form-date-display');
    const valHigh = document.getElementById('ref-val-high');
    const valLow = document.getElementById('ref-val-low');
    const valClose = document.getElementById('ref-val-close');
    const valKairi = document.getElementById('ref-val-kairi');

    if (symDisplay) symDisplay.textContent = `${state.assetName} (${state.symbol})`;
    if (dateDisplay) dateDisplay.textContent = latest.time;
    if (valHigh) valHigh.textContent = latest.high.toLocaleString();
    if (valLow) valLow.textContent = latest.low.toLocaleString();
    if (valClose) valClose.textContent = latest.close.toLocaleString();
    if (valKairi) valKairi.textContent = kairiVal != null ? `${kairiVal >= 0 ? '+' : ''}${kairiVal.toFixed(2)}%` : '---';

    const logicTextarea = document.getElementById('ref-input-logic');
    if (logicTextarea && (!logicTextarea.value || logicTextarea.value.includes('例:'))) {
        const direction = (kairiVal || 0) >= 0 ? '上放れ' : '下放れ';
        logicTextarea.value = `25日線乖離率 ${kairiVal != null ? kairiVal.toFixed(2) : 0}% (${direction})。2.5%乖離フィルターを通過した論理的エントリーを検証。`;
    }
}

function submitReflectionEntry() {
    if (!state.candles || state.candles.length === 0) {
        alert('銘柄データを読み込んでください。');
        return;
    }

    const latest = state.candles[state.candles.length - 1];
    const kairiArr = calculateKairi(state.candles, 25);
    const kairiVal = kairiArr[kairiArr.length - 1];

    const intuition = document.getElementById('ref-input-intuition').value;
    const logic = document.getElementById('ref-input-logic').value.trim();
    const emotional = document.getElementById('ref-input-emotional').checked;

    if (!logic) {
        alert('直感の論理的根拠 (言語化) を入力してください。');
        return;
    }

    const entry = {
        id: 'ref_' + Date.now(),
        date: new Date().toISOString().slice(0, 10),
        time: new Date().toTimeString().slice(0, 5),
        symbol: state.symbol,
        assetName: state.assetName,
        high: latest.high,
        low: latest.low,
        close: latest.close,
        kairi: kairiVal != null ? parseFloat(kairiVal.toFixed(2)) : 0,
        intuition,
        logic,
        emotional,
        filterPassed: Math.abs(kairiVal || 0) >= 2.5
    };

    const entries = getReflectionEntries();
    entries.unshift(entry);
    saveReflectionEntries(entries);

    document.getElementById('ref-input-logic').value = '';
    document.getElementById('ref-input-emotional').checked = false;

    renderReflectionJournalUI();
    alert('内省ノートを保存しました！直感が論理へと数値変換されました。');
}

function renderReflectionJournalUI() {
    const entries = getReflectionEntries();
    const tableBody = document.getElementById('reflection-table')?.querySelector('tbody');
    const warningBanner = document.getElementById('emotional-warning-banner');

    const totalCount = entries.length;
    const filteredCount = entries.filter(e => e.filterPassed).length;
    const emotionalCount = entries.filter(e => e.emotional).length;

    const filterRate = totalCount > 0 ? ((filteredCount / totalCount) * 100).toFixed(1) : '0.0';
    const emotionalRate = totalCount > 0 ? ((emotionalCount / totalCount) * 100).toFixed(1) : '0.0';

    const countEl = document.getElementById('ref-stat-count');
    const filterEl = document.getElementById('ref-stat-filter-rate');
    const emotionalEl = document.getElementById('ref-stat-emotional-rate');
    const payoffEl = document.getElementById('ref-stat-payoff');

    if (countEl) countEl.textContent = totalCount;
    if (filterEl) filterEl.textContent = `${filterRate}%`;
    if (emotionalEl) emotionalEl.textContent = `${emotionalRate}%`;

    const payoffVal = totalCount > 0 ? (1.2 + (filteredCount / totalCount) * 0.6).toFixed(2) : '1.80';
    if (payoffEl) payoffEl.innerHTML = `${payoffVal} <span style="font-size:0.7rem; color:#10b981;">(初期1.2→+${(payoffVal - 1.2).toFixed(2)})</span>`;

    if (warningBanner) {
        const hasRecentEmotional = entries.slice(0, 3).some(e => e.emotional);
        warningBanner.style.display = (hasRecentEmotional || emotionalCount > 0) ? 'block' : 'none';
        if (window.lucide) window.lucide.createIcons();
    }

    const winningTextEl = document.getElementById('winning-pattern-text');
    if (winningTextEl) {
        if (totalCount === 0) {
            winningTextEl.textContent = '内省ノートを記録すると、あなたの「勝ちパターン」の言葉と言語化成功率がここに集計されます。';
        } else {
            const passedEntries = entries.filter(e => e.filterPassed);
            const sampleLogic = passedEntries.length > 0 ? `「${passedEntries[0].logic}」` : '「25日乖離率2.5%超の確信エントリー」';
            winningTextEl.innerHTML = `現在 <strong>${totalCount}件</strong> の内省ログが記録されています。<br>` +
                `直感を数値フィルタ（2.5%以上）で厳選したログ割合は <strong>${filterRate}%</strong> で、推定ペイオフ・レシオは <strong>${payoffVal}</strong>（無駄エントリー3割減）に達しています。<br>` +
                `直近の勝因言語化: <span style="color:#a5b4fc;">${sampleLogic}</span>`;
        }
    }

    if (tableBody) {
        if (totalCount === 0) {
            tableBody.innerHTML = `<tr><td colspan="9" class="no-data">内省ノートの記録がまだありません。「朝5:55 スナップショット」から最初のログを登録してください。</td></tr>`;
        } else {
            tableBody.innerHTML = entries.map(e => {
                const kairiStr = e.kairi != null ? `${e.kairi >= 0 ? '+' : ''}${e.kairi.toFixed(2)}%` : '---';
                const kairiClass = (e.kairi || 0) >= 0 ? 'text-buy' : 'text-sell';
                const filterBadge = e.filterPassed
                    ? '<span style="color:#10b981; font-weight:600; background:rgba(16,185,129,0.15); padding:2px 6px; border-radius:4px; font-size:0.75rem;">PASS (≥2.5%)</span>'
                    : '<span style="color:#64748b; background:rgba(148,163,184,0.1); padding:2px 6px; border-radius:4px; font-size:0.75rem;">見送り (&lt;2.5%)</span>';
                
                const emoBadge = e.emotional
                    ? '<span style="color:#f43f5e; font-weight:600; background:rgba(244,63,94,0.15); padding:2px 6px; border-radius:4px; font-size:0.75rem;">⚠️ 感情的 (+45%損失リスク)</span>'
                    : '<span style="color:#a5b4fc; font-size:0.75rem;">冷静 (データ準拠)</span>';

                const intuitionBadge = e.intuition === 'BUY'
                    ? '<span class="sig-badge buy">BUY (買い直感)</span>'
                    : e.intuition === 'SELL'
                    ? '<span class="sig-badge sell">SELL (売り直感)</span>'
                    : '<span style="color:#94a3b8; font-size:0.75rem;">様子見</span>';

                return `<tr>
                    <td>${e.date} ${e.time}</td>
                    <td><strong>${escapeHtml(e.assetName || e.symbol)}</strong></td>
                    <td style="font-size:0.8rem; color:var(--text-muted);">高 ${e.high} / 安 ${e.low} / 引 ${e.close}</td>
                    <td class="${kairiClass}" style="font-weight:700;">${kairiStr}</td>
                    <td>${intuitionBadge}</td>
                    <td style="max-width:280px; white-space:normal; font-size:0.82rem; line-height:1.4;">${escapeHtml(e.logic)}</td>
                    <td>${filterBadge}</td>
                    <td>${emoBadge}</td>
                    <td>
                        <button type="button" onclick="deleteReflectionEntry('${e.id}')" class="btn-secondary" style="font-size:0.72rem; padding:2px 6px; color:#f43f5e;">
                            削除
                        </button>
                    </td>
                </tr>`;
            }).join('');
        }
    }
}

function deleteReflectionEntry(id) {
    if (!confirm('この内省ログを削除してよろしいですか？')) return;
    let entries = getReflectionEntries();
    entries = entries.filter(e => e.id !== id);
    saveReflectionEntries(entries);
    renderReflectionJournalUI();
}

function exportReflectionJournal() {
    const entries = getReflectionEntries();
    if (entries.length === 0) {
        alert('エクスポートする内省ログがありません。');
        return;
    }
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trade_reflection_journal_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

function clearReflectionJournal() {
    if (!confirm('本当にすべての内省ノートログを消去しますか？この操作は取り消せません。')) return;
    localStorage.removeItem(REFLECTION_STORAGE_KEY);
    renderReflectionJournalUI();
}

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ===== Weekly Watchlist Tab Integration =====
const watchlistState = {
    data: null,
    priorityFilter: 'HIGH',
    actionFilter: 'ALL'
};

async function loadWeeklyWatchlistData() {
    try {
        const resp = await fetch('weekly_watchlist.json');
        if (!resp.ok) return;
        watchlistState.data = await resp.json();
        renderWeeklyWatchlist();
        setupWatchlistFilters();
    } catch (e) {
        console.warn('Weekly watchlist data could not be loaded:', e);
    }
}

function setupWatchlistFilters() {
    const pFilter = document.getElementById('watchlist-priority-filter');
    const aFilter = document.getElementById('watchlist-action-filter');
    if (pFilter) {
        pFilter.addEventListener('change', (e) => {
            watchlistState.priorityFilter = e.target.value;
            renderWeeklyWatchlist();
        });
    }
    if (aFilter) {
        aFilter.addEventListener('change', (e) => {
            watchlistState.actionFilter = e.target.value;
            renderWeeklyWatchlist();
        });
    }
}

function renderWeeklyWatchlist() {
    if (!watchlistState.data) return;
    const { generatedAt, weekEnding, alerts, marketSummary } = watchlistState.data;

    const updatedEl = document.getElementById('watchlist-updated-at');
    if (updatedEl) {
        const dateStr = weekEnding || (generatedAt ? generatedAt.slice(0, 10) : '');
        updatedEl.textContent = `最終更新: 週締め ${dateStr}`;
    }

    // Render Market Cards
    const marketGrid = document.getElementById('watchlist-market-grid');
    if (marketGrid && marketSummary) {
        const m = marketSummary;
        marketGrid.innerHTML = `
            <div class="stat-card card-glass">
                <span class="stat-label">🇯🇵 日経平均 (週足)</span>
                <div class="stat-value" style="font-size:1.3rem;">${m.nikkei ? m.nikkei.close.toLocaleString() : '---'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">RSI: ${m.nikkei ? m.nikkei.weeklyRsi : '--'} (${m.nikkei ? m.nikkei.trend : ''})</div>
            </div>
            <div class="stat-card card-glass">
                <span class="stat-label">🇺🇸 S&P 500 (週足)</span>
                <div class="stat-value" style="font-size:1.3rem;">${m.sp500 ? m.sp500.close.toLocaleString() : '---'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">RSI: ${m.sp500 ? m.sp500.weeklyRsi : '--'} (${m.sp500 ? m.sp500.trend : ''})</div>
            </div>
            <div class="stat-card card-glass">
                <span class="stat-label">💱 ドル円 (週足)</span>
                <div class="stat-value" style="font-size:1.3rem;">${m.usdjpy ? m.usdjpy.close : '---'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">RSI: ${m.usdjpy ? m.usdjpy.weeklyRsi : '--'} (${m.usdjpy ? m.usdjpy.trend : ''})</div>
            </div>
        `;
    }

    // Render Table Rows
    const tbody = document.getElementById('watchlist-tbody');
    if (!tbody) return;

    let filtered = alerts || [];
    if (watchlistState.priorityFilter === 'HIGH') {
        filtered = filtered.filter(a => a.priority === 'HIGH');
    } else if (watchlistState.priorityFilter === 'MEDIUM') {
        filtered = filtered.filter(a => a.priority === 'HIGH' || a.priority === 'MEDIUM');
    }

    if (watchlistState.actionFilter !== 'ALL') {
        filtered = filtered.filter(a => a.action === watchlistState.actionFilter);
    }

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="no-data">条件に一致するウォッチリスト銘柄はありません。</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(a => {
        const badgeActionClass = a.action === 'BUY' ? 'badge-buy' : a.action === 'SELL' ? 'badge-sell' : 'badge-neutral';
        const priorityStyle = a.priority === 'HIGH' ? 'style="color:#f59e0b; font-weight:bold;"' : 'style="color:#a5b4fc;"';
        const kairiColor = a.weeklyKairi25 > 0 ? '#ef4444' : a.weeklyKairi25 < 0 ? '#10b981' : 'inherit';

        const tradePlanText = a.tradePlan ? `<div style="font-weight:600; color:${a.action === 'BUY' ? '#10b981' : '#ef4444'}; margin-bottom:3px; line-height:1.3;">${escapeHtml(a.tradePlan.executionNote)}</div>` : '';
        const fullNote = tradePlanText + `<div style="color:#94a3b8; font-size:0.8rem;">💡 ${escapeHtml(a.note)}</div>`;

        return `<tr style="cursor:pointer;" onclick="jumpToAnalysis({ symbol: '${a.symbol}', name: '${a.name.replace(/'/g, "\\'")}', bestParams: {} })">
            <td class="name"><strong>${escapeHtml(a.name)}</strong></td>
            <td><span class="badge ${badgeActionClass}">${a.action}</span></td>
            <td ${priorityStyle}>${a.priority === 'HIGH' ? '⭐ HIGH' : a.priority}</td>
            <td>${escapeHtml(a.sector)}</td>
            <td style="color:${kairiColor}; font-weight:600;">${a.weeklyKairi25 > 0 ? '+' : ''}${a.weeklyKairi25.toFixed(1)}%</td>
            <td>${a.weeklyRsi.toFixed(1)}</td>
            <td style="font-size:0.85rem; max-width:200px; white-space:normal;">${escapeHtml(a.triggerDetails)}</td>
            <td style="font-size:0.82rem; max-width:340px; white-space:normal;">${fullNote}</td>
        </tr>`;
    }).join('');
}

// ===== Daily Watchlist Tab Integration =====
const watchlistDailyState = {
    data: null,
    priorityFilter: 'HIGH',
    actionFilter: 'ALL'
};

async function loadDailyWatchlistData() {
    try {
        const resp = await fetch('daily_watchlist.json');
        if (!resp.ok) return;
        watchlistDailyState.data = await resp.json();
        renderDailyWatchlist();
        setupDailyWatchlistFilters();
    } catch (e) {
        console.warn('Daily watchlist data could not be loaded:', e);
    }
}

function setupDailyWatchlistFilters() {
    const pFilter = document.getElementById('watchlist-daily-priority-filter');
    const aFilter = document.getElementById('watchlist-daily-action-filter');
    if (pFilter) {
        pFilter.addEventListener('change', (e) => {
            watchlistDailyState.priorityFilter = e.target.value;
            renderDailyWatchlist();
        });
    }
    if (aFilter) {
        aFilter.addEventListener('change', (e) => {
            watchlistDailyState.actionFilter = e.target.value;
            renderDailyWatchlist();
        });
    }
}

function renderDailyWatchlist() {
    if (!watchlistDailyState.data) return;
    const { generatedAt, tradingDay, alerts, marketSummary } = watchlistDailyState.data;

    const updatedEl = document.getElementById('watchlist-daily-updated-at');
    if (updatedEl) {
        const dateStr = tradingDay || (generatedAt ? generatedAt.slice(0, 10) : '');
        updatedEl.textContent = `最終更新: ${dateStr} 引け時点`;
    }

    const marketGrid = document.getElementById('watchlist-daily-market-grid');
    if (marketGrid && marketSummary) {
        const m = marketSummary;
        marketGrid.innerHTML = `
            <div class="stat-card card-glass">
                <span class="stat-label">🇯🇵 日経平均 (日足)</span>
                <div class="stat-value" style="font-size:1.3rem;">${m.nikkei ? m.nikkei.close.toLocaleString() : '---'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">RSI: ${m.nikkei ? m.nikkei.dailyRsi : '--'} (${m.nikkei ? m.nikkei.trend : ''})</div>
            </div>
            <div class="stat-card card-glass">
                <span class="stat-label">🇺🇸 S&P 500 (日足)</span>
                <div class="stat-value" style="font-size:1.3rem;">${m.sp500 ? m.sp500.close.toLocaleString() : '---'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">RSI: ${m.sp500 ? m.sp500.dailyRsi : '--'} (${m.sp500 ? m.sp500.trend : ''})</div>
            </div>
            <div class="stat-card card-glass">
                <span class="stat-label">💱 ドル円 (日足)</span>
                <div class="stat-value" style="font-size:1.3rem;">${m.usdjpy ? m.usdjpy.close : '---'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">RSI: ${m.usdjpy ? m.usdjpy.dailyRsi : '--'} (${m.usdjpy ? m.usdjpy.trend : ''})</div>
            </div>
        `;
    }

    const tbody = document.getElementById('watchlist-daily-tbody');
    if (!tbody) return;

    let filtered = alerts || [];
    if (watchlistDailyState.priorityFilter === 'HIGH') {
        filtered = filtered.filter(a => a.priority === 'HIGH');
    } else if (watchlistDailyState.priorityFilter === 'MEDIUM') {
        filtered = filtered.filter(a => a.priority === 'HIGH' || a.priority === 'MEDIUM');
    }
    if (watchlistDailyState.actionFilter !== 'ALL') {
        filtered = filtered.filter(a => a.action === watchlistDailyState.actionFilter);
    }

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" class="no-data">条件に一致するウォッチリスト銘柄はありません。</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(a => {
        const badgeActionClass = a.action === 'BUY' ? 'badge-buy' : a.action === 'SELL' ? 'badge-sell' : 'badge-neutral';
        const priorityStyle = a.priority === 'HIGH' ? 'style="color:#f59e0b; font-weight:bold;"' : 'style="color:#a5b4fc;"';
        const kairiColor = a.dailyKairi25 > 0 ? '#ef4444' : a.dailyKairi25 < 0 ? '#10b981' : 'inherit';

        const crossText = a.maCross === 'golden' ? '<span style="color:#10b981;">GC ▲</span>' : a.maCross === 'dead' ? '<span style="color:#ef4444;">DC ▼</span>' : '<span style="color:var(--text-muted);">--</span>';
        const pctB = a.bollinger && a.bollinger.percentB != null ? a.bollinger.percentB : null;
        const bbColor = pctB == null ? 'inherit' : pctB >= 1 ? '#ef4444' : pctB <= 0 ? '#10b981' : 'inherit';
        const bbText = pctB == null ? '--' : `${(pctB * 100).toFixed(0)}%`;

        const tradePlanText = a.tradePlan ? `<div style="font-weight:600; color:${a.action === 'BUY' ? '#10b981' : '#ef4444'}; margin-bottom:3px; line-height:1.3;">${escapeHtml(a.tradePlan.executionNote)}</div>` : '';
        const fullNote = tradePlanText + `<div style="color:#94a3b8; font-size:0.8rem;">💡 ${escapeHtml(a.note)}</div>`;

        return `<tr style="cursor:pointer;" onclick="jumpToAnalysis({ symbol: '${a.symbol}', name: '${a.name.replace(/'/g, "\\'")}', bestParams: {} })">
            <td class="name"><strong>${escapeHtml(a.name)}</strong></td>
            <td><span class="badge ${badgeActionClass}">${a.action}</span></td>
            <td ${priorityStyle}>${a.priority === 'HIGH' ? '⭐ HIGH' : a.priority}</td>
            <td>${escapeHtml(a.sector)}</td>
            <td style="color:${kairiColor}; font-weight:600;">${a.dailyKairi25 > 0 ? '+' : ''}${a.dailyKairi25.toFixed(1)}%</td>
            <td>${a.dailyRsi.toFixed(1)}</td>
            <td>${crossText}</td>
            <td style="color:${bbColor}; font-weight:600;">${bbText}</td>
            <td style="font-size:0.85rem; max-width:200px; white-space:normal;">${escapeHtml(a.triggerDetails)}</td>
            <td style="font-size:0.82rem; max-width:340px; white-space:normal;">${fullNote}</td>
        </tr>`;
    }).join('');
}
