const { getSetting, setSetting } = require('../db');
const { getVietnamTimeParts } = require('../utils/text');

const FALLBACK_GOLD = {
  brand: 'SJC 9999',
  buy: 134000000,
  sell: 138000000,
  buyTrieu: '134.0',
  sellTrieu: '138.0',
  displayText: 'SJC 134.0/138.0TR',
  source: 'Dữ liệu dự phòng',
  sourceUrl: '',
  stale: true,
  updatedAt: null,
  lastError: 'Chưa lấy được giá vàng trực tuyến',
};

function formatTrieu(vnd) {
  if (!Number.isFinite(vnd) || vnd <= 0) return '0.0';
  // Neu nguon tra ve don vi trieu (vi du 134.5) thi giu nguyen; neu la VND (>= 1e6) thi chia 1e6
  const val = vnd >= 1000000 ? vnd / 1000000 : vnd >= 1000 ? vnd / 1000 : vnd;
  return val.toFixed(1);
}

function buildGoldRecord({ brand, buy, sell, source, sourceUrl, stale = false, lastError = null }) {
  const buyVnd = buy >= 1000000 ? Math.round(buy) : buy >= 1000 ? Math.round(buy * 1000) : Math.round(buy * 1000000);
  const sellVnd = sell >= 1000000 ? Math.round(sell) : sell >= 1000 ? Math.round(sell * 1000) : Math.round(sell * 1000000);
  const buyTrieu = formatTrieu(buyVnd);
  const sellTrieu = formatTrieu(sellVnd);
  const shortBrand = /DOJI/i.test(brand) ? 'DOJI' : 'SJC';

  return {
    brand,
    buy: buyVnd,
    sell: sellVnd,
    buyTrieu,
    sellTrieu,
    displayText: `${shortBrand} ${buyTrieu}/${sellTrieu}TR`,
    source,
    sourceUrl,
    stale,
    updatedAt: getVietnamTimeParts().isoLocal,
    lastError,
  };
}

/**
 * Thu parse du lieu tu JSON (vang.today hoac JSON chung) hoac XML SJC
 */
function parseGoldPayload(rawText, url) {
  const trimmed = rawText.trim();

  // 1. JSON (vi du: https://www.vang.today/api/prices?type=SJL1L10 hoac DOHNL)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed);

    if (data && data.success && Number(data.buy) > 0 && Number(data.sell) > 0) {
      const brand = data.name || (String(data.type || '').includes('DO') ? 'DOJI' : 'SJC 9999');
      return buildGoldRecord({
        brand,
        buy: Number(data.buy),
        sell: Number(data.sell),
        source: `vang.today (${brand})`,
        sourceUrl: url,
        stale: false,
      });
    }

    // Ho tro format dang { prices: { SJL1L10: { buy, sell, name } } }
    if (data && data.prices && typeof data.prices === 'object') {
      const candidate = data.prices.SJL1L10 || data.prices.DOHNL || Object.values(data.prices)[0];
      if (candidate && Number(candidate.buy) > 0 && Number(candidate.sell) > 0) {
        const brand = candidate.name || 'SJC';
        return buildGoldRecord({
          brand,
          buy: Number(candidate.buy),
          sell: Number(candidate.sell),
          source: `vang.today (${brand})`,
          sourceUrl: url,
          stale: false,
        });
      }
    }

    // Ho tro format co mang results
    if (data && Array.isArray(data.results) && data.results.length > 0) {
      const item = data.results[0];
      const buy = Number(item.buy_1l || item.buy_hcm || item.buy_hn || item.buy);
      const sell = Number(item.sell_1l || item.sell_hcm || item.sell_hn || item.sell);
      if (buy > 0 && sell > 0) {
        return buildGoldRecord({
          brand: item.name || 'SJC',
          buy,
          sell,
          source: new URL(url).hostname,
          sourceUrl: url,
          stale: false,
        });
      }
    }
  }

  // 2. XML SJC (<item buy="..." sell="..." type="..."/>)
  if (trimmed.includes('<item') && trimmed.includes('buy=')) {
    const match = trimmed.match(/<item[^>]*buy="([\d.,]+)"[^>]*sell="([\d.,]+)"[^>]*type="([^"]+)"/i);
    if (match) {
      const buyNum = Number(match[1].replace(/,/g, ''));
      const sellNum = Number(match[2].replace(/,/g, ''));
      if (buyNum > 0 && sellNum > 0) {
        return buildGoldRecord({
          brand: match[3] || 'SJC',
          buy: buyNum,
          sell: sellNum,
          source: 'SJC XML',
          sourceUrl: url,
          stale: false,
        });
      }
    }
  }

  throw new Error('Dinh dang du lieu gia vang khong nhan dien duoc');
}

class GoldService {
  constructor() {
    const cached = getSetting('gold_cache');
    this.current = cached
      ? { ...FALLBACK_GOLD, ...cached }
      : { ...FALLBACK_GOLD, updatedAt: getVietnamTimeParts().isoLocal };
  }

  getConfiguredUrls() {
    return [
      process.env.GOLD_API_PRIMARY_URL,
      process.env.GOLD_API_SECONDARY_URL,
      process.env.GOLD_API_TERTIARY_URL,
    ]
      .map((u) => (u || '').trim())
      .filter(Boolean);
  }

  getCurrent() {
    return this.current;
  }

  async refresh() {
    const urls = this.getConfiguredUrls();
    const errors = [];

    for (const url of urls) {
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(7000),
          headers: {
            Accept: 'application/json, application/xml, text/xml, */*',
            'User-Agent': 'QuangBaoLED-IoT-Backend/1.0',
          },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const text = await res.text();
        const parsed = parseGoldPayload(text, url);
        this.current = parsed;
        setSetting('gold_cache', this.current);
        return { ok: true, gold: this.current };
      } catch (err) {
        errors.push(`${url}: ${err.message}`);
      }
    }

    // Tat ca nguon deu loi -> giu du lieu du phong / cu va gan co stale = true
    this.current = {
      ...this.current,
      stale: true,
      source: this.current.source.includes('Dự phòng')
        ? this.current.source
        : `${this.current.source} (Dự phòng)`,
      lastError: errors.join(' | ') || 'Không có URL nguồn giá vàng hợp lệ',
    };
    setSetting('gold_cache', this.current);
    return { ok: false, gold: this.current, errors };
  }
}

module.exports = { GoldService };
