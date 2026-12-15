// Fetches & caches official Valorant Agent portraits, Map banners, and Rank emblems
// from valorant-api.com (no API key required) with graceful localStorage caching & fallbacks.

import { renderRankEmblem } from './icons.js';

const ASSET_CACHE_KEY = 'val_kp_assets_v2';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_TIER_UUID = '03621f52-342b-cf4e-4f86-9350a49c6d04';

let assetStore = {
  tierUuid: DEFAULT_TIER_UUID,
  agents: {},
  agentRoles: {},
  maps: {},
  loaded: false,
};

let loadPromise = null;

function normKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function hydrateFromStorage() {
  try {
    const raw = localStorage.getItem(ASSET_CACHE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return false;
    const fresh = Date.now() - Number(parsed.fetchedAt || 0) < CACHE_TTL_MS;
    if (parsed.tierUuid) assetStore.tierUuid = parsed.tierUuid;
    if (parsed.agents && typeof parsed.agents === 'object') assetStore.agents = parsed.agents;
    if (parsed.agentRoles && typeof parsed.agentRoles === 'object') assetStore.agentRoles = parsed.agentRoles;
    if (parsed.maps && typeof parsed.maps === 'object') assetStore.maps = parsed.maps;
    assetStore.loaded = fresh && Object.keys(assetStore.agents).length > 0;
    return assetStore.loaded;
  } catch {
    return false;
  }
}

hydrateFromStorage();

export function loadValorantAssets(onReady) {
  if (assetStore.loaded) return Promise.resolve(assetStore);
  if (loadPromise) return loadPromise;

  loadPromise = Promise.all([
    fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true').then((r) => (r.ok ? r.json() : null)),
    fetch('https://valorant-api.com/v1/maps').then((r) => (r.ok ? r.json() : null)),
    fetch('https://valorant-api.com/v1/competitivetiers').then((r) => (r.ok ? r.json() : null)),
  ])
    .then(([agentsRes, mapsRes, tiersRes]) => {
      const agents = { ...assetStore.agents };
      const agentRoles = { ...assetStore.agentRoles };
      for (const a of agentsRes?.data || []) {
        const key = normKey(a?.displayName);
        if (key && a?.displayIcon) agents[key] = a.displayIcon;
        const roleName = String(a?.role?.displayName || '').toLowerCase();
        if (key && (roleName === 'duelist' || roleName === 'initiator' || roleName === 'controller' || roleName === 'sentinel')) {
          agentRoles[key] = roleName;
        }
      }

      const maps = { ...assetStore.maps };
      for (const m of mapsRes?.data || []) {
        const key = normKey(m?.displayName);
        const banner = m?.listViewIcon || m?.splash || '';
        if (key && banner) maps[key] = banner;
      }

      let tierUuid = assetStore.tierUuid || DEFAULT_TIER_UUID;
      const tierSets = tiersRes?.data;
      if (Array.isArray(tierSets) && tierSets.length > 0) {
        const latest = tierSets[tierSets.length - 1];
        if (latest?.uuid) tierUuid = latest.uuid;
      }

      assetStore = { tierUuid, agents, agentRoles, maps, loaded: true };
      try {
        localStorage.setItem(
          ASSET_CACHE_KEY,
          JSON.stringify({ fetchedAt: Date.now(), tierUuid, agents, agentRoles, maps })
        );
      } catch {
        // Ignore storage quota errors
      }
      if (typeof onReady === 'function') onReady(assetStore);
      return assetStore;
    })
    .catch(() => assetStore);

  return loadPromise;
}

export function getRankIconUrl(rankId) {
  const id = Number(rankId);
  if (!id || id < 3) return null;
  const uuid = assetStore.tierUuid || DEFAULT_TIER_UUID;
  return `https://media.valorant-api.com/competitivetiers/${uuid}/${id}/largeicon.png`;
}

export function getDynamicAgentRoleKey(agentName) {
  const key = normKey(agentName);
  if (!key || key === 'bilinmiyor' || key === 'unknown' || key === 'diger' || key === 'other') {
    return null;
  }
  return assetStore.agentRoles[key] || null;
}

export function getAgentIconUrl(agentName) {
  const key = normKey(agentName);
  if (!key || key === 'bilinmiyor' || key === 'unknown' || key === 'diger' || key === 'other') {
    return null;
  }
  return assetStore.agents[key] || null;
}

export function getMapBannerUrl(mapName) {
  const key = normKey(mapName);
  if (!key || key === 'bilinmiyor' || key === 'unknown' || key === 'diger' || key === 'other') {
    return null;
  }
  return assetStore.maps[key] || null;
}

export function renderRankVisual(rank, size = 48) {
  const px =
    typeof size === 'object' && size !== null
      ? Number(size.size) || 48
      : Number(size) || 48;
  const url = getRankIconUrl(rank?.id);
  const alt = rank?.name || 'Rank';
  if (!url) return renderRankEmblem(rank);
  return `
    <span class="val-rank-wrap" style="width:${px}px;height:${px}px;">
      <img class="val-rank-img" src="${url}" width="${px}" height="${px}" alt="${alt}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" />
      <span class="val-rank-fallback" style="display:none;width:${px}px;height:${px}px;">${renderRankEmblem(rank)}</span>
    </span>
  `;
}

export function renderAgentAvatar(agentName, roleColor = '#66788E', size = 38) {
  const url = getAgentIconUrl(agentName);
  const cleanName = String(agentName || '?').trim();
  const initial = cleanName && cleanName !== 'Bilinmiyor' && cleanName !== 'Unknown'
    ? cleanName.charAt(0).toUpperCase()
    : '?';

  if (url) {
    return `
      <span class="agent-avatar" style="width:${size}px;height:${size}px;--role-accent:${roleColor};">
        <img class="agent-avatar-img" src="${url}" width="${size}" height="${size}" alt="${cleanName}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
        <span class="agent-avatar-fallback" style="display:none;">${initial}</span>
      </span>
    `;
  }
  return `
    <span class="agent-avatar" style="width:${size}px;height:${size}px;--role-accent:${roleColor};">
      <span class="agent-avatar-fallback">${initial}</span>
    </span>
  `;
}
