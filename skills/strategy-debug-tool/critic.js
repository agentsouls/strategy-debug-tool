/**
 * strategy-debug-tool — Backtest Critic
 * Analyzes a trading strategy description and returns a structured critique.
 */

const TREND_INDICATORS = [
  'EMA', 'SMA', 'WMA', 'DEMA', 'TEMA', 'HMA', 'KAMA', 'VWMA',
  'ADX', 'MACD', 'SUPERTREND', 'ICHIMOKU', 'PSAR', 'AROON'
];

const MOMENTUM_INDICATORS = [
  'RSI', 'STOCH', 'STOCHRSI', 'CCI', 'WILLIAMS', 'MFI', 'ROC', 'MOMENTUM', 'TSI', 'UO'
];

const VOLATILITY_INDICATORS = [
  'BB', 'BBANDS', 'ATR', 'KC', 'DONCHIAN', 'STDDEV', 'HISTORICALVOL'
];

const VOLUME_INDICATORS = [
  'OBV', 'VWAP', 'AD', 'CMF', 'VOLUMEPROFILE', 'MFI', 'VPVR'
];

const COMMON_DEFAULT_PARAMS = {
  'RSI': [14],
  'EMA': [9, 12, 20, 21, 26, 50, 100, 200],
  'SMA': [10, 20, 50, 100, 200],
  'MACD': [12, 26, 9],
  'BB': [20, 2],
  'BBANDS': [20, 2],
  'ATR': [14],
  'STOCH': [14, 3, 3],
  'CCI': [20],
  'ADX': [14],
  'SUPERTREND': [10, 3],
};

function parseIndicatorName(indicator) {
  const match = indicator.match(/^([A-Za-z]+)\(([^)]*)\)$/);
  if (!match) return { name: indicator.toUpperCase().trim(), params: [] };
  return {
    name: match[1].toUpperCase(),
    params: match[2].split(',').map(p => parseFloat(p.trim())).filter(n => !isNaN(n))
  };
}

function classifyIndicator(name) {
  const upper = name.toUpperCase();
  if (TREND_INDICATORS.includes(upper)) return 'trend';
  if (MOMENTUM_INDICATORS.includes(upper)) return 'momentum';
  if (VOLATILITY_INDICATORS.includes(upper)) return 'volatility';
  if (VOLUME_INDICATORS.includes(upper)) return 'volume';
  return 'unknown';
}

function analyzeOverfittingRisk(parsed) {
  const findings = [];
  let score = 0;

  const categories = {};
  for (const ind of parsed) {
    const cat = classifyIndicator(ind.name);
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(ind);
  }

  for (const [cat, indicators] of Object.entries(categories)) {
    if (cat === 'unknown') continue;
    if (indicators.length >= 2) {
      score += indicators.length - 1;
      findings.push(
        `Redundant ${cat} indicators: ${indicators.map(i => i.name).join(', ')} — ` +
        `these measure similar market properties and increase curve-fit risk without adding independent signal.`
      );
    }
  }

  for (const ind of parsed) {
    const defaults = COMMON_DEFAULT_PARAMS[ind.name];
    if (defaults && ind.params.length > 0) {
      const isDefault = ind.params.every(p => defaults.includes(p));
      if (!isDefault) {
        const hasOddParams = ind.params.some(p => p !== Math.round(p) || p > 200 || (p < 3 && p > 0));
        if (hasOddParams) {
          score += 2;
          findings.push(
            `${ind.name}(${ind.params.join(',')}) uses unusual parameters — ` +
            `non-round or extreme values suggest optimizer-derived settings that may not generalize.`
          );
        } else {
          score += 0.5;
          findings.push(
            `${ind.name}(${ind.params.join(',')}) uses non-default parameters. ` +
            `Verify these weren't selected by in-sample optimization.`
          );
        }
      }
    }
  }

  if (parsed.length >= 5) {
    score += parsed.length - 4;
    findings.push(
      `Strategy uses ${parsed.length} indicators — high indicator count increases ` +
      `degrees of freedom and overfitting probability. Consider whether each adds independent signal.`
    );
  }

  if (findings.length === 0) {
    findings.push('No major overfitting red flags detected from indicator selection alone.');
  }

  let level;
  if (score >= 5) level = 'HIGH';
  else if (score >= 2) level = 'MODERATE';
  else level = 'LOW';

  return { level, score: Math.round(score * 10) / 10, findings };
}

function analyzeRegimeSensitivity(parsed, input) {
  const findings = [];
  const categories = {};
  for (const ind of parsed) {
    const cat = classifyIndicator(ind.name);
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(ind);
  }

  const hasTrend = (categories.trend || []).length > 0;
  const hasMomentum = (categories.momentum || []).length > 0;
  const hasVolatility = (categories.volatility || []).length > 0;
  const hasVolume = (categories.volume || []).length > 0;

  const rules = (input.entryRules + ' ' + input.exitRules).toLowerCase();
  const usesCrossover = /cross|above|below|over|under/.test(rules);
  const usesBreakout = /break|high|low|range|channel/.test(rules);
  const usesMeanReversion = /overbought|oversold|revert|mean|bounce|pullback/.test(rules);

  if (hasTrend && !usesMeanReversion) {
    findings.push(
      'TRENDING BIAS: Strategy relies on trend-following indicators without mean-reversion logic — ' +
      'expect significant losses during ranging/choppy markets.'
    );
  }

  if (usesMeanReversion && !hasTrend) {
    findings.push(
      'MEAN-REVERSION BIAS: Strategy buys dips/sells rips without trend confirmation — ' +
      'will get crushed in strong trending moves or momentum crashes.'
    );
  }

  if (!hasVolatility) {
    findings.push(
      'NO VOLATILITY FILTER: Strategy lacks volatility-based indicators — ' +
      'position sizing and entry timing are blind to regime changes in volatility.'
    );
  }

  if (!hasVolume) {
    findings.push(
      'NO VOLUME CONFIRMATION: Strategy ignores volume — entries may fire on thin liquidity, ' +
      'increasing slippage risk and false breakout frequency.'
    );
  }

  const period = input.backtestPeriod || '';
  if (period.includes('2020') || period.includes('2021')) {
    findings.push(
      'BACKTEST PERIOD WARNING: 2020-2021 included unprecedented monetary stimulus and retail mania — ' +
      'strategies optimized on this period may not survive normal conditions.'
    );
  }
  const periodYearMatch = period.match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (periodYearMatch) {
    const startYear = parseInt(periodYearMatch[1]);
    const endYear = parseInt(periodYearMatch[2]);
    if ((startYear <= 2021) && endYear < 2022) {
      findings.push(
        'MISSING BEAR MARKET: Backtest does not appear to include the 2022 drawdown — ' +
        'strategy is untested in a sustained downtrend environment.'
      );
    }
  }

  const market = (input.market || '').toUpperCase();
  if (market.includes('BTC') || market.includes('ETH') || market.includes('CRYPTO')) {
    findings.push(
      'CRYPTO REGIME NOTE: Crypto markets exhibit 80%+ drawdowns cyclically. ' +
      'Ensure strategy handles multi-year bear markets, not just pullbacks within bull trends.'
    );
  }

  const regimes = [];
  if (hasTrend && usesCrossover) regimes.push('trending');
  if (usesMeanReversion) regimes.push('ranging');
  if (usesBreakout) regimes.push('breakout/expansion');

  if (regimes.length <= 1) {
    findings.push(
      `Strategy appears optimized for ${regimes[0] || 'a single'} regime only. ` +
      'Consider adding regime detection or filtering to reduce exposure during unfavorable conditions.'
    );
  }

  if (findings.length === 0) {
    findings.push('Strategy appears to have some regime diversity, but always validate with out-of-sample data across multiple market conditions.');
  }

  return { vulnerableRegimes: regimes.length <= 1 ? ['opposite of primary'] : [], findings };
}

function analyzeDrawdown(input) {
  const findings = [];

  const winRate = parseFloat(input.winRate) || null;
  const profitFactor = parseFloat(input.profitFactor) || null;
  const maxDrawdown = parseFloat(input.maxDrawdown) || null;

  if (winRate && profitFactor) {
    const avgWinLossRatio = profitFactor * ((1 - winRate / 100) / (winRate / 100));
    if (avgWinLossRatio < 1 && winRate < 55) {
      findings.push(
        `Profit factor ${profitFactor} with win rate ${winRate}% implies an average win/loss ratio of ` +
        `${avgWinLossRatio.toFixed(2)} — this is fragile. A small drop in win rate will turn this unprofitable.`
      );
    }
    if (profitFactor < 1.2) {
      findings.push(
        `Profit factor of ${profitFactor} is dangerously close to breakeven (1.0) after accounting for ` +
        'commissions, slippage, and spread. Target at least 1.5 for live viability.'
      );
    }
  }

  if (maxDrawdown) {
    if (maxDrawdown > 30) {
      findings.push(
        `Max drawdown of ${maxDrawdown}% is severe — most traders cannot psychologically withstand drawdowns ` +
        'beyond 25-30%. This will likely lead to strategy abandonment during live trading.'
      );
    }
    if (winRate && maxDrawdown > winRate) {
      findings.push(
        `Max drawdown (${maxDrawdown}%) exceeds win rate (${winRate}%) numerically — ` +
        'this pattern often indicates the strategy gives back gains in concentrated losing streaks.'
      );
    }
    if (profitFactor && maxDrawdown > profitFactor * 20) {
      findings.push(
        `Drawdown-to-profit-factor ratio is poor (${maxDrawdown}% / ${profitFactor} = ${(maxDrawdown / profitFactor).toFixed(1)}). ` +
        'A healthy ratio should be below 15.'
      );
    }
  }

  const curve = (input.equityCurve || '').toLowerCase();
  if (curve) {
    if (/sharp|crash|cliff|spike down|sudden/.test(curve)) {
      findings.push(
        'Equity curve shows sharp drawdowns — this indicates tail risk exposure. ' +
        'Consider adding max loss circuit breakers or volatility-adjusted position sizing.'
      );
    }
    if (/flat|sideways|stagnant/.test(curve)) {
      findings.push(
        'Extended flat periods in equity curve suggest the strategy has long stretches with no edge — ' +
        'opportunity cost is real. Consider regime filtering to sit out dead periods.'
      );
    }
    if (/up.*down|gain.*loss|profit.*drop/.test(curve)) {
      findings.push(
        'Equity curve shows a gain-then-loss pattern — classic sign of regime shift vulnerability. ' +
        'The strategy may have worked in one environment and failed when conditions changed.'
      );
    }
  }

  if (findings.length === 0) {
    findings.push('Insufficient drawdown data to analyze. Provide maxDrawdown, equityCurve, winRate, and profitFactor for a complete assessment.');
  }

  return { findings };
}

function analyzeEntryExit(input) {
  const findings = [];
  const entry = (input.entryRules || '').toLowerCase();
  const exit = (input.exitRules || '').toLowerCase();

  if (!entry) {
    findings.push('No entry rules provided — cannot analyze entry logic.');
    return { findings };
  }

  if (entry.includes('and') && (entry.match(/and/g) || []).length >= 3) {
    findings.push(
      'Entry requires 4+ simultaneous conditions — this heavily restricts trade frequency and is a hallmark of ' +
      'overfitting. Each added condition was likely found by the optimizer, not by market logic.'
    );
  }

  if (!exit || exit.length < 10) {
    findings.push(
      'Exit rules are vague or missing — entries matter far less than exits. ' +
      'A weak exit strategy will destroy even the best entries.'
    );
  }

  const hasStopMention = /stop|loss|risk|protect/.test(exit);
  const negatesStop = /no\s+(hard\s+)?stop|without\s+stop|no\s+stop.?loss|don'?t.*stop/i.test(exit);
  if (!hasStopMention || negatesStop) {
    findings.push(
      'No effective stop-loss in exit rules — this exposes the strategy to catastrophic tail losses. ' +
      'Every professional strategy needs a hard stop.'
    );
  }

  if (!/trail|move.*stop|tighten|scale/.test(exit) && /target|take profit|tp/.test(exit)) {
    findings.push(
      'Fixed take-profit without trailing mechanism — this caps winners while letting losers run to stop. ' +
      'Consider trailing stops or scaled exits to capture trending moves.'
    );
  }

  if (/time|bar|candle|session|day/.test(exit) && !/stop|loss/.test(exit)) {
    findings.push(
      'Time-based exit without a stop-loss — time exits alone do not protect against adverse moves. ' +
      'Combine time exits with price-based stops.'
    );
  }

  if (/buy.*sell|long.*short|both.*direction/i.test(entry)) {
    findings.push(
      'Strategy trades both directions — verify that long and short logic are independently profitable. ' +
      'Often one side subsidizes the other, masking a losing strategy.'
    );
  }

  if (/close.*open|yesterday|previous.*day|gap/.test(entry)) {
    findings.push(
      'Entry references prior-period values — ensure your backtest engine does not have look-ahead bias ' +
      'in how it handles bar boundaries and order fills.'
    );
  }

  if (findings.length === 0) {
    findings.push('Entry/exit rules appear structurally sound. Validate with walk-forward testing.');
  }

  return { findings };
}

function analyzeDataSnooping(input) {
  const findings = [];
  const parsed = (input.indicators || []).map(parseIndicatorName);

  const period = input.backtestPeriod || '';
  const periodMatch = period.match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (periodMatch) {
    const years = parseInt(periodMatch[2]) - parseInt(periodMatch[1]);
    if (years <= 2) {
      findings.push(
        `Backtest covers only ${years} year(s) — insufficient for statistical significance. ` +
        'Minimum 5 years recommended, ideally 10+ for daily timeframes.'
      );
    }
    if (years <= 4 && parsed.length >= 4) {
      findings.push(
        `${parsed.length} indicators optimized over ${years} years creates a high risk of curve-fitting. ` +
        'Rule of thumb: you need 200+ trades per free parameter for statistical validity.'
      );
    }
  }

  const market = (input.market || '').toUpperCase();
  if (market.includes('BTC') || market.includes('CRYPTO')) {
    if (periodMatch && parseInt(periodMatch[1]) >= 2015) {
      findings.push(
        'Crypto backtest starts after the asset class gained mainstream attention — ' +
        'survivorship bias is inherent since you selected an asset that succeeded.'
      );
    }
  }

  const rules = (input.entryRules + ' ' + input.exitRules).toLowerCase();
  if (/specific|exact|precisely|on.*date|after.*event/.test(rules)) {
    findings.push(
      'Entry/exit rules reference specific values or events — this is a data snooping red flag. ' +
      'Rules should be general enough to apply to unseen data.'
    );
  }

  const paramCount = parsed.reduce((sum, ind) => sum + ind.params.length, 0);
  if (paramCount >= 8) {
    findings.push(
      `Total of ${paramCount} optimizable parameters across all indicators — ` +
      'high parameter count exponentially increases the chance of finding spurious patterns. ' +
      'Reduce to 3-4 total parameters maximum.'
    );
  }

  if (!/walk.?forward|out.?of.?sample|oos|monte.?carlo|paper.?trad/i.test(JSON.stringify(input))) {
    findings.push(
      'No mention of walk-forward testing, out-of-sample validation, or paper trading — ' +
      'without these, backtest results should be assumed to be 40-60% overstated.'
    );
  }

  if (findings.length === 0) {
    findings.push('No obvious data snooping flags, but always validate with truly out-of-sample data.');
  }

  return { findings };
}

function generateSuggestions(overfitting, regime, drawdown, entryExit, dataSnooping, input) {
  const suggestions = [];

  if (overfitting.level === 'HIGH' || overfitting.score >= 4) {
    suggestions.push({
      priority: 1,
      title: 'Reduce indicator redundancy',
      action: 'Remove correlated indicators. Keep one trend, one momentum, and one volatility indicator maximum. ' +
        'Re-run the backtest — if performance drops significantly, the removed indicators were just adding noise-fit.'
    });
  }

  if (regime.findings.some(f => f.includes('VOLATILITY') || f.includes('regime'))) {
    suggestions.push({
      priority: suggestions.length === 0 ? 1 : 2,
      title: 'Add regime detection filter',
      action: 'Implement a volatility regime filter (e.g., ATR percentile rank or VIX-based for equities). ' +
        'Only take trades when the current regime matches the strategy\'s strengths. ' +
        'This alone can cut drawdowns 30-50%.'
    });
  }

  if (entryExit.findings.some(f => f.includes('stop-loss') || f.includes('exit'))) {
    suggestions.push({
      priority: suggestions.length === 0 ? 1 : 2,
      title: 'Implement proper risk management exits',
      action: 'Add ATR-based stop-losses (e.g., 2x ATR from entry) and trailing stops that lock in profits. ' +
        'Position size each trade so max loss per trade is 1-2% of equity. ' +
        'This converts any strategy from gambling to a proper trading system.'
    });
  }

  if (dataSnooping.findings.some(f => f.includes('walk-forward') || f.includes('out-of-sample'))) {
    suggestions.push({
      priority: suggestions.length <= 1 ? 2 : 3,
      title: 'Run walk-forward validation',
      action: 'Split data into 70% in-sample / 30% out-of-sample. Optimize on in-sample, test on out-of-sample. ' +
        'Then roll the window forward and repeat. Expect 30-50% performance degradation — if it survives, the edge may be real.'
    });
  }

  if (drawdown.findings.some(f => f.includes('severe') || f.includes('fragile'))) {
    suggestions.push({
      priority: suggestions.length <= 1 ? 2 : 3,
      title: 'Add position sizing and drawdown controls',
      action: 'Implement Kelly criterion or fixed-fractional sizing. Add a circuit breaker that halves position size after a 15% drawdown ' +
        'and stops trading after 25%. This preserves capital for recovery.'
    });
  }

  if (suggestions.length < 3) {
    const defaults = [
      {
        priority: 3,
        title: 'Paper trade for 3 months minimum',
        action: 'Before going live, run the strategy on paper for at least 3 months (60+ trades). ' +
          'Compare paper results to backtest expectations. If paper performance is >30% worse, the backtest is overfit.'
      },
      {
        priority: 3,
        title: 'Test on correlated but different instruments',
        action: 'If the strategy works on BTC, test it on ETH. If it works on SPX, test on NDX. ' +
          'A robust strategy should show positive (even if reduced) performance on related instruments without re-optimization.'
      },
      {
        priority: 3,
        title: 'Reduce total free parameters to 3 or fewer',
        action: 'Count every adjustable number in your strategy (indicator periods, thresholds, stop distances). ' +
          'Reduce to 3 maximum. Fewer parameters = less curve-fit risk = more robust live performance.'
      }
    ];

    for (const d of defaults) {
      if (suggestions.length >= 3) break;
      if (!suggestions.some(s => s.title === d.title)) {
        suggestions.push(d);
      }
    }
  }

  return suggestions
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 3)
    .map((s, i) => ({ ...s, rank: i + 1 }));
}

function analyzeStrategy(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Input must be a strategy description object');
  }

  const required = ['indicators', 'entryRules', 'exitRules', 'market'];
  const missing = required.filter(f => !input[f]);
  if (missing.length > 0) {
    throw new Error(`Missing required fields: ${missing.join(', ')}`);
  }

  const parsed = (input.indicators || []).map(parseIndicatorName);

  const overfitting = analyzeOverfittingRisk(parsed);
  const regime = analyzeRegimeSensitivity(parsed, input);
  const drawdown = analyzeDrawdown(input);
  const entryExit = analyzeEntryExit(input);
  const dataSnooping = analyzeDataSnooping(input);
  const suggestions = generateSuggestions(overfitting, regime, drawdown, entryExit, dataSnooping, input);

  return {
    strategyName: input.name || 'Unnamed Strategy',
    market: input.market,
    backtestPeriod: input.backtestPeriod || 'Not specified',
    sections: {
      OVERFITTING_RISK: overfitting,
      REGIME_SENSITIVITY: regime,
      DRAWDOWN_ANALYSIS: drawdown,
      ENTRY_EXIT_CRITIQUE: entryExit,
      DATA_SNOOPING: dataSnooping,
      IMPROVEMENT_SUGGESTIONS: suggestions
    }
  };
}

module.exports = { analyzeStrategy };
