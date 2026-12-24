import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { HomePlaceInput } from '../types';

interface MiniMapPickerProps {
  value: HomePlaceInput | null;
  onChange: (next: HomePlaceInput) => void;
  radiusM?: number;
}

export function MiniMapPicker({ value, onChange, radiusM = 120 }: MiniMapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const isDark =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = value
      ? [value.lat, value.lng]
      : [47.5596, 7.5886];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: value ? 15 : 12,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onChangeRef.current({
        lat: e.latlng.lat,
        lng: e.latlng.lng,
        label: `${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`,
      });
    });

    mapRef.current = map;
    layerRef.current = layer;

    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (!value) return;

    const circle = L.circle([value.lat, value.lng], {
      radius: radiusM,
      color: '#0a84ff',
      weight: 2,
      dashArray: '5 5',
      fillColor: '#0a84ff',
      fillOpacity: 0.16,
      interactive: false,
    }).addTo(layer);

    const icon = L.divIcon({
      className: 'nearus-draft-wrapper',
      html: `<div class="nearus-draft-pin"><div class="nearus-draft-avatar">🏠</div></div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    const marker = L.marker([value.lat, value.lng], {
      icon,
      draggable: true,
    }).addTo(layer);

    marker.on('drag', () => {
      circle.setLatLng(marker.getLatLng());
    });

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChangeRef.current({
        lat: pos.lat,
        lng: pos.lng,
        label: `${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}`,
      });
    });

    map.flyTo([value.lat, value.lng], Math.max(map.getZoom(), 15), { duration: 0.5 });
  }, [value, radiusM]);

  return (
    <div className="mini-map-wrapper">
      <div
        ref={containerRef}
        className={`mini-map-picker ${isDark ? 'map-dark' : ''}`}
        aria-label="Karte zum Platzieren deines Zuhauses"
      />
      <div className="mini-map-hint">Tippe auf die Karte oder ziehe 🏠</div>
    </div>
  );
}
