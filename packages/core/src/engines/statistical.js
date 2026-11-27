/**
 * @fileoverview Core mathematical & statistical primitives:
 * descriptive statistics, Wilson & Normal confidence intervals,
 * exact Binomial test, Chi-Square goodness-of-fit (with incomplete gamma p-value),
 * and Wald-Wolfowitz runs test.
 */

const LANCZOS_COEFFS = [
  76.18009172947146,
  -86.50532032941677,
  24.01409824083091,
  -1.231739572450155,
  0.1208650973866179e-2,
  -0.5395239384953e-5
];

/**
 * Natural logarithm of the Gamma function via Lanczos approximation.
 * @param {number} z
 * @returns {number}
 */
export function logGamma(z) {
  if (z <= 0) {
    return Infinity;
  }
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < LANCZOS_COEFFS.length; j += 1) {
    y += 1;
    ser += LANCZOS_COEFFS[j] / y;
  }
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

/**
 * Error function erf(x) using Abramowitz & Stegun 7.1.26 approximation.
 * @param {number} x
 * @returns {number}
 */
export function erf(x) {
  const sign = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

/**
 * Standard normal cumulative distribution function Phi(z).
 * @param {number} z
 * @returns {number}
 */
export function normalCdf(z) {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

/**
 * Regularized lower incomplete gamma P(a, x) via power series (used when x < a + 1).
 * @param {number} a
 * @param {number} x
 * @returns {number}
 */
function gammaPSeries(a, x) {
  if (x <= 0) return 0;
  const gln = logGamma(a);
  let ap = a;
  let sum = 1 / a;
  let del = sum;
  for (let n = 1; n <= 200; n += 1) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * 1e-12) {
      break;
    }
  }
  return sum * Math.exp(-x + a * Math.log(x) - gln);
}

/**
 * Regularized upper incomplete gamma Q(a, x) via modified Lentz continued fraction.
 * @param {number} a
 * @param {number} x
 * @returns {number}
 */
function gammaQContinuedFraction(a, x) {
  const gln = logGamma(a);
  const fpMin = 1e-300;
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) {
      break;
    }
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}

/**
 * Upper tail probability P(Chi^2_df >= chiSq) = Q(df/2, chiSq/2).
 * @param {number} chiSq
 * @param {number} df
 * @returns {number}
 */
export function chiSquarePValue(chiSq, df) {
  if (!Number.isFinite(chiSq) || !Number.isFinite(df) || df <= 0 || chiSq < 0) {
    return 1;
  }
  if (chiSq === 0) return 1;
  const a = df / 2;
  const x = chiSq / 2;
  const q = x < a + 1 ? 1 - gammaPSeries(a, x) : gammaQContinuedFraction(a, x);
  return Math.max(0, Math.min(1, q));
}

/**
 * @param {Array<number>} values
 * @returns {number}
 */
export function sum(values) {
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    total += values[i];
  }
  return total;
}

/**
 * @param {Array<number>} values
 * @returns {number}
 */
export function mean(values) {
  if (!values || values.length === 0) return 0;
  return sum(values) / values.length;
}

/**
 * Computes sample (ddof=1) or population (ddof=0) variance.
 * @param {Array<number>} values
 * @param {number} [ddof=1]
 * @returns {number}
 */
export function variance(values, ddof = 1) {
  if (!values || values.length <= ddof) return 0;
  const m = mean(values);
  let sq = 0;
  for (let i = 0; i < values.length; i += 1) {
    const d = values[i] - m;
    sq += d * d;
  }
  return sq / (values.length - ddof);
}

/**
 * @param {Array<number>} values
 * @param {number} [ddof=1]
 * @returns {number}
 */
export function stdDev(values, ddof = 1) {
  return Math.sqrt(Math.max(0, variance(values, ddof)));
}

/**
 * Standard error of the mean.
 * @param {Array<number>} values
 * @returns {number}
 */
export function standardError(values) {
  if (!values || values.length < 2) return 0;
  return stdDev(values, 1) / Math.sqrt(values.length);
}

/**
 * Linearly interpolated quantile for p in [0, 1].
 * @param {Array<number>} values
 * @param {number} p
 * @returns {number}
 */
export function quantile(values, p) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.max(0, Math.min(1, p));
  const idx = clamped * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

/**
 * @param {Array<number>} values
 * @returns {number}
 */
export function median(values) {
  return quantile(values, 0.5);
}

/**
 * Full descriptive statistics summary for a numeric series.
 * @param {Array<number>} values
 */
export function describeSeries(values) {
  if (!values || values.length === 0) {
    return {
      count: 0,
      sum: 0,
      mean: 0,
      median: 0,
      variance: 0,
      stdDev: 0,
      standardError: 0,
      min: 0,
      max: 0,
      q25: 0,
      q75: 0
    };
  }
  let minVal = values[0];
  let maxVal = values[0];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < minVal) minVal = values[i];
    if (values[i] > maxVal) maxVal = values[i];
  }
  const m = mean(values);
  const v = variance(values, values.length > 1 ? 1 : 0);
  const sd = Math.sqrt(Math.max(0, v));
  const se = values.length > 1 ? sd / Math.sqrt(values.length) : 0;
  return {
    count: values.length,
    sum: sum(values),
    mean: m,
    median: median(values),
    variance: v,
    stdDev: sd,
    standardError: se,
    min: minVal,
    max: maxVal,
    q25: quantile(values, 0.25),
    q75: quantile(values, 0.75)
  };
}

/**
 * Wilson score confidence interval for a binomial proportion.
 * Safe for small n and boundary p=0 or p=1.
 * @param {number} successes
 * @param {number} trials
 * @param {number} [z=1.96]
 */
export function wilsonInterval(successes, trials, z = 1.96) {
  if (!Number.isFinite(trials) || trials <= 0) {
    return {
      lower: 0,
      upper: 1,
      point: 0,
      trials: 0,
      successes: 0,
      z
    };
  }
  const k = Math.max(0, Math.min(trials, successes));
  const pHat = k / trials;
  const z2 = z * z;
  const denom = 1 + z2 / trials;
  const center = (pHat + z2 / (2 * trials)) / denom;
  const halfWidth = (z * Math.sqrt((pHat * (1 - pHat) + z2 / (4 * trials)) / trials)) / denom;

  return {
    lower: Math.max(0, center - halfWidth),
    upper: Math.min(1, center + halfWidth),
    point: pHat,
    trials,
    successes: k,
    z
  };
}

/**
 * Normal-approximation confidence interval for a continuous sample mean.
 * @param {number} sampleMean
 * @param {number} sampleStdDev
 * @param {number} n
 * @param {number} [z=1.96]
 */
export function normalInterval(sampleMean, sampleStdDev, n, z = 1.96) {
  if (!Number.isFinite(n) || n <= 0) {
    return {
      lower: 0,
      upper: 0,
      point: 0,
      margin: 0,
      standardError: 0,
      n: 0,
      z
    };
  }
  const se = n > 1 ? Math.max(0, sampleStdDev) / Math.sqrt(n) : 0;
  const margin = z * se;
  return {
    lower: sampleMean - margin,
    upper: sampleMean + margin,
    point: sampleMean,
    margin,
    standardError: se,
    n,
    z
  };
}

/**
 * Binomial probability mass P(X = k) for X ~ Binomial(n, p).
 * @param {number} k
 * @param {number} n
 * @param {number} p
 * @returns {number}
 */
export function binomialPmf(k, n, p) {
  if (k < 0 || k > n) return 0;
  if (p <= 0) return k === 0 ? 1 : 0;
  if (p >= 1) return k === n ? 1 : 0;
  const logComb = logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
  const logProb = logComb + k * Math.log(p) + (n - k) * Math.log(1 - p);
  return Math.exp(logProb);
}

/**
 * Binomial hypothesis test for H0: p = p0.
 * Uses exact binomial sum for trials <= 2000, normal approximation for larger trials.
 * @param {number} successes
 * @param {number} trials
 * @param {number} p0
 * @param {'two-sided'|'greater'|'less'} [alternative='two-sided']
 */
export function binomialTest(successes, trials, p0, alternative = 'two-sided') {
  if (trials <= 0 || p0 <= 0 || p0 >= 1) {
    return {
      trials,
      successes,
      nullProb: p0,
      observedRate: trials > 0 ? successes / trials : 0,
      expected: trials * p0,
      zScore: 0,
      pValue: 1,
      significantAt05: false,
      method: 'degenerate'
    };
  }

  const k = Math.max(0, Math.min(trials, Math.round(successes)));
  const expected = trials * p0;
  const sd = Math.sqrt(trials * p0 * (1 - p0));
  const zScore = sd > 0 ? (k - expected) / sd : 0;

  let pValue = 1;
  let method = 'exact';

  if (trials <= 2000) {
    if (alternative === 'greater') {
      let sumP = 0;
      for (let i = k; i <= trials; i += 1) {
        sumP += binomialPmf(i, trials, p0);
      }
      pValue = Math.min(1, sumP);
    } else if (alternative === 'less') {
      let sumP = 0;
      for (let i = 0; i <= k; i += 1) {
        sumP += binomialPmf(i, trials, p0);
      }
      pValue = Math.min(1, sumP);
    } else {
      const pObs = binomialPmf(k, trials, p0);
      let sumP = 0;
      for (let i = 0; i <= trials; i += 1) {
        const pi = binomialPmf(i, trials, p0);
        if (pi <= pObs + 1e-12) {
          sumP += pi;
        }
      }
      pValue = Math.min(1, sumP);
    }
  } else {
    method = 'normal-approx';
    const cc = k > expected ? -0.5 : (k < expected ? 0.5 : 0);
    const zCC = sd > 0 ? (k + cc - expected) / sd : 0;
    if (alternative === 'greater') {
      pValue = 1 - normalCdf((k - 0.5 - expected) / sd);
    } else if (alternative === 'less') {
      pValue = normalCdf((k + 0.5 - expected) / sd);
    } else {
      pValue = Math.min(1, 2 * (1 - normalCdf(Math.abs(zCC))));
    }
  }

  return {
    trials,
    successes: k,
    nullProb: p0,
    observedRate: k / trials,
    expected,
    zScore,
    pValue: Math.max(0, Math.min(1, pValue)),
    significantAt05: pValue < 0.05,
    method
  };
}

/**
 * Chi-Square Goodness-of-Fit test comparing observed counts against expected counts.
 * @param {Array<number>} observed
 * @param {Array<number>} expected
 */
export function chiSquareGoodnessOfFit(observed, expected) {
  if (!Array.isArray(observed) || !Array.isArray(expected) || observed.length !== expected.length || observed.length < 2) {
    return {
      statistic: 0,
      df: 0,
      pValue: 1,
      significantAt05: false,
      lowExpectedWarning: true,
      contributions: []
    };
  }

  let stat = 0;
  let lowExpectedWarning = false;
  const contributions = [];
  for (let i = 0; i < observed.length; i += 1) {
    const o = observed[i];
    const e = expected[i];
    if (e <= 0) {
      return {
        statistic: 0,
        df: 0,
        pValue: 1,
        significantAt05: false,
        lowExpectedWarning: true,
        contributions: []
      };
    }
    if (e < 5) lowExpectedWarning = true;
    const c = ((o - e) * (o - e)) / e;
    stat += c;
    contributions.push(c);
  }

  const df = observed.length - 1;
  const pValue = chiSquarePValue(stat, df);
  return {
    statistic: stat,
    df,
    pValue,
    significantAt05: pValue < 0.05,
    lowExpectedWarning,
    contributions
  };
}

/**
 * Wald-Wolfowitz Runs Test for randomness/independence of a binary sequence.
 * @param {Array<boolean|number>} sequence
 */
export function runsTest(sequence) {
  if (!Array.isArray(sequence) || sequence.length < 4) {
    return {
      n: sequence ? sequence.length : 0,
      n1: 0,
      n0: 0,
      runs: 0,
      expectedRuns: 0,
      zScore: 0,
      pValue: 1,
      independentAt05: true,
      adequateSample: false
    };
  }

  const bin = sequence.map((x) => (x ? 1 : 0));
  let n1 = 0;
  let n0 = 0;
  let runs = 1;
  for (let i = 0; i < bin.length; i += 1) {
    if (bin[i] === 1) n1 += 1;
    else n0 += 1;
    if (i > 0 && bin[i] !== bin[i - 1]) {
      runs += 1;
    }
  }

  if (n1 === 0 || n0 === 0) {
    return {
      n: bin.length,
      n1,
      n0,
      runs,
      expectedRuns: 1,
      zScore: 0,
      pValue: 1,
      independentAt05: true,
      adequateSample: false
    };
  }

  const n = n1 + n0;
  const expectedRuns = (2 * n1 * n0) / n + 1;
  const varianceRuns = (2 * n1 * n0 * (2 * n1 * n0 - n)) / (n * n * (n - 1));
  const sdRuns = Math.sqrt(Math.max(0, varianceRuns));
  const zScore = sdRuns > 0 ? (runs - expectedRuns) / sdRuns : 0;
  const pValue = Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(zScore)))));

  return {
    n,
    n1,
    n0,
    runs,
    expectedRuns,
    zScore,
    pValue,
    independentAt05: pValue >= 0.05,
    adequateSample: n1 >= 5 && n0 >= 5
  };
}
