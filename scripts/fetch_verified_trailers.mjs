import fs from 'node:fs';

const seed = JSON.parse(fs.readFileSync('./src/data/verifiedRealAccountSeed.json', 'utf8'));
const games = Object.values(seed.platforms || {}).flat().map((item) => ({
  canonicalGameId: `canon_${(item.metadata?.normalizedTitle || item.source.title).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
  title: item.source.title,
  normalizedTitle: item.source.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
  installationStatus: item.source.installationStatus,
  sources: [item.source],
}));

const installed = games.filter((g) => g.installationStatus === 'installed');
const multi = games.filter((g) => g.sources.length > 1);
const popularNames = [
  'counter strike 2',
  'borderlands 2',
  'dayz',
  '7 days to die',
  'this war of mine',
  'metro 2033 redux',
  'for honor',
  'inside',
  'tom clancys ghost recon wildlands',
  'tom clancys ghost recon breakpoint',
  'tom clancys ghost recon future soldier',
  'in sound mind',
  'terraforming mars',
  'bioshock remastered',
  'fallout 3 game of the year edition',
];
const popular = games.filter((g) => popularNames.includes(g.normalizedTitle));

const targetMap = new Map();
[...installed, ...multi, ...popular].forEach((g) => targetMap.set(g.canonicalGameId, g));
const targets = Array.from(targetMap.values());
console.log('Total target games to pre-verify:', targets.length);

const knownSteamIds = {
  canon_evil_within: '268050',
  canon_total_war_three_kingdoms: '779340',
  canon_dragon_age_inquisition: '1222690',
  canon_tom_clancys_ghost_recon_wildlands: '460930',
  canon_tom_clancys_ghost_recon_breakpoint: '2231380',
  canon_tom_clancys_ghost_recon_future_soldier: '212630',
  canon_in_sound_mind: '1119980',
  canon_terraforming_mars: '800270',
  canon_bioshock_remastered: '409710',
};

async function probeMp4Url(movieId) {
  if (!movieId) return null;
  const candidate = `https://video.akamai.steamstatic.com/store_trailers/${movieId}/movie_max.mp4`;
  try {
    const res = await fetch(candidate, { method: 'HEAD' });
    if (res.ok) return candidate;
  } catch {
    // ignore
  }
  return null;
}

async function run() {
  const result = {};
  for (const g of targets) {
    const steamSrc = g.sources.find(
      (s) => s.platformId === 'steam' && /^\d+$/.test(s.platformGameId)
    );
    const appId = steamSrc ? steamSrc.platformGameId : knownSteamIds[g.canonicalGameId];
    if (!appId) {
      console.log('Skipping no-appid:', g.canonicalGameId);
      continue;
    }
    try {
      const res = await fetch(
        `https://store.steampowered.com/api/appdetails?appids=${appId}&l=english`
      );
      const json = await res.json();
      const entry = json[appId];
      if (!entry || !entry.success || !entry.data) {
        console.log('No data for', g.title, appId);
        continue;
      }
      const d = entry.data;
      const movies = Array.isArray(d.movies) ? d.movies : [];
      const movie = movies.find((m) => m.highlight) || movies[0];
      const screenshots = Array.isArray(d.screenshots) ? d.screenshots : [];
      const heroBg =
        (screenshots[0] && screenshots[0].path_full) || d.background_raw || d.header_image;
      if (movie && (movie.hls_h264 || (movie.mp4 && (movie.mp4.max || movie.mp4['480'])))) {
        const hlsUrl = movie.hls_h264 || null;
        let mp4Url = (movie.mp4 && (movie.mp4.max || movie.mp4['480'])) || null;
        if (!mp4Url && movie.id) {
          mp4Url = await probeMp4Url(movie.id);
        }
        const webmUrl = (movie.webm && (movie.webm.max || movie.webm['480'])) || null;
        result[g.canonicalGameId] = {
          canonicalGameId: g.canonicalGameId,
          sourceType: hlsUrl ? 'hls_stream' : 'direct_mp4',
          videoUrl: hlsUrl || mp4Url,
          fallbackMp4Url: mp4Url || undefined,
          fallbackWebmUrl: webmUrl || undefined,
          posterUrl: movie.thumbnail || d.header_image,
          heroBackgroundUrl: heroBg || d.header_image,
          headerImageUrl: d.header_image,
          trailerTitle:
            (movie.name || `${g.title} Official Trailer`).replace(/^\?+/, '').trim() ||
            `${g.title} Official Trailer`,
          sourceAttribution: `Official Steam Storefront Trailer (AppID ${appId})`,
          matchedPlatformGameId: String(appId),
          verificationStatus: 'verified_official',
          verifiedAt: new Date().toISOString(),
          loop: true,
          shortDescription: d.short_description || undefined,
          developer: Array.isArray(d.developers) ? d.developers[0] : undefined,
          publisher: Array.isArray(d.publishers) ? d.publishers[0] : undefined,
          genres: Array.isArray(d.genres) ? d.genres.map((x) => x.description) : undefined,
        };
        console.log(
          'VERIFIED:',
          g.title,
          '->',
          result[g.canonicalGameId].sourceType,
          '| MP4 fallback:',
          Boolean(mp4Url),
          '|',
          result[g.canonicalGameId].trailerTitle
        );
      } else {
        console.log('NO MOVIE:', g.title, appId);
      }
    } catch (e) {
      console.log('ERR:', g.title, e.message);
    }
  }
  fs.writeFileSync('./src/data/verifiedGameTrailers.json', JSON.stringify(result, null, 2));
  console.log(
    'Saved verifiedGameTrailers.json with',
    Object.keys(result).length,
    'verified trailers.'
  );
}
run();
