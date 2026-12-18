import { CloudAvailability, GameEntry, PlatformId } from '../types/models';
import { normalizeGameTitle } from './deduplication';

interface CloudCatalogItem {
  normalizedTitle: string;
  services: Array<{
    serviceId: 'geforce_now' | 'xbox_cloud' | 'amazon_luna' | 'boosteroid';
    serviceName: string;
    compatibleStorefronts: PlatformId[];
    launchUrl?: string;
    notes?: string;
  }>;
}

/**
 * Verified cloud gaming compatibility matrix for major titles present in PC libraries.
 * Note: Cloud compatibility is represented strictly as a separate fact (cloudAvailability)
 * and NEVER treated as proof of account ownership.
 */
const VERIFIED_CLOUD_COMPATIBILITY: CloudCatalogItem[] = [
  {
    normalizedTitle: 'dying light',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic', 'gog'],
        launchUrl: 'https://play.geforcenow.com',
        notes: 'Requires owning Dying Light on Steam, Epic, or GOG',
      },
      {
        serviceId: 'boosteroid',
        serviceName: 'Boosteroid',
        compatibleStorefronts: ['steam', 'epic'],
        launchUrl: 'https://cloud.boosteroid.com',
      },
    ],
  },
  {
    normalizedTitle: 'enshrouded',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam'],
        launchUrl: 'https://play.geforcenow.com',
        notes: 'Supported via Steam library sync on GeForce NOW',
      },
      {
        serviceId: 'boosteroid',
        serviceName: 'Boosteroid',
        compatibleStorefronts: ['steam'],
        launchUrl: 'https://cloud.boosteroid.com',
      },
    ],
  },
  {
    normalizedTitle: 'ori and will of wisps',
    services: [
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
        notes: 'Included with Xbox Game Pass Ultimate cloud catalog',
      },
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'xbox'],
        launchUrl: 'https://play.geforcenow.com',
      },
    ],
  },
  {
    normalizedTitle: 'elder scrolls v skyrim special edition',
    services: [
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
      },
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic', 'xbox'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'boosteroid',
        serviceName: 'Boosteroid',
        compatibleStorefronts: ['steam', 'epic', 'xbox'],
        launchUrl: 'https://cloud.boosteroid.com',
      },
    ],
  },
  {
    normalizedTitle: 'destiny 2',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'boosteroid',
        serviceName: 'Boosteroid',
        compatibleStorefronts: ['steam', 'epic'],
        launchUrl: 'https://cloud.boosteroid.com',
      },
    ],
  },
  {
    normalizedTitle: 'naraka bladepoint',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic', 'xbox'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
      },
    ],
  },
  {
    normalizedTitle: 'warframe',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
    ],
  },
  {
    normalizedTitle: 'tom clancys rainbow six siege',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'ubisoft', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'amazon_luna',
        serviceName: 'Amazon Luna',
        compatibleStorefronts: ['ubisoft'],
        launchUrl: 'https://luna.amazon.com',
        notes: 'Supported via Ubisoft Connect account link on Amazon Luna',
      },
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
      },
    ],
  },
  {
    normalizedTitle: 'assassins creed origins',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'ubisoft', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'amazon_luna',
        serviceName: 'Amazon Luna',
        compatibleStorefronts: ['ubisoft'],
        launchUrl: 'https://luna.amazon.com',
      },
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
      },
    ],
  },
  {
    normalizedTitle: 'for honor',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'ubisoft', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
      },
    ],
  },
  {
    normalizedTitle: 'palworld',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'xbox'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'xbox_cloud',
        serviceName: 'Xbox Cloud Gaming',
        compatibleStorefronts: ['xbox', 'gamepass'],
        launchUrl: 'https://www.xbox.com/play',
      },
    ],
  },
  {
    normalizedTitle: 'counter strike 2',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'boosteroid',
        serviceName: 'Boosteroid',
        compatibleStorefronts: ['steam'],
        launchUrl: 'https://cloud.boosteroid.com',
      },
    ],
  },
  {
    normalizedTitle: 'plague tale innocence',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic', 'gog'],
        launchUrl: 'https://play.geforcenow.com',
      },
    ],
  },
  {
    normalizedTitle: 'ghostrunner',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic', 'gog'],
        launchUrl: 'https://play.geforcenow.com',
      },
      {
        serviceId: 'amazon_luna',
        serviceName: 'Amazon Luna',
        compatibleStorefronts: ['gog'],
        launchUrl: 'https://luna.amazon.com',
      },
    ],
  },
  {
    normalizedTitle: 'marvels guardians of galaxy',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
    ],
  },
  {
    normalizedTitle: 'terraforming mars',
    services: [
      {
        serviceId: 'geforce_now',
        serviceName: 'NVIDIA GeForce NOW',
        compatibleStorefronts: ['steam', 'epic'],
        launchUrl: 'https://play.geforcenow.com',
      },
    ],
  },
];

const CLOUD_MAP = new Map<string, CloudCatalogItem['services']>(
  VERIFIED_CLOUD_COMPATIBILITY.map((c) => [c.normalizedTitle, c.services])
);

export function enrichGameWithCloudCompatibility(game: GameEntry): CloudAvailability[] {
  const norm = normalizeGameTitle(game.title, game.releaseType);
  const existing = [...(game.cloudAvailability || [])];
  const catalogServices = CLOUD_MAP.get(norm);

  if (catalogServices) {
    const ownedPlatforms = new Set(game.sources.map((s) => s.platformId));
    for (const svc of catalogServices) {
      const alreadyPresent = existing.find((e) => e.serviceId === svc.serviceId);
      const hasMatchingStore = svc.compatibleStorefronts.some((p) => ownedPlatforms.has(p));
      if (!alreadyPresent) {
        existing.push({
          serviceId: svc.serviceId,
          serviceName: svc.serviceName,
          status: hasMatchingStore ? 'available' : 'requires_subscription',
          compatibleStorefronts: svc.compatibleStorefronts,
          launchUrl: svc.launchUrl,
          notes: svc.notes,
        });
      }
    }
  }
  return existing;
}
