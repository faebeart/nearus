import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { CircleMember, DraftPlace, MapStyle, RouteResult, SavedPlace } from '../types';
import { isFreshLive } from '../lib/geo';

interface MapViewProps {
  members: CircleMember[];
  places: SavedPlace[];
  activeRoute: RouteResult | null;
  draftPlace?: DraftPlace | null;
  onMapPickLocation?: (lat: number, lng: number) => void;
  selectedMemberId: string | null;
  onSelectMember: (id: string) => void;
  mapStyle: MapStyle;
  fitRequestKey: number;
  fitRouteKey?: number;
  centerTarget: { lat: number; lng: number; key: number } | null;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveEffectiveStyle(style: MapStyle): 'light' | 'dark' | 'satellite' {
  if (style !== 'auto') return style;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function getTileConfig(style: 'light' | 'dark' | 'satellite'): {
  url: string;
  attribution: string;
  maxZoom: number;
} {
  if (style === 'satellite') {
    return {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
      maxZoom: 19,
    };
  }
  return {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  };
}

export function MapView({
  members,
  places,
  activeRoute,
  draftPlace = null,
  onMapPickLocation,
  selectedMemberId,
  onSelectMember,
  mapStyle,
  fitRequestKey,
  fitRouteKey = 0,
  centerTarget,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const placesLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const overlaysLayerRef = useRef<L.LayerGroup | null>(null);
  const draftLayerRef = useRef<L.LayerGroup | null>(null);
  const hasFittedOnceRef = useRef(false);
  const pendingFitRef = useRef(false);
  const lastFittedRouteKeyRef = useRef(0);
  const membersRef = useRef(members);
  membersRef.current = members;
  const onPickRef = useRef(onMapPickLocation);
  onPickRef.current = onMapPickLocation;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [52.52, 13.405],
      zoom: 13,
      zoomControl: false,
      attributionControl: true,
    });

    const placesLayer = L.layerGroup().addTo(map);
    const overlaysLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);
    const draftLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    placesLayerRef.current = placesLayer;
    overlaysLayerRef.current = overlaysLayer;
    markersLayerRef.current = markersLayer;
    draftLayerRef.current = draftLayer;

    const timer = window.setTimeout(() => map.invalidateSize(), 120);
    const handleViewportResize = () => map.invalidateSize();
    window.addEventListener('resize', handleViewportResize);
    window.visualViewport?.addEventListener('resize', handleViewportResize);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', handleViewportResize);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      placesLayerRef.current = null;
      markersLayerRef.current = null;
      overlaysLayerRef.current = null;
      draftLayerRef.current = null;
    };
  }, []);

  // Swap tile layer when map style or OS color scheme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyTiles = () => {
      const effective = resolveEffectiveStyle(mapStyle);
      containerRef.current?.classList.toggle('map-dark', effective === 'dark');
      const cfg = getTileConfig(effective);
      if (tileLayerRef.current) {
        map.removeLayer(tileLayerRef.current);
      }
      tileLayerRef.current = L.tileLayer(cfg.url, {
        attribution: cfg.attribution,
        maxZoom: cfg.maxZoom,
      }).addTo(map);
    };

    applyTiles();

    if (mapStyle === 'auto' && typeof window !== 'undefined') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyTiles();
      mq.addEventListener('change', listener);
      return () => mq.removeEventListener('change', listener);
    }
  }, [mapStyle]);

  // Render subtle saved place zones & emoji dots
  useEffect(() => {
    const placesLayer = placesLayerRef.current;
    if (!placesLayer) return;
    placesLayer.clearLayers();

    for (const place of places) {
      L.circle([place.lat, place.lng], {
        radius: place.radius_m,
        color: '#0a84ff',
        weight: 1,
        opacity: 0.32,
        fillColor: '#0a84ff',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(placesLayer);

      const badge = L.divIcon({
        className: 'nearus-place-wrapper',
        html: `<div class="nearus-place-dot" title="${escapeHtml(place.name)}">${escapeHtml(
          place.emoji
        )}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      L.marker([place.lat, place.lng], { icon: badge, interactive: false }).addTo(placesLayer);
    }
  }, [places]);

  // Render markers, accuracy rings, distance line, and active route
  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    const overlaysLayer = overlaysLayerRef.current;
    if (!map || !markersLayer || !overlaysLayer) return;

    markersLayer.clearLayers();
    overlaysLayer.clearLayers();

    const visibleMembers = members.filter(
      (m) =>
        m.lat !== null &&
        m.lng !== null &&
        Number.isFinite(m.lat) &&
        Number.isFinite(m.lng) &&
        (m.is_self || m.is_sharing)
    );

    const selfMember = visibleMembers.find((m) => m.is_self);
    const selectedMember = visibleMembers.find((m) => m.id === selectedMemberId);

    // Accuracy circle + connecting line / real OSRM route for selected friend
    if (selectedMember && selectedMember.lat !== null && selectedMember.lng !== null) {
      if (selectedMember.accuracy && selectedMember.accuracy > 5) {
        L.circle([selectedMember.lat, selectedMember.lng], {
          radius: Math.min(selectedMember.accuracy, 500),
          color: selectedMember.avatar_color,
          weight: 1.5,
          opacity: 0.45,
          fillColor: selectedMember.avatar_color,
          fillOpacity: 0.12,
        }).addTo(overlaysLayer);
      }

      if (activeRoute && activeRoute.coordinates.length > 1) {
        L.polyline(activeRoute.coordinates, {
          color: '#ffffff',
          weight: 7,
          opacity: 0.72,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(overlaysLayer);
        L.polyline(activeRoute.coordinates, {
          color: '#0a84ff',
          weight: 4.5,
          opacity: 0.96,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(overlaysLayer);
      } else if (
        selfMember &&
        !selectedMember.is_self &&
        selfMember.lat !== null &&
        selfMember.lng !== null
      ) {
        L.polyline(
          [
            [selfMember.lat, selfMember.lng],
            [selectedMember.lat, selectedMember.lng],
          ],
          {
            color: selectedMember.avatar_color,
            weight: 2.5,
            opacity: 0.72,
            dashArray: '6 8',
          }
        ).addTo(overlaysLayer);
      }
    }

    for (const member of visibleMembers) {
      if (member.lat === null || member.lng === null) continue;
      const isSelected = member.id === selectedMemberId;
      const live = isFreshLive(member.last_updated_at) && member.is_sharing;
      const ghost = !member.is_sharing;
      const labelText = member.is_self ? 'You' : member.display_name;
      const showHeading =
        live &&
        member.speed !== null &&
        member.speed > 0.7 &&
        member.heading !== null &&
        Number.isFinite(member.heading);

      const icon = L.divIcon({
        className: 'nearus-marker-wrapper',
        html: `
          <div class="nearus-pin ${isSelected ? 'selected' : ''} ${live ? 'live' : 'stale'} ${
            ghost ? 'ghost' : ''
          }" style="--pin-color: ${escapeHtml(member.avatar_color)}">
            <div class="nearus-pin-ring"></div>
            ${
              showHeading
                ? `<div class="nearus-pin-heading" style="transform: rotate(${Math.round(
                    member.heading!
                  )}deg)"><span class="nearus-pin-arrow"></span></div>`
                : ''
            }
            <div class="nearus-pin-avatar">
              <span>${escapeHtml(member.avatar_emoji)}</span>
              <span class="nearus-pin-dot"></span>
            </div>
            <div class="nearus-pin-label">${escapeHtml(labelText)}</div>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([member.lat, member.lng], {
        icon,
        zIndexOffset: isSelected ? 900 : member.is_self ? 500 : 300,
      });

      marker.on('click', () => {
        onSelectMember(member.id);
      });

      marker.addTo(markersLayer);
    }

    if ((!hasFittedOnceRef.current || pendingFitRef.current) && visibleMembers.length > 0) {
      hasFittedOnceRef.current = true;
      pendingFitRef.current = false;
      if (visibleMembers.length === 1) {
        const only = visibleMembers[0];
        map.setView([only.lat!, only.lng!], 15, { animate: false });
      } else {
        const bounds = L.latLngBounds(
          visibleMembers.map((m) => [m.lat!, m.lng!] as [number, number])
        );
        const isDesktop = window.innerWidth >= 760;
        map.fitBounds(bounds, {
          paddingTopLeft: isDesktop ? [400, 96] : [50, 96],
          paddingBottomRight: isDesktop ? [80, 80] : [50, 270],
          maxZoom: 16,
          animate: false,
        });
      }
    }
  }, [members, selectedMemberId, activeRoute, onSelectMember]);

  // Fit map to active route ONLY when the user explicitly selects Walk/Bike/Car
  useEffect(() => {
    if (
      fitRouteKey === 0 ||
      fitRouteKey === lastFittedRouteKeyRef.current ||
      !activeRoute ||
      activeRoute.coordinates.length < 2
    ) {
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    lastFittedRouteKeyRef.current = fitRouteKey;
    const bounds = L.latLngBounds(activeRoute.coordinates);
    const isDesktop = window.innerWidth >= 760;
    map.fitBounds(bounds, {
      paddingTopLeft: isDesktop ? [400, 96] : [48, 96],
      paddingBottomRight: isDesktop ? [80, 80] : [48, 300],
      maxZoom: 17,
      animate: true,
      duration: 0.65,
    });
  }, [fitRouteKey, activeRoute]);

  // Fit all members ONLY when explicitly requested (never on live GPS ticks)
  useEffect(() => {
    if (fitRequestKey === 0) return;
    const map = mapRef.current;
    if (!map) return;

    const coords = membersRef.current
      .filter((m) => m.lat !== null && m.lng !== null && (m.is_self || m.is_sharing))
      .map((m) => [m.lat!, m.lng!] as [number, number]);

    if (coords.length === 0) {
      pendingFitRef.current = true;
      return;
    }
    pendingFitRef.current = false;
    if (coords.length === 1) {
      map.flyTo(coords[0], 15, { duration: 0.7 });
      return;
    }

    const bounds = L.latLngBounds(coords);
    const isDesktop = window.innerWidth >= 760;
    map.fitBounds(bounds, {
      paddingTopLeft: isDesktop ? [400, 96] : [50, 96],
      paddingBottomRight: isDesktop ? [80, 80] : [50, 270],
      maxZoom: 16,
      animate: true,
      duration: 0.7,
    });
  }, [fitRequestKey]);

  // Fly to a specific target when requested
  useEffect(() => {
    if (!centerTarget) return;
    const map = mapRef.current;
    if (!map) return;
    map.flyTo([centerTarget.lat, centerTarget.lng], Math.max(map.getZoom(), 15), {
      duration: 0.75,
    });
  }, [centerTarget]);

  // Interactive tap-to-place & live draggable radius preview for adding places
  useEffect(() => {
    const map = mapRef.current;
    const draftLayer = draftLayerRef.current;
    if (!map || !draftLayer) return;

    draftLayer.clearLayers();
    const isPicking = Boolean(draftPlace);
    containerRef.current?.classList.toggle('picking-mode', isPicking);

    if (!draftPlace) return;

    const circle = L.circle([draftPlace.lat, draftPlace.lng], {
      radius: draftPlace.radiusM,
      color: '#0a84ff',
      weight: 2,
      dashArray: '6 6',
      fillColor: '#0a84ff',
      fillOpacity: 0.16,
      interactive: false,
    }).addTo(draftLayer);

    const draftIcon = L.divIcon({
      className: 'nearus-draft-wrapper',
      html: `
        <div class="nearus-draft-pin">
          <div class="nearus-draft-avatar">${escapeHtml(draftPlace.emoji || '📍')}</div>
          <div class="nearus-pin-label">${escapeHtml(draftPlace.name.trim() || 'Neuer Ort')}</div>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    const marker = L.marker([draftPlace.lat, draftPlace.lng], {
      icon: draftIcon,
      draggable: true,
      zIndexOffset: 1100,
    }).addTo(draftLayer);

    marker.on('drag', () => {
      circle.setLatLng(marker.getLatLng());
    });

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onPickRef.current?.(pos.lat, pos.lng);
    });

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      onPickRef.current?.(e.latlng.lat, e.latlng.lng);
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [draftPlace]);

  return <div ref={containerRef} className="map-container" aria-label="Live location map" />;
}
