import React from 'react';
import { PlatformId } from '../types/models';

/**
 * Normalizes any incoming platform identifier, storefront name, or legacy alias
 * to the canonical PlatformId.
 */
export function normalizePlatformId(raw?: string | null): PlatformId {
  if (!raw) return 'custom';
  const cleaned = raw.trim().toLowerCase().replace(/[\s\-_.]/g, '');

  switch (cleaned) {
    case 'steam':
    case 'valve':
    case 'steampowered':
    case 'steamworks':
      return 'steam';

    case 'epic':
    case 'epicgames':
    case 'epicgamesstore':
    case 'egs':
      return 'epic';

    case 'gog':
    case 'gogcom':
    case 'goggalaxy':
    case 'goodoldgames':
      return 'gog';

    case 'ubisoft':
    case 'uplay':
    case 'ubisoftconnect':
      return 'ubisoft';

    case 'ea':
    case 'eaapp':
    case 'electronicarts':
    case 'origin':
    case 'desktopapp':
      return 'ea';

    case 'amazon':
    case 'amazongames':
    case 'amazongamesapp':
    case 'twitchprime':
      return 'amazon';

    case 'prime':
    case 'primegaming':
    case 'amazonprime':
      return 'prime_gaming';

    case 'battlenet':
    case 'blizzard':
    case 'bnet':
    case 'battlenetagent':
      return 'battlenet';

    case 'xbox':
    case 'xboxapp':
    case 'xboxgames':
    case 'microsoftstore':
    case 'msstore':
    case 'windowsstore':
    case 'gamingservices':
      return 'xbox';

    case 'gamepass':
    case 'pcgamepass':
    case 'xboxgamepass':
      return 'gamepass';

    case 'psn':
    case 'playstation':
    case 'playstationnetwork':
    case 'ps5':
    case 'ps4':
    case 'sony':
      return 'psn';

    case 'itch':
    case 'itchio':
      return 'itch';

    case 'nintendo':
    case 'nintendoswitch':
    case 'switch':
      return 'nintendo';

    case 'rockstar':
    case 'rockstargames':
    case 'rockstargameslauncher':
    case 'socialclub':
      return 'rockstar';

    case 'riot':
    case 'riotgames':
    case 'riotclient':
      return 'riot';

    case 'humble':
    case 'humblebundle':
    case 'humblegames':
      return 'humble';

    case 'bethesda':
    case 'bethesdanet':
      return 'bethesda';

    case 'custom':
    case 'local':
    case 'localpc':
    case 'manual':
    case 'pc':
      return 'custom';

    default:
      return 'custom';
  }
}

export interface PlatformIconProps {
  platformId: string | PlatformId;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;
  className?: string;
  color?: string;
  title?: string;
  'aria-label'?: string;
}

/**
 * Renders an authentic, vector-based platform logo for supported gaming storefronts.
 * 100% offline, bundled locally, responsive, and resolution-independent.
 */
export const PlatformIcon: React.FC<PlatformIconProps> = ({
  platformId,
  size = 'md',
  className = '',
  color,
  title,
  'aria-label': ariaLabel,
}) => {
  const canonical = normalizePlatformId(platformId);

  // Dimension mapping
  let dimClass = 'w-4 h-4';
  let dimPx: number | undefined;

  if (typeof size === 'number') {
    dimPx = size;
  } else {
    switch (size) {
      case 'xs':
        dimClass = 'w-3 h-3';
        break;
      case 'sm':
        dimClass = 'w-3.5 h-3.5';
        break;
      case 'md':
        dimClass = 'w-4 h-4';
        break;
      case 'lg':
        dimClass = 'w-5 h-5';
        break;
      case 'xl':
        dimClass = 'w-6 h-6';
        break;
    }
  }

  const baseStyle: React.CSSProperties = {
    flexShrink: 0,
    display: 'inline-block',
    verticalAlign: 'middle',
    ...(dimPx ? { width: `${dimPx}px`, height: `${dimPx}px` } : {}),
    ...(color ? { color } : {}),
  };

  const finalTitle = title || canonical.toUpperCase();
  const label = ariaLabel || finalTitle;

  switch (canonical) {
    case 'steam':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658a3.4 3.4 0 0 1 1.912-.59q.094.001.188.006l2.861-4.142V8.91a4.53 4.53 0 0 1 4.524-4.524c2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911l.004.159a3.39 3.39 0 0 1-3.39 3.396a3.41 3.41 0 0 1-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0M7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25a2.551 2.551 0 0 0 3.337-3.324a2.547 2.547 0 0 0-3.255-1.413l1.523.63a1.878 1.878 0 0 1-1.445 3.467zm11.415-9.303a3.02 3.02 0 0 0-3.015-3.015a3.015 3.015 0 1 0 3.015 3.015m-5.273-.005a2.264 2.264 0 1 1 4.531 0a2.267 2.267 0 0 1-2.266 2.265a2.264 2.264 0 0 1-2.265-2.265" />
        </svg>
      );

    case 'epic':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M3.537 0C2.165 0 1.66.506 1.66 1.879V18.44a4.262 4.262 0 00.02.433c.031.3.037.59.316.92.027.033.311.245.311.245.153.075.258.13.43.2l8.335 3.491c.433.199.614.276.928.27h.002c.314.006.495-.071.928-.27l8.335-3.492c.172-.07.277-.124.43-.2 0 0 .284-.211.311-.243.28-.33.285-.621.316-.92a4.263 4.263 0 00.02-.433V1.879C22.34.506 21.835 0 20.463 0zm0 1.879h16.926c.307 0 .393.073.393.393v13.567c0 .12-.008.232-.016.312-.015.154-.019.26-.148.411 0 0-.284.21-.311.243-.17.2-.395.293-.655.405l-7.79 3.264-7.79-3.264c-.26-.112-.485-.205-.656-.405-.027-.033-.31-.243-.31-.243-.13-.151-.134-.257-.149-.411a3.86 3.86 0 01-.016-.312V2.272c0-.32.086-.393.393-.393zM8.868 6.002v3.743h6.264v1.543H8.868v3.714h6.81v1.628H6.974V4.374h8.704v1.628z" />
        </svg>
      );

    case 'gog':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M7.15 15.24H4.36a.4.4 0 0 0-.4.4v2c0 .21.18.4.4.4h2.8v1.32h-3.5c-.56 0-1.02-.46-1.02-1.03v-3.39c0-.56.46-1.02 1.03-1.02h3.48v1.32zM8.16 11.54c0 .58-.47 1.05-1.05 1.05H2.63v-1.35h3.78a.4.4 0 0 0 .4-.4V6.39a.4.4 0 0 0-.4-.4H2.63V4.64h4.48c.58 0 1.05.47 1.05 1.05v5.85zm13.21 2.37c-.15 1.08-.75 2.05-1.68 2.65-.96.63-2.12.91-3.26.8-1.53-.15-2.95-1.01-3.7-2.34-.78-1.37-.8-3.05-.05-4.44.73-1.35 2.1-2.23 3.65-2.38 1.14-.11 2.3.17 3.26.8.93.6 1.53 1.57 1.68 2.65.17 1.25-.13 2.52-.95 3.52l2.25 1.67-.79 1.07-2.45-1.82c-.8.61-1.79.95-2.8 1.01-1.78.11-3.51-.83-4.42-2.38-.93-1.58-.93-3.53 0-5.11.91-1.55 2.64-2.49 4.42-2.38 1.01.06 2 .4 2.8 1.01l2.45-1.82.79 1.07-2.25 1.67c.82 1 .1.27.95 3.52z" />
        </svg>
      );

    case 'ubisoft':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M23.561 11.988C23.301-.304 6.954-4.89.656 6.634c.282.206.661.477.943.672a11.747 11.747 0 00-.976 3.067 11.885 11.885 0 00-.184 2.071C.439 18.818 5.621 24 12.005 24c6.385 0 11.556-5.17 11.556-11.556v-.455zm-20.27 2.06c-.152 1.246-.054 1.636-.054 1.788l-.282.098c-.108-.206-.37-.932-.488-1.908C2.163 10.308 4.7 6.96 8.57 6.33c3.544-.52 6.937 1.68 7.728 4.758l-.282.098c-.087-.087-.228-.336-.77-.878-4.281-4.281-11.002-2.32-11.956 3.74zm11.002 2.081a3.145 3.145 0 01-2.59 1.355 3.15 3.15 0 01-3.155-3.155 3.159 3.159 0 012.927-3.144c1.018-.043 1.972.51 2.416 1.398a2.58 2.58 0 01-.455 2.95c.293.205.575.4.856.595zm6.58.12c-1.669 3.782-5.106 5.766-8.77 5.712-7.034-.347-9.083-8.466-4.38-11.393l.207.206c-.076.108-.358.325-.791 1.182-.51 1.041-.672 2.081-.607 2.732.369 5.67 8.314 6.83 11.045 1.214C21.057 8.217 11.822.401 3.626 6.374l-.184-.184C5.599 2.808 9.816 1.3 13.837 2.309c6.147 1.55 9.453 7.956 7.035 13.94z" />
        </svg>
      );

    case 'ea':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M16.635 6.162l-5.928 9.377H4.24l1.508-2.3h4.024l1.474-2.335H2.264L.79 13.239h2.156L0 17.84h12.072l4.563-7.259 1.652 2.66h-1.401l-1.473 2.299h4.347l1.473 2.3H24zm-11.461.107L3.7 8.604l9.52-.035 1.474-2.3z" />
        </svg>
      );

    case 'xbox':
    case 'gamepass':
      return (
        <svg
          viewBox="0 0 16 16"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M7.202 15.967a8 8 0 0 1-3.552-1.26c-.898-.585-1.101-.826-1.101-1.306c0-.965 1.062-2.656 2.879-4.583C6.459 7.723 7.897 6.44 8.052 6.475c.302.068 2.718 2.423 3.622 3.531c1.43 1.753 2.088 3.189 1.754 3.829c-.254.486-1.83 1.437-2.987 1.802c-.954.301-2.207.429-3.239.33m-5.866-3.57C.589 11.253.212 10.127.03 8.497c-.06-.539-.038-.846.137-1.95c.218-1.377 1.002-2.97 1.945-3.95c.401-.417.437-.427.926-.263c.595.2 1.23.638 2.213 1.528l.574.519l-.313.385C4.056 6.553 2.52 9.086 1.94 10.653c-.315.852-.442 1.707-.306 2.063c.091.24.007.15-.3-.319Zm13.101.195c.074-.36-.019-1.02-.238-1.687c-.473-1.443-2.055-4.128-3.508-5.953l-.457-.575l.494-.454c.646-.593 1.095-.948 1.58-1.25c.381-.237.927-.448 1.161-.448c.145 0 .654.528 1.065 1.104a8.4 8.4 0 0 1 1.343 3.102c.153.728.166 2.286.024 3.012a9.5 9.5 0 0 1-.6 1.893c-.179.393-.624 1.156-.82 1.404c-.1.128-.1.127-.043-.148ZM7.335 1.952c-.67-.34-1.704-.705-2.276-.803a4 4 0 0 0-.759-.043c-.471.024-.45 0 .306-.358A7.8 7.8 0 0 1 6.47.128c.8-.169 2.306-.17 3.094-.005c.85.18 1.853.552 2.418.9l.168.103l-.385-.02c-.766-.038-1.88.27-3.078.853c-.361.176-.676.316-.699.312a12 12 0 0 1-.654-.319Z" />
        </svg>
      );

    case 'amazon':
    case 'prime_gaming':
      return (
        <svg
          viewBox="0 0 16 16"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M10.813 11.968c.157.083.36.074.5-.05l.005.005a90 90 0 0 1 1.623-1.405c.173-.143.143-.372.006-.563l-.125-.17c-.345-.465-.673-.906-.673-1.791v-3.3l.001-.335c.008-1.265.014-2.421-.933-3.305C10.404.274 9.06 0 8.03 0C6.017 0 3.77.75 3.296 3.24c-.047.264.143.404.316.443l2.054.22c.19-.009.33-.196.366-.387c.176-.857.896-1.271 1.703-1.271c.435 0 .929.16 1.188.55c.264.39.26.91.257 1.376v.432q-.3.033-.621.065c-1.113.114-2.397.246-3.36.67C3.873 5.91 2.94 7.08 2.94 8.798c0 2.2 1.387 3.298 3.168 3.298c1.506 0 2.328-.354 3.489-1.54l.167.246c.274.405.456.675 1.047 1.166ZM6.03 8.431C6.03 6.627 7.647 6.3 9.177 6.3v.57c.001.776.002 1.434-.396 2.133c-.336.595-.87.961-1.465.961c-.812 0-1.286-.619-1.286-1.533M.435 12.174c2.629 1.603 6.698 4.084 13.183.997c.28-.116.475.078.199.431C13.538 13.96 11.312 16 7.57 16C3.832 16 .968 13.446.094 12.386c-.24-.275.036-.4.199-.299z" />
          <path d="M13.828 11.943c.567-.07 1.468-.027 1.645.204c.135.176-.004.966-.233 1.533c-.23.563-.572.961-.762 1.115s-.333.094-.23-.137c.105-.23.684-1.663.455-1.963c-.213-.278-1.177-.177-1.625-.13l-.09.009q-.142.013-.233.024c-.193.021-.245.027-.274-.032c-.074-.209.779-.556 1.347-.623" />
        </svg>
      );

    case 'battlenet':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M18.94 8.296C15.9 6.892 11.534 6 7.426 6.332c.206-1.36.714-2.308 1.548-2.508 1.148-.275 2.4.48 3.594 1.854.782.102 1.71.28 2.355.429C12.747 2.013 9.828-.282 7.607.565c-1.688.644-2.553 2.97-2.448 6.094-2.2.468-3.915 1.3-5.013 2.495-.056.065-.181.227-.137.305.034.058.146-.008.194-.04 1.274-.89 2.904-1.373 5.027-1.676.303 3.333 1.713 7.56 4.055 10.952-1.28.502-2.356.536-2.946-.087-.812-.856-.784-2.318-.19-4.04a26.764 26.764 0 0 1-.807-2.254c-2.459 3.934-2.986 7.61-1.143 9.11 1.402 1.14 3.847.725 6.502-.926 1.505 1.672 3.083 2.74 4.667 3.094.084.015.287.043.332-.034.034-.06-.08-.124-.131-.149-1.408-.657-2.64-1.828-3.964-3.515 2.735-1.929 5.691-5.263 7.457-8.988 1.076.86 1.64 1.773 1.398 2.595-.336 1.131-1.615 1.84-3.403 2.185a27.697 27.697 0 0 1-1.548 1.826c4.634.16 8.08-1.22 8.458-3.565.286-1.786-1.295-3.696-4.053-5.17.696-2.139.832-4.04.346-5.588-.029-.08-.106-.27-.196-.27-.068 0-.067.13-.063.187.135 1.547-.263 3.2-1.062 5.19zm-8.533 9.869c-1.96-3.145-3.09-6.849-3.082-10.594 3.702-.124 7.474.748 10.714 2.627-1.743 3.269-4.385 6.1-7.633 7.966h.001z" />
        </svg>
      );

    case 'psn':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M23.627 14.67c-.657-.35-4.47-1.847-4.47-1.847l-1.925-.795v1.442c0 .644.53 1.168 1.18 1.168h.755l1.624.67c-1.01.696-1.973 1.256-2.82 1.636-1.393.63-2.624.95-3.743.95-1.95 0-3.086-.71-3.376-2.11-.137-.665-.05-1.423.26-2.253.39-1.042 1.12-2.197 2.15-3.414l.024-.03-.024-.027c-.85-.98-1.5-1.815-1.91-2.46-.44-.694-.644-1.372-.605-2.015.06-.99.55-1.78 1.45-2.35 1.01-.65 2.37-.98 4.04-.98 1.34 0 2.87.27 4.55.81l-1.06 3.19c-1.28-.42-2.45-.63-3.48-.63-.91 0-1.61.18-2.07.53-.38.29-.55.67-.5 1.13.04.38.23.8.58 1.26.37.49.92 1.12 1.67 1.89l.06.06.06-.06c1.62-1.67 2.92-2.89 3.93-3.69 1.19-.94 2.15-1.54 2.88-1.82 1.05-.41 2.06-.57 3.01-.48.95.09 1.76.4 2.42.92.81.65 1.22 1.48 1.22 2.5 0 .61-.14 1.29-.42 2.03-.28.74-.75 1.54-1.4 2.4-1.12 1.48-2.69 2.96-4.7 4.45l-2.07.84v-2.08c0-.64-.53-1.17-1.18-1.17h-.76l-1.62-.67c1.55-.91 2.83-1.67 3.81-2.26 1.04-.63 1.79-1.18 2.27-1.66.52-.52.79-1.04.79-1.57 0-.39-.12-.72-.37-.99-.3-.32-.78-.48-1.44-.48-.54 0-1.2.14-1.99.41-.65.22-1.47.6-2.44 1.14l-2.79 1.55c-1.59.88-2.83 1.6-3.73 2.15-.9.55-1.6 1.06-2.1 1.52-.5.46-.83.95-.98 1.48-.15.53-.13 1.04.05 1.52.31.84.97 1.51 1.97 1.99 1 .48 2.24.72 3.73.72 1.34 0 2.84-.37 4.49-1.1 1.04-.46 2.17-1.09 3.39-1.89l2.03.82c-1.92 1.38-3.64 2.44-5.18 3.19-1.54.75-2.98 1.13-4.32 1.13-1.58 0-3.04-.3-4.38-.9-1.34-.6-2.38-1.45-3.13-2.55-.75-1.1-1.13-2.32-1.13-3.67 0-1.49.44-2.94 1.32-4.34.88-1.4 2.14-2.86 3.78-4.38z" />
        </svg>
      );

    case 'itch':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M3.13 1.338C2.08 1.96.02 4.328 0 4.95v1.03c0 1.303 1.22 2.45 2.325 2.45 1.33 0 2.436-1.102 2.436-2.41 0 1.308 1.07 2.41 2.4 2.41 1.328 0 2.362-1.102 2.362-2.41 0 1.308 1.137 2.41 2.466 2.41h.024c1.33 0 2.466-1.102 2.466-2.41 0 1.308 1.034 2.41 2.363 2.41 1.33 0 2.4-1.102 2.4-2.41 0 1.308 1.106 2.41 2.435 2.41C22.78 8.43 24 7.282 24 5.98V4.95c-.02-.62-2.082-2.99-3.13-3.612-3.253-.114-5.508-.134-8.87-.133-3.362 0-7.945.053-8.87.133zm6.376 6.477a2.74 2.74 0 0 1-.468.602c-.5.49-1.19.795-1.947.795a2.786 2.786 0 0 1-1.95-.795c-.182-.178-.32-.37-.446-.59-.127.222-.303.412-.486.59a2.788 2.788 0 0 1-1.95.795c-.092 0-.187-.025-.264-.052-.107 1.113-.152 2.176-.168 2.95v.005l-.006 1.167c.02 2.334-.23 7.564 1.03 8.85 1.952.454 5.545.662 9.15.663 3.605 0 7.198-.21 9.15-.664 1.26-1.284 1.01-6.514 1.03-8.848l-.006-1.167v-.004c-.016-.775-.06-1.838-.168-2.95-.077.026-.172.052-.263.052a2.788 2.788 0 0 1-1.95-.795c-.184-.178-.36-.368-.486-.59-.127.22-.265.412-.447.59a2.786 2.786 0 0 1-1.95.794c-.76 0-1.446-.303-1.948-.793a2.74 2.74 0 0 1-.468-.602 2.738 2.738 0 0 1-.463.602 2.787 2.787 0 0 1-1.95.794h-.16a2.787 2.787 0 0 1-1.95-.793 2.738 2.738 0 0 1-.464-.602zm-2.004 2.59v.002c.795.002 1.5 0 2.373.953.687-.072 1.406-.108 2.125-.107.72 0 1.438.035 2.125.107.873-.953 1.578-.95 2.372-.953.376 0 1.876 0 2.92 2.934l1.123 4.028c.832 2.995-.266 3.068-1.636 3.07-2.03-.075-3.156-1.55-3.156-3.025-1.124.184-2.436.276-3.748.277-1.312 0-2.624-.093-3.748-.277 0 1.475-1.125 2.95-3.156 3.026-1.37-.004-2.468-.077-1.636-3.072l1.122-4.027c1.045-2.934 2.545-2.934 2.92-2.934zM12 12.714c-.002.002-2.14 1.964-2.523 2.662l1.4-.056v1.22c0 .056.56.033 1.123.007.562.026 1.124.05 1.124-.008v-1.22l1.4.055C14.138 14.677 12 12.713 12 12.713z" />
        </svg>
      );

    case 'nintendo':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M14.176 24h3.674c3.376 0 4.704-1.154 4.704-4.224V4.224C22.554 1.154 21.226 0 17.85 0h-3.674zm-7.697 0H9.72V0H6.479C3.103 0 1.775 1.154 1.775 4.224v15.552C1.775 22.846 3.103 24 6.479 24zM8.33 7.842a1.848 1.848 0 1 1 0 3.696 1.848 1.848 0 0 1 0-3.696zm7.34 8.316a1.848 1.848 0 1 1 0 3.696 1.848 1.848 0 0 1 0-3.696z" />
        </svg>
      );

    case 'rockstar':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M5.971 6.816h3.241c1.469 0 2.741-.448 2.741-2.084c0-1.3-1.117-1.576-2.19-1.576H6.748zm12.834 8.753h5.168l-4.664 3.228l.755 5.087l-4.041-3.07L10.599 24l2.536-5.392s-2.95-3.075-2.947-3.075c-.198-.262-.265-.936-.265-1.226c0-.367.024-.739.049-1.107l6.814-2.884c.642.368 1.408.58 2.221.58c1.385 0 2.628-.597 3.498-1.547l3.693 4.296zM4.303 0h7.525c3.084 0 5.341 1.487 5.341 4.542c0 2.23-1.293 3.659-3.329 4.174l3.864 5.922h-3.805l-3.376-5.275H6.748v5.275H4.303V0zm2.445 6.816V2.296h4.379c1.696 0 2.618.666 2.618 2.26c0 1.595-.922 2.26-2.618 2.26z" />
        </svg>
      );

    case 'riot':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M13.458.86 0 7.093l3.353 12.761 2.552-.313-.701-8.024.838-.373 1.447 8.202 4.361-.535-.775-8.857.83-.37 1.591 9.025 4.412-.542-.849-9.708.84-.374 1.706 9.68 4.425-.544L13.458.86Z" />
        </svg>
      );

    case 'humble':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm-1.846 16.592c-.672 0-1.218-.546-1.218-1.218v-2.738H6.554v2.738c0 .672-.546 1.218-1.218 1.218-.672 0-1.218-.546-1.218-1.218V8.626c0-.672.546-1.218 1.218-1.218.672 0 1.218.546 1.218 1.218v2.738h2.382V8.626c0-.672.546-1.218 1.218-1.218.672 0 1.218.546 1.218 1.218v6.748c0 .672-.546 1.218-1.218 1.218zm8.616-2.585c-.328.783-.87 1.433-1.572 1.884-.702.451-1.52.684-2.37.684-1.233 0-2.316-.486-3.111-1.398-.242-.278-.444-.588-.601-.924v1.106c0 .672-.546 1.218-1.218 1.218-.672 0-1.218-.546-1.218-1.218V8.626c0-.672.546-1.218 1.218-1.218.672 0 1.218.546 1.218 1.218v3.456c.164-.343.376-.658.627-.938.805-.898 1.889-1.378 3.085-1.378.85 0 1.668.233 2.37.684.702.451 1.244 1.101 1.572 1.884.328.783.498 1.687.498 2.636 0 .949-.17 1.853-.498 2.637z" />
        </svg>
      );

    case 'bethesda':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <path d="M0 0v24h24V0H0zm4 4h16v16H4V4zm4 4v8h8V8H8z" />
        </svg>
      );

    case 'custom':
    default:
      // Neutral, elegant gamepad / PC controller vector fallback (not a text abbreviation)
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`${dimClass} ${className}`}
          style={baseStyle}
          role="img"
          aria-label={label}
        >
          <title>{finalTitle}</title>
          <rect x="2" y="6" width="20" height="12" rx="4" />
          <path d="M6 12h4m-2-2v4" />
          <circle cx="16" cy="10" r="1" fill="currentColor" />
          <circle cx="18" cy="13" r="1" fill="currentColor" />
        </svg>
      );
  }
};

/**
 * Renders a circular or rounded badge container with the authentic platform logo centered inside.
 * Replaces legacy text abbreviations (e.g. STE, EPI, GOG, UBI) across the entire UI.
 */
export const PlatformBadgeIcon: React.FC<{
  platformId: string | PlatformId;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  iconClassName?: string;
}> = ({ platformId, size = 'md', className = '', iconClassName = '' }) => {
  const canonical = normalizePlatformId(platformId);

  // Background and border tint based on canonical platform
  const tintMap: Record<PlatformId, { bg: string; border: string; text: string }> = {
    steam: { bg: 'bg-[#38bdf8]/15', border: 'border-[#38bdf8]/35', text: 'text-[#38bdf8]' },
    epic: { bg: 'bg-zinc-200/15', border: 'border-zinc-300/35', text: 'text-zinc-100' },
    gog: { bg: 'bg-[#c084fc]/15', border: 'border-[#c084fc]/35', text: 'text-[#c084fc]' },
    ubisoft: { bg: 'bg-[#60a5fa]/15', border: 'border-[#60a5fa]/35', text: 'text-[#60a5fa]' },
    ea: { bg: 'bg-[#fb7185]/15', border: 'border-[#fb7185]/35', text: 'text-[#fb7185]' },
    amazon: { bg: 'bg-[#fbbf24]/15', border: 'border-[#fbbf24]/35', text: 'text-[#fbbf24]' },
    prime_gaming: { bg: 'bg-[#22d3ee]/15', border: 'border-[#22d3ee]/35', text: 'text-[#22d3ee]' },
    battlenet: { bg: 'bg-[#3b82f6]/15', border: 'border-[#3b82f6]/35', text: 'text-[#3b82f6]' },
    xbox: { bg: 'bg-[#34d399]/15', border: 'border-[#34d399]/35', text: 'text-[#34d399]' },
    gamepass: { bg: 'bg-[#4ade80]/15', border: 'border-[#4ade80]/35', text: 'text-[#4ade80]' },
    psn: { bg: 'bg-[#818cf8]/15', border: 'border-[#818cf8]/35', text: 'text-[#818cf8]' },
    itch: { bg: 'bg-[#f87171]/15', border: 'border-[#f87171]/35', text: 'text-[#f87171]' },
    nintendo: { bg: 'bg-[#f87171]/15', border: 'border-[#f87171]/35', text: 'text-[#f87171]' },
    rockstar: { bg: 'bg-[#facc15]/15', border: 'border-[#facc15]/35', text: 'text-[#facc15]' },
    riot: { bg: 'bg-[#fb7185]/15', border: 'border-[#fb7185]/35', text: 'text-[#fb7185]' },
    humble: { bg: 'bg-[#ef4444]/15', border: 'border-[#ef4444]/35', text: 'text-[#ef4444]' },
    bethesda: { bg: 'bg-slate-400/15', border: 'border-slate-400/35', text: 'text-slate-200' },
    custom: { bg: 'bg-[#2dd4bf]/15', border: 'border-[#2dd4bf]/35', text: 'text-[#2dd4bf]' },
  };

  const tint = tintMap[canonical] || tintMap.custom;

  let containerDim = 'w-7 h-7';
  let iconSize: 'xs' | 'sm' | 'md' = 'sm';

  switch (size) {
    case 'sm':
      containerDim = 'w-6 h-6';
      iconSize = 'xs';
      break;
    case 'md':
      containerDim = 'w-7 h-7';
      iconSize = 'sm';
      break;
    case 'lg':
      containerDim = 'w-9 h-9';
      iconSize = 'md';
      break;
  }

  return (
    <div
      className={`${containerDim} rounded-full flex items-center justify-center shrink-0 border shadow-sm transition-transform duration-150 ${tint.bg} ${tint.border} ${className}`}
      title={canonical.toUpperCase()}
    >
      <PlatformIcon
        platformId={canonical}
        size={iconSize}
        className={`${tint.text} ${iconClassName}`}
      />
    </div>
  );
};
