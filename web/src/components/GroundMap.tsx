import { useEffect, useRef, useState } from 'react';
import { money } from '../lib/format';

export interface MapGround {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  area: string | null;
  latitude: number | null;
  longitude: number | null;
  photoUrl: string | null;
  supportedSports: string[];
  minPrice: number;
  openSlotsOnDate: number;
  distanceKm: number | null;
  facilities: Array<{ type: string }>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Interactive Google Map with one marker per ground.
 * The key comes from the server (`/api/config`). Without a key the component says so and
 * shows no fake map.
 */
export function GroundMap({
  grounds,
  apiKey,
  onView,
  onBook,
  height = 440,
}: {
  grounds: MapGround[];
  apiKey: string;
  onView: (groundId: string) => void;
  onBook: (groundId: string) => void;
  height?: number;
}) {
  const mapNode = useRef<HTMLDivElement | null>(null);
  const mapObject = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const infoWindow = useRef<any>(null);
  const callbacks = useRef({ onView, onBook });
  callbacks.current = { onView, onBook };
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    if (!apiKey) return;
    const win = window as any;
    if (win.google?.maps) {
      setReady(true);
      return;
    }
    const existing = document.getElementById('arenax-google-maps') as HTMLScriptElement | null;
    if (existing) {
      const onLoad = () => setReady(true);
      const onError = () => setFailed('Could not load Google Maps. Check the API key and your connection.');
      existing.addEventListener('load', onLoad);
      existing.addEventListener('error', onError);
      return;
    }
    const script = document.createElement('script');
    script.id = 'arenax-google-maps';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.onload = () => setReady(true);
    script.onerror = () => setFailed('Could not load Google Maps. Check the API key and your connection.');
    document.head.appendChild(script);
  }, [apiKey]);

  useEffect(() => {
    if (!ready || !mapNode.current) return;
    const google = (window as any).google;
    if (!google?.maps) return;
    if (!mapObject.current) {
      mapObject.current = new google.maps.Map(mapNode.current, {
        center: { lat: 20.5937, lng: 78.9629 },
        zoom: 5,
        mapTypeControl: false,
        streetViewControl: false,
      });
    }
    const map = mapObject.current;
    markers.current.forEach((marker) => marker.setMap(null));
    markers.current = [];
    infoWindow.current?.close();
    infoWindow.current = new google.maps.InfoWindow();

    const located = grounds.filter(
      (ground) => typeof ground.latitude === 'number' && typeof ground.longitude === 'number',
    );

    located.forEach((ground) => {
      const marker = new google.maps.Marker({
        position: { lat: Number(ground.latitude), lng: Number(ground.longitude) },
        map,
        title: ground.name,
      });
      marker.addListener('click', () => {
        const types = Array.from(new Set(ground.facilities.map((facility) => facility.type)));
        const content = document.createElement('div');
        content.style.maxWidth = '260px';
        content.style.fontFamily = 'Inter, system-ui, sans-serif';
        content.style.fontSize = '12px';
        content.style.lineHeight = '1.5';
        content.style.color = '#0f172a';
        content.innerHTML = `
          ${
            ground.photoUrl
              ? `<img src="${escapeHtml(ground.photoUrl)}" alt="" style="width:100%;height:90px;object-fit:cover;border-radius:8px;margin-bottom:6px" />`
              : ''
          }
          <strong style="font-size:14px">${escapeHtml(ground.name)}</strong>
          <div>${escapeHtml(ground.address ?? [ground.area, ground.city].filter(Boolean).join(', '))}</div>
          <div>Sports: ${escapeHtml(ground.supportedSports.join(', ') || 'Not listed')}</div>
          <div>${types.map((type) => (type === 'INDOOR' ? 'Indoor' : 'Outdoor')).join(' & ') || 'Type not set'}</div>
          <div>Open slots: ${ground.openSlotsOnDate} · from ${escapeHtml(money(ground.minPrice))}</div>
          ${ground.distanceKm !== null ? `<div>Distance: ${ground.distanceKm} km</div>` : ''}
          <div style="display:flex;gap:6px;margin-top:8px">
            <button type="button" data-action="view" style="flex:1;border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:5px 8px;font-weight:600;cursor:pointer">View details</button>
            <button type="button" data-action="book" style="flex:1;border:0;background:#0d9488;color:#fff;border-radius:8px;padding:5px 8px;font-weight:600;cursor:pointer">Book now</button>
          </div>`;
        content.querySelector('[data-action="view"]')?.addEventListener('click', () => callbacks.current.onView(ground.id));
        content.querySelector('[data-action="book"]')?.addEventListener('click', () => callbacks.current.onBook(ground.id));
        infoWindow.current.setContent(content);
        infoWindow.current.open({ map, anchor: marker });
      });
      markers.current.push(marker);
    });

    if (located.length > 0) {
      const bounds = new google.maps.LatLngBounds();
      located.forEach((ground) => bounds.extend({ lat: Number(ground.latitude), lng: Number(ground.longitude) }));
      map.fitBounds(bounds);
      if (located.length === 1) map.setZoom(13);
    }
  }, [ready, grounds]);

  if (!apiKey) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">
        <p className="font-semibold text-slate-800">Map needs a Google Maps key</p>
        <p className="mt-1">
          Add <code className="rounded bg-slate-200 px-1">GOOGLE_MAPS_API_KEY</code> to the server
          <code className="mx-1 rounded bg-slate-200 px-1">.env</code>
          file, then restart the API. The map uses the real Google Maps JavaScript API.
        </p>
      </div>
    );
  }

  return (
    <div>
      {failed ? <p className="mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{failed}</p> : null}
      {!ready && !failed ? <p className="mb-2 text-xs text-slate-500">Loading the map...</p> : null}
      <div ref={mapNode} className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100" style={{ height }} />
    </div>
  );
}
