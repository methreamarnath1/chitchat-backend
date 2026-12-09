const config = require('../config');
const AppError = require('../utils/AppError');

// Thin proxy to the Giphy API so the API key stays on the server.
// Returns the same small shape for every GIF, ready to send as a message.
function shape(g) {
  const img = g.images || {};
  const main = img.downsized_medium || img.fixed_width || img.original;
  const still = img.fixed_width_still || img.downsized_still || img.original_still;
  return {
    id: g.id,
    title: g.title || '',
    url: main?.url || '',
    previewUrl: still?.url || '',
    width: Number(main?.width) || 0,
    height: Number(main?.height) || 0,
  };
}

async function giphy(path, params) {
  if (!config.gif.giphyApiKey) throw new AppError(503, 'GIF search is not configured on the server');
  const qs = new URLSearchParams({ api_key: config.gif.giphyApiKey, rating: 'pg-13', ...params });
  let res;
  try {
    res = await fetch(`https://api.giphy.com/v1/gifs/${path}?${qs}`, { signal: AbortSignal.timeout(8000) });
  } catch (e) {
    throw new AppError(502, 'GIF service is not reachable right now');
  }
  if (!res.ok) throw new AppError(502, 'GIF service returned an error');
  const json = await res.json();
  return {
    gifs: (json.data || []).map(shape).filter((g) => g.url),
    pagination: {
      offset: json.pagination?.offset ?? 0,
      count: json.pagination?.count ?? 0,
      total: json.pagination?.total_count ?? 0,
    },
  };
}

exports.trending = async (req, res) => {
  const data = await giphy('trending', { limit: req.query.limit, offset: req.query.offset });
  res.json({ success: true, data });
};

exports.search = async (req, res) => {
  const data = await giphy('search', { q: req.query.q, limit: req.query.limit, offset: req.query.offset });
  res.json({ success: true, data });
};
